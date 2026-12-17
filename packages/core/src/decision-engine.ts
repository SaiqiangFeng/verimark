import { classifySentenceRegister } from './genre.js';
import { parseDocument } from './parser.js';
import type {
  AnnotationItem,
  AtomicClaimInput,
  ClaimDecisionRecord,
  DecisionEvidenceSufficiency,
  DecisionReasonCode,
  DecisionRiskClass,
  DecisionRouteAction,
  DecisionThresholds,
  DecisionTriageSummary,
  DecisionUsageTelemetry,
  DocumentGenre,
  InputDocument,
  InspectionReport,
  ParsedDocument,
  ProbabilisticSignal,
  ProbabilisticTriageAdapter,
} from './types.js';

/**
 * VeriMark Decision Engine — Horizontal Cross-Layer Probabilistic Triage & Deterministic Decision Core.
 *
 * Architectural invariants (strictly enforced in code, independent of any model vendor):
 * 1. Deterministic Redline Dominance: L1 deterministic conflicts (retracted papers, arithmetic errors,
 *    baseline redlines, dangling citations) ALWAYS override any probabilistic signal.
 * 2. Three-Axis Decision Matrix: Risk Class × Confidence × Evidence Sufficiency.
 *    A probabilistic model can NEVER waive missing/unverified evidence or directly emit PASS/FAIL.
 * 3. Out-of-Distribution (OOD) Guard: Any `out_of_distribution` / `other` signal NEVER auto-passes.
 * 4. Strict Signal Validation: Full [0, 1] probability range supported (compatible with Gemini Decision 2,
 *    without asserting [0.01, 0.99] bounds), rejecting NaN/out-of-range/unknown classes safely to `needs_human`.
 * 5. Complete Offline Capability: Runs cleanly with pure deterministic signals when no external model is configured.
 */

export const DEFAULT_DECISION_THRESHOLDS: DecisionThresholds = {
  highConfidenceCutoff: 0.8,
  highRiskProbCutoff: 0.65,
  escalateL4ProbCutoff: 0.5,
  calibrationProfileId: 'uncalibrated-conservative-default',
  calibrated: false,
};

const VALID_RISK_CLASSES = new Set<DecisionRiskClass>(['low', 'medium', 'high', 'out_of_distribution']);

const DETERMINISTIC_REDLINE_RULES = new Set<string>([
  'rule:bibliography-integrity',
  'rule:arithmetic-denominator-check',
  'rule:baseline-blacklist-scan',
  'rule:internal-consistency',
  'rule:asset-id-consistency',
  'rule:claim-vs-code-check',
]);

export interface SignalValidationResult {
  valid: boolean;
  signal?: ProbabilisticSignal;
  issues: string[];
}

/**
 * Strictly validates an untrusted external probabilistic signal before allowing it into routing.
 * Intentionally allows the full closed [0, 1] interval (required by Gemini Decision 2).
 */
export function validateProbabilisticSignal(
  raw: unknown,
  expectedClaimIds?: Set<string>
): SignalValidationResult {
  const issues: string[] = [];
  if (!raw || typeof raw !== 'object') {
    return { valid: false, issues: ['Signal payload is not an object'] };
  }
  const obj = raw as Record<string, unknown>;

  const claimId = typeof obj.claimId === 'string' ? obj.claimId.trim() : '';
  if (!claimId || !/^[A-Za-z0-9_-]{1,64}$/.test(claimId)) {
    issues.push('Invalid or missing claimId (must be 1..64 ASCII [A-Za-z0-9_-])');
  } else if (expectedClaimIds && !expectedClaimIds.has(claimId)) {
    issues.push(`Unknown claimId "${claimId}" not present in submitted atomic claims`);
  }

  const riskClass = obj.riskClass as DecisionRiskClass;
  if (!VALID_RISK_CLASSES.has(riskClass)) {
    issues.push(`Unknown riskClass "${String(obj.riskClass)}"`);
  }

  const riskProbability = obj.riskProbability;
  if (typeof riskProbability !== 'number' || !Number.isFinite(riskProbability) || riskProbability < 0 || riskProbability > 1) {
    issues.push(`riskProbability out of [0, 1] bounds: ${String(riskProbability)}`);
  }

  const confidence = obj.confidence;
  if (typeof confidence !== 'number' || !Number.isFinite(confidence) || confidence < 0 || confidence > 1) {
    issues.push(`confidence out of [0, 1] bounds: ${String(confidence)}`);
  }

  if (obj.needsDeepReviewProb !== undefined) {
    const p = obj.needsDeepReviewProb;
    if (typeof p !== 'number' || !Number.isFinite(p) || p < 0 || p > 1) {
      issues.push(`needsDeepReviewProb out of [0, 1] bounds: ${String(p)}`);
    }
  }

  if (obj.probabilities !== undefined) {
    if (!obj.probabilities || typeof obj.probabilities !== 'object' || Array.isArray(obj.probabilities)) {
      issues.push('probabilities must be a numeric map');
    } else {
      const vals = Object.values(obj.probabilities as Record<string, unknown>);
      let sum = 0;
      for (const v of vals) {
        if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1) {
          issues.push(`probabilities entry out of [0, 1]: ${String(v)}`);
        } else {
          sum += v;
        }
      }
      if (vals.length > 0 && Math.abs(sum - 1) > 0.05) {
        issues.push(`probabilities sum (${sum.toFixed(3)}) deviates significantly from 1.0`);
      }
    }
  }

  if (issues.length > 0) {
    return { valid: false, issues };
  }

  return {
    valid: true,
    issues: [],
    signal: {
      claimId,
      riskClass,
      riskProbability: riskProbability as number,
      confidence: confidence as number,
      predictedRegister: obj.predictedRegister as ProbabilisticSignal['predictedRegister'],
      needsDeepReviewProb: obj.needsDeepReviewProb as number | undefined,
      probabilities: obj.probabilities as Record<string, number> | undefined,
      modelId: typeof obj.modelId === 'string' && obj.modelId.trim() ? obj.modelId.trim() : 'unknown-model',
    },
  };
}

/**
 * Pure deterministic 3-axis routing function:
 * Priority order:
 * 1. Deterministic redlines & confirmed conflicts (hard_block / needs_human) — NEVER overridden by model!
 * 2. Invalid / missing signal — fails safe to needs_human (or spot_check if already locally verified)
 * 3. Out-of-distribution signal — NEVER auto-passes
 * 4. Evidence sufficiency guard — model CANNOT waive unverified/insufficient evidence
 * 5. Risk × Confidence routing — auto_pass ONLY when low risk + high confidence + verified/exempt evidence
 */
export function evaluateSingleClaimDecision(
  claim: AtomicClaimInput,
  signal: ProbabilisticSignal | null,
  thresholds: DecisionThresholds = DEFAULT_DECISION_THRESHOLDS,
  validationIssues?: string[]
): ClaimDecisionRecord {
  const quoteExcerpt = claim.text.slice(0, 140);

  // Priority 1: Deterministic redlines & confirmed conflicts ALWAYS override probabilistic signals
  if (
    claim.hasDeterministicRedline ||
    claim.evidenceSufficiency === 'retracted_or_invalid' ||
    claim.evidenceSufficiency === 'conflicting'
  ) {
    const isHardBlock =
      claim.hasDeterministicRedline || claim.evidenceSufficiency === 'retracted_or_invalid';
    const overriddenByDeterministic = Boolean(
      signal && (signal.riskClass === 'low' || signal.riskProbability < thresholds.highRiskProbCutoff)
    );
    return {
      claimId: claim.claimId,
      filePath: claim.filePath,
      lineStart: claim.lineStart,
      quoteExcerpt,
      riskClass: 'high',
      riskProbability: signal?.riskProbability,
      confidence: signal?.confidence,
      evidenceStatus: claim.evidenceSufficiency,
      action: isHardBlock ? 'hard_block' : 'needs_human',
      reasonCode: claim.hasDeterministicRedline ? 'DETERMINISTIC_REDLINE' : 'CONFIRMED_CONFLICT',
      rationale: overriddenByDeterministic
        ? `确定性规则/已核冲突（${claim.deterministicRuleIds.join('、') || claim.evidenceSufficiency}）强制接管，忽略概率模型的低风险估计。`
        : `命中确定性硬规则或已核实来源冲突（${claim.deterministicRuleIds.join('、') || claim.evidenceSufficiency}），必须人工处理或修复。`,
      overriddenByDeterministic,
      validationIssues: validationIssues?.length ? validationIssues : undefined,
    };
  }

  // Priority 2: Missing or schema-invalid probabilistic signal fails safe
  if (!signal || (validationIssues && validationIssues.length > 0)) {
    const safeAction: DecisionRouteAction =
      claim.evidenceSufficiency === 'sufficient_verified' ? 'spot_check' : 'needs_human';
    return {
      claimId: claim.claimId,
      filePath: claim.filePath,
      lineStart: claim.lineStart,
      quoteExcerpt,
      riskClass: 'out_of_distribution',
      evidenceStatus: claim.evidenceSufficiency,
      action: safeAction,
      reasonCode: 'INVALID_MODEL_SIGNAL',
      rationale:
        validationIssues && validationIssues.length > 0
          ? `模型概率输出未通过合法性校验（${validationIssues.join('；')}），系统安全降级为人工复核。`
          : '未获得该断言的概率分流信号，按保守策略保留人工抽检/复核。',
      overriddenByDeterministic: false,
      validationIssues: validationIssues?.length ? validationIssues : undefined,
    };
  }

  // Priority 3: Out-of-distribution (OOD) NEVER auto-passes
  if (signal.riskClass === 'out_of_distribution' || signal.predictedRegister === 'other') {
    return {
      claimId: claim.claimId,
      filePath: claim.filePath,
      lineStart: claim.lineStart,
      quoteExcerpt,
      riskClass: 'out_of_distribution',
      riskProbability: signal.riskProbability,
      confidence: signal.confidence,
      evidenceStatus: claim.evidenceSufficiency,
      action: 'needs_human',
      reasonCode: 'OUT_OF_DISTRIBUTION',
      rationale: '断言落入分布外类别（OOD / other），按可信决策原则禁止自动放行，转人工复核。',
      overriddenByDeterministic: false,
    };
  }

  const isHighConfidence = signal.confidence >= thresholds.highConfidenceCutoff;
  const isHighRisk =
    signal.riskClass === 'high' || signal.riskProbability >= thresholds.highRiskProbCutoff;
  const wantsL4 =
    (signal.needsDeepReviewProb ?? signal.riskProbability) >= thresholds.escalateL4ProbCutoff;

  // Priority 4: Evidence Sufficiency Axis — model NEVER waives missing/unverified evidence!
  if (claim.evidenceSufficiency === 'insufficient' || claim.evidenceSufficiency === 'cited_unverified') {
    if (isHighRisk && isHighConfidence) {
      return {
        claimId: claim.claimId,
        filePath: claim.filePath,
        lineStart: claim.lineStart,
        quoteExcerpt,
        riskClass: 'high',
        riskProbability: signal.riskProbability,
        confidence: signal.confidence,
        evidenceStatus: claim.evidenceSufficiency,
        action: 'escalate_l4',
        reasonCode: 'HIGH_SEMANTIC_RISK',
        rationale: '外部证据不充分且语义风险较高，升级至深度语义分析并提示人工核对出处。',
        overriddenByDeterministic: false,
      };
    }

    if (claim.evidenceSufficiency === 'cited_unverified' && !isHighRisk && isHighConfidence) {
      return {
        claimId: claim.claimId,
        filePath: claim.filePath,
        lineStart: claim.lineStart,
        quoteExcerpt,
        riskClass: signal.riskClass,
        riskProbability: signal.riskProbability,
        confidence: signal.confidence,
        evidenceStatus: claim.evidenceSufficiency,
        action: 'spot_check',
        reasonCode: 'EVIDENCE_GAP',
        rationale: '已附出处但尚未联网核验，即使模型风险估计较低也不能自动免检，建议抽检或点击「联网查证来源」。',
        overriddenByDeterministic: false,
      };
    }

    return {
      claimId: claim.claimId,
      filePath: claim.filePath,
      lineStart: claim.lineStart,
      quoteExcerpt,
      riskClass: isHighRisk ? 'high' : signal.riskClass,
      riskProbability: signal.riskProbability,
      confidence: signal.confidence,
      evidenceStatus: claim.evidenceSufficiency,
      action: 'needs_human',
      reasonCode: 'EVIDENCE_GAP',
      rationale: '缺乏可核验依据，模型不能仅凭主观置信度直接放行，转入人工复核队列。',
      overriddenByDeterministic: false,
    };
  }

  // Priority 5: Sufficiently verified (or non-factual/exempt) claim — 2-axis Risk × Confidence routing
  if (isHighRisk) {
    return {
      claimId: claim.claimId,
      filePath: claim.filePath,
      lineStart: claim.lineStart,
      quoteExcerpt,
      riskClass: 'high',
      riskProbability: signal.riskProbability,
      confidence: signal.confidence,
      evidenceStatus: claim.evidenceSufficiency,
      action: isHighConfidence ? 'escalate_l4' : 'needs_human',
      reasonCode: isHighConfidence ? 'HIGH_SEMANTIC_RISK' : 'LOW_CONFIDENCE',
      rationale: isHighConfidence
        ? '高置信度检出语义/逻辑风险，按需升级至深度语义分析。'
        : '存在潜在高风险且模型把握不足，交由人工复核。',
      overriddenByDeterministic: false,
    };
  }

  if (signal.riskClass === 'medium') {
    if (!isHighConfidence) {
      return {
        claimId: claim.claimId,
        filePath: claim.filePath,
        lineStart: claim.lineStart,
        quoteExcerpt,
        riskClass: 'medium',
        riskProbability: signal.riskProbability,
        confidence: signal.confidence,
        evidenceStatus: claim.evidenceSufficiency,
        action: 'needs_human',
        reasonCode: 'LOW_CONFIDENCE',
        rationale: '中等风险且模型置信度低于阈值，转入人工复核。',
        overriddenByDeterministic: false,
      };
    }
    return {
      claimId: claim.claimId,
      filePath: claim.filePath,
      lineStart: claim.lineStart,
      quoteExcerpt,
      riskClass: 'medium',
      riskProbability: signal.riskProbability,
      confidence: signal.confidence,
      evidenceStatus: claim.evidenceSufficiency,
      action: wantsL4 ? 'escalate_l4' : 'spot_check',
      reasonCode: wantsL4 ? 'HIGH_SEMANTIC_RISK' : 'LOW_CONFIDENCE',
      rationale: wantsL4
        ? '中等风险且深度复核收益概率达标，按需送入深度语义审查。'
        : '中等风险但证据基础较清晰，列入轻度抽检队列。',
      overriddenByDeterministic: false,
    };
  }

  // Low risk
  if (!isHighConfidence) {
    return {
      claimId: claim.claimId,
      filePath: claim.filePath,
      lineStart: claim.lineStart,
      quoteExcerpt,
      riskClass: 'low',
      riskProbability: signal.riskProbability,
      confidence: signal.confidence,
      evidenceStatus: claim.evidenceSufficiency,
      action: 'spot_check',
      reasonCode: 'LOW_CONFIDENCE',
      rationale: '低风险估计但置信度未达自动放行门槛，保留抽检标记。',
      overriddenByDeterministic: false,
    };
  }

  return {
    claimId: claim.claimId,
    filePath: claim.filePath,
    lineStart: claim.lineStart,
    quoteExcerpt,
    riskClass: 'low',
    riskProbability: signal.riskProbability,
    confidence: signal.confidence,
    evidenceStatus: claim.evidenceSufficiency,
    action: 'auto_pass',
    reasonCode: 'HIGH_CONFIDENCE_LOW_RISK',
    rationale: '无确定性红线、证据充分且模型高置信度判定为低风险，可免于调用昂贵深度模型。',
    overriddenByDeterministic: false,
  };
}

/**
 * Pure-code batch evaluator for VeriMark Decision Engine.
 * Enforces ID completeness, schema validation, deterministic dominance, and structured telemetry.
 */
export function runDeterministicDecisionEngine(
  claims: AtomicClaimInput[],
  rawSignals: unknown[],
  options: {
    provider?: string;
    modelId?: string;
    thresholds?: Partial<DecisionThresholds>;
    usage?: DecisionUsageTelemetry;
    privacyNotice?: string;
  } = {}
): DecisionTriageSummary {
  const thresholds: DecisionThresholds = {
    ...DEFAULT_DECISION_THRESHOLDS,
    ...(options.thresholds ?? {}),
  };

  const expectedIds = new Set(claims.map((c) => c.claimId));
  const validByClaimId = new Map<string, ProbabilisticSignal>();
  const issuesByClaimId = new Map<string, string[]>();
  let invalidSignalsRejected = 0;

  for (const raw of rawSignals) {
    const res = validateProbabilisticSignal(raw, expectedIds);
    if (res.valid && res.signal) {
      validByClaimId.set(res.signal.claimId, res.signal);
    } else {
      invalidSignalsRejected++;
      const maybeId =
        raw && typeof raw === 'object' && typeof (raw as Record<string, unknown>).claimId === 'string'
          ? String((raw as Record<string, unknown>).claimId)
          : undefined;
      if (maybeId && expectedIds.has(maybeId)) {
        issuesByClaimId.set(maybeId, res.issues);
      }
    }
  }

  const counts: Record<DecisionRouteAction, number> = {
    auto_pass: 0,
    spot_check: 0,
    escalate_l4: 0,
    needs_human: 0,
    hard_block: 0,
  };

  let deterministicOverrides = 0;
  const escalatedToL4ClaimIds: string[] = [];
  const records: ClaimDecisionRecord[] = [];

  for (const claim of claims) {
    const sig = validByClaimId.get(claim.claimId) ?? null;
    const issues = issuesByClaimId.get(claim.claimId);
    const rec = evaluateSingleClaimDecision(claim, sig, thresholds, issues);
    counts[rec.action]++;
    if (rec.overriddenByDeterministic) deterministicOverrides++;
    if (rec.action === 'escalate_l4') escalatedToL4ClaimIds.push(claim.claimId);
    records.push(rec);
  }

  return {
    engineVersion: '0.4.0',
    provider: options.provider ?? 'deterministic-only',
    modelId: options.modelId ?? 'pure-code-v0.4',
    calibrationProfileId: thresholds.calibrationProfileId ?? DEFAULT_DECISION_THRESHOLDS.calibrationProfileId!,
    calibrated: Boolean(thresholds.calibrated),
    totalClaimsEvaluated: claims.length,
    counts,
    deterministicOverrides,
    invalidSignalsRejected,
    escalatedToL4ClaimIds,
    usage: options.usage,
    privacyNotice:
      options.privacyNotice ??
      '本地纯代码决策内核：零数据外发，所有路由裁决均可在本地完全复现。',
    records,
  };
}

/**
 * Extracts strictly ID'd atomic claims from parsed documents and existing L1/L2 annotations
 * so any ProbabilisticTriageAdapter receives deterministic evidence & redline ground truth.
 */
export function extractAtomicClaimsFromReport(
  parsedDocs: ParsedDocument[],
  annotations: AnnotationItem[],
  genre: DocumentGenre,
  maxClaims = 48
): AtomicClaimInput[] {
  const byLineKey = new Map<string, AnnotationItem[]>();
  for (const a of annotations) {
    const key = `${a.anchor.filePath}:${a.anchor.lineStart}`;
    const arr = byLineKey.get(key) ?? [];
    arr.push(a);
    byLineKey.set(key, arr);
  }

  const out: AtomicClaimInput[] = [];
  let seq = 0;

  for (const doc of parsedDocs) {
    if (doc.kind === 'image' || doc.kind === 'json') continue;
    let currentHeading: string | undefined;

    for (const s of doc.sentences) {
      if (out.length >= maxClaims) break;
      const lineText = doc.lines[s.lineStart - 1] ?? '';
      if (/^#{1,4}\s+/.test(lineText.trim())) {
        currentHeading = lineText.replace(/^#{1,4}\s+/, '').trim();
      }
      const trimmed = s.text.trim();
      if (trimmed.length < 10) continue;

      const reg = classifySentenceRegister(trimmed, genre);
      if (reg === 'structural_meta') continue;

      const lineAnns = byLineKey.get(`${doc.path}:${s.lineStart}`) ?? [];
      const redlineRules = lineAnns
        .filter((a) => a.severity === 'blocker' || DETERMINISTIC_REDLINE_RULES.has(a.ruleId) || a.status === 'conflict')
        .map((a) => a.ruleId);

      let evidenceSufficiency: DecisionEvidenceSufficiency = 'sufficient_verified';
      if (lineAnns.some((a) => a.sourceState === 'source_retracted_or_invalid')) {
        evidenceSufficiency = 'retracted_or_invalid';
      } else if (lineAnns.some((a) => a.status === 'conflict' || a.sourceState === 'source_conflicts')) {
        evidenceSufficiency = 'conflicting';
      } else if (lineAnns.some((a) => a.status === 'unverified' || a.status === 'unknown')) {
        evidenceSufficiency = 'insufficient';
      } else if (
        lineAnns.some(
          (a) => a.sourceState === 'cited_unverified' || a.sourceState === 'source_exists' || a.citationVerified === false
        )
      ) {
        evidenceSufficiency = 'cited_unverified';
      } else if (reg === 'factual_claim' && !s.hasCitation) {
        evidenceSufficiency = 'insufficient';
      }

      seq++;
      out.push({
        claimId: `c_${String(seq).padStart(3, '0')}`,
        filePath: doc.path,
        lineStart: s.lineStart,
        text: trimmed,
        sectionHeading: currentHeading,
        evidenceSufficiency,
        hasDeterministicRedline: redlineRules.length > 0,
        deterministicRuleIds: [...new Set(redlineRules)],
        registerHint: reg,
      });
    }
  }

  return out;
}

/**
 * Orchestrates an optional pluggable ProbabilisticTriageAdapter over a report while strictly keeping
 * final routing and redline dominance inside the pure-code Decision Engine.
 */
export async function runDecisionTriageOnReport(
  report: InspectionReport,
  documentsOrParsed: ReadonlyArray<ParsedDocument | InputDocument>,
  adapter: ProbabilisticTriageAdapter,
  options: {
    pdfBytesByPath?: Map<string, { bytes: Uint8Array; pageCount?: number }>;
    thresholds?: Partial<DecisionThresholds>;
    maxClaims?: number;
  } = {}
): Promise<{ report: InspectionReport; warnings: string[] }> {
  const parsedDocs: ParsedDocument[] = [];
  const pdfBytesByPath = new Map(options.pdfBytesByPath ?? []);

  for (const item of documentsOrParsed) {
    if ('sentences' in item && 'normalizedText' in item) {
      parsedDocs.push(item);
    } else {
      parsedDocs.push(parseDocument(item));
      if (item.kind === 'pdf' && item.bytes && !pdfBytesByPath.has(item.path)) {
        pdfBytesByPath.set(item.path, {
          bytes: item.bytes,
          pageCount: item.pageStarts?.length || undefined,
        });
      }
    }
  }

  const claims = extractAtomicClaimsFromReport(
    parsedDocs,
    report.annotations,
    report.scholarSummary.genre,
    options.maxClaims ?? 48
  );

  if (claims.length === 0) {
    const emptySummary = runDeterministicDecisionEngine([], [], {
      provider: adapter.provider,
      modelId: adapter.modelId,
      thresholds: options.thresholds,
      privacyNotice: adapter.privacyNotice,
    });
    return {
      report: { ...report, decisionTriage: emptySummary },
      warnings: [],
    };
  }

  const primaryDoc =
    parsedDocs.find((d) => d.path === report.primaryDocument?.path) ??
    parsedDocs.find((d) => d.kind !== 'image') ??
    parsedDocs[0];
  const pdfMeta = primaryDoc ? pdfBytesByPath.get(primaryDoc.path) : undefined;

  const adapterRes = await adapter.evaluateClaims({
    documentPath: primaryDoc?.path ?? 'document',
    documentText: primaryDoc?.normalizedText ?? '',
    documentKind: primaryDoc?.kind ?? 'text',
    pdfBytes: pdfMeta?.bytes,
    pdfPageCount: pdfMeta?.pageCount,
    claims,
    thresholds: options.thresholds,
  });

  const summary = runDeterministicDecisionEngine(claims, adapterRes.signals, {
    provider: adapter.provider,
    modelId: adapter.modelId,
    thresholds: options.thresholds,
    usage: adapterRes.usage,
    privacyNotice: adapter.privacyNotice,
  });

  return {
    report: {
      ...report,
      decisionTriage: summary,
      coverage: {
        ...report.coverage,
        checkedScopes: [
          ...report.coverage.checkedScopes,
          `概率分流决策引擎（${adapter.provider} / ${adapter.modelId}：评估 ${summary.totalClaimsEvaluated} 条断言，升级深度复核 ${summary.escalatedToL4ClaimIds.length} 条，确定性红线接管 ${summary.deterministicOverrides} 条）`,
        ],
      },
    },
    warnings: adapterRes.warnings,
  };
}
