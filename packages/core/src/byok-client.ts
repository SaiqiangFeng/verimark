import { buildResearchQueries } from './actions.js';
import { buildTextAnchor, parseDocument, stableHash } from './parser.js';
import { redactSecrets, validateByokBaseUrl } from './security.js';
import { computeCountsAndVerdict } from './verdict.js';
import type {
  AnnotationItem,
  ByokConfig,
  ClaimStatus,
  InputDocument,
  InspectionReport,
  RewriteOption,
  Severity,
} from './types.js';

/**
 * Model-agnostic BYOK (Bring Your Own Key) semantic audit, deep-verification,
 * and safe-rewrite adapter.
 *
 * Security & Honesty invariants:
 * 1. API keys are passed in memory per request via HTTP headers and NEVER persisted into reports, URLs, or Git.
 * 2. Custom base URLs are validated against SSRF private/reserved ranges (localhost permitted for Ollama only).
 * 3. Every semantic finding MUST match an exact substring in the target document;
 *    unanchored / hallucinated LLM quotes are strictly rejected and counted.
 * 4. All LLM outputs are tagged `origin: 'byok_llm'` (AI推断·待人确认).
 */

interface RawLlmFinding {
  exactQuote: string;
  title: string;
  status: ClaimStatus;
  severity: Severity;
  explanation: string;
  baselineExcerpt?: string;
  suggestedRewrite?: string;
}

export interface DeepVerifyResult {
  annotationId: string;
  verdict: 'supported' | 'contradicted' | 'inconclusive';
  summary: string;
  evidenceNotes: string[];
  sources: Array<{ title: string; url?: string }>;
  origin: 'byok_llm';
  providerModel: string;
}

async function callProviderJson(
  config: ByokConfig,
  systemPrompt: string,
  userPrompt: string
): Promise<string> {
  const urlCheck = validateByokBaseUrl(config.provider, config.baseUrl);
  if (!urlCheck.ok) {
    throw new Error(urlCheck.error ?? '自定义模型接口地址未通过安全校验。');
  }

  const temperature = config.temperature ?? 0.1;

  if (config.provider === 'gemini') {
    const base = (config.baseUrl ?? 'https://generativelanguage.googleapis.com/v1beta').replace(/\/$/, '');
    const url = `${base}/models/${encodeURIComponent(config.model)}:generateContent`;
    const body: Record<string, unknown> = {
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
      generationConfig: {
        temperature,
        responseMimeType: 'application/json',
      },
    };
    if (config.enableWebGrounding) {
      body.tools = [{ google_search: {} }];
      delete (body.generationConfig as Record<string, unknown>).responseMimeType;
    }
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': config.apiKey,
      },
      redirect: 'manual',
      signal: AbortSignal.timeout(30_000),
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const errText = redactSecrets((await res.text()).slice(0, 260), [config.apiKey]);
      throw new Error(`Gemini API HTTP ${res.status}: ${errText}`);
    }
    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    return json.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('\n') ?? '';
  }

  if (config.provider === 'anthropic') {
    const base = (config.baseUrl ?? 'https://api.anthropic.com/v1').replace(/\/$/, '');
    const res = await fetch(`${base}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': config.apiKey,
        'anthropic-version': '2023-06-01',
      },
      redirect: 'manual',
      signal: AbortSignal.timeout(30_000),
      body: JSON.stringify({
        model: config.model,
        max_tokens: 2048,
        temperature,
        system: systemPrompt,
        messages: [{ role: 'user', content: userPrompt }],
      }),
    });
    if (!res.ok) {
      const errText = redactSecrets((await res.text()).slice(0, 260), [config.apiKey]);
      throw new Error(`Anthropic API HTTP ${res.status}: ${errText}`);
    }
    const json = (await res.json()) as { content?: Array<{ text?: string }> };
    return json.content?.map((c) => c.text ?? '').join('\n') ?? '';
  }

  if (config.provider === 'ollama') {
    const base = (config.baseUrl ?? 'http://localhost:11434').replace(/\/$/, '');
    const res = await fetch(`${base}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      redirect: 'manual',
      signal: AbortSignal.timeout(45_000),
      body: JSON.stringify({
        model: config.model,
        stream: false,
        format: 'json',
        options: { temperature },
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
    });
    if (!res.ok) {
      const errText = redactSecrets((await res.text()).slice(0, 260), [config.apiKey]);
      throw new Error(`Ollama API HTTP ${res.status}: ${errText}`);
    }
    const json = (await res.json()) as { message?: { content?: string } };
    return json.message?.content ?? '';
  }

  // Default: OpenAI-compatible (/v1/chat/completions)
  const base = (config.baseUrl ?? 'https://api.openai.com/v1').replace(/\/$/, '');
  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey}`,
    },
    redirect: 'manual',
    signal: AbortSignal.timeout(30_000),
    body: JSON.stringify({
      model: config.model,
      temperature,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    }),
  });
  if (!res.ok) {
    const errText = redactSecrets((await res.text()).slice(0, 260), [config.apiKey]);
    throw new Error(`OpenAI-compatible API HTTP ${res.status}: ${errText}`);
  }
  const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
  return json.choices?.[0]?.message?.content ?? '';
}

function extractJsonObject(raw: string): unknown {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
  }
  return JSON.parse(candidate);
}

/**
 * Enriches a deterministic InspectionReport with BYOK semantic audit findings.
 * Enforces strict exact-substring anchoring so ungrounded LLM hallucinations are discarded.
 */
export async function enrichReportWithByok(
  report: InspectionReport,
  documents: InputDocument[],
  config: ByokConfig,
  customInstruction?: string
): Promise<InspectionReport> {
  const targetInput =
    documents.find((d) => d.path === report.primaryDocument?.path) ??
    documents.find((d) => d.kind !== 'image');
  if (!targetInput) return report;

  const parsedTarget = parseDocument(targetInput);
  const baselineInputs = documents.filter(
    (d) => d.path !== targetInput.path && d.kind !== 'image'
  );

  const triage = report.decisionTriage;
  const hasTriage = Boolean(triage && triage.totalClaimsEvaluated > 0);
  const l4Targets = hasTriage
    ? triage!.records.filter(
        (r) => r.action === 'escalate_l4' || (r.action === 'needs_human' && r.riskClass !== 'low')
      )
    : [];

  // Smart On-Demand L4 Routing: when Decision Engine evaluated claims and escalated 0 items,
  // skip the expensive generative L4 call completely!
  if (hasTriage && l4Targets.length === 0) {
    const updatedBlindSpots = report.coverage.uncheckedBlindSpots.filter(
      (b) => !b.startsWith('未配置 BYOK 大模型 API') && !b.startsWith('未连接可选 AI 辅助模型')
    );
    return {
      ...report,
      coverage: {
        ...report.coverage,
        checkedScopes: [
          ...report.coverage.checkedScopes,
          `智能分流按需路由：已评估 ${triage!.totalClaimsEvaluated} 条断言，无须升级 L4 深度生成审查（已跳过高成本生成调用）`,
        ],
        uncheckedBlindSpots: updatedBlindSpots,
      },
    };
  }

  const systemPrompt = [
    '你是 VeriMark 严谨的真实性与一致性审查裁判。',
    '核心铁律：',
    '1. 严禁编造原文中不存在的句子！每一条 findings[].exactQuote 必须是从待检文档中逐字复制的连续子串。',
    '2. 严禁输出百分制总分；只区分五类 status: verified | unverified | conflict | inference | unknown。',
    '3. 若无法确认外部事实，请诚实标为 unverified 或 unknown，绝不把推测冒充事实。',
    '4. 仅返回严格 JSON：{"findings":[{"exactQuote":"...","title":"...","status":"conflict|unverified|inference|unknown|verified","severity":"blocker|high|medium|info","explanation":"...","baselineExcerpt":"可选","suggestedRewrite":"可选"}]}',
  ].join('\n');

  const baselineContext = baselineInputs
    .slice(0, 4)
    .map((b) => `--- 基准参考：${b.path} ---\n${b.content.slice(0, 3500)}`)
    .join('\n\n');

  const focusedTriageBlock =
    hasTriage && l4Targets.length > 0 && l4Targets.length < triage!.totalClaimsEvaluated
      ? [
          `【智能分流聚焦清单（共 ${l4Targets.length}/${triage!.totalClaimsEvaluated} 条升级断言，请优先围绕以下片段深度核查，避免重复扫描已放行低风险段落）】`,
          ...l4Targets
            .slice(0, 15)
            .map(
              (r, idx) =>
                `${idx + 1}. [${r.claimId} · ${r.filePath}#L${r.lineStart} · ${r.action}/${r.reasonCode}] 「${r.quoteExcerpt}」`
            ),
        ].join('\n')
      : '';

  const userPrompt = [
    `当前审查模式：${report.mode}｜项目类型：${report.profile.name}`,
    customInstruction ? `用户自定义审查要求：${customInstruction}` : '',
    focusedTriageBlock,
    baselineContext ? `【对照基准文档】\n${baselineContext}` : '【对照基准文档】无（仅单文档深度语义审查）',
    `【待检主文档：${parsedTarget.path}】\n${parsedTarget.normalizedText.slice(0, 12000)}`,
    focusedTriageBlock
      ? '请重点针对上述智能分流升级的高风险/低置信度片段，结合基准文档排查隐性语义冲突、逻辑跳跃、未验证硬事实或夸大表述（最多返回 10 条最高价值发现，exactQuote 必须逐字取自待检主文档）。'
      : '请找出确定性规则容易漏掉的隐性语义冲突、汇报夸大、逻辑跳跃、未验证硬事实或违背基准的细节（最多返回 10 条最高价值发现）。',
  ]
    .filter(Boolean)
    .join('\n\n');

  const rawText = await callProviderJson(config, systemPrompt, userPrompt);
  const parsedJson = extractJsonObject(rawText) as { findings?: RawLlmFinding[] };
  const rawFindings = Array.isArray(parsedJson?.findings) ? parsedJson.findings : [];

  const now = new Date().toISOString();
  let rejectedCount = 0;
  const accepted: AnnotationItem[] = [];

  const validStatuses = new Set<ClaimStatus>(['verified', 'unverified', 'conflict', 'inference', 'unknown']);
  const validSeverities = new Set<Severity>(['blocker', 'high', 'medium', 'info']);

  for (const item of rawFindings) {
    const quote = typeof item.exactQuote === 'string' ? item.exactQuote.trim() : '';
    if (quote.length < 4) {
      rejectedCount++;
      continue;
    }
    const charStart = parsedTarget.normalizedText.indexOf(quote);
    if (charStart < 0) {
      // Anti-hallucination guard: discard findings whose exactQuote doesn't exist verbatim!
      rejectedCount++;
      continue;
    }
    const status: ClaimStatus = validStatuses.has(item.status) ? item.status : 'unverified';
    const severity: Severity = validSeverities.has(item.severity) ? item.severity : 'medium';
    const anchor = buildTextAnchor(
      parsedTarget.path,
      parsedTarget.normalizedText,
      parsedTarget.lines,
      0,
      charStart,
      charStart + quote.length,
      quote
    );

    accepted.push({
      id: `ann_llm_${stableHash(`${parsedTarget.path}:${charStart}:${quote.slice(0, 32)}`)}`,
      ruleId: 'rule:byok-semantic-audit',
      title: item.title || 'AI 语义审查发现（待人工确认）',
      status,
      severity,
      category: 'epistemic',
      origin: 'byok_llm',
      verificationLayer: 'L4_byok_llm',
      anchor,
      explanation: `${item.explanation}（注：本条由 ${config.provider}/${config.model} 语义推断生成，需人工复核确认。）`,
      evidenceRefs: item.baselineExcerpt
        ? [
            {
              label: 'AI 定位的基准参照片段',
              kind: 'baseline_doc',
              target: baselineInputs[0]?.path ?? 'baseline',
              excerpt: item.baselineExcerpt,
            },
          ]
        : [],
      suggestedQueries: status === 'unverified' ? buildResearchQueries(quote, 'citation') : [],
      rewriteOptions: item.suggestedRewrite
        ? [
            {
              strategy: 'downgrade_tone',
              label: 'AI 建议安全改写（需人工确认）',
              original: quote,
              suggested: item.suggestedRewrite,
              rationale: item.explanation,
              origin: 'byok_llm',
            },
          ]
        : [],
      createdAt: now,
    });
  }

  const mergedAnnotations = [...report.annotations, ...accepted];
  const { counts, verdict, verdictSummary } = computeCountsAndVerdict(mergedAnnotations);

  const updatedBlindSpots = report.coverage.uncheckedBlindSpots.filter(
    (b) => !b.startsWith('未配置 BYOK 大模型 API') && !b.startsWith('未连接可选 AI 辅助模型')
  );
  if (rejectedCount > 0) {
    updatedBlindSpots.push(
      `防幻觉锚点校验器拦截并丢弃了 ${rejectedCount} 条无法在原文中精确定位的模型输出。`
    );
  }

  const scopeNote = focusedTriageBlock
    ? `BYOK 语义交叉审查（${config.provider} / ${config.model}，按智能分流聚焦 ${l4Targets.length}/${triage!.totalClaimsEvaluated} 条升级断言，经原文精确子串校验）`
    : `BYOK 语义交叉审查（${config.provider} / ${config.model}，经原文精确子串校验）`;

  return {
    ...report,
    verdict,
    verdictSummary,
    counts,
    annotations: mergedAnnotations,
    coverage: {
      ...report.coverage,
      checkedScopes: [...report.coverage.checkedScopes, scopeNote],
      uncheckedBlindSpots: updatedBlindSpots,
      apiUsed: true,
      providerModel: `${config.provider}/${config.model}`,
      rejectedUnanchoredLlmFindings: report.coverage.rejectedUnanchoredLlmFindings + rejectedCount,
    },
  };
}

/**
 * On-demand next-step deep verification for a single expanded annotation card.
 */
export async function runDeepVerifyWithByok(
  annotation: AnnotationItem,
  surroundingContext: string,
  config: ByokConfig
): Promise<DeepVerifyResult> {
  const systemPrompt = [
    '你是严谨的考据核验助手。针对单条待核断言，请基于可验证知识或已提供的联网结果进行核查。',
    '如果无法确凿核实，必须诚实返回 verdict: "inconclusive"，严禁编造不存在的论文、卷页或 URL。',
    '仅返回严格 JSON：{"verdict":"supported|contradicted|inconclusive","summary":"...","evidenceNotes":["..."],"sources":[{"title":"...","url":"可选"}]}',
  ].join('\n');

  const userPrompt = [
    `待核原文：「${annotation.anchor.exactQuote}」`,
    `初筛问题：${annotation.title} — ${annotation.explanation}`,
    `上下文片段：\n${surroundingContext.slice(0, 2000)}`,
    '请给出专项考据结论、核查要点，以及应查证的一手文献/权威出处线索。',
  ].join('\n\n');

  const rawText = await callProviderJson(config, systemPrompt, userPrompt);
  const parsed = extractJsonObject(rawText) as Partial<DeepVerifyResult>;
  return {
    annotationId: annotation.id,
    verdict:
      parsed.verdict === 'supported' || parsed.verdict === 'contradicted'
        ? parsed.verdict
        : 'inconclusive',
    summary: parsed.summary ?? '模型未返回明确考据结论，请人工进一步查证一手来源。',
    evidenceNotes: Array.isArray(parsed.evidenceNotes) ? parsed.evidenceNotes : [],
    sources: Array.isArray(parsed.sources) ? parsed.sources : [],
    origin: 'byok_llm',
    providerModel: `${config.provider}/${config.model}`,
  };
}

/**
 * On-demand safe rewrite generator returning a non-destructive Diff option.
 */
export async function runSafeRewriteWithByok(
  annotation: AnnotationItem,
  strategy: RewriteOption['strategy'],
  surroundingContext: string,
  config: ByokConfig
): Promise<RewriteOption> {
  const strategyLabelMap: Record<RewriteOption['strategy'], string> = {
    downgrade_tone: '降级语态（去绝对化 / 去读心 / 转审慎表述）',
    add_caveat: '保留原意并补充适用边界或待核说明',
    align_baseline: '对齐权威基准与事实口径',
  };

  const systemPrompt = [
    '你是克制的中文/英文编辑审校助手。只改写指定的单句，绝不添加未经证实的新事实细节。',
    '仅返回严格 JSON：{"suggested":"改写后的完整单句","rationale":"一句话说明改写理由"}',
  ].join('\n');

  const userPrompt = [
    `原句：「${annotation.anchor.exactQuote}」`,
    `问题描述：${annotation.title} — ${annotation.explanation}`,
    `改写策略：${strategyLabelMap[strategy]}`,
    `上下文：\n${surroundingContext.slice(0, 1500)}`,
  ].join('\n\n');

  const rawText = await callProviderJson(config, systemPrompt, userPrompt);
  const parsed = extractJsonObject(rawText) as { suggested?: string; rationale?: string };
  return {
    strategy,
    label: `BYOK ${strategyLabelMap[strategy]}`,
    original: annotation.anchor.exactQuote,
    suggested: parsed.suggested?.trim() || annotation.anchor.exactQuote,
    rationale: parsed.rationale?.trim() || '由用户配置的模型生成安全改写建议（待人工确认）。',
    origin: 'byok_llm',
  };
}
