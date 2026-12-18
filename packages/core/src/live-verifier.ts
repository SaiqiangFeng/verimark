import { detectDocumentGenre } from './genre.js';
import { buildTextAnchor, parseDocument, stableHash } from './parser.js';
import { buildScholarSummary } from './scholar-notes.js';
import { DEFAULT_USER_AGENT, safeFetchPublic, type HostIpResolver } from './security.js';
import { computeCountsAndVerdict } from './verdict.js';
import type {
  InputDocument,
  InspectionReport,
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

async function verifyDoi(
  src: SourceEvaluation,
  options: LiveVerifyOptions
): Promise<{
  ok: boolean;
  retracted?: boolean;
  blocked?: boolean;
  status?: number;
  canonicalTitle?: string;
  year?: string;
  author?: string;
  note: string;
}> {
  const doi = src.target.replace(/^https?:\/\/doi\.org\//i, '').trim();
  const res = await safeFetchPublic(`https://api.crossref.org/works/${encodeURIComponent(doi)}`, {
    timeoutMs: options.timeoutMs ?? 7000,
    maxRedirects: options.maxRedirects ?? 3,
    maxResponseBytes: options.maxResponseBytes ?? 512_000,
    accept: 'application/json',
    userAgent: DEFAULT_USER_AGENT,
    resolveHostIps: options.resolveHostIps,
    fetchImpl: options.fetchImpl,
  });

  if (res.blockedReason) {
    return { ok: false, blocked: true, status: res.status, note: res.error ?? '请求被安全策略拦截。' };
  }
  if (res.status === 404) {
    return {
      ok: false,
      status: 404,
      note: `Crossref 官方 DOI 注册库返回 404，查无 ${doi}。高度疑似 AI 编造假 DOI 或拼写错误。`,
    };
  }
  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      note: res.error ?? `Crossref 返回 HTTP ${res.status}，暂无法确认。`,
    };
  }

  let data: {
    message?: {
      title?: string[];
      author?: Array<{ family?: string; given?: string }>;
      issued?: { 'date-parts'?: number[][] };
      'container-title'?: string[];
      'update-to'?: Array<{ type?: string; label?: string }>;
      'updated-by'?: Array<{ type?: string; label?: string; source?: string }>;
      assertion?: Array<{ name?: string; label?: string; value?: string }>;
      relation?: Record<string, unknown>;
    };
  };
  try {
    data = JSON.parse(res.text);
  } catch {
    return { ok: false, status: res.status, note: 'Crossref 返回非 JSON 内容，暂无法解析。' };
  }

  const msg = data.message;
  const title = msg?.title?.[0];
  const author = msg?.author?.[0] ? `${msg.author[0].given ?? ''} ${msg.author[0].family ?? ''}`.trim() : undefined;
  const year = msg?.issued?.['date-parts']?.[0]?.[0]?.toString();
  const venue = msg?.['container-title']?.[0];

  const isRetractedByCrossref =
    Boolean(msg?.relation && ('is-retracted-by' in msg.relation || 'is-retraction-of' in msg.relation)) ||
    Boolean(msg?.['updated-by']?.some((u) => /retract/i.test(`${u.type ?? ''} ${u.label ?? ''}`))) ||
    Boolean(msg?.['update-to']?.some((u) => /retract/i.test(`${u.type ?? ''} ${u.label ?? ''}`))) ||
    Boolean(msg?.assertion?.some((a) => /retract/i.test(`${a.name ?? ''} ${a.label ?? ''} ${a.value ?? ''}`))) ||
    Boolean(title && /(?:^retracted[:\s]|\bretracted\b|撤稿)/i.test(title));

  if (isRetractedByCrossref) {
    return {
      ok: false,
      retracted: true,
      status: 200,
      canonicalTitle: title,
      year,
      author,
      note: `🚨 Crossref 标记该论文已被撤稿（Retracted）：「${title ?? doi}」${venue ? `（${venue}）` : ''}。请立即移除或说明撤稿背景，切勿当作有效依据。`,
    };
  }

  // Secondary retraction cross-check via OpenAlex DOI endpoint (catches retractions absent from Crossref metadata)
  try {
    const oaRes = await safeFetchPublic(
      `https://api.openalex.org/works/https://doi.org/${encodeURIComponent(doi)}?select=id,doi,title,is_retracted,publication_year`,
      {
        timeoutMs: Math.min(4500, options.timeoutMs ?? 7000),
        maxRedirects: options.maxRedirects ?? 3,
        maxResponseBytes: Math.min(128_000, options.maxResponseBytes ?? 512_000),
        accept: 'application/json',
        userAgent: DEFAULT_USER_AGENT,
        resolveHostIps: options.resolveHostIps,
        fetchImpl: options.fetchImpl,
      }
    );
    if (oaRes.ok && oaRes.text) {
      const oaData = JSON.parse(oaRes.text) as { is_retracted?: boolean; title?: string };
      if (oaData.is_retracted === true) {
        return {
          ok: false,
          retracted: true,
          status: 200,
          canonicalTitle: title ?? oaData.title,
          year,
          author,
          note: `🚨 OpenAlex 交叉核查标记该 DOI 论文已被撤稿（is_retracted=true）：「${title ?? oaData.title ?? doi}」${venue ? `（${venue}）` : ''}。请立即移除或说明撤稿背景，切勿当作有效依据。`,
        };
      }
    }
  } catch {
    // OpenAlex fallback is strictly best-effort; do not fail a valid Crossref hit on transient errors.
  }

  return {
    ok: true,
    retracted: false,
    status: 200,
    canonicalTitle: title,
    year,
    author,
    note: `Crossref 实查命中（仅证实文献存在，请人工复核是否支持正文观点）：「${title ?? doi}」${venue ? `（${venue}${year ? `, ${year}` : ''}）` : year ? `（${year}）` : ''}`,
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
 * Verifies DOIs (Crossref + retraction checks), arXiv preprints, unlinked bibliography entries (OpenAlex + retraction checks),
 * and external URLs via SSRF-hardened manual-redirect & DNS-IP-validated probes.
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

  const targets = report.sourceEvaluations
    .filter((s) => s.kind !== 'vague_attribution')
    .slice(0, maxChecks);

  let checkedCount = 0;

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

      if (src.kind === 'doi') {
        checkedCount++;
        const r = await verifyDoi(src, options);
        src.httpStatus = r.status;
        src.checkedAt = now;
        if (r.ok) {
          src.verifiedLive = true;
          src.tier = 'S0_primary';
          src.sourceState = 'source_exists';
          src.echoRisk = 'low';
          src.author = r.author ?? src.author;
          src.publishedAt = r.year ?? src.publishedAt;
          src.rationale = r.note;
          report.annotations.push({
            id: `ann_live_${stableHash(`doi:ok:${src.target}`)}`,
            ruleId: 'rule:live-citation-check',
            title: `来源存在 · Crossref 命中 DOI：${r.canonicalTitle?.slice(0, 48) ?? src.label}`,
            marginNote: `✅ 来源存在（Crossref 命中，请复核内容支持关系）：${(r.canonicalTitle ?? src.label).slice(0, 28)}`,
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
              actor: 'verimark:crossref',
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
        } else if (r.retracted) {
          src.verifiedLive = true;
          src.retracted = true;
          src.tier = 'S4_broken_or_fabricated';
          src.sourceState = 'source_retracted_or_invalid';
          src.echoRisk = 'high';
          src.rationale = r.note;
          report.annotations.push({
            id: `ann_live_${stableHash(`doi:retracted:${src.target}`)}`,
            ruleId: 'rule:live-retraction-check',
            title: `引用了已被撤稿的论文（Retracted）：${r.canonicalTitle?.slice(0, 44) ?? src.label}`,
            marginNote: '🚨 撤稿论文警报（Retracted）：Crossref 标记此文已撤稿',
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
              actor: 'verimark:crossref',
              state: 'source_retracted_or_invalid',
              note: r.note,
            },
            citationVerified: false,
            anchor,
            explanation: r.note,
            evidenceRefs: [{ label: 'Crossref 撤稿状态记录', kind: 'live_registry', target: src.target }],
            suggestedQueries: [],
            rewriteOptions: [],
            createdAt: now,
          });
        } else if (r.status === 404) {
          src.verifiedLive = true;
          src.tier = 'S4_broken_or_fabricated';
          src.sourceState = 'source_retracted_or_invalid';
          src.echoRisk = 'high';
          src.rationale = r.note;
          report.annotations.push({
            id: `ann_live_${stableHash(`doi:404:${src.target}`)}`,
            ruleId: 'rule:live-citation-check',
            title: `疑似 AI 编造假 DOI（Crossref 404）：${src.label}`,
            marginNote: '🚨 Crossref 查无此 DOI（404）：高概率为 AI 幻觉文献',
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
              actor: 'verimark:crossref',
              state: 'source_retracted_or_invalid',
              note: r.note,
            },
            citationVerified: false,
            anchor,
            explanation: r.note,
            evidenceRefs: [{ label: 'Crossref 查验记录', kind: 'live_registry', target: src.target }],
            suggestedQueries: [],
            rewriteOptions: [],
            createdAt: now,
          });
        } else {
          src.sourceState = 'unreachable';
          src.rationale = r.note;
        }
      } else if (src.kind === 'arxiv') {
        checkedCount++;
        const r = await verifyArxiv(src, options);
        src.httpStatus = r.status;
        src.checkedAt = now;
        if (r.ok) {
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
          src.sourceState = 'unreachable';
          src.rationale = r.note;
        }
      } else if (src.kind === 'bibliography_entry') {
        checkedCount++;
        const r = await verifyBibliographyEntry(src, options);
        src.checkedAt = now;
        if (r.ok) {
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
          src.verifiedLive = true;
          src.retracted = true;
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
          src.sourceState = 'unreachable';
          src.rationale = r.note;
        } else {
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
        checkedCount++;
        const r = await verifyWebUrl(src, options);
        src.httpStatus = r.status;
        src.checkedAt = now;
        if (r.ok) {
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
          src.sourceState = 'unreachable';
          src.rationale = r.note;
        }
      }
    } catch {
      // Network timeout or DNS failure: stay honest, do not mark unreachable as fabricated!
      src.sourceState = 'unreachable';
      src.checkedAt = now;
      src.rationale = `${src.rationale}（L2 联网探测超时或网络受限，未能完成线上复核）`;
    }
  }

  report.coverage.liveVerificationUsed = true;
  report.coverage.liveCheckedSources = checkedCount;
  if (checkedCount > 0) {
    report.annotations = report.annotations.filter(
      (a) => a.ruleId !== 'rule:coverage-insufficiency-guard'
    );
  }
  report.coverage.checkedScopes.push(
    `L2 公开库联网实查（已核验 ${checkedCount} 条 DOI/arXiv/文献/URL，启用逐跳防 SSRF 校验，零 API Key）`
  );
  report.coverage.uncheckedBlindSpots = report.coverage.uncheckedBlindSpots.filter(
    (b) =>
      !b.includes('未开启 L2') &&
      !b.includes('未开启实时联网检索') &&
      !b.includes('尚未执行免费公开库联网查证')
  );
  report.coverage.uncheckedBlindSpots.push(
    'L2 联网实查仅核验学术条目真实存在与网页可达性（source_exists），不替代人工通读原页核对内容是否支持原文主张（source_supports）。'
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
