import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildDecisionsQuestionsForBatch,
  compareModelCalibration,
  createGeminiDecisionAdapter,
  DEFAULT_DECISION_THRESHOLDS,
  enrichReportWithByok,
  evaluateCalibration,
  evaluateSingleClaimDecision,
  GeminiDecisionAdapter,
  groupClaimsIntoBatches,
  inspectDocuments,
  runDeterministicDecisionEngine,
  selectPdfProcessingStrategy,
  validateProbabilisticSignal,
  type AtomicClaimInput,
  type CalibrationSample,
  type InputDocument,
  type ProbabilisticSignal,
  type ProbabilisticTriageAdapter,
} from '../packages/core/src/index.js';

function makeClaim(overrides: Partial<AtomicClaimInput> = {}): AtomicClaimInput {
  return {
    claimId: 'c_001',
    filePath: 'report.md',
    lineStart: 10,
    text: '本季度华东区营收达到 120 万元，同比增长 15%（引自财务台账 ledger.csv）。',
    evidenceSufficiency: 'sufficient_verified',
    hasDeterministicRedline: false,
    deterministicRuleIds: [],
    registerHint: 'factual_claim',
    ...overrides,
  };
}

function makeSignal(overrides: Partial<ProbabilisticSignal> = {}): ProbabilisticSignal {
  return {
    claimId: 'c_001',
    riskClass: 'low',
    riskProbability: 0.08,
    confidence: 0.92,
    predictedRegister: 'factual_claim',
    needsDeepReviewProb: 0.1,
    probabilities: { '0': 0.9, '1': 0.08, '2': 0.02 },
    modelId: 'gemini-decision-2',
    ...overrides,
  };
}

describe('V04-C01: Pure-Code Deterministic Decision Engine Core', () => {
  it('enforces deterministic redline dominance even when model claims 0.0 risk & 1.0 confidence', () => {
    const redlineClaim = makeClaim({
      hasDeterministicRedline: true,
      deterministicRuleIds: ['rule:arithmetic-denominator-check'],
      evidenceSufficiency: 'conflicting',
    });
    const overconfidentCleanSignal = makeSignal({
      riskClass: 'low',
      riskProbability: 0.0,
      confidence: 1.0,
    });

    const decision = evaluateSingleClaimDecision(redlineClaim, overconfidentCleanSignal);
    expect(decision.action).toBe('hard_block');
    expect(decision.reasonCode).toBe('DETERMINISTIC_REDLINE');
    expect(decision.overriddenByDeterministic).toBe(true);

    const retractedClaim = makeClaim({
      claimId: 'c_002',
      hasDeterministicRedline: false,
      evidenceSufficiency: 'retracted_or_invalid',
    });
    const retractedDecision = evaluateSingleClaimDecision(
      retractedClaim,
      makeSignal({ claimId: 'c_002', riskClass: 'low', riskProbability: 0.01, confidence: 0.99 })
    );
    expect(retractedDecision.action).toBe('hard_block');
    expect(retractedDecision.reasonCode).toBe('CONFIRMED_CONFLICT');
    expect(retractedDecision.overriddenByDeterministic).toBe(true);
  });

  it('never allows auto_pass when evidence is insufficient or cited_unverified', () => {
    const insufficientClaim = makeClaim({ evidenceSufficiency: 'insufficient' });
    const citedUnverifiedClaim = makeClaim({ claimId: 'c_002', evidenceSufficiency: 'cited_unverified' });

    const ultraCleanSignal = makeSignal({ riskClass: 'low', riskProbability: 0.02, confidence: 0.99 });

    const d1 = evaluateSingleClaimDecision(insufficientClaim, ultraCleanSignal);
    expect(d1.action).toBe('needs_human');
    expect(d1.reasonCode).toBe('EVIDENCE_GAP');

    const d2 = evaluateSingleClaimDecision(
      citedUnverifiedClaim,
      makeSignal({ claimId: 'c_002', riskClass: 'low', riskProbability: 0.02, confidence: 0.99 })
    );
    expect(d2.action).toBe('spot_check');
    expect(d2.action).not.toBe('auto_pass');
    expect(d2.reasonCode).toBe('EVIDENCE_GAP');
  });

  it('routes out-of-distribution and predictedRegister=other claims strictly to needs_human', () => {
    const claim = makeClaim({ evidenceSufficiency: 'sufficient_verified' });

    const oodClassDecision = evaluateSingleClaimDecision(
      claim,
      makeSignal({ riskClass: 'out_of_distribution', riskProbability: 0.05, confidence: 0.95 })
    );
    expect(oodClassDecision.action).toBe('needs_human');
    expect(oodClassDecision.reasonCode).toBe('OUT_OF_DISTRIBUTION');

    const oodRegDecision = evaluateSingleClaimDecision(
      claim,
      makeSignal({ riskClass: 'low', predictedRegister: 'other', confidence: 0.99 })
    );
    expect(oodRegDecision.action).toBe('needs_human');
    expect(oodRegDecision.reasonCode).toBe('OUT_OF_DISTRIBUTION');
  });

  it('accepts full closed [0, 1] probability bounds (Decision 2 compatible) and rejects malformed signals', () => {
    const expectedIds = new Set(['c_001', 'c_002']);

    // Boundary values 0.0 and 1.0 MUST be valid (Gemini Decision 2 spans full [0, 1])
    const zeroBoundary = validateProbabilisticSignal(
      makeSignal({
        claimId: 'c_001',
        riskProbability: 0.0,
        confidence: 1.0,
        needsDeepReviewProb: 0.0,
        probabilities: { '0': 1.0, '1': 0.0, '2': 0.0 },
      }),
      expectedIds
    );
    expect(zeroBoundary.valid).toBe(true);

    const oneBoundary = validateProbabilisticSignal(
      makeSignal({
        claimId: 'c_002',
        riskClass: 'high',
        riskProbability: 1.0,
        confidence: 0.0,
        needsDeepReviewProb: 1.0,
        probabilities: { '0': 0.0, '1': 0.0, '2': 1.0 },
      }),
      expectedIds
    );
    expect(oneBoundary.valid).toBe(true);

    // Adversarial invalid signals must be rejected
    expect(validateProbabilisticSignal(makeSignal({ riskProbability: Number.NaN }), expectedIds).valid).toBe(false);
    expect(validateProbabilisticSignal(makeSignal({ riskProbability: -0.01 }), expectedIds).valid).toBe(false);
    expect(validateProbabilisticSignal(makeSignal({ confidence: 1.05 }), expectedIds).valid).toBe(false);
    expect(
      validateProbabilisticSignal(makeSignal({ claimId: 'c_unknown' }), expectedIds).valid
    ).toBe(false);
    expect(
      validateProbabilisticSignal(
        makeSignal({ probabilities: { '0': 0.2, '1': 0.2, '2': 0.1 } }),
        expectedIds
      ).valid
    ).toBe(false);
    expect(
      validateProbabilisticSignal(
        { ...makeSignal(), riskClass: 'super_safe' },
        expectedIds
      ).valid
    ).toBe(false);

    // Batch execution counts rejected signals and degrades safely
    const claims = [makeClaim({ claimId: 'c_001' }), makeClaim({ claimId: 'c_002', evidenceSufficiency: 'insufficient' })];
    const summary = runDeterministicDecisionEngine(claims, [
      makeSignal({ claimId: 'c_001', riskProbability: 0.05, confidence: 0.95 }),
      { claimId: 'c_002', riskClass: 'low', riskProbability: 1.5, confidence: 0.9 }, // invalid
    ]);
    expect(summary.invalidSignalsRejected).toBe(1);
    expect(summary.counts.auto_pass).toBe(1);
    expect(summary.counts.needs_human).toBe(1);
    expect(summary.records[1].reasonCode).toBe('INVALID_MODEL_SIGNAL');
  });

  it('integrates cleanly with inspectDocuments Stage 5 and preserves redline dominance on real tables', async () => {
    const doc: InputDocument = {
      path: 'q4.md',
      kind: 'markdown',
      tier: 'tier2_deliverable',
      content: `# 季度经营汇报

| 区域 | 收入 |
|---|---|
| 华东 | 100 |
| 华南 | 120 |
| 合计 | 300 |

根据内部台账（[ledger.csv](./ledger.csv)），华东区核心团队保持稳定运营。
`,
    };

    const alwaysCleanMockAdapter: ProbabilisticTriageAdapter = {
      provider: 'mock-prob',
      modelId: 'mock-clean-v1',
      privacyNotice: 'Mock local adapter',
      async evaluateClaims({ claims }) {
        return {
          signals: claims.map((c) => ({
            claimId: c.claimId,
            riskClass: 'low',
            riskProbability: 0.01,
            confidence: 0.99,
            predictedRegister: 'factual_claim',
            needsDeepReviewProb: 0.02,
            modelId: 'mock-clean-v1',
          })),
          usage: {
            requestsSent: 1,
            batchesFailed: 0,
            totalInputTokens: 120,
            totalOutputTokens: 0,
            estimatedCostUsd: 0.000012,
            latencyMs: 5,
          },
          warnings: [],
        };
      },
    };

    const report = await inspectDocuments([doc], {
      mode: 'lite',
      profileId: 'executive-report',
      decisionAdapter: alwaysCleanMockAdapter,
    });

    expect(report.decisionTriage).toBeDefined();
    expect(report.decisionTriage!.provider).toBe('mock-prob');
    expect(report.decisionTriage!.totalClaimsEvaluated).toBeGreaterThan(0);
    // The arithmetic sum error (100+120=220 != 300) MUST still be caught as a conflict in report!
    expect(report.annotations.some((a) => a.ruleId === 'rule:arithmetic-denominator-check')).toBe(true);
    expect(report.verdict).toBe('FAIL');
  });
});

describe('V04-C02: Pluggable Gemini Decision 2 Adapter & PDF Token Economics', () => {
  it('calls official /v1beta/decisions endpoint with x-goog-api-key header, typed questions, and 0 output tokens', async () => {
    const secretKey = 'AIzaSyTEST_SECRET_KEY_DO_NOT_LEAK_999';
    const capturedCalls: Array<{ url: string; headers: Record<string, string>; body: Record<string, unknown> }> = [];

    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const headers = (init?.headers ?? {}) as Record<string, string>;
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      capturedCalls.push({ url, headers, body });

      return new Response(
        JSON.stringify({
          answers: {
            c_001__risk: { type: 'score', score: 0.2, confidence: 0.94, probabilities: { '0': 0.85, '1': 0.1, '2': 0.05 } },
            c_001__reg: { type: 'choice', choice: 'factual_claim', confidence: 0.96 },
            c_001__deep: { type: 'noul', noul: 0.12, confidence: 0.91 },
            c_002__risk: { type: 'score', score: 1.8, confidence: 0.89, probabilities: { '0': 0.02, '1': 0.16, '2': 0.82 } },
            c_002__reg: { type: 'choice', choice: 'other', confidence: 0.88 },
            c_002__deep: { type: 'noul', noul: 0.95, confidence: 0.93 },
          },
          usage: { total_input_tokens: 1000, total_output_tokens: 0, total_tokens: 1000 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as unknown as typeof fetch;

    const adapter = createGeminiDecisionAdapter(
      { apiKey: secretKey, model: 'gemini-decision-2', isPaidTier: true },
      mockFetch
    );
    const claims = [makeClaim({ claimId: 'c_001' }), makeClaim({ claimId: 'c_002', text: '@@garbled_ocr_noise##' })];

    const res = await adapter.evaluateClaims({
      documentPath: 'demo.md',
      documentText: 'Sample content for decision triage.',
      documentKind: 'markdown',
      claims,
    });

    expect(capturedCalls).toHaveLength(1);
    expect(capturedCalls[0].url).toBe('https://generativelanguage.googleapis.com/v1beta/decisions');
    expect(capturedCalls[0].url).not.toContain(secretKey);
    expect(capturedCalls[0].headers['x-goog-api-key']).toBe(secretKey);
    expect(capturedCalls[0].body.model).toBe('gemini-decision-2');

    // Verify typed question keys and explicit OOD 'other' option
    const questions = capturedCalls[0].body.questions as Record<string, { type: string; criteria?: Record<string, string> | string[] }>;
    for (const key of Object.keys(questions)) {
      expect(/^[A-Za-z0-9_-]{1,64}$/.test(key)).toBe(true);
    }
    expect(questions['c_001__risk'].type).toBe('score');
    expect(questions['c_001__reg'].type).toBe('choice');
    expect((questions['c_001__reg'].criteria as Record<string, string>).other).toBeTruthy();
    expect(questions['c_001__deep'].type).toBe('noul');

    // Verify parsed signals & zero output token accounting ($0.10 / 1M input tokens)
    expect(res.signals).toHaveLength(2);
    expect(res.signals[0].riskClass).toBe('low');
    expect(res.signals[1].riskClass).toBe('out_of_distribution');
    expect(res.usage.totalInputTokens).toBe(1000);
    expect(res.usage.totalOutputTokens).toBe(0);
    expect(res.usage.estimatedCostUsd).toBeCloseTo(0.0001, 6);
    expect(res.warnings).toHaveLength(0);
  });

  it('retries HTTP 429 with backoff, degrades cleanly on HTTP 400 without leaking API key, and blocks SSRF baseUrl', async () => {
    const secretKey = 'AIzaSyLEAK_GUARD_TOKEN_777';

    // SSRF guard: localhost / private baseUrl must be rejected for gemini
    expect(() =>
      new GeminiDecisionAdapter({ apiKey: secretKey, baseUrl: 'http://127.0.0.1:9999' })
    ).toThrow();
    expect(() =>
      new GeminiDecisionAdapter({ apiKey: secretKey, baseUrl: 'http://169.254.169.254/latest' })
    ).toThrow();

    let callCount = 0;
    const retryThenFailFetch = vi.fn(async () => {
      callCount++;
      if (callCount === 1) {
        return new Response('Rate limited', { status: 429, headers: { 'retry-after': '0' } });
      }
      if (callCount === 2) {
        return new Response(
          JSON.stringify({
            answers: {
              c_001__risk: { type: 'score', score: 0.1, confidence: 0.9, probabilities: { '0': 0.9, '1': 0.1, '2': 0 } },
              c_001__reg: { type: 'choice', choice: 'factual_claim', confidence: 0.9 },
              c_001__deep: { type: 'noul', noul: 0.1, confidence: 0.9 },
            },
            usage: { total_input_tokens: 200, total_output_tokens: 0 },
          }),
          { status: 200 }
        );
      }
      // Batch 2 triggers HTTP 400 echoing the secret key — must be redacted!
      return new Response(`Safety block echoing ${secretKey}`, { status: 400 });
    }) as unknown as typeof fetch;

    const adapter = new GeminiDecisionAdapter(
      { apiKey: secretKey, claimsPerBatch: 1, maxRetries: 1 },
      retryThenFailFetch
    );

    const claims = [makeClaim({ claimId: 'c_001' }), makeClaim({ claimId: 'c_002' })];
    const res = await adapter.evaluateClaims({
      documentPath: 'doc.md',
      documentText: 'Body text',
      documentKind: 'markdown',
      claims,
    });

    expect(res.signals).toHaveLength(1);
    expect(res.usage.batchesFailed).toBe(1);
    expect(res.warnings.length).toBe(1);
    expect(res.warnings[0]).not.toContain(secretKey);
    expect(res.warnings[0]).toContain('[REDACTED_KEY]');
  });

  it('selects economical PAGE_TEXT for clean prose PDFs and upgrades to PAGE_IMAGE + PAGE_TEXT for scanned/table/chart PDFs', async () => {
    const cleanText = '这是一份完整的纯文本学术论文段落，包含清晰连贯的句子与引文背景说明。'.repeat(20);
    const proseStrategy = selectPdfProcessingStrategy({ extractedText: cleanText, pageCount: 2 });
    expect(proseStrategy.mode).toBe('page_text_only');
    expect(proseStrategy.contentLayers).toEqual(['PAGE_TEXT']);

    const scannedStrategy = selectPdfProcessingStrategy({ extractedText: '第1页', pageCount: 5 });
    expect(scannedStrategy.mode).toBe('page_image_and_text');
    expect(scannedStrategy.contentLayers).toEqual(['PAGE_IMAGE', 'PAGE_TEXT']);

    const tableText = `${cleanText}\n\n| 指标 | Q3 | Q4 |\n|---|---|---|\n| 收入 | 100 | 150 |\n如图 1 所示。`;
    const tableStrategy = selectPdfProcessingStrategy({ extractedText: tableText, pageCount: 2 });
    expect(tableStrategy.mode).toBe('page_image_and_text');
    expect(tableStrategy.resolution).toBe('medium');

    // Verify adapter transmits document block with processing.page_options.content_layers for upgraded PDF
    let sentBody: Record<string, unknown> = {};
    const pdfFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      sentBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          answers: {
            c_001__risk: { type: 'score', score: 0.4, confidence: 0.85, probabilities: { '0': 0.6, '1': 0.4, '2': 0 } },
            c_001__reg: { type: 'choice', choice: 'factual_claim', confidence: 0.9 },
            c_001__deep: { type: 'noul', noul: 0.2, confidence: 0.85 },
          },
          usage: { total_input_tokens: 800, total_output_tokens: 0 },
        }),
        { status: 200 }
      );
    }) as unknown as typeof fetch;

    const adapter = createGeminiDecisionAdapter({ apiKey: 'AIzaSyPDF_TEST' }, pdfFetch);
    const pdfRes = await adapter.evaluateClaims({
      documentPath: 'scanned.pdf',
      documentText: '第1页',
      documentKind: 'pdf',
      pdfBytes: new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]),
      pdfPageCount: 2,
      claims: [makeClaim({ claimId: 'c_001' })],
    });

    expect(pdfRes.usage.pdfStrategy?.mode).toBe('page_image_and_text');
    const inputArr = sentBody.input as Array<Record<string, unknown>>;
    const docBlock = inputArr.find((b) => b.type === 'document') as Record<string, unknown> | undefined;
    expect(docBlock).toBeDefined();
    expect(docBlock?.mime_type).toBe('application/pdf');
    expect(
      ((docBlock?.processing as Record<string, unknown>)?.page_options as Record<string, unknown>)?.content_layers
    ).toEqual(['PAGE_IMAGE', 'PAGE_TEXT']);

    // Sanity check batching helper
    const batches = groupClaimsIntoBatches(
      Array.from({ length: 10 }, (_, i) => makeClaim({ claimId: `c_${String(i + 1).padStart(3, '0')}` })),
      4
    );
    expect(batches.map((b) => b.length)).toEqual([4, 4, 2]);
    expect(Object.keys(buildDecisionsQuestionsForBatch(batches[0]))).toHaveLength(12);
  });
});

describe('V04-C03: Probability Calibration & Selective-Risk Evaluation Toolkit', () => {
  it('computes exact zero Brier/ECE on perfectly calibrated samples and flags overconfident models', () => {
    const perfectSamples: CalibrationSample[] = Array.from({ length: 40 }, (_, i) => ({
      id: `p_${i}`,
      predictedProb: i % 2 === 0 ? 1.0 : 0.0,
      confidence: 0.95,
      actualLabel: i % 2 === 0 ? 1 : 0,
    }));

    const perfectReport = evaluateCalibration('gemini-decision-2', perfectSamples);
    expect(perfectReport.brierScore).toBe(0);
    expect(perfectReport.ece).toBe(0);
    expect(perfectReport.selectiveRiskCurve.every((p) => p.selectiveErrorRate === 0)).toBe(true);
    expect(perfectReport.recommendedConfidenceThreshold).toBe(0.5);

    // Overconfident wrong predictions
    const badSamples: CalibrationSample[] = Array.from({ length: 40 }, (_, i) => ({
      id: `b_${i}`,
      predictedProb: i % 2 === 0 ? 0.95 : 0.05,
      confidence: 0.95,
      actualLabel: i % 2 === 0 ? 0 : 1, // consistently inverted!
    }));

    const badReport = evaluateCalibration('uncalibrated-v1', badSamples);
    expect(badReport.brierScore).toBeGreaterThan(0.8);
    expect(badReport.logLoss).toBeGreaterThan(2.0);
    expect(badReport.ece).toBeGreaterThan(0.8);
    expect(badReport.recommendedConfidenceThreshold).toBeUndefined();
    expect(badReport.notes.some((n) => n.includes('ECE'))).toBe(true);

    // Migration comparison reports improvement
    const cmp = compareModelCalibration(badReport, perfectReport);
    expect(cmp.brierDelta).toBeLessThan(0);
    expect(cmp.logLossDelta).toBeLessThan(0);
    expect(cmp.eceDelta).toBeLessThan(0);
    expect(cmp.summary).toContain('整体校准改善');
  });

  it('accurately computes Selective Risk vs Coverage tradeoff and picks minimal safe threshold', () => {
    const mixedSamples: CalibrationSample[] = [
      // Low confidence region (0.55): 10 samples, 5 wrong (50% error)
      ...Array.from({ length: 10 }, (_, i) => ({
        id: `lo_${i}`,
        predictedProb: 0.6,
        confidence: 0.55,
        actualLabel: (i < 5 ? 1 : 0) as 0 | 1,
      })),
      // High confidence region (0.90): 20 samples, all right (0% error)
      ...Array.from({ length: 20 }, (_, i) => ({
        id: `hi_${i}`,
        predictedProb: 0.92,
        confidence: 0.9,
        actualLabel: 1 as const,
      })),
    ];

    const report = evaluateCalibration('gemini-decision-2', mixedSamples, {
      maxAllowedErrorRate: 0.05,
      minCoverage: 0.5,
    });

    const at50 = report.selectiveRiskCurve.find((p) => p.confidenceThreshold === 0.5)!;
    const at85 = report.selectiveRiskCurve.find((p) => p.confidenceThreshold === 0.85)!;
    expect(at50.coverage).toBe(1);
    expect(at50.selectiveErrorRate).toBeCloseTo(5 / 30, 4);
    expect(at85.coverage).toBeCloseTo(20 / 30, 4);
    expect(at85.selectiveErrorRate).toBe(0);
    expect(report.recommendedConfidenceThreshold).toBe(0.6);
  });
});

describe('V04-C04: Smart On-Demand L4 Routing in BYOK Client', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('skips expensive generative L4 API call completely when Decision Engine escalates 0 claims', async () => {
    const doc: InputDocument = {
      path: 'clean.md',
      kind: 'markdown',
      tier: 'tier2_deliverable',
      content: '根据归档台账（[ledger.csv](./ledger.csv)），系统已按计划部署并完成常规回归。',
    };
    const baseReport = await inspectDocuments([doc], { mode: 'lite' });
    baseReport.decisionTriage = runDeterministicDecisionEngine(
      [makeClaim({ claimId: 'c_001', filePath: 'clean.md', lineStart: 1, evidenceSufficiency: 'sufficient_verified' })],
      [makeSignal({ claimId: 'c_001', riskClass: 'low', riskProbability: 0.04, confidence: 0.96 })]
    );

    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const enriched = await enrichReportWithByok(baseReport, [doc], {
      provider: 'gemini',
      apiKey: 'AIzaSySHOULD_NOT_BE_CALLED',
      model: 'gemini-2.5-flash',
    });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(enriched.coverage.checkedScopes.some((s) => s.includes('已跳过高成本生成调用'))).toBe(true);
    expect(enriched.coverage.uncheckedBlindSpots.some((b) => b.startsWith('未连接可选 AI 辅助模型'))).toBe(false);
  });

  it('focuses L4 prompt specifically on escalated claims and enforces exact-substring anti-hallucination anchoring', async () => {
    const doc: InputDocument = {
      path: 'brief.md',
      kind: 'markdown',
      tier: 'tier2_deliverable',
      content: [
        '背景介绍：本团队于去年完成了第一阶段基础架构建设。',
        '关键宣称：新方案上线后客户转化率直接翻倍并彻底消除人工误差。',
      ].join('\n'),
    };
    const baseReport = await inspectDocuments([doc], { mode: 'lite' });
    baseReport.decisionTriage = runDeterministicDecisionEngine(
      [
        makeClaim({
          claimId: 'c_001',
          filePath: 'brief.md',
          lineStart: 1,
          text: '背景介绍：本团队于去年完成了第一阶段基础架构建设。',
          evidenceSufficiency: 'sufficient_verified',
        }),
        makeClaim({
          claimId: 'c_002',
          filePath: 'brief.md',
          lineStart: 2,
          text: '关键宣称：新方案上线后客户转化率直接翻倍并彻底消除人工误差。',
          evidenceSufficiency: 'insufficient',
        }),
      ],
      [
        makeSignal({ claimId: 'c_001', riskClass: 'low', riskProbability: 0.03, confidence: 0.97 }),
        makeSignal({ claimId: 'c_002', riskClass: 'high', riskProbability: 0.92, confidence: 0.91 }),
      ],
      { thresholds: DEFAULT_DECISION_THRESHOLDS }
    );

    let capturedPrompt = '';
    globalThis.fetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const payload = JSON.parse(String(init?.body ?? '{}')) as {
        contents?: Array<{ parts?: Array<{ text?: string }> }>;
      };
      capturedPrompt = payload.contents?.[0]?.parts?.[0]?.text ?? '';
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      findings: [
                        {
                          exactQuote: '新方案上线后客户转化率直接翻倍并彻底消除人工误差',
                          title: '缺少基数与对照验证的翻倍宣称',
                          status: 'unverified',
                          severity: 'high',
                          explanation: '未提供转化率原基数及样本量。',
                        },
                        {
                          exactQuote: '模型编造的不存在的原文句子',
                          title: '幻觉测试',
                          status: 'conflict',
                          severity: 'high',
                          explanation: '应当被防幻觉锚点校验器丢弃。',
                        },
                      ],
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as unknown as typeof fetch;

    const enriched = await enrichReportWithByok(baseReport, [doc], {
      provider: 'gemini',
      apiKey: 'AIzaSyMOCK_FOCUSED_L4',
      model: 'gemini-2.5-flash',
    });

    expect(capturedPrompt).toContain('智能分流聚焦清单');
    expect(capturedPrompt).toContain('c_002');
    expect(capturedPrompt).not.toContain('[c_001');
    expect(enriched.coverage.apiUsed).toBe(true);
    expect(enriched.coverage.rejectedUnanchoredLlmFindings).toBe(1);
    expect(enriched.annotations.some((a) => a.origin === 'byok_llm' && a.title === '缺少基数与对照验证的翻倍宣称')).toBe(
      true
    );
    expect(enriched.coverage.checkedScopes.some((s) => s.includes('按智能分流聚焦 1/2 条升级断言'))).toBe(true);
  });
});
