import { redactSecrets, validateByokBaseUrl } from './security.js';
import type {
  AtomicClaimInput,
  DecisionRiskClass,
  DecisionUsageTelemetry,
  DocumentKind,
  GeminiDecisionConfig,
  PdfProcessingDecision,
  ProbabilisticSignal,
  ProbabilisticTriageAdapter,
  SentenceRegister,
} from './types.js';

/**
 * Pluggable Google Gemini Decisions API Adapter (`gemini-decision-2` / `gemini-decision-1`).
 *
 * Official REST contract verified against Google AI Studio Decisions API (v1beta, Dec 2026):
 * - Endpoint: POST https://generativelanguage.googleapis.com/v1beta/decisions
 * - Auth: `x-goog-api-key` HTTP header (NEVER placed in query string)
 * - Output tokens: ALWAYS 0 ($0.10 / 1M input tokens on paid Tier 1; $0 output)
 * - Typed question shapes: `noul` (yes/no), `choice` (2-255 options), `score` (2-255 ordered levels)
 * - Decision 2 noul range covers full [0, 1]; score uses spread-aware confidence.
 *
 * Design safeguards:
 * - Replaceable adapter implementing `ProbabilisticTriageAdapter` (never locks VeriMark to one vendor).
 * - Document-level shared context + grouped claim batches with per-batch retry & 429 backoff.
 * - Explicit `other` OOD choice option so out-of-distribution inputs cannot slip through silently.
 * - Smart PDF token economics: `PAGE_TEXT` first for clean text PDFs, auto-upgrading to `PAGE_IMAGE + PAGE_TEXT`
 *   when low text density, complex tables, or visual chart references are detected.
 */

const DEFAULT_DECISIONS_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';
const INPUT_PRICE_PER_MILLION_USD = 0.1;

interface DecisionsApiQuestion {
  type: 'noul' | 'choice' | 'score';
  instructions: string;
  criteria?: Record<string, string> | string[];
}

interface DecisionsApiAnswer {
  type?: 'noul' | 'choice' | 'score';
  noul?: number;
  choice?: string;
  score?: number;
  confidence?: number;
  probabilities?: Record<string, number>;
  legend?: Record<string, string>;
}

interface DecisionsApiResponse {
  answers?: Record<string, DecisionsApiAnswer>;
  usage?: {
    total_input_tokens?: number;
    total_output_tokens?: number;
    total_tokens?: number;
  };
  error?: {
    code?: number | string;
    message?: string;
    status?: string;
  };
}

function uint8ToBase64Portable(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

/**
 * Selects the most economical yet reliable PDF processing mode for the Decisions API:
 * - Clean prose PDFs -> `PAGE_TEXT` only (avoids ~560 image tokens/page).
 * - Low text density (likely scanned/image-heavy), dense tables, or chart/figure references ->
 *   upgrades automatically to `PAGE_IMAGE + PAGE_TEXT` at low/medium resolution.
 */
export function selectPdfProcessingStrategy(input: {
  extractedText: string;
  pageCount?: number;
  hasTableFocus?: boolean;
}): PdfProcessingDecision {
  const pages = Math.max(1, input.pageCount ?? 1);
  const charsPerPage = input.extractedText.trim().length / pages;
  const hasMarkdownTables = /^\|.+\|\s*$/m.test(input.extractedText);
  const hasVisualCues = /(?:图\s*\d+|表\s*\d+|示意图|折线图|柱状图|饼图|Figure\s+\d+|Chart\s+\d+|Diagram)/i.test(
    input.extractedText
  );

  const reasons: string[] = [];

  if (charsPerPage < 120) {
    reasons.push(`平均每页可提取文本仅 ${Math.round(charsPerPage)} 字符，疑似扫描版或高密度图表页`);
  }
  if (hasMarkdownTables || input.hasTableFocus) {
    reasons.push('检测到结构化表格内容，视觉渲染可防止双栏/跨行错位');
  }
  if (hasVisualCues) {
    reasons.push('正文引用了图表/示意图（Figure/Chart/图表），需要页面视觉上下文');
  }

  if (reasons.length > 0) {
    const resolution: 'low' | 'medium' = hasMarkdownTables || charsPerPage < 80 ? 'medium' : 'low';
    return {
      mode: 'page_image_and_text',
      contentLayers: ['PAGE_IMAGE', 'PAGE_TEXT'],
      resolution,
      reasons,
      estimatedSavingsNote: `已自动升级为图文联合层（resolution=${resolution}），避免纯文本提取丢失表格或扫描内容。`,
    };
  }

  return {
    mode: 'page_text_only',
    contentLayers: ['PAGE_TEXT'],
    reasons: [`文本层完整（约 ${Math.round(charsPerPage)} 字符/页），未见扫描页或复杂图表依赖`],
    estimatedSavingsNote: `仅传输 PAGE_TEXT 文本层，预计节省约 ${pages * 560} 个页面图像输入 Token。`,
  };
}

/**
 * Splits atomic claims into bounded batches preserving section locality whenever possible.
 */
export function groupClaimsIntoBatches(
  claims: AtomicClaimInput[],
  claimsPerBatch = 24
): AtomicClaimInput[][] {
  const safeBatchSize = Math.max(1, Math.min(200, Math.floor(claimsPerBatch)));
  const batches: AtomicClaimInput[][] = [];
  let current: AtomicClaimInput[] = [];
  let currentSection: string | undefined;

  for (const claim of claims) {
    const sectionChanged =
      current.length >= Math.ceil(safeBatchSize * 0.7) &&
      claim.sectionHeading &&
      currentSection &&
      claim.sectionHeading !== currentSection;

    if (current.length >= safeBatchSize || sectionChanged) {
      batches.push(current);
      current = [];
    }
    current.push(claim);
    currentSection = claim.sectionHeading ?? currentSection;
  }

  if (current.length > 0) {
    batches.push(current);
  }
  return batches;
}

/**
 * Builds Decisions API typed questions for a batch of atomic claims.
 * Every question key strictly adheres to `^[A-Za-z0-9_-]{1,64}$`.
 */
export function buildDecisionsQuestionsForBatch(
  batch: AtomicClaimInput[]
): Record<string, DecisionsApiQuestion> {
  const questions: Record<string, DecisionsApiQuestion> = {};

  for (const c of batch) {
    const snippet = c.text.slice(0, 220);
    const loc = `${c.filePath} line ${c.lineStart}`;

    questions[`${c.claimId}__risk`] = {
      type: 'score',
      instructions: `Evaluate factual/logical reliability risk of claim [${c.claimId}] (${loc}): "${snippet}". Consider exaggeration, unsupported quantitative leaps, contradictory scope, or hallucinated authority.`,
      criteria: [
        'Low risk: well-scoped, benign background, or clearly bounded statement.',
        'Medium risk: ambiguous scope, vague attribution, or strong claim needing verification.',
        'High risk: concrete quantitative/factual claim with signs of exaggeration, contradiction, or fabricated precision.',
      ],
    };

    questions[`${c.claimId}__reg`] = {
      type: 'choice',
      instructions: `Classify the epistemic register of claim [${c.claimId}] (${loc}): "${snippet}". Pick "other" if garbled, fragmentary, or outside these categories.`,
      criteria: {
        factual_claim: 'Verifiable factual, historical, statistical, financial, or citation assertion.',
        opinion_argument: 'Subjective judgment, recommendation, commentary, or value argument.',
        rhetoric_literary: 'Metaphor, poetic imagery, inner monologue, or creative literary expression.',
        other: 'Out-of-distribution, garbled OCR, code fragment, or unclassifiable text.',
      },
    };

    questions[`${c.claimId}__deep`] = {
      type: 'noul',
      instructions: `Does claim [${c.claimId}] (${loc}): "${snippet}" warrant deeper semantic verification by a generative reviewer?`,
      criteria: {
        true_description: 'High value from deep review: subtle logical tension, hidden baseline/denominator, or unverified factual leap.',
        false_description: 'Low value: straightforward, low-stakes, or already clear from surrounding text.',
      },
    };
  }

  return questions;
}

/**
 * Parses typed Decisions API answers back into provider-agnostic `ProbabilisticSignal[]`.
 * Intentionally does NOT clamp or reject full [0, 1] values emitted by Gemini Decision 2.
 */
export function parseDecisionsAnswersToSignals(
  batch: AtomicClaimInput[],
  answers: Record<string, DecisionsApiAnswer> | undefined,
  modelId: string
): ProbabilisticSignal[] {
  if (!answers || typeof answers !== 'object') return [];
  const signals: ProbabilisticSignal[] = [];

  for (const c of batch) {
    const riskAns = answers[`${c.claimId}__risk`];
    const regAns = answers[`${c.claimId}__reg`];
    const deepAns = answers[`${c.claimId}__deep`];

    if (!riskAns) continue;

    // Score is expected value across ordered levels 0..2 => normalize cleanly to [0, 1]
    const rawScore = typeof riskAns.score === 'number' ? riskAns.score : NaN;
    const riskProbability = Number.isFinite(rawScore) ? Math.min(1, Math.max(0, rawScore / 2)) : NaN;
    const riskConf = typeof riskAns.confidence === 'number' ? riskAns.confidence : NaN;
    const regConf = typeof regAns?.confidence === 'number' ? regAns.confidence : 1;
    const confidence =
      Number.isFinite(riskConf) && Number.isFinite(regConf)
        ? Math.min(riskConf, regConf)
        : riskConf;

    const validRegs = new Set<string>(['factual_claim', 'opinion_argument', 'rhetoric_literary', 'other']);
    const predictedRegister =
      typeof regAns?.choice === 'string' && validRegs.has(regAns.choice)
        ? (regAns.choice as SentenceRegister | 'other')
        : undefined;

    let riskClass: DecisionRiskClass;
    if (predictedRegister === 'other') {
      riskClass = 'out_of_distribution';
    } else {
      // Determine top probability rubric level when available, falling back to normalized score
      const probs = riskAns.probabilities;
      let topLevel = -1;
      if (probs && typeof probs === 'object') {
        let bestP = -1;
        for (const [k, v] of Object.entries(probs)) {
          if (typeof v === 'number' && v > bestP) {
            bestP = v;
            topLevel = Number(k);
          }
        }
      }
      if (topLevel === 2 || riskProbability >= 0.65) riskClass = 'high';
      else if (topLevel === 1 || riskProbability >= 0.35) riskClass = 'medium';
      else riskClass = 'low';
    }

    signals.push({
      claimId: c.claimId,
      riskClass,
      riskProbability,
      confidence,
      predictedRegister,
      needsDeepReviewProb: typeof deepAns?.noul === 'number' ? deepAns.noul : undefined,
      probabilities: riskAns.probabilities,
      modelId,
    });
  }

  return signals;
}

async function sleepMs(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

export class GeminiDecisionAdapter implements ProbabilisticTriageAdapter {
  public readonly provider = 'gemini-decisions';
  public readonly modelId: string;
  public readonly privacyNotice: string;
  private readonly config: Required<
    Pick<GeminiDecisionConfig, 'apiKey' | 'claimsPerBatch' | 'maxClaimsPerDocument' | 'maxRetries' | 'timeoutMs'>
  > &
    Pick<GeminiDecisionConfig, 'baseUrl' | 'isPaidTier'>;
  private readonly fetchImpl: typeof fetch;

  constructor(config: GeminiDecisionConfig, fetchImpl: typeof fetch = fetch) {
    if (!config.apiKey || !config.apiKey.trim()) {
      throw new Error('GeminiDecisionAdapter 需要提供有效的 Google AI Studio API Key。');
    }
    const baseCheck = validateByokBaseUrl('gemini', config.baseUrl);
    if (!baseCheck.ok) {
      throw new Error(baseCheck.error ?? 'Gemini Decisions API 自定义地址未通过安全校验。');
    }

    this.modelId = config.model?.trim() || 'gemini-decision-2';
    this.config = {
      apiKey: config.apiKey.trim(),
      baseUrl: config.baseUrl?.trim(),
      isPaidTier: config.isPaidTier,
      claimsPerBatch: Math.max(1, Math.min(200, config.claimsPerBatch ?? 24)),
      maxClaimsPerDocument: Math.max(1, Math.min(300, config.maxClaimsPerDocument ?? 48)),
      maxRetries: Math.max(0, Math.min(4, config.maxRetries ?? 2)),
      timeoutMs: Math.max(2000, Math.min(60_000, config.timeoutMs ?? 15_000)),
    };
    this.fetchImpl = fetchImpl;
    this.privacyNotice = config.isPaidTier
      ? `已连接 Google Gemini Decisions API（${this.modelId}，付费 API 层级）：仅发送当前审查文本用于概率分流，零输出 Token；API 密钥仅存于内存，绝不写入账本。`
      : `已连接 Google AI Studio Decisions API（${this.modelId}，免费试用/未标记付费层级）：注意 Google 免费层提交内容可能用于产品改进，请仅用于公开或脱敏材料，勿发送机密原稿。`;
  }

  public async evaluateClaims(input: {
    documentPath: string;
    documentText: string;
    documentKind: DocumentKind;
    pdfBytes?: Uint8Array;
    pdfPageCount?: number;
    claims: AtomicClaimInput[];
  }): Promise<{
    signals: ProbabilisticSignal[];
    usage: DecisionUsageTelemetry;
    warnings: string[];
  }> {
    const startedAt = Date.now();
    const warnings: string[] = [];
    const base = (this.config.baseUrl ?? DEFAULT_DECISIONS_BASE_URL).replace(/\/$/, '');
    const endpoint = `${base}/decisions`;

    const limitedClaims = input.claims.slice(0, this.config.maxClaimsPerDocument);
    if (input.claims.length > limitedClaims.length) {
      warnings.push(
        `为控制速率与 Token 预算，本次概率分流覆盖前 ${limitedClaims.length} 条原子断言（共 ${input.claims.length} 条），其余断言按保守规则转人工/抽检。`
      );
    }

    let pdfStrategy: PdfProcessingDecision | undefined;
    let sharedInput: unknown;

    if (input.documentKind === 'pdf') {
      pdfStrategy = selectPdfProcessingStrategy({
        extractedText: input.documentText,
        pageCount: input.pdfPageCount,
      });

      if (pdfStrategy.mode === 'page_image_and_text' && input.pdfBytes && input.pdfBytes.byteLength <= 15 * 1024 * 1024) {
        sharedInput = [
          {
            type: 'text',
            text: `Document: ${input.documentPath}\nReview context: evaluate each numbered atomic claim against the attached PDF.\n`,
          },
          {
            type: 'document',
            data: uint8ToBase64Portable(input.pdfBytes),
            mime_type: 'application/pdf',
            resolution: pdfStrategy.resolution ?? 'low',
            processing: {
              page_options: {
                content_layers: pdfStrategy.contentLayers,
              },
            },
          },
        ];
      } else {
        // Economical page_text_only path: send clean extracted text directly (zero page image tokens!)
        sharedInput = [
          {
            type: 'text',
            text: `Document: ${input.documentPath} (PDF PAGE_TEXT mode)\n\n${input.documentText.slice(0, 60_000)}`,
          },
        ];
      }
    } else {
      sharedInput = [
        {
          type: 'text',
          text: `Document: ${input.documentPath}\n\n${input.documentText.slice(0, 60_000)}`,
        },
      ];
    }

    const batches = groupClaimsIntoBatches(limitedClaims, this.config.claimsPerBatch);
    const allSignals: ProbabilisticSignal[] = [];
    let requestsSent = 0;
    let batchesFailed = 0;
    let totalInputTokens = 0;
    let totalOutputTokens = 0;

    for (let bIdx = 0; bIdx < batches.length; bIdx++) {
      const batch = batches[bIdx];
      const questions = buildDecisionsQuestionsForBatch(batch);
      const bodyPayload = JSON.stringify({
        model: this.modelId,
        input: sharedInput,
        questions,
      });

      let succeeded = false;
      for (let attempt = 0; attempt <= this.config.maxRetries; attempt++) {
        requestsSent++;
        try {
          const res = await this.fetchImpl(endpoint, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': this.config.apiKey,
            },
            redirect: 'manual',
            signal: AbortSignal.timeout(this.config.timeoutMs),
            body: bodyPayload,
          });

          if (res.status === 429 || (res.status >= 500 && res.status < 600)) {
            const rawErr = redactSecrets((await res.text?.().catch(() => ''))?.slice(0, 220) ?? '', [
              this.config.apiKey,
            ]);
            if (attempt < this.config.maxRetries) {
              const retryAfterSec = Number(res.headers?.get?.('retry-after') ?? '0');
              const delay = retryAfterSec > 0 ? Math.min(5000, retryAfterSec * 1000) : 250 * 2 ** attempt;
              await sleepMs(delay);
              continue;
            }
            warnings.push(
              `分流批次 #${bIdx + 1} 触发限流或服务端错误（HTTP ${res.status}: ${rawErr}），该批次断言已安全降级为人工复核。`
            );
            break;
          }

          if (!res.ok) {
            const rawErr = redactSecrets((await res.text?.().catch(() => ''))?.slice(0, 240) ?? '', [
              this.config.apiKey,
            ]);
            warnings.push(
              `分流批次 #${bIdx + 1} 被接口拒绝（HTTP ${res.status}: ${rawErr}），该批次断言已安全降级为人工复核。`
            );
            break;
          }

          const json = (await res.json()) as DecisionsApiResponse;
          totalInputTokens += json.usage?.total_input_tokens ?? 0;
          totalOutputTokens += json.usage?.total_output_tokens ?? 0;

          const parsed = parseDecisionsAnswersToSignals(batch, json.answers, this.modelId);
          allSignals.push(...parsed);
          succeeded = true;
          break;
        } catch (err) {
          const msg = redactSecrets(err instanceof Error ? err.message : String(err), [this.config.apiKey]);
          if (attempt < this.config.maxRetries) {
            await sleepMs(250 * 2 ** attempt);
            continue;
          }
          warnings.push(`分流批次 #${bIdx + 1} 网络或超时异常（${msg}），已安全降级为人工复核。`);
        }
      }

      if (!succeeded) {
        batchesFailed++;
      }
    }

    const estimatedCostUsd =
      Math.round(((totalInputTokens / 1_000_000) * INPUT_PRICE_PER_MILLION_USD) * 1_000_000) / 1_000_000;

    return {
      signals: allSignals,
      usage: {
        requestsSent,
        batchesFailed,
        totalInputTokens,
        totalOutputTokens,
        estimatedCostUsd,
        latencyMs: Date.now() - startedAt,
        pdfStrategy,
      },
      warnings,
    };
  }
}

export function createGeminiDecisionAdapter(
  config: GeminiDecisionConfig,
  fetchImpl?: typeof fetch
): GeminiDecisionAdapter {
  return new GeminiDecisionAdapter(config, fetchImpl);
}
