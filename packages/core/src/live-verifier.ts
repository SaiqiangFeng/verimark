import { buildTextAnchor, parseDocument, stableHash } from './parser.js';
import { detectDocumentGenre } from './genre.js';
import { buildScholarSummary } from './scholar-notes.js';
import type {
  AnnotationItem,
  InputDocument,
  InspectionReport,
  OverallVerdict,
  ReportCounts,
  SourceEvaluation,
} from './types.js';

export interface LiveVerifyOptions {
  /** Max external requests per verification run to stay polite and responsive. */
  maxChecks?: number;
  /** Timeout per HTTP request in milliseconds. */
  timeoutMs?: number;
}

const USER_AGENT = 'VeriMark/0.2 (+https://github.com/SaiqiangFeng/verimark)';

export function isSafePublicUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host === '[::1]' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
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

async function fetchWithTimeout(url: string, timeoutMs: number, accept = 'application/json'): Promise<Response> {
  return fetch(url, {
    headers: {
      'User-Agent': USER_AGENT,
      Accept: accept,
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(timeoutMs),
  });
}

async function verifyDoi(
  src: SourceEvaluation,
  timeoutMs: number
): Promise<{
  ok: boolean;
  retracted?: boolean;
  status?: number;
  canonicalTitle?: string;
  year?: string;
  author?: string;
  note: string;
}> {
  const doi = src.target.replace(/^https?:\/\/doi\.org\//i, '').trim();
  const res = await fetchWithTimeout(`https://api.crossref.org/works/${encodeURIComponent(doi)}`, timeoutMs);
  if (res.status === 404) {
    return {
      ok: false,
      status: 404,
      note: `Crossref 官方 DOI 注册库返回 404，查无 ${doi}。高度疑似 AI 编造假 DOI 或拼写错误。`,
    };
  }
  if (!res.ok) {
    return { ok: false, status: res.status, note: `Crossref 返回 HTTP ${res.status}，暂无法确认。` };
  }
  const data = (await res.json()) as {
    message?: {
      title?: string[];
      author?: Array<{ family?: string; given?: string }>;
      issued?: { 'date-parts'?: number[][] };
      'container-title'?: string[];
      'update-to'?: Array<{ type?: string; label?: string }>;
      relation?: Record<string, unknown>;
    };
  };
  const msg = data.message;
  const title = msg?.title?.[0];
  const author = msg?.author?.[0] ? `${msg.author[0].given ?? ''} ${msg.author[0].family ?? ''}`.trim() : undefined;
  const year = msg?.issued?.['date-parts']?.[0]?.[0]?.toString();
  const venue = msg?.['container-title']?.[0];

  const isRetracted =
    Boolean(msg?.relation && ('is-retracted-by' in msg.relation || 'is-retraction-of' in msg.relation)) ||
    Boolean(msg?.['update-to']?.some((u) => /retract/i.test(`${u.type ?? ''} ${u.label ?? ''}`))) ||
    Boolean(title && /^retracted[:\s]/i.test(title));

  if (isRetracted) {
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

  return {
    ok: true,
    retracted: false,
    status: 200,
    canonicalTitle: title,
    year,
    author,
    note: `Crossref 实查命中：「${title ?? doi}」${venue ? `（${venue}${year ? `, ${year}` : ''}）` : year ? `（${year}）` : ''}`,
  };
}

async function verifyArxiv(
  src: SourceEvaluation,
  timeoutMs: number
): Promise<{ ok: boolean; status?: number; canonicalTitle?: string; note: string }> {
  const id = src.target.replace(/^https?:\/\/arxiv\.org\/abs\//i, '').trim();
  const res = await fetchWithTimeout(
    `https://export.arxiv.org/api/query?id_list=${encodeURIComponent(id)}`,
    timeoutMs,
    'application/atom+xml'
  );
  if (!res.ok) {
    return { ok: false, status: res.status, note: `arXiv API 返回 HTTP ${res.status}，暂无法确认。` };
  }
  const xml = await res.text();
  const entryMatch = xml.match(/<entry>[\s\S]*?<title>([\s\S]*?)<\/title>/i);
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
    note: `arXiv 实查命中预印本：「${title}」（注意：预印本未经正式同行评审）`,
  };
}

async function verifyBibliographyEntry(
  src: SourceEvaluation,
  timeoutMs: number
): Promise<{ ok: boolean; retracted?: boolean; canonicalTitle?: string; doiUrl?: string; year?: string; note: string }> {
  const query = src.target
    .replace(/^\[?\d+\]?\.?\s*/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 140);
  if (query.length < 10) {
    return { ok: false, note: '参考文献信息过短，无法构造有效公开库检索。' };
  }

  const res = await fetchWithTimeout(
    `https://api.openalex.org/works?search=${encodeURIComponent(query)}&per-page=3`,
    timeoutMs
  );
  if (!res.ok) {
    return { ok: false, note: `OpenAlex 返回 HTTP ${res.status}，暂无法确认。` };
  }
  const data = (await res.json()) as {
    results?: Array<{
      title?: string;
      display_name?: string;
      doi?: string;
      publication_year?: number;
      is_retracted?: boolean;
    }>;
  };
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
        note: `OpenAlex 实查命中匹配文献：「${candTitle}」${cand.publication_year ? `（${cand.publication_year}）` : ''}`,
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
  timeoutMs: number
): Promise<{
  ok: boolean;
  status?: number;
  title?: string;
  author?: string;
  publishedAt?: string;
  note: string;
}> {
  if (!isSafePublicUrl(src.target)) {
    return { ok: false, note: 'URL 为非公开或内网地址，已由 SSRF 安全策略拦截。' };
  }
  const res = await fetchWithTimeout(src.target, timeoutMs, 'text/html,application/xhtml+xml,*/*;q=0.8');
  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      note: `目标链接不可达（HTTP ${res.status}），存在死链或 AI 编造 URL 风险。`,
    };
  }
  const text = (await res.text()).slice(0, 32000);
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
      title,
      note: `目标页面标题显示为失效页（「${title}」），疑似软 404 死链。`,
    };
  }

  return {
    ok: true,
    status: res.status,
    title,
    author,
    publishedAt,
    note: `链接可达（HTTP ${res.status}）${title ? `，页面标题：「${title}」` : ''}${author ? `，作者：${author}` : ''}。`,
  };
}

function recomputeReportMetrics(report: InspectionReport): void {
  const counts: ReportCounts = {
    verified: 0,
    unverified: 0,
    conflict: 0,
    inference: 0,
    unknown: 0,
    total: report.annotations.length,
    blockers: 0,
    high: 0,
    medium: 0,
    info: 0,
  };
  for (const a of report.annotations) {
    counts[a.status]++;
    if (a.severity === 'blocker') counts.blockers++;
    else if (a.severity === 'high') counts.high++;
    else if (a.severity === 'medium') counts.medium++;
    else counts.info++;
  }
  report.counts = counts;

  let verdict: OverallVerdict = 'PASS';
  let summary = '在当前已覆盖检查范围内未发现阻断性冲突或未核高危项。';
  if (counts.blockers > 0) {
    verdict = 'FAIL';
    summary = `检出 ${counts.blockers} 项阻断级冲突/硬伤（共 ${counts.conflict} 处冲突、${counts.unverified} 处缺出处）。建议修复或挂载非破坏性外骨骼补丁后再交付。`;
  } else if (counts.conflict > 0 || counts.unverified > 0 || counts.unknown > 0 || counts.high > 0) {
    verdict = 'NEEDS_HUMAN';
    summary = `未触发硬阻断，但存在 ${counts.unverified} 处缺出处待核、${counts.conflict} 处冲突/夸大、${counts.inference} 处推断语态及 ${counts.unknown} 处来源未明/盲区，需人工复核或挂载说明补丁。`;
  }
  report.verdict = verdict;
  report.verdictSummary = summary;
}

/**
 * L2 Opt-in Live Public Registry Verifier (zero API key required):
 * Verifies DOIs (Crossref), arXiv preprints, unlinked bibliography entries (OpenAlex),
 * and external URLs (SSRF-safe liveness & metadata probe).
 */
export async function runLiveSourceVerification(
  baseReport: InspectionReport,
  documents: InputDocument[],
  options: LiveVerifyOptions = {}
): Promise<InspectionReport> {
  const maxChecks = options.maxChecks ?? 10;
  const timeoutMs = options.timeoutMs ?? 7000;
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
        const r = await verifyDoi(src, timeoutMs);
        src.httpStatus = r.status;
        if (r.ok) {
          src.verifiedLive = true;
          src.tier = 'S0_primary';
          src.echoRisk = 'low';
          src.author = r.author ?? src.author;
          src.publishedAt = r.year ?? src.publishedAt;
          src.rationale = r.note;
          report.annotations.push({
            id: `ann_live_${stableHash(`doi:ok:${src.target}`)}`,
            ruleId: 'rule:live-citation-check',
            title: `L2 实查命中 DOI：${r.canonicalTitle?.slice(0, 48) ?? src.label}`,
            marginNote: `✅ Crossref 实查命中：${(r.canonicalTitle ?? src.label).slice(0, 32)}`,
            status: 'verified',
            severity: 'info',
            category: 'citation',
            origin: 'live_verifier',
            verificationLayer: 'L2_live_public',
            sourceTier: 'S0_primary',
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
            citationVerified: false,
            anchor,
            explanation: r.note,
            evidenceRefs: [{ label: 'Crossref 查验记录', kind: 'live_registry', target: src.target }],
            suggestedQueries: [],
            rewriteOptions: [],
            createdAt: now,
          });
        }
      } else if (src.kind === 'arxiv') {
        checkedCount++;
        const r = await verifyArxiv(src, timeoutMs);
        src.httpStatus = r.status;
        if (r.ok) {
          src.verifiedLive = true;
          src.tier = 'S0_primary';
          src.rationale = r.note;
          report.annotations.push({
            id: `ann_live_${stableHash(`arxiv:ok:${src.target}`)}`,
            ruleId: 'rule:live-citation-check',
            title: `L2 实查命中 arXiv：${r.canonicalTitle?.slice(0, 48) ?? src.label}`,
            marginNote: `✅ arXiv 实查存在（预印本）：${(r.canonicalTitle ?? src.label).slice(0, 28)}`,
            status: 'verified',
            severity: 'info',
            category: 'citation',
            origin: 'live_verifier',
            verificationLayer: 'L2_live_public',
            sourceTier: 'S0_primary',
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
            citationVerified: false,
            anchor,
            explanation: r.note,
            evidenceRefs: [{ label: 'arXiv API 查验', kind: 'live_registry', target: src.target }],
            suggestedQueries: [],
            rewriteOptions: [],
            createdAt: now,
          });
        }
      } else if (src.kind === 'bibliography_entry') {
        checkedCount++;
        const r = await verifyBibliographyEntry(src, timeoutMs);
        if (r.ok) {
          src.verifiedLive = true;
          src.tier = 'S0_primary';
          src.echoRisk = 'low';
          src.rationale = r.note;
          report.annotations.push({
            id: `ann_live_${stableHash(`bib:ok:${src.target}`)}`,
            ruleId: 'rule:live-citation-check',
            title: `L2 公开库命中参考文献：${r.canonicalTitle?.slice(0, 46) ?? src.label}`,
            marginNote: `✅ OpenAlex 命中该文献（${r.year ?? '年份见原页'}）`,
            status: 'verified',
            severity: 'info',
            category: 'citation',
            origin: 'live_verifier',
            verificationLayer: 'L2_live_public',
            sourceTier: 'S0_primary',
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
            citationVerified: false,
            anchor,
            explanation: r.note,
            evidenceRefs: r.doiUrl ? [{ label: r.doiUrl, kind: 'live_registry', target: r.doiUrl }] : [],
            suggestedQueries: [],
            rewriteOptions: [],
            createdAt: now,
          });
        } else {
          src.verifiedLive = true;
          src.tier = 'S4_broken_or_fabricated';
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
        const r = await verifyWebUrl(src, timeoutMs);
        src.httpStatus = r.status;
        if (r.ok) {
          src.verifiedLive = true;
          src.author = r.author ?? src.author;
          src.publishedAt = r.publishedAt ?? src.publishedAt;
          src.rationale = r.note;
          // Upgrade any unchecked citation annotation that referenced this URL
          for (const ann of report.annotations) {
            if (ann.evidenceRefs.some((ref) => ref.target === src.target)) {
              ann.citationVerified = true;
              ann.verificationLayer = 'L2_live_public';
              ann.title = '已实证 · 链接可达（L2 实查确认）';
              ann.marginNote = `✅ 链接可达（HTTP ${r.status}）：${(r.title ?? src.label).slice(0, 30)}`;
            }
          }
        } else if (r.status && r.status >= 400) {
          src.verifiedLive = true;
          src.tier = 'S4_broken_or_fabricated';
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
      // Network timeout or DNS failure: stay honest, do not mark broken as fabricated!
      src.rationale = `${src.rationale}（L2 联网探测超时或网络受限，未能完成线上复核）`;
    }
  }

  report.coverage.liveVerificationUsed = true;
  report.coverage.liveCheckedSources = checkedCount;
  report.coverage.checkedScopes.push(
    `L2 公开库联网实查（已核验 ${checkedCount} 条 DOI/arXiv/文献/URL，零 API Key）`
  );
  report.coverage.uncheckedBlindSpots = report.coverage.uncheckedBlindSpots.filter(
    (b) => !b.includes('未开启实时联网检索')
  );
  report.coverage.uncheckedBlindSpots.push(
    'L2 联网实查仅核验学术条目真实存在与网页可达性，不替代人工通读原页逐句核对语义。'
  );

  const genreResult = detectDocumentGenre(parsedDocs, report.profile.id, report.scholarSummary.genre);
  report.scholarSummary = buildScholarSummary({
    profileId: report.profile.id,
    docs: parsedDocs,
    genreResult,
    annotations: report.annotations,
    sources: report.sourceEvaluations,
  });
  recomputeReportMetrics(report);
  return report;
}
