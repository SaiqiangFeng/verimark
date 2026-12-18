import { detectDocumentGenre } from './genre.js';
import { buildTextAnchor, parseDocument, stableHash } from './parser.js';
import { buildScholarSummary } from './scholar-notes.js';
import { DEFAULT_USER_AGENT, safeFetchPublic, type HostIpResolver } from './security.js';
import { isValidDoiSyntax, normalizeDoi } from './source-provenance.js';
import { computeCountsAndVerdict } from './verdict.js';
import type {
  InputDocument,
  InspectionReport,
  RegistryCheckDetail,
  RetractionVerificationStatus,
  SourceEvaluation,
} from './types.js';

export interface LiveVerifyOptions {
  /** Max external requests per verification run to stay polite and responsive. */
  maxChecks?: number;
  /** Timeout per HTTP request in milliseconds. */
  timeoutMs?: number;
  /** Maximum HTTP redirects followed per URL (every hop is re-validated). */
  maxRedirects?: number;
  /** Maximum response body size in bytes per probe. */
  maxResponseBytes?: number;
  /** Optional DNS IP resolver (injected in Node/CLI to block DNS rebinding to private IPs). */
  resolveHostIps?: HostIpResolver;
  /** Optional custom fetch implementation (for deterministic unit/adversarial testing). */
  fetchImpl?: typeof fetch;
}

function normalizeTokens(str: string): Set<string> {
  const cleaned = str
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
  return new Set(cleaned);
}

function tokenOverlapRatio(queryTitle: string, candidateTitle: string): number {
  const a = normalizeTokens(queryTitle);
  const b = normalizeTokens(candidateTitle);
  if (a.size === 0 || b.size === 0) return 0;
  let shared = 0;
  for (const tok of a) {
    if (b.has(tok)) shared++;
  }
  return shared / Math.min(a.size, b.size);
}

const RETRACTION_OR_WITHDRAWAL_RE = /\bretract(?:ed|ion)?\b|\bwithdraw(?:n|al)\b|撤稿|撤回/i;
const EXPRESSION_OF_CONCERN_RE = /expression[\s_-]*of[\s_-]*concern|关注声明/i;

interface SingleRegistryDoiResult {
  detail: RegistryCheckDetail;
  title?: string;
  author?: string;
  year?: string;
  venue?: string;
  explicitActiveAssertion?: boolean;
  retractionEvidence?: string;
}

async function queryCrossrefDoi(
  doi: string,
  options: LiveVerifyOptions
): Promise<SingleRegistryDoiResult> {
  const url = `https://api.crossref.org/works/${encodeURIComponent(doi)}`;
  const res = await safeFetchPublic(url, {
    timeoutMs: options.timeoutMs ?? 7000,
    maxRedirects: options.maxRedirects ?? 3,
    maxResponseBytes: Math.max(2_000_000, options.maxResponseBytes ?? 512_000),
    accept: 'application/json',
    userAgent: DEFAULT_USER_AGENT,
    resolveHostIps: options.resolveHostIps,
    fetchImpl: options.fetchImpl,
  });

  if (res.blockedReason) {
    return {
      detail: {
        registry: 'crossref',
        url,
        attempted: true,
        succeeded: false,
        httpStatus: res.status,
        outcome: 'blocked',
        detail: res.error ?? `Crossref 请求被安全策略拦截（${res.blockedReason}）`,
      },
    };
  }
  if (res.status === 404) {
    return {
      detail: {
        registry: 'crossref',
        url,
        attempted: true,
        succeeded: true,
        httpStatus: 404,
        outcome: 'not_found',
        detail: `Crossref 返回 HTTP 404，查无 DOI ${doi}`,
      },
    };
  }
  if (!res.ok) {
    return {
      detail: {
        registry: 'crossref',
        url,
        attempted: true,
        succeeded: false,
        httpStatus: res.status,
        outcome: 'failed',
        detail: res.error ?? `Crossref 请求失败（HTTP ${res.status || '超时/网络错误'}）`,
      },
    };
  }

  let data: {
    message?: {
      title?: string[];
      author?: Array<{ family?: string; given?: string }>;
      issued?: { 'date-parts'?: number[][] };
      'container-title'?: string[];
      'update-policy'?: string;
      'update-to'?: Array<{ type?: string; label?: string; source?: string; DOI?: string }>;
      'updated-by'?: Array<{ type?: string; label?: string; source?: string; DOI?: string }>;
      assertion?: Array<{ name?: string; label?: string; value?: string }>;
      relation?: Record<string, unknown>;
      subtype?: string;
      is_retracted?: boolean;
    };
  };
  try {
    data = JSON.parse(res.text);
  } catch {
    return {
      detail: {
        registry: 'crossref',
        url,
        attempted: true,
        succeeded: false,
        httpStatus: res.status,
        outcome: 'failed',
        detail: res.truncated
          ? 'Crossref 返回 JSON 超过体积上限被截断，无法完整解析撤稿字段'
          : 'Crossref 返回非 JSON 内容，暂无法解析',
      },
    };
  }

  const msg = data.message;
  if (!msg || typeof msg !== 'object') {
    return {
      detail: {
        registry: 'crossref',
        url,
        attempted: true,
        succeeded: false,
        httpStatus: res.status,
        outcome: 'failed',
        detail: 'Crossref 响应缺少 message 主体，无法解析',
      },
    };
  }

  const title = msg.title?.[0];
  const author = msg.author?.[0] ? `${msg.author[0].given ?? ''} ${msg.author[0].family ?? ''}`.trim() : undefined;
  const year = msg.issued?.['date-parts']?.[0]?.[0]?.toString();
  const venue = msg['container-title']?.[0];

  const relationKeys = Object.keys(msg.relation ?? {});
  const relRetracted = relationKeys.some((k) =>
    /^(?:is-retracted-by|is-retraction-of|has-retraction|is-withdrawn-by|is-withdrawal-of)$/i.test(k)
  );
  const updatedByRetract = msg['updated-by']?.find((u) =>
    RETRACTION_OR_WITHDRAWAL_RE.test(`${u.type ?? ''} ${u.label ?? ''}`)
  );
  const updateToRetract = msg['update-to']?.find((u) =>
    RETRACTION_OR_WITHDRAWAL_RE.test(`${u.type ?? ''} ${u.label ?? ''}`)
  );
  const assertionRetract = msg.assertion?.find((a) =>
    RETRACTION_OR_WITHDRAWAL_RE.test(`${a.name ?? ''} ${a.label ?? ''} ${a.value ?? ''}`)
  );
  const subtypeRetract = Boolean(msg.subtype && RETRACTION_OR_WITHDRAWAL_RE.test(msg.subtype));
  const titleRetract = Boolean(title && /(?:^(?:retracted|withdrawn)[:\s]|\bretracted\b|\bwithdrawn\b|撤稿|撤回)/i.test(title));

  if (relRetracted || updatedByRetract || updateToRetract || assertionRetract || subtypeRetract || titleRetract || msg.is_retracted === true) {
    const reasons: string[] = [];
    if (updatedByRetract) reasons.push(`updated-by=${updatedByRetract.type ?? updatedByRetract.label}(${updatedByRetract.source ?? 'crossref'})`);
    if (updateToRetract) reasons.push(`update-to=${updateToRetract.type ?? updateToRetract.label}`);
    if (relRetracted) reasons.push(`relation=${relationKeys.join(',')}`);
    if (assertionRetract) reasons.push(`assertion=${assertionRetract.label ?? assertionRetract.name}`);
    if (titleRetract) reasons.push('title含RETRACTED/WITHDRAWN标识');
    if (subtypeRetract) reasons.push(`subtype=${msg.subtype}`);
    const ev = reasons.join('; ') || 'Crossref 撤稿标记';
    return {
      detail: {
        registry: 'crossref',
        url,
        attempted: true,
        succeeded: true,
        httpStatus: 200,
        outcome: 'retracted',
        detail: `Crossref 命中撤稿/撤回记录（${ev}）`,
      },
      title,
      author,
      year,
      venue,
      retractionEvidence: ev,
    };
  }

  const hasConcern =
    Boolean(msg['updated-by']?.some((u) => EXPRESSION_OF_CONCERN_RE.test(`${u.type ?? ''} ${u.label ?? ''}`))) ||
    Boolean(msg['update-to']?.some((u) => EXPRESSION_OF_CONCERN_RE.test(`${u.type ?? ''} ${u.label ?? ''}`))) ||
    Boolean(title && EXPRESSION_OF_CONCERN_RE.test(title));

  if (hasConcern) {
    return {
      detail: {
        registry: 'crossref',
        url,
        attempted: true,
        succeeded: true,
        httpStatus: 200,
        outcome: 'expression_of_concern',
        detail: 'Crossref 标记该论文存在关注声明（Expression of Concern）',
      },
      title,
      author,
      year,
      venue,
    };
  }

  const explicitActiveAssertion =
    msg.is_retracted === false ||
    Boolean(
      msg.assertion?.some(
        (a) =>
          /status|retract/i.test(`${a.name ?? ''} ${a.label ?? ''}`) &&
          /\b(?:active|not[\s_-]*retracted|valid|published)\b/i.test(a.value ?? '')
      )
    );

  const hasRetractionTrackingSchema =
    explicitActiveAssertion ||
    'update-policy' in msg ||
    'updated-by' in msg ||
    'update-to' in msg ||
    'relation' in msg ||
    'assertion' in msg;

  return {
    detail: {
      registry: 'crossref',
      url,
      attempted: true,
      succeeded: true,
      httpStatus: 200,
      outcome: hasRetractionTrackingSchema ? 'not_retracted' : 'schema_incomplete',
      detail: hasRetractionTrackingSchema
        ? `Crossref 实查命中且含状态追踪字段，未见撤稿/撤回记录（「${title ?? doi}」）`
        : `Crossref 实查命中条目（「${title ?? doi}」），但响应未携带 Crossmark/updated-by/relation 撤稿追踪字段`,
    },
    title,
    author,
    year,
    venue,
    explicitActiveAssertion,
  };
}

async function queryOpenAlexDoi(
  doi: string,
  options: LiveVerifyOptions
): Promise<SingleRegistryDoiResult> {
  const url = `https://api.openalex.org/works/https://doi.org/${encodeURIComponent(doi)}?select=id,doi,title,is_retracted,publication_year`;
  const res = await safeFetchPublic(url, {
    timeoutMs: options.timeoutMs ?? 7000,
    maxRedirects: options.maxRedirects ?? 3,
    maxResponseBytes: Math.min(256_000, options.maxResponseBytes ?? 512_000),
    accept: 'application/json',
    userAgent: DEFAULT_USER_AGENT,
    resolveHostIps: options.resolveHostIps,
    fetchImpl: options.fetchImpl,
  });

  if (res.blockedReason) {
    return {
      detail: {
        registry: 'openalex',
        url,
        attempted: true,
        succeeded: false,
        httpStatus: res.status,
        outcome: 'blocked',
        detail: res.error ?? `OpenAlex 请求被安全策略拦截（${res.blockedReason}）`,
      },
    };
  }
  if (res.status === 404) {
    return {
      detail: {
        registry: 'openalex',
        url,
        attempted: true,
        succeeded: true,
        httpStatus: 404,
        outcome: 'not_found',
        detail: `OpenAlex 返回 HTTP 404，未收录 DOI ${doi}`,
      },
    };
  }
  if (!res.ok) {
    return {
      detail: {
        registry: 'openalex',
        url,
        attempted: true,
        succeeded: false,
        httpStatus: res.status,
        outcome: 'failed',
        detail: res.error ?? `OpenAlex 请求失败（HTTP ${res.status || '超时/网络错误'}）`,
      },
    };
  }

  let oaData: { is_retracted?: unknown; title?: string; display_name?: string; publication_year?: number };
  try {
    oaData = JSON.parse(res.text);
  } catch {
    return {
      detail: {
        registry: 'openalex',
        url,
        attempted: true,
        succeeded: false,
        httpStatus: res.status,
        outcome: 'failed',
        detail: 'OpenAlex 返回非 JSON 内容，暂无法解析',
      },
    };
  }

  const title = oaData.title ?? oaData.display_name;
  const year = oaData.publication_year?.toString();

  if (oaData.is_retracted === true) {
    return {
      detail: {
        registry: 'openalex',
        url,
        attempted: true,
        succeeded: true,
        httpStatus: 200,
        outcome: 'retracted',
        detail: `OpenAlex 返回 is_retracted=true（「${title ?? doi}」）`,
      },
      title,
      year,
      retractionEvidence: 'OpenAlex is_retracted=true',
    };
  }

  if (oaData.is_retracted === false) {
    return {
      detail: {
        registry: 'openalex',
        url,
        attempted: true,
        succeeded: true,
        httpStatus: 200,
        outcome: 'not_retracted',
        detail: `OpenAlex 实查命中且返回 is_retracted=false（「${title ?? doi}」）`,
      },
      title,
      year,
    };
  }

  return {
    detail: {
      registry: 'openalex',
      url,
      attempted: true,
      succeeded: true,
      httpStatus: 200,
      outcome: 'schema_incomplete',
      detail: `OpenAlex 实查命中条目（「${title ?? doi}」），但响应未提供布尔撤稿字段 is_retracted，不得推断为未撤稿`,
    },
    title,
    year,
  };
}

interface DoiVerificationResult {
  doi: string;
  retractionStatus: RetractionVerificationStatus;
  /** True when at least one authoritative registry confirmed the DOI work exists (HTTP 200). */
  workExists: boolean;
  /** True when Crossref and OpenAlex explicitly returned contradictory retraction statuses (B-DOI-06). */
  sourceConflict: boolean;
  /** True when response lacked explicit retraction-status fields so non-retraction cannot be inferred (B-DOI-07). */
  missingRetractionField: boolean;
  blocked: boolean;
  status?: number;
  canonicalTitle?: string;
  year?: string;
  author?: string;
  venue?: string;
  checks: RegistryCheckDetail[];
  note: string;
}

async function verifyDoi(
  src: SourceEvaluation,
  options: LiveVerifyOptions
): Promise<DoiVerificationResult> {
  const doi = normalizeDoi(src.target);
  if (!isValidDoiSyntax(doi)) {
    return {
      doi,
      retractionStatus: 'unverifiable',
      workExists: false,
      sourceConflict: false,
      missingRetractionField: false,
      blocked: false,
      checks: [],
      note: `DOI 格式错误（「${src.target}」），无法向 Crossref / OpenAlex 发起有效查询。`,
    };
  }

  // Independent dual-source parallel verification (Crossref + OpenAlex never block each other!)
  const [cr, oa] = await Promise.all([
    queryCrossrefDoi(doi, options),
    queryOpenAlexDoi(doi, options),
  ]);

  const checks: RegistryCheckDetail[] = [cr.detail, oa.detail];
  const canonicalTitle = cr.title ?? oa.title;
  const year = cr.year ?? oa.year;
  const author = cr.author;
  const venue = cr.venue;
  const crHit = cr.detail.httpStatus === 200;
  const oaHit = oa.detail.httpStatus === 200;
  const workExists = crHit || oaHit;
  const blocked = cr.detail.outcome === 'blocked' || oa.detail.outcome === 'blocked';
  const anyFailed =
    cr.detail.outcome === 'failed' ||
    cr.detail.outcome === 'blocked' ||
    oa.detail.outcome === 'failed' ||
    oa.detail.outcome === 'blocked';

  // 1. Explicit dual-source conflict (B-DOI-06):
  //    Crossref says retracted while OpenAlex explicitly says is_retracted=false,
  //    OR OpenAlex says retracted while Crossref explicitly asserts active/not-retracted.
  const isDualSourceConflict =
    (cr.detail.outcome === 'retracted' && oa.detail.outcome === 'not_retracted') ||
    (oa.detail.outcome === 'retracted' && Boolean(cr.explicitActiveAssertion));

  if (isDualSourceConflict) {
    return {
      doi,
      retractionStatus: 'unverifiable',
      workExists: true,
      sourceConflict: true,
      missingRetractionField: false,
      blocked: false,
      status: 200,
      canonicalTitle,
      year,
      author,
      venue,
      checks,
      note: `⚠️ 双源撤稿状态冲突（需人工核对期刊原页）：Crossref 返回「${cr.detail.outcome}」（${cr.detail.detail}），而 OpenAlex 返回「${oa.detail.outcome}」（${oa.detail.detail}）。按规则不得自动放行，请人工核实出版商撤稿公告。`,
    };
  }

  // 2. State A: Confirmed Retraction / Withdrawal (B-DOI-01, A04, R06)
  if (cr.detail.outcome === 'retracted' || oa.detail.outcome === 'retracted') {
    const hitSources = [
      cr.detail.outcome === 'retracted' ? `Crossref（${cr.retractionEvidence ?? 'retracted'}）` : null,
      oa.detail.outcome === 'retracted' ? 'OpenAlex（is_retracted=true）' : null,
    ].filter(Boolean);
    return {
      doi,
      retractionStatus: 'retracted',
      workExists: true,
      sourceConflict: false,
      missingRetractionField: false,
      blocked: false,
      status: 200,
      canonicalTitle,
      year,
      author,
      venue,
      checks,
      note: `🚨 已发现撤稿/撤回记录（来源：${hitSources.join(' + ')}）：「${canonicalTitle ?? doi}」${venue ? `（${venue}）` : ''}。请立即移除或明确说明撤稿背景，切勿当作有效依据。`,
    };
  }

  // 3. Expression of Concern warning
  if (cr.detail.outcome === 'expression_of_concern') {
    return {
      doi,
      retractionStatus: 'expression_of_concern',
      workExists: true,
      sourceConflict: false,
      missingRetractionField: false,
      blocked: false,
      status: 200,
      canonicalTitle,
      year,
      author,
      venue,
      checks,
      note: `⚠️ Crossref 标记该论文存在出版商关注声明（Expression of Concern）：「${canonicalTitle ?? doi}」，请人工核实最新状态。`,
    };
  }

  // 4. Not Found across BOTH registries (B-DOI-03)
  if (cr.detail.outcome === 'not_found' && oa.detail.outcome === 'not_found') {
    return {
      doi,
      retractionStatus: 'not_found',
      workExists: false,
      sourceConflict: false,
      missingRetractionField: false,
      blocked: false,
      status: 404,
      checks,
      note: `Crossref 与 OpenAlex 公开学术库均返回 404，查无 DOI ${doi}。高度疑似无效 DOI、拼写错误或 AI 编造文献。`,
    };
  }

  // 5. State C: External failure / timeout / SSRF DNS block (B-DOI-05)
  //    CRITICAL: Never collapse network failure into "no_retraction_found"!
  if (!workExists || anyFailed) {
    const summary = checks.map((c) => `${c.registry}:${c.outcome}(${c.httpStatus ?? 0})`).join('；');
    return {
      doi,
      retractionStatus: 'unverifiable',
      workExists,
      sourceConflict: false,
      missingRetractionField: false,
      blocked,
      status: cr.detail.httpStatus || oa.detail.httpStatus || 0,
      canonicalTitle,
      year,
      author,
      venue,
      checks,
      note: workExists
        ? `外部撤稿核验不完整（${summary}）：虽有一方命中条目「${canonicalTitle ?? doi}」，但另一公开库请求失败/超时/受阻，无法完成双源撤稿核实（状态 C），不得折叠为未撤稿。`
        : `外部服务不可达或超时（${summary}）：无法核实 DOI ${doi} 的真实性与撤稿状态（状态 C：无法核实），绝不折叠为通过。`,
    };
  }

  // 6. State B: Verified No Retraction Found (B-DOI-02)
  //    Requires at least one source returning explicit retraction-capable status ('not_retracted') and zero failures.
  if (cr.detail.outcome === 'not_retracted' || oa.detail.outcome === 'not_retracted') {
    const checkedDesc = checks
      .map((c) => `${c.registry === 'crossref' ? 'Crossref' : 'OpenAlex'}(${c.outcome === 'not_found' ? '未收录/404' : c.outcome === 'schema_incomplete' ? '命中条目但无撤稿字段' : '未见撤稿记录'})`)
      .join(' + ');
    return {
      doi,
      retractionStatus: 'no_retraction_found',
      workExists: true,
      sourceConflict: false,
      missingRetractionField: false,
      blocked: false,
      status: 200,
      canonicalTitle,
      year,
      author,
      venue,
      checks,
      note: `已查询公开学术库 [${checkedDesc}]，未发现撤稿/撤回记录（仅证实文献存在且截至当前已查来源无撤稿标记，请人工复核内容是否支持正文观点）：「${canonicalTitle ?? doi}」${venue ? `（${venue}${year ? `, ${year}` : ''}）` : year ? `（${year}）` : ''}`,
    };
  }

  // 7. State C: Sources returned work entry WITHOUT explicit retraction status fields (B-DOI-07)
  //    MUST NOT infer "not retracted"!
  return {
    doi,
    retractionStatus: 'unverifiable',
    workExists: true,
    sourceConflict: false,
    missingRetractionField: true,
    blocked: false,
    status: 200,
    canonicalTitle,
    year,
    author,
    venue,
    checks,
    note: `虽命中条目「${canonicalTitle ?? doi}」，但已查询来源均未提供明确的撤稿状态字段（Crossref 缺 Crossmark/updated-by/relation 字段且 OpenAlex 未返回 is_retracted 布尔值），不得推断为未撤稿（状态 C：无法核实），请人工核对出版商原页。`,
  };
}

async function verifyArxiv(
  src: SourceEvaluation,
  options: LiveVerifyOptions
): Promise<{ ok: boolean; blocked?: boolean; status?: number; canonicalTitle?: string; note: string }> {
  const id = src.target.replace(/^https?:\/\/arxiv\.org\/abs\//i, '').trim();
  const res = await safeFetchPublic(
    `https://export.arxiv.org/api/query?id_list=${encodeURIComponent(id)}`,
    {
      timeoutMs: options.timeoutMs ?? 7000,
      maxRedirects: options.maxRedirects ?? 3,
      maxResponseBytes: options.maxResponseBytes ?? 512_000,
      accept: 'application/atom+xml',
      userAgent: DEFAULT_USER_AGENT,
      resolveHostIps: options.resolveHostIps,
      fetchImpl: options.fetchImpl,
    }
  );
  if (res.blockedReason) {
    return { ok: false, blocked: true, status: res.status, note: res.error ?? '请求被安全策略拦截。' };
  }
  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      note: res.error ?? `arXiv API 返回 HTTP ${res.status}，暂无法确认。`,
    };
  }
  const entryMatch = res.text.match(/<entry>[\s\S]*?<title>([\s\S]*?)<\/title>/i);
  const title = entryMatch?.[1]?.replace(/\s+/g, ' ').trim();
  if (!title || /^Error$/i.test(title)) {
    return {
      ok: false,
      status: 404,
      note: `arXiv 官方接口未找到编号 ${id} 对应的预印本论文，疑似编造或编号错误。`,
    };
  }
  return {
    ok: true,
    status: 200,
    canonicalTitle: title,
    note: `arXiv 实查命中预印本（仅证实条目存在且预印本未经正式同行评审）：「${title}」`,
  };
}

async function verifyBibliographyEntry(
  src: SourceEvaluation,
  options: LiveVerifyOptions
): Promise<{
  ok: boolean;
  retracted?: boolean;
  blocked?: boolean;
  canonicalTitle?: string;
  doiUrl?: string;
  year?: string;
  note: string;
}> {
  const query = src.target
    .replace(/^\[?\d+\]?\.?\s*/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 140);
  if (query.length < 10) {
    return { ok: false, note: '参考文献信息过短，无法构造有效公开库检索。' };
  }

  const res = await safeFetchPublic(
    `https://api.openalex.org/works?search=${encodeURIComponent(query)}&per-page=3`,
    {
      timeoutMs: options.timeoutMs ?? 7000,
      maxRedirects: options.maxRedirects ?? 3,
      maxResponseBytes: options.maxResponseBytes ?? 512_000,
      accept: 'application/json',
      userAgent: DEFAULT_USER_AGENT,
      resolveHostIps: options.resolveHostIps,
      fetchImpl: options.fetchImpl,
    }
  );
  if (res.blockedReason) {
    return { ok: false, blocked: true, note: res.error ?? '请求被安全策略拦截。' };
  }
  if (!res.ok) {
    return { ok: false, note: res.error ?? `OpenAlex 返回 HTTP ${res.status}，暂无法确认。` };
  }

  let data: {
    results?: Array<{
      title?: string;
      display_name?: string;
      doi?: string;
      publication_year?: number;
      is_retracted?: boolean;
    }>;
  };
  try {
    data = JSON.parse(res.text);
  } catch {
    return { ok: false, note: 'OpenAlex 返回非 JSON 内容，暂无法解析。' };
  }

  const results = data.results ?? [];
  for (const cand of results) {
    const candTitle = cand.title ?? cand.display_name;
    if (!candTitle) continue;
    const score = tokenOverlapRatio(query, candTitle);
    if (score >= 0.45) {
      if (cand.is_retracted) {
        return {
          ok: false,
          retracted: true,
          canonicalTitle: candTitle,
          doiUrl: cand.doi ?? undefined,
          year: cand.publication_year?.toString(),
          note: `🚨 OpenAlex 实查标记该参考文献已被撤稿（is_retracted=true）：「${candTitle}」${cand.publication_year ? `（${cand.publication_year}）` : ''}。`,
        };
      }
      return {
        ok: true,
        retracted: false,
        canonicalTitle: candTitle,
        doiUrl: cand.doi ?? undefined,
        year: cand.publication_year?.toString(),
        note: `OpenAlex 实查命中匹配文献（仅证实文献存在，请人工复核是否支持正文观点）：「${candTitle}」${cand.publication_year ? `（${cand.publication_year}）` : ''}`,
      };
    }
  }
  return {
    ok: false,
    note: 'OpenAlex 公开学术库未检索到高度匹配的论文条目（请人工复核是否为未收录中文文献、拼写误差，或 AI 编造假文献）。',
  };
}

async function verifyWebUrl(
  src: SourceEvaluation,
  options: LiveVerifyOptions
): Promise<{
  ok: boolean;
  blocked?: boolean;
  status?: number;
  finalUrl?: string;
  title?: string;
  author?: string;
  publishedAt?: string;
  note: string;
}> {
  const res = await safeFetchPublic(src.target, {
    timeoutMs: options.timeoutMs ?? 7000,
    maxRedirects: options.maxRedirects ?? 4,
    maxResponseBytes: options.maxResponseBytes ?? 512_000,
    accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
    userAgent: DEFAULT_USER_AGENT,
    resolveHostIps: options.resolveHostIps,
    fetchImpl: options.fetchImpl,
  });

  if (res.blockedReason) {
    return {
      ok: false,
      blocked: true,
      status: res.status,
      finalUrl: res.finalUrl,
      note: res.error ?? '目标 URL 或其重定向目标未通过 SSRF 公开网络安全策略，已拦截。',
    };
  }
  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      finalUrl: res.finalUrl,
      note: res.status
        ? `目标链接不可达（HTTP ${res.status}），存在死链或 AI 编造 URL 风险。`
        : res.error ?? '目标链接网络探测失败，暂无法确认。',
    };
  }

  const text = res.text.slice(0, 32000);
  const title = text.match(/<title[^>]*>([^<]{1,160})<\/title>/i)?.[1]?.replace(/\s+/g, ' ').trim();
  const author =
    text.match(/<meta[^>]+name=["']author["'][^>]+content=["']([^"']{1,80})["']/i)?.[1]?.trim() ??
    text.match(/<meta[^>]+property=["']article:author["'][^>]+content=["']([^"']{1,80})["']/i)?.[1]?.trim();
  const publishedAt =
    text.match(/<meta[^>]+property=["']article:published_time["'][^>]+content=["']([^"']{4,40})["']/i)?.[1]?.trim();

  if (title && /(?:404\s*not\s*found|page\s*not\s*found|页面不存在|找不到该页面)/i.test(title)) {
    return {
      ok: false,
      status: 404,
      finalUrl: res.finalUrl,
      title,
      note: `目标页面标题显示为失效页（「${title}」），疑似软 404 死链。`,
    };
  }

  return {
    ok: true,
    status: res.status,
    finalUrl: res.finalUrl,
    title,
    author,
    publishedAt,
    note: `链接可达（HTTP ${res.status} · 仅证实来源页面存在，尚未自动判定正文支持关系）${title ? `，页面标题：「${title}」` : ''}${author ? `，作者：${author}` : ''}。`,
  };
}

/**
 * L2 Opt-in Live Public Registry Verifier (zero API key required):
 * Verifies DOIs via independent dual-source Crossref + OpenAlex checks with strict State A/B/C
 * retraction separation, arXiv preprints, unlinked bibliography entries, and external URLs via
 * SSRF-hardened manual-redirect & DNS-IP-validated probes.
 */
export async function runLiveSourceVerification(
  baseReport: InspectionReport,
  documents: InputDocument[],
  options: LiveVerifyOptions = {}
): Promise<InspectionReport> {
  const maxChecks = options.maxChecks ?? 10;
  const now = new Date().toISOString();

  const report: InspectionReport = structuredClone(baseReport);
  const parsedDocs = documents.map((d) => parseDocument(d));
  const docByPath = new Map(parsedDocs.map((d) => [d.path, d]));

  const kindPriority = (k: SourceEvaluation['kind']): number => {
    if (k === 'malformed_doi') return 0;
    if (k === 'doi') return 1;
    if (k === 'arxiv') return 2;
    if (k === 'bibliography_entry') return 3;
    return 4;
  };

  const targets = [...report.sourceEvaluations]
    .filter((s) => s.kind !== 'vague_attribution')
    .sort((a, b) => kindPriority(a.kind) - kindPriority(b.kind))
    .slice(0, maxChecks);

  let attemptedCount = 0;
  let succeededCount = 0;
  let failedCount = 0;

  for (const src of targets) {
    try {
      const doc = src.filePath ? docByPath.get(src.filePath) : parsedDocs[0];
      const lineNum = Math.max(1, Math.min(src.line ?? 1, doc?.lines.length ?? 1));
      const lineText = doc?.lines[lineNum - 1] ?? src.target;
      const charStart = doc ? Math.max(0, doc.normalizedText.indexOf(lineText)) : 0;
      const anchor = doc
        ? buildTextAnchor(
            doc.path,
            doc.normalizedText,
            doc.lines,
            0,
            charStart,
            charStart + lineText.length,
            lineText.trim()
          )
        : {
            anchorId: `anc_${stableHash(src.target)}`,
            filePath: src.filePath ?? 'document',
            blockIndex: 0,
            lineStart: lineNum,
            lineEnd: lineNum,
            charStart: 0,
            charEnd: src.target.length,
            prefix: '',
            exactQuote: src.target,
            suffix: '',
          };

      if (src.kind === 'malformed_doi') {
        attemptedCount++;
        failedCount++;
        src.checkedAt = now;
        src.retractionStatus = 'unverifiable';
        src.sourceState = 'source_retracted_or_invalid';
        const alreadyAnnotated = report.annotations.some(
          (a) => a.ruleId === 'rule:doi-format-check' && a.anchor.lineStart === anchor.lineStart
        );
        if (!alreadyAnnotated) {
          report.annotations.push({
            id: `ann_live_${stableHash(`doi:malformed:${src.target}`)}`,
            ruleId: 'rule:doi-format-check',
            title: `DOI 格式错误，无法解析或核验撤稿状态：${src.target}`,
            marginNote: '⚠️ DOI 格式异常：不符合 10.<注册号>/<后缀> 规范，无法核实',
            status: 'unverified',
            severity: 'high',
            category: 'citation',
            origin: 'live_verifier',
            verificationLayer: 'L2_live_public',
            sourceTier: 'S4_broken_or_fabricated',
            sourceState: 'source_retracted_or_invalid',
            verificationRecord: {
              checkedAt: now,
              method: 'public_registry',
              actor: 'verimark:doi-parser',
              state: 'source_retracted_or_invalid',
              note: src.rationale,
            },
            citationVerified: false,
            anchor,
            explanation: src.rationale,
            evidenceRefs: [],
            suggestedQueries: [],
            rewriteOptions: [],
            createdAt: now,
          });
        }
      } else if (src.kind === 'doi') {
        attemptedCount++;
        const r = await verifyDoi(src, options);
        src.httpStatus = r.status;
        src.checkedAt = now;
        src.retractionStatus = r.retractionStatus;
        src.registryChecks = r.checks;
        src.author = r.author ?? src.author;
        src.publishedAt = r.year ?? src.publishedAt;
        src.rationale = r.note;

        const registryEvidenceRefs = r.checks.map((c) => ({
          label: `${c.registry === 'crossref' ? 'Crossref' : 'OpenAlex'} (${c.outcome}${c.httpStatus ? ` · HTTP ${c.httpStatus}` : ''})`,
          kind: 'live_registry' as const,
          target: c.url,
          excerpt: c.detail,
        }));

        if (r.retractionStatus === 'retracted') {
          // State A: Confirmed Retraction / Withdrawal (B-DOI-01, A04, R06)
          succeededCount++;
          src.verifiedLive = true;
          src.retracted = true;
          src.tier = 'S4_broken_or_fabricated';
          src.sourceState = 'source_retracted_or_invalid';
          src.echoRisk = 'high';
          report.annotations.push({
            id: `ann_live_${stableHash(`doi:retracted:${src.target}`)}`,
            ruleId: 'rule:live-retraction-check',
            title: `引用了已被撤稿/撤回的论文（Retracted）：${r.canonicalTitle?.slice(0, 44) ?? src.label}`,
            marginNote: '🚨 撤稿论文警报（状态 A）：公开学术库已标记此文撤稿/撤回',
            status: 'conflict',
            severity: 'blocker',
            category: 'citation',
            origin: 'live_verifier',
            verificationLayer: 'L2_live_public',
            sourceTier: 'S4_broken_or_fabricated',
            sourceState: 'source_retracted_or_invalid',
            verificationRecord: {
              checkedAt: now,
              method: 'public_registry',
              actor: 'verimark:crossref+openalex',
              state: 'source_retracted_or_invalid',
              note: r.note,
            },
            citationVerified: false,
            anchor,
            explanation: r.note,
            evidenceRefs: registryEvidenceRefs.length > 0 ? registryEvidenceRefs : [{ label: '撤稿状态记录', kind: 'live_registry', target: src.target }],
            suggestedQueries: [],
            rewriteOptions: [],
            createdAt: now,
          });
        } else if (r.sourceConflict) {
          // State C (B-DOI-06): Dual-source conflict -> MUST escalate to human review, NEVER PASS!
          failedCount++;
          src.verifiedLive = false;
          src.tier = 'S3_anonymous_echo';
          src.sourceState = 'source_conflicts';
          src.echoRisk = 'high';
          report.annotations.push({
            id: `ann_live_${stableHash(`doi:conflict:${src.target}`)}`,
            ruleId: 'rule:live-retraction-conflict',
            title: `DOI 撤稿状态双源冲突（需人工确认）：${r.canonicalTitle?.slice(0, 40) ?? src.label}`,
            marginNote: '⚠️ Crossref 与 OpenAlex 撤稿状态不一致（状态 C）：交由人工核对原页',
            status: 'unknown',
            severity: 'high',
            category: 'citation',
            origin: 'live_verifier',
            verificationLayer: 'L2_live_public',
            sourceTier: 'S3_anonymous_echo',
            sourceState: 'source_conflicts',
            verificationRecord: {
              checkedAt: now,
              method: 'public_registry',
              actor: 'verimark:crossref+openalex',
              state: 'source_conflicts',
              note: r.note,
            },
            citationVerified: false,
            anchor,
            explanation: r.note,
            evidenceRefs: registryEvidenceRefs,
            suggestedQueries: [],
            rewriteOptions: [],
            createdAt: now,
          });
        } else if (r.retractionStatus === 'expression_of_concern') {
          succeededCount++;
          src.verifiedLive = true;
          src.tier = 'S3_anonymous_echo';
          src.sourceState = 'source_exists';
          src.echoRisk = 'high';
          report.annotations.push({
            id: `ann_live_${stableHash(`doi:eoc:${src.target}`)}`,
            ruleId: 'rule:live-retraction-check',
            title: `引文存在出版商关注声明（Expression of Concern）：${r.canonicalTitle?.slice(0, 40) ?? src.label}`,
            marginNote: '⚠️ 出版商关注声明（EoC）：存在学术争议风险，请人工复核',
            status: 'unverified',
            severity: 'high',
            category: 'citation',
            origin: 'live_verifier',
            verificationLayer: 'L2_live_public',
            sourceTier: 'S3_anonymous_echo',
            sourceState: 'source_exists',
            verificationRecord: {
              checkedAt: now,
              method: 'public_registry',
              actor: 'verimark:crossref+openalex',
              state: 'source_exists',
              note: r.note,
            },
            citationVerified: false,
            anchor,
            explanation: r.note,
            evidenceRefs: registryEvidenceRefs,
            suggestedQueries: [],
            rewriteOptions: [],
            createdAt: now,
          });
        } else if (r.retractionStatus === 'not_found') {
          // B-DOI-03: Confirmed 404 across both registries
          succeededCount++;
          src.verifiedLive = true;
          src.tier = 'S4_broken_or_fabricated';
          src.sourceState = 'source_retracted_or_invalid';
          src.echoRisk = 'high';
          report.annotations.push({
            id: `ann_live_${stableHash(`doi:404:${src.target}`)}`,
            ruleId: 'rule:live-citation-check',
            title: `DOI 不存在或无效（Crossref 与 OpenAlex 均 404）：${src.label}`,
            marginNote: '🚨 双源均查无此 DOI（404）：高度疑似无效或 AI 编造文献',
            status: 'conflict',
            severity: 'blocker',
            category: 'citation',
            origin: 'live_verifier',
            verificationLayer: 'L2_live_public',
            sourceTier: 'S4_broken_or_fabricated',
            sourceState: 'source_retracted_or_invalid',
            verificationRecord: {
              checkedAt: now,
              method: 'public_registry',
              actor: 'verimark:crossref+openalex',
              state: 'source_retracted_or_invalid',
              note: r.note,
            },
            citationVerified: false,
            anchor,
            explanation: r.note,
            evidenceRefs: registryEvidenceRefs,
            suggestedQueries: [],
            rewriteOptions: [],
            createdAt: now,
          });
        } else if (r.retractionStatus === 'no_retraction_found') {
          // State B (B-DOI-02): Verified existence + explicit retraction-capable status showing no retraction
          succeededCount++;
          src.verifiedLive = true;
          src.retracted = false;
          src.tier = 'S0_primary';
          src.sourceState = 'source_exists';
          src.echoRisk = 'low';
          report.annotations.push({
            id: `ann_live_${stableHash(`doi:ok:${src.target}`)}`,
            ruleId: 'rule:live-citation-check',
            title: `来源存在且未发现撤稿记录（已查 Crossref/OpenAlex）：${r.canonicalTitle?.slice(0, 44) ?? src.label}`,
            marginNote: `✅ 来源存在且当前未见撤稿记录（请复核内容支持关系）：${(r.canonicalTitle ?? src.label).slice(0, 26)}`,
            status: 'verified',
            severity: 'info',
            category: 'citation',
            origin: 'live_verifier',
            verificationLayer: 'L2_live_public',
            sourceTier: 'S0_primary',
            sourceState: 'source_exists',
            verificationRecord: {
              checkedAt: now,
              method: 'public_registry',
              actor: 'verimark:crossref+openalex',
              state: 'source_exists',
              note: r.note,
            },
            citationVerified: true,
            anchor,
            explanation: r.note,
            evidenceRefs: registryEvidenceRefs.length > 0 ? registryEvidenceRefs : [{ label: src.label, kind: 'live_registry', target: src.target }],
            suggestedQueries: [],
            rewriteOptions: [],
            createdAt: now,
          });
        } else if (r.missingRetractionField && r.workExists) {
          // State C (B-DOI-07): Work exists in registry, BUT neither registry provided explicit retraction status fields -> NEVER infer "not retracted"!
          failedCount++;
          src.verifiedLive = true;
          src.tier = 'S0_primary';
          src.sourceState = 'source_exists';
          src.echoRisk = 'medium';
          report.annotations.push({
            id: `ann_live_${stableHash(`doi:exists_only:${src.target}`)}`,
            ruleId: 'rule:live-citation-check',
            title: `来源存在（撤稿状态字段缺失，无法确认未撤稿）：${r.canonicalTitle?.slice(0, 42) ?? src.label}`,
            marginNote: `📎 条目存在但缺少撤稿状态字段（状态 C）：不得推断为未撤稿`,
            status: 'verified',
            severity: 'info',
            category: 'citation',
            origin: 'live_verifier',
            verificationLayer: 'L2_live_public',
            sourceTier: 'S0_primary',
            sourceState: 'source_exists',
            verificationRecord: {
              checkedAt: now,
              method: 'public_registry',
              actor: 'verimark:crossref+openalex',
              state: 'source_exists',
              note: r.note,
            },
            citationVerified: true,
            anchor,
            explanation: r.note,
            evidenceRefs: registryEvidenceRefs,
            suggestedQueries: [],
            rewriteOptions: [],
            createdAt: now,
          });
          report.annotations.push({
            id: `ann_live_${stableHash(`doi:no_ret_field:${src.target}`)}`,
            ruleId: 'rule:live-retraction-unverifiable',
            title: `无法确认是否撤稿（来源未提供明确撤稿状态字段）：${src.label}`,
            marginNote: '❔ 状态 C（无法核实）：公开库未提供撤稿字段，不得推断为未撤稿',
            status: 'unknown',
            severity: 'medium',
            category: 'citation',
            origin: 'live_verifier',
            verificationLayer: 'L2_live_public',
            sourceTier: 'S0_primary',
            sourceState: 'unreachable',
            verificationRecord: {
              checkedAt: now,
              method: 'public_registry',
              actor: 'verimark:crossref+openalex',
              state: 'unreachable',
              note: r.note,
            },
            citationVerified: false,
            anchor,
            explanation: r.note,
            evidenceRefs: registryEvidenceRefs,
            suggestedQueries: [],
            rewriteOptions: [],
            createdAt: now,
          });
        } else {
          // State C (B-DOI-05): Timeout / DNS block / network error / partial probe failure -> MUST emit unknown annotation, NEVER collapse to PASS!
          failedCount++;
          src.verifiedLive = false;
          src.sourceState = 'unreachable';
          report.annotations.push({
            id: `ann_live_${stableHash(`doi:unverifiable:${src.target}`)}`,
            ruleId: 'rule:live-verification-incomplete',
            title: `DOI 撤稿状态无法核实（外部服务超时/受限，状态 C）：${src.label}`,
            marginNote: '❔ 状态 C（无法核实）：外部学术库不可达或超时，绝不折叠为通过',
            status: 'unknown',
            severity: r.workExists ? 'medium' : 'high',
            category: 'citation',
            origin: 'live_verifier',
            verificationLayer: 'L2_live_public',
            sourceTier: src.tier,
            sourceState: 'unreachable',
            verificationRecord: {
              checkedAt: now,
              method: 'public_registry',
              actor: 'verimark:crossref+openalex',
              state: 'unreachable',
              note: r.note,
            },
            citationVerified: false,
            anchor,
            explanation: r.note,
            evidenceRefs: registryEvidenceRefs,
            suggestedQueries: [],
            rewriteOptions: [],
            createdAt: now,
          });
        }
      } else if (src.kind === 'arxiv') {
        attemptedCount++;
        const r = await verifyArxiv(src, options);
        src.httpStatus = r.status;
        src.checkedAt = now;
        if (r.ok) {
          succeededCount++;
          src.verifiedLive = true;
          src.tier = 'S0_primary';
          src.sourceState = 'source_exists';
          src.echoRisk = 'low';
          src.rationale = r.note;
          report.annotations.push({
            id: `ann_live_${stableHash(`arxiv:ok:${src.target}`)}`,
            ruleId: 'rule:live-citation-check',
            title: `来源存在 · arXiv 命中预印本：${r.canonicalTitle?.slice(0, 48) ?? src.label}`,
            marginNote: `✅ arXiv 存在（预印本未经同行评审，请核对内容支持关系）`,
            status: 'verified',
            severity: 'info',
            category: 'citation',
            origin: 'live_verifier',
            verificationLayer: 'L2_live_public',
            sourceTier: 'S0_primary',
            sourceState: 'source_exists',
            verificationRecord: {
              checkedAt: now,
              method: 'public_registry',
              actor: 'verimark:arxiv',
              state: 'source_exists',
              note: r.note,
            },
            citationVerified: true,
            anchor,
            explanation: r.note,
            evidenceRefs: [{ label: src.label, kind: 'live_registry', target: src.target }],
            suggestedQueries: [],
            rewriteOptions: [],
            createdAt: now,
          });
        } else if (r.status === 404) {
          succeededCount++;
          src.verifiedLive = true;
          src.tier = 'S4_broken_or_fabricated';
          src.sourceState = 'source_retracted_or_invalid';
          src.echoRisk = 'high';
          src.rationale = r.note;
          report.annotations.push({
            id: `ann_live_${stableHash(`arxiv:404:${src.target}`)}`,
            ruleId: 'rule:live-citation-check',
            title: `arXiv 官方库查无此编号：${src.label}`,
            marginNote: '🚨 arXiv 查无此预印本：疑似编造或编号写错',
            status: 'conflict',
            severity: 'blocker',
            category: 'citation',
            origin: 'live_verifier',
            verificationLayer: 'L2_live_public',
            sourceTier: 'S4_broken_or_fabricated',
            sourceState: 'source_retracted_or_invalid',
            verificationRecord: {
              checkedAt: now,
              method: 'public_registry',
              actor: 'verimark:arxiv',
              state: 'source_retracted_or_invalid',
              note: r.note,
            },
            citationVerified: false,
            anchor,
            explanation: r.note,
            evidenceRefs: [{ label: 'arXiv API 查验', kind: 'live_registry', target: src.target }],
            suggestedQueries: [],
            rewriteOptions: [],
            createdAt: now,
          });
        } else {
          failedCount++;
          src.sourceState = 'unreachable';
          src.rationale = r.note;
          report.annotations.push({
            id: `ann_live_${stableHash(`arxiv:fail:${src.target}`)}`,
            ruleId: 'rule:live-verification-incomplete',
            title: `arXiv 外部核验失败（无法核实）：${src.label}`,
            marginNote: '❔ arXiv 接口不可达或超时，无法确认条目真实性',
            status: 'unknown',
            severity: 'medium',
            category: 'citation',
            origin: 'live_verifier',
            verificationLayer: 'L2_live_public',
            sourceTier: src.tier,
            sourceState: 'unreachable',
            verificationRecord: {
              checkedAt: now,
              method: 'public_registry',
              actor: 'verimark:arxiv',
              state: 'unreachable',
              note: r.note,
            },
            citationVerified: false,
            anchor,
            explanation: r.note,
            evidenceRefs: [{ label: src.label, kind: 'live_registry', target: src.target }],
            suggestedQueries: [],
            rewriteOptions: [],
            createdAt: now,
          });
        }
      } else if (src.kind === 'bibliography_entry') {
        attemptedCount++;
        const r = await verifyBibliographyEntry(src, options);
        src.checkedAt = now;
        if (r.ok) {
          succeededCount++;
          src.verifiedLive = true;
          src.tier = 'S0_primary';
          src.sourceState = 'source_exists';
          src.echoRisk = 'low';
          src.rationale = r.note;
          report.annotations.push({
            id: `ann_live_${stableHash(`bib:ok:${src.target}`)}`,
            ruleId: 'rule:live-citation-check',
            title: `来源存在 · OpenAlex 命中参考文献：${r.canonicalTitle?.slice(0, 46) ?? src.label}`,
            marginNote: `✅ 来源存在（OpenAlex 命中 · ${r.year ?? '年份见原页'}，请复核支持关系）`,
            status: 'verified',
            severity: 'info',
            category: 'citation',
            origin: 'live_verifier',
            verificationLayer: 'L2_live_public',
            sourceTier: 'S0_primary',
            sourceState: 'source_exists',
            verificationRecord: {
              checkedAt: now,
              method: 'public_registry',
              actor: 'verimark:openalex',
              state: 'source_exists',
              note: r.note,
            },
            citationVerified: true,
            anchor,
            explanation: r.note,
            evidenceRefs: r.doiUrl ? [{ label: r.doiUrl, kind: 'live_registry', target: r.doiUrl }] : [],
            suggestedQueries: [],
            rewriteOptions: [],
            createdAt: now,
          });
        } else if (r.retracted) {
          succeededCount++;
          src.verifiedLive = true;
          src.retracted = true;
          src.retractionStatus = 'retracted';
          src.tier = 'S4_broken_or_fabricated';
          src.sourceState = 'source_retracted_or_invalid';
          src.echoRisk = 'high';
          src.rationale = r.note;
          report.annotations.push({
            id: `ann_live_${stableHash(`bib:retracted:${src.target}`)}`,
            ruleId: 'rule:live-retraction-check',
            title: `引用了已被撤稿的参考文献（Retracted）：${r.canonicalTitle?.slice(0, 42) ?? src.label}`,
            marginNote: '🚨 撤稿论文警报（Retracted）：OpenAlex 标记该文献已撤稿',
            status: 'conflict',
            severity: 'blocker',
            category: 'citation',
            origin: 'live_verifier',
            verificationLayer: 'L2_live_public',
            sourceTier: 'S4_broken_or_fabricated',
            sourceState: 'source_retracted_or_invalid',
            verificationRecord: {
              checkedAt: now,
              method: 'public_registry',
              actor: 'verimark:openalex',
              state: 'source_retracted_or_invalid',
              note: r.note,
            },
            citationVerified: false,
            anchor,
            explanation: r.note,
            evidenceRefs: r.doiUrl ? [{ label: r.doiUrl, kind: 'live_registry', target: r.doiUrl }] : [],
            suggestedQueries: [],
            rewriteOptions: [],
            createdAt: now,
          });
        } else if (r.blocked) {
          failedCount++;
          src.sourceState = 'unreachable';
          src.rationale = r.note;
          report.annotations.push({
            id: `ann_live_${stableHash(`bib:blocked:${src.target}`)}`,
            ruleId: 'rule:live-verification-incomplete',
            title: `参考文献联网查证受阻（无法核实）：${src.label}`,
            marginNote: '❔ OpenAlex 探测被安全策略拦截或受阻',
            status: 'unknown',
            severity: 'medium',
            category: 'citation',
            origin: 'live_verifier',
            verificationLayer: 'L2_live_public',
            sourceTier: src.tier,
            sourceState: 'unreachable',
            verificationRecord: {
              checkedAt: now,
              method: 'public_registry',
              actor: 'verimark:openalex',
              state: 'unreachable',
              note: r.note,
            },
            citationVerified: false,
            anchor,
            explanation: r.note,
            evidenceRefs: [],
            suggestedQueries: [],
            rewriteOptions: [],
            createdAt: now,
          });
        } else {
          succeededCount++;
          src.verifiedLive = true;
          src.tier = 'S4_broken_or_fabricated';
          src.sourceState = 'unreachable';
          src.echoRisk = 'high';
          src.rationale = r.note;
          report.annotations.push({
            id: `ann_live_${stableHash(`bib:miss:${src.target}`)}`,
            ruleId: 'rule:live-citation-check',
            title: `公开学术库未检出匹配文献：${src.label}`,
            marginNote: '⚠️ OpenAlex 查无匹配论文：请现场抽查是否 AI 编造或未收录文献',
            status: 'unverified',
            severity: 'high',
            category: 'citation',
            origin: 'live_verifier',
            verificationLayer: 'L2_live_public',
            sourceTier: 'S4_broken_or_fabricated',
            sourceState: 'unreachable',
            verificationRecord: {
              checkedAt: now,
              method: 'public_registry',
              actor: 'verimark:openalex',
              state: 'unreachable',
              note: r.note,
            },
            citationVerified: false,
            anchor,
            explanation: r.note,
            evidenceRefs: [],
            suggestedQueries: [],
            rewriteOptions: [],
            createdAt: now,
          });
        }
      } else if (src.kind === 'url' || src.kind === 'document_host') {
        attemptedCount++;
        const r = await verifyWebUrl(src, options);
        src.httpStatus = r.status;
        src.checkedAt = now;
        if (r.ok) {
          succeededCount++;
          src.verifiedLive = true;
          src.sourceState = 'source_exists';
          src.author = r.author ?? src.author;
          src.publishedAt = r.publishedAt ?? src.publishedAt;
          src.rationale = r.note;
          // Upgrade any unchecked citation annotation that referenced this URL (honestly marking source_exists, NOT claiming semantic support!)
          for (const ann of report.annotations) {
            if (ann.evidenceRefs.some((ref) => ref.target === src.target)) {
              ann.citationVerified = true;
              ann.sourceState = 'source_exists';
              ann.verificationLayer = 'L2_live_public';
              ann.verificationRecord = {
                checkedAt: now,
                method: 'http_probe',
                actor: 'verimark:http-probe',
                state: 'source_exists',
                note: r.note,
              };
              ann.title = '来源可达（L2 实查存在 · 请复核内容是否支持原文）';
              ann.marginNote = `✅ 来源存在（HTTP ${r.status} · 请核对原页支撑关系）：${(r.title ?? src.label).slice(0, 26)}`;
            }
          }
        } else if (r.blocked) {
          failedCount++;
          src.verifiedLive = false;
          src.sourceState = 'unreachable';
          src.rationale = r.note;
          report.annotations.push({
            id: `ann_live_${stableHash(`url:blocked:${src.target}`)}`,
            ruleId: 'rule:live-citation-check',
            title: `外部链接触发安全策略拦截：${src.domain ?? src.label}`,
            marginNote: '🛡️ 防 SSRF 安全策略已拦截该链接或其重定向目标',
            status: 'unknown',
            severity: 'medium',
            category: 'citation',
            origin: 'live_verifier',
            verificationLayer: 'L2_live_public',
            sourceTier: src.tier,
            sourceState: 'unreachable',
            verificationRecord: {
              checkedAt: now,
              method: 'http_probe',
              actor: 'verimark:ssrf-guard',
              state: 'unreachable',
              note: r.note,
            },
            citationVerified: false,
            anchor,
            explanation: r.note,
            evidenceRefs: [{ label: src.target, kind: 'url', target: src.target }],
            suggestedQueries: [],
            rewriteOptions: [],
            createdAt: now,
          });
        } else if (r.status && r.status >= 400) {
          succeededCount++;
          src.verifiedLive = true;
          src.tier = 'S4_broken_or_fabricated';
          src.sourceState = 'source_retracted_or_invalid';
          src.echoRisk = 'high';
          src.rationale = r.note;
          report.annotations.push({
            id: `ann_live_${stableHash(`url:dead:${src.target}`)}`,
            ruleId: 'rule:live-citation-check',
            title: `外部出处链接失效（HTTP ${r.status}）：${src.domain ?? src.label}`,
            marginNote: `🚨 死链（HTTP ${r.status}）：出处无法打开，防 AI 编造 URL`,
            status: 'conflict',
            severity: 'high',
            category: 'citation',
            origin: 'live_verifier',
            verificationLayer: 'L2_live_public',
            sourceTier: 'S4_broken_or_fabricated',
            sourceState: 'source_retracted_or_invalid',
            verificationRecord: {
              checkedAt: now,
              method: 'http_probe',
              actor: 'verimark:http-probe',
              state: 'source_retracted_or_invalid',
              note: r.note,
            },
            citationVerified: false,
            anchor,
            explanation: r.note,
            evidenceRefs: [{ label: src.target, kind: 'url', target: src.target }],
            suggestedQueries: [],
            rewriteOptions: [],
            createdAt: now,
          });
        } else {
          failedCount++;
          src.sourceState = 'unreachable';
          src.rationale = r.note;
          report.annotations.push({
            id: `ann_live_${stableHash(`url:timeout:${src.target}`)}`,
            ruleId: 'rule:live-verification-incomplete',
            title: `外部链接探测超时或网络受限（无法核实）：${src.domain ?? src.label}`,
            marginNote: '❔ 外部链接探测失败（状态 C）：无法确认存活状态',
            status: 'unknown',
            severity: 'medium',
            category: 'citation',
            origin: 'live_verifier',
            verificationLayer: 'L2_live_public',
            sourceTier: src.tier,
            sourceState: 'unreachable',
            verificationRecord: {
              checkedAt: now,
              method: 'http_probe',
              actor: 'verimark:http-probe',
              state: 'unreachable',
              note: r.note,
            },
            citationVerified: false,
            anchor,
            explanation: r.note,
            evidenceRefs: [{ label: src.target, kind: 'url', target: src.target }],
            suggestedQueries: [],
            rewriteOptions: [],
            createdAt: now,
          });
        }
      }
    } catch {
      failedCount++;
      src.sourceState = 'unreachable';
      if (src.kind === 'doi') src.retractionStatus = 'unverifiable';
      src.checkedAt = now;
      src.rationale = `${src.rationale}（L2 联网探测异常或超时，未能完成线上复核）`;
      report.annotations.push({
        id: `ann_live_${stableHash(`err:${src.target}`)}`,
        ruleId: 'rule:live-verification-incomplete',
        title: `外部信源联网核验异常（无法核实）：${src.label}`,
        marginNote: '❔ 联网核验异常（状态 C）：不得折叠为通过',
        status: 'unknown',
        severity: 'high',
        category: 'citation',
        origin: 'live_verifier',
        verificationLayer: 'L2_live_public',
        sourceTier: src.tier,
        sourceState: 'unreachable',
        citationVerified: false,
        anchor: {
          anchorId: `anc_${stableHash(src.target)}`,
          filePath: src.filePath ?? parsedDocs[0]?.path ?? 'document',
          blockIndex: 0,
          lineStart: src.line ?? 1,
          lineEnd: src.line ?? 1,
          charStart: 0,
          charEnd: src.target.length,
          prefix: '',
          exactQuote: src.target,
          suffix: '',
        },
        explanation: src.rationale,
        evidenceRefs: [],
        suggestedQueries: [],
        rewriteOptions: [],
        createdAt: now,
      });
    }
  }

  report.coverage.liveVerificationUsed = true;
  report.coverage.liveCheckedSources = attemptedCount;
  report.coverage.liveSucceededSources = succeededCount;
  report.coverage.liveFailedSources = failedCount;

  // CRITICAL (§4.4):
  // 1) ONLY clear general offline coverage-insufficiency-guard when probes actually succeeded with zero unverifiable failures!
  // 2) Once every academic DOI has actually been probed live (and replaced by live retracted / 404 / verified / State C unknown annotations),
  //    clear the stale offline "请加 --verify-live" wording so --verify-live runs never emit contradictory offline prompts.
  const remainingUncheckedDois = report.sourceEvaluations.filter(
    (s) => s.kind === 'doi' && s.retractionStatus === 'not_checked'
  ).length;
  if (succeededCount > 0 && failedCount === 0) {
    report.annotations = report.annotations.filter(
      (a) => a.ruleId !== 'rule:coverage-insufficiency-guard'
    );
  } else if (remainingUncheckedDois === 0) {
    report.annotations = report.annotations.filter(
      (a) => !(a.ruleId === 'rule:coverage-insufficiency-guard' && a.title.includes('学术 DOI 尚未执行在线撤稿核验'))
    );
  }

  report.coverage.checkedScopes.push(
    `L2 公开库联网实查（尝试 ${attemptedCount} 条：完成 ${succeededCount} 条，无法核实/失败 ${failedCount} 条；启用 Crossref + OpenAlex 独立双源与逐跳防 SSRF 校验，零 API Key）`
  );
  report.coverage.uncheckedBlindSpots = report.coverage.uncheckedBlindSpots.filter(
    (b) =>
      !b.includes('未开启 L2') &&
      !b.includes('未开启实时联网检索') &&
      !b.includes('尚未执行免费公开库联网查证')
  );
  if (failedCount > 0) {
    report.coverage.uncheckedBlindSpots.push(
      `L2 联网实查中有 ${failedCount} 条外部来源处于「无法核实（状态 C）」（超时、网络受限、缺少撤稿字段或双源冲突），已保留人工复核要求，绝不折叠为通过。`
    );
  }
  report.coverage.uncheckedBlindSpots.push(
    'L2 联网实查仅核验学术条目真实存在与网页可达性（source_exists，含撤稿记录检查），不替代人工通读原页核对内容是否支持原文主张（source_supports）。'
  );

  const genreResult = detectDocumentGenre(parsedDocs, report.profile.id, report.scholarSummary.genre);
  report.scholarSummary = buildScholarSummary({
    profileId: report.profile.id,
    docs: parsedDocs,
    genreResult,
    annotations: report.annotations,
    sources: report.sourceEvaluations,
    exemptedLiterarySentences: report.coverage.exemptedLiterarySentences,
  });

  const recomputed = computeCountsAndVerdict(report.annotations);
  report.counts = recomputed.counts;
  report.verdict = recomputed.verdict;
  report.verdictSummary = recomputed.verdictSummary;
  return report;
}
