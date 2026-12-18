import { stableHash } from './parser.js';
import type { ParsedDocument, SourceEvaluation, SourceTier } from './types.js';

export const SOURCE_TIER_META: Record<
  SourceTier,
  { code: string; label: string; shortLabel: string; description: string }
> = {
  S0_primary: {
    code: 'S0',
    label: 'S0 一手原始信源',
    shortLabel: '一手原典',
    description: '政府公报、权威统计机构、同行评审期刊/DOI、arXiv/PubMed 原始论文或官方原始数据。',
  },
  S1_reputable_secondary: {
    code: 'S1',
    label: 'S1 具名专业/主流二手信源',
    shortLabel: '专业二手',
    description: '具名专业机构、主流通讯社/专业媒体或可回溯一手出处的正式研报。',
  },
  S2_named_opinion: {
    code: 'S2',
    label: 'S2 具名个人专栏/社区讨论',
    shortLabel: '具名专栏',
    description: '可追溯作者的博客、专栏、知乎/Substack/公众号文章，需将事实陈述与作者观点拆开核验。',
  },
  S3_anonymous_echo: {
    code: 'S3',
    label: 'S3 弱信源 / 二手转述 / 回声高危',
    shortLabel: '匿名/转述',
    description: '匿名网传、无原始出处的聚合/自媒体转述或“据研究/网传”，极易处于 AI 幻觉多次传播回声链中。',
  },
  S4_broken_or_fabricated: {
    code: 'S4',
    label: 'S4 失效 / 悬空 / 疑似编造信源',
    shortLabel: '失效/疑假',
    description: '死链 404、正文引文编号文末查无此条、或公开学术库查无此论文/DOI 错配。',
  },
};

const S0_HOST_PATTERNS = [
  /\.gov(?:\.[a-z]{2})?$/i,
  /\.edu(?:\.[a-z]{2})?$/i,
  /(?:^|\.)(?:doi\.org|arxiv\.org|pubmed\.ncbi\.nlm\.nih\.gov|ncbi\.nlm\.nih\.gov|nature\.com|science\.org|thelancet\.com|nejm\.org|ieee\.org|acm\.org|springer\.com|sciencedirect\.com|pnas\.org|cell\.com|plos\.org|biorxiv\.org|medrxiv\.org|ssrn\.com|sec\.gov|who\.int|worldbank\.org|imf\.org|un\.org|stats\.gov\.cn|pbc\.gov\.cn|cninfo\.com\.cn|github\.com|w3\.org|ietf\.org|rfc-editor\.org)$/i,
];

const S1_HOST_PATTERNS = [
  /(?:^|\.)(?:reuters\.com|apnews\.com|bbc\.com|bbc\.co\.uk|ft\.com|economist\.com|bloomberg\.com|wsj\.com|nytimes\.com|caixin\.com|xinhuanet\.com|news\.cn|thepaper\.cn|mckinsey\.com|bcg\.com|gartner\.com|idc\.com|statista\.com|pewresearch\.org|ourworldindata\.org|wikipedia\.org|britannica\.com)$/i,
];

const S2_HOST_PATTERNS = [
  /(?:^|\.)(?:zhihu\.com|mp\.weixin\.qq\.com|substack\.com|medium\.com|dev\.to|juejin\.cn|csdn\.net|cnblogs\.com|jianshu\.com|douban\.com|36kr\.com|huxiu\.com|sspai\.com|x\.com|twitter\.com|reddit\.com|news\.ycombinator\.com)$/i,
];

const S3_HOST_PATTERNS = [
  /(?:^|\.)(?:baijiahao\.baidu\.com|sohu\.com|163\.com|toutiao\.com|sina\.com\.cn|kuaibao\.qq\.com|mbd\.baidu\.com|tieba\.baidu\.com|xiaohongshu\.com|douyin\.com)$/i,
];

export function classifyHostTier(
  rawUrl: string,
  author?: string
): { tier: SourceTier; domain: string; echoRisk: SourceEvaluation['echoRisk']; rationale: string } {
  let domain = rawUrl;
  try {
    domain = new URL(rawUrl).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return {
      tier: 'S4_broken_or_fabricated',
      domain: rawUrl,
      echoRisk: 'high',
      rationale: 'URL 格式非法，无法解析目标域名。',
    };
  }

  if (S0_HOST_PATTERNS.some((p) => p.test(domain))) {
    return {
      tier: 'S0_primary',
      domain,
      echoRisk: 'low',
      rationale: `域名 ${domain} 属于政府/学术期刊/官方统计或开放标准等一手原始信源阵营（具体内容仍建议核对原页）。`,
    };
  }
  if (S1_HOST_PATTERNS.some((p) => p.test(domain))) {
    return {
      tier: 'S1_reputable_secondary',
      domain,
      echoRisk: 'low',
      rationale: `域名 ${domain} 属于专业媒体或权威研究机构二级信源，建议进一步核查其文内是否附带一手数据链接。`,
    };
  }
  if (S2_HOST_PATTERNS.some((p) => p.test(domain))) {
    return {
      tier: 'S2_named_opinion',
      domain,
      echoRisk: author ? 'medium' : 'high',
      rationale: author
        ? `域名 ${domain} 为个人专栏/社区平台（署名：${author}），需严格区分其引用的事实与个人观点。`
        : `域名 ${domain} 为专栏/自媒体社区平台且未检测到明确作者署名，存在转述与观点混杂风险。`,
    };
  }
  if (S3_HOST_PATTERNS.some((p) => p.test(domain))) {
    return {
      tier: 'S3_anonymous_echo',
      domain,
      echoRisk: 'high',
      rationale: `域名 ${domain} 属于高频聚合/自媒体转发渠道，易出现脱离原始出处的二次/多次转述与 AI 洗稿回声。`,
    };
  }
  return {
    tier: author ? 'S2_named_opinion' : 'S3_anonymous_echo',
    domain,
    echoRisk: author ? 'medium' : 'high',
    rationale: author
      ? `独立站点 ${domain}（作者：${author}），未在已知一手权威库白名单内，建议核实其一手出处。`
      : `未知独立站点 ${domain}，且缺少作者与机构背书信息，建议开启 L2 联网验真核查原始出处。`,
  };
}

export interface ParsedBibliographyEntry {
  index?: number;
  raw: string;
  line: number;
  doi?: string;
  arxivId?: string;
  url?: string;
  year?: string;
  authorHint?: string;
  titleHint?: string;
}

/**
 * Extracts bibliography / References entries (both numbered `[1] ...` and author-year lines)
 * for closed-loop citation checking and optional L2 Crossref/OpenAlex/arXiv verification.
 */
export function extractBibliography(doc: ParsedDocument): {
  hasReferencesSection: boolean;
  sectionStartLine: number;
  entries: ParsedBibliographyEntry[];
  inlineNumericRefs: Array<{ num: number; line: number; text: string }>;
} {
  const entries: ParsedBibliographyEntry[] = [];
  let sectionStartLine = -1;

  for (let i = 0; i < doc.lines.length; i++) {
    const line = doc.lines[i].trim();
    if (/^(?:#{1,4}\s*)?(?:参考文献|引用文献|参考资料|References|Bibliography|Works Cited)\s*[:：]?$/i.test(line)) {
      sectionStartLine = i + 1;
      break;
    }
  }

  if (sectionStartLine > 0) {
    for (let i = sectionStartLine; i < doc.lines.length; i++) {
      const line = doc.lines[i].trim();
      if (!line) continue;
      if (/^#{1,3}\s+(?!参考文献|References)/i.test(line)) break;

      const numMatch = line.match(/^(?:[-*]\s*)?\[(\d{1,3})\]\s*(.+)$/) ?? line.match(/^(\d{1,3})\.\s+(.{10,})$/);
      const body = numMatch ? numMatch[2].trim() : line;
      if (body.length < 10) continue;

      const doi = body.match(/\b(10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+)\b/i)?.[1]?.replace(/[.,;)]+$/, '');
      const arxivId = body.match(/\barXiv:\s*(\d{4}\.\d{4,5}(?:v\d+)?)\b/i)?.[1];
      const url = body.match(/https?:\/\/[^\s)）>]+/i)?.[0];
      const year = body.match(/\b((?:19|20)\d{2})\b/)?.[1];

      // Heuristic title extraction (between quotes, 《...》, or after year)
      const quotedTitle =
        body.match(/[“"]([^”"\n]{8,140})[”"]/)?.[1] ??
        body.match(/《([^》\n]{3,80})》/)?.[1] ??
        body.match(/(?:19|20)\d{2}\)?[.,:\s]+([^.\n]{10,140})/)?.[1]?.trim();

      const authorHint = body.split(/[.,，(（]/)[0]?.trim().slice(0, 50);

      entries.push({
        index: numMatch ? Number(numMatch[1]) : undefined,
        raw: body,
        line: i + 1,
        doi,
        arxivId,
        url,
        year,
        authorHint,
        titleHint: quotedTitle,
      });
    }
  }

  // Scan inline numeric references [1], [2, 3], [1-3] in body (before References section)
  const inlineNumericRefs: Array<{ num: number; line: number; text: string }> = [];
  const bodyEndLine = sectionStartLine > 0 ? sectionStartLine - 1 : doc.lines.length;
  for (let i = 0; i < bodyEndLine; i++) {
    const line = doc.lines[i];
    for (const m of line.matchAll(/\[(\d{1,3}(?:\s*[,，\-–]\s*\d{1,3})*)\]/g)) {
      const inner = m[1];
      // Skip markdown link text like [1](https://...)
      const afterIdx = (m.index ?? 0) + m[0].length;
      if (line[afterIdx] === '(') continue;
      for (const part of inner.split(/[,，]/)) {
        const range = part.trim().match(/^(\d{1,3})\s*[-–]\s*(\d{1,3})$/);
        if (range) {
          const a = Number(range[1]);
          const b = Math.min(a + 20, Number(range[2]));
          for (let n = a; n <= b; n++) {
            inlineNumericRefs.push({ num: n, line: i + 1, text: line.trim() });
          }
        } else {
          const n = Number(part.trim());
          if (Number.isFinite(n) && n > 0 && n <= 200) {
            inlineNumericRefs.push({ num: n, line: i + 1, text: line.trim() });
          }
        }
      }
    }
  }

  return {
    hasReferencesSection: sectionStartLine > 0,
    sectionStartLine,
    entries,
    inlineNumericRefs,
  };
}

/**
 * Normalizes a raw DOI string by stripping doi.org / dx.doi.org / doi: prefixes,
 * trailing sentence punctuation, and unbalanced closing brackets/parentheses
 * (preserving balanced parentheses like Elsevier's 10.1016/S0140-6736(97)11096-0).
 */
export function normalizeDoi(raw: string): string {
  let s = raw
    .trim()
    .replace(/^<|>$/g, '')
    .replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '')
    .replace(/^doi\s*[:：]\s*/i, '')
    .trim();

  // Strip trailing sentence punctuation & fullwidth Chinese parens/brackets
  s = s.replace(/[.,;。，；!?！？）\]】》」』]+$/, '');

  // Only strip trailing ASCII closing parens/brackets when unbalanced
  while (s.endsWith(')')) {
    const opens = (s.match(/\(/g) ?? []).length;
    const closes = (s.match(/\)/g) ?? []).length;
    if (closes > opens) s = s.slice(0, -1);
    else break;
  }
  while (s.endsWith(']')) {
    const opens = (s.match(/\[/g) ?? []).length;
    const closes = (s.match(/\]/g) ?? []).length;
    if (closes > opens) s = s.slice(0, -1);
    else break;
  }
  s = s.replace(/[.,;。，；）]+$/, '');
  return s;
}

export function isValidDoiSyntax(doi: string): boolean {
  return /^10\.\d{4,9}\/[^\s<>"{}|\\^`[\]]+$/.test(doi) && doi.split('/')[1].length >= 2;
}

function extractBalancedUrls(line: string): string[] {
  const urls: string[] = [];
  const startRe = /https?:\/\//gi;
  let m: RegExpExecArray | null;
  while ((m = startRe.exec(line)) !== null) {
    let end = m.index + m[0].length;
    let parenDepth = 0;
    while (end < line.length) {
      const ch = line[end];
      if (/[\s）>\]"'，。；！？、]/.test(ch)) break;
      if (ch === '(') {
        parenDepth++;
        end++;
      } else if (ch === ')') {
        if (parenDepth > 0) {
          parenDepth--;
          end++;
        } else {
          break;
        }
      } else {
        end++;
      }
    }
    const rawUrl = line.slice(m.index, end).replace(/[.,;。，；]+$/, '');
    if (rawUrl.length > 10) urls.push(rawUrl);
  }
  return urls;
}

/**
 * Evaluates all observable sources across documents (source host, URLs, DOIs, malformed DOIs,
 * arXiv IDs, bibliography entries, and anonymous/vague attributions) into structured S0-S4 tiers.
 */
export function evaluateDocumentSources(docs: ParsedDocument[]): SourceEvaluation[] {
  const evals: SourceEvaluation[] = [];
  const seen = new Set<string>();

  const pushUnique = (item: SourceEvaluation) => {
    const key = `${item.kind}:${item.target.toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    evals.push(item);
  };

  for (const doc of docs) {
    if (doc.kind === 'image') continue;

    // 1. Document-level webpage host / author / platform metadata
    if (doc.sourceUrl) {
      const cls = classifyHostTier(doc.sourceUrl, doc.sourceAuthor);
      pushUnique({
        id: `src_${stableHash(doc.sourceUrl)}`,
        target: doc.sourceUrl,
        label: doc.sourcePlatform ? `${doc.sourcePlatform}（${cls.domain}）` : cls.domain,
        kind: 'document_host',
        tier: cls.tier,
        sourceState: cls.tier === 'S4_broken_or_fabricated' ? 'source_retracted_or_invalid' : 'cited_unverified',
        domain: cls.domain,
        author: doc.sourceAuthor,
        publishedAt: doc.sourcePublishedAt,
        verifiedLive: false,
        echoRisk: cls.echoRisk,
        rationale: cls.rationale,
        filePath: doc.path,
        line: 1,
      });
    }

    // 2. Inline & markdown URLs (handling doi.org / dx.doi.org URLs directly as DOI sources to prevent truncation/duplication)
    for (let i = 0; i < doc.lines.length; i++) {
      const line = doc.lines[i];
      for (const url of extractBalancedUrls(line)) {
        const doiHostMatch = url.match(/^https?:\/\/(?:dx\.)?doi\.org\/(.+)$/i);
        if (doiHostMatch) {
          const normalized = normalizeDoi(url);
          if (isValidDoiSyntax(normalized)) {
            pushUnique({
              id: `src_${stableHash(`doi:${normalized.toLowerCase()}`)}`,
              target: `https://doi.org/${normalized}`,
              label: `DOI: ${normalized}`,
              kind: 'doi',
              tier: 'S0_primary',
              sourceState: 'cited_unverified',
              retractionStatus: 'not_checked',
              domain: 'doi.org',
              verifiedLive: false,
              echoRisk: 'low',
              rationale: '识别到学术 DOI 链接（格式符合规范；需开启 L2 联网验真双源核查 Crossref 与 OpenAlex 存在性及撤稿状态）。',
              filePath: doc.path,
              line: i + 1,
            });
          } else {
            pushUnique({
              id: `src_${stableHash(`bad_doi:${url.toLowerCase()}`)}`,
              target: url,
              label: `畸形 DOI: ${doiHostMatch[1]}`,
              kind: 'malformed_doi',
              tier: 'S4_broken_or_fabricated',
              sourceState: 'source_retracted_or_invalid',
              retractionStatus: 'unverifiable',
              domain: 'doi.org',
              verifiedLive: false,
              echoRisk: 'high',
              rationale: `DOI 链接「${url}」不符合标准 DOI 格式（应为 10.<4-9位注册号>/<后缀>），无法向 Crossref/OpenAlex 发起有效解析。`,
              filePath: doc.path,
              line: i + 1,
            });
          }
          continue;
        }

        const cls = classifyHostTier(url);
        pushUnique({
          id: `src_${stableHash(url)}`,
          target: url,
          label: cls.domain,
          kind: 'url',
          tier: cls.tier,
          sourceState: cls.tier === 'S4_broken_or_fabricated' ? 'source_retracted_or_invalid' : 'cited_unverified',
          domain: cls.domain,
          verifiedLive: false,
          echoRisk: cls.echoRisk,
          rationale: `${cls.rationale}（当前为离线域名初评，开启 L2 联网验真可实查存活与正文支撑）`,
          filePath: doc.path,
          line: i + 1,
        });
      }

      // 3a. Explicit `doi: ...` or `DOI：...` mentions (catches BOTH valid DOIs and malformed DOIs for B-DOI-04!)
      for (const explicitDoi of line.matchAll(/(?<![A-Za-z])doi\s*[:：]\s*([^\s,，。;；）\]>"']+)/gi)) {
        const rawCandidate = explicitDoi[1];
        if (/^https?:\/\//i.test(rawCandidate)) continue; // already handled above
        const normalized = normalizeDoi(rawCandidate);
        if (isValidDoiSyntax(normalized)) {
          pushUnique({
            id: `src_${stableHash(`doi:${normalized.toLowerCase()}`)}`,
            target: `https://doi.org/${normalized}`,
            label: `DOI: ${normalized}`,
            kind: 'doi',
            tier: 'S0_primary',
            sourceState: 'cited_unverified',
            retractionStatus: 'not_checked',
            domain: 'doi.org',
            verifiedLive: false,
            echoRisk: 'low',
            rationale: '识别到学术 DOI 标识符（格式符合规范；需开启 L2 联网验真双源核查 Crossref 与 OpenAlex 存在性及撤稿状态）。',
            filePath: doc.path,
            line: i + 1,
          });
        } else if (rawCandidate.length >= 2 && !/^(?:无|待补|tbd|n\/a|none|暂缺|略)$/i.test(rawCandidate)) {
          pushUnique({
            id: `src_${stableHash(`bad_doi:${rawCandidate.toLowerCase()}`)}`,
            target: rawCandidate,
            label: `畸形 DOI: ${rawCandidate}`,
            kind: 'malformed_doi',
            tier: 'S4_broken_or_fabricated',
            sourceState: 'source_retracted_or_invalid',
            retractionStatus: 'unverifiable',
            domain: 'doi.org',
            verifiedLive: false,
            echoRisk: 'high',
            rationale: `识别到格式异常的 DOI 字符串「${rawCandidate}」（标准格式应为 10.<4-9位数字>/<非空后缀>），无法解析或核验撤稿状态。`,
            filePath: doc.path,
            line: i + 1,
          });
        }
      }

      // 3b. Bare DOIs anywhere in the text (even adjacent to Chinese characters or parentheses)
      for (const dm of line.matchAll(/(?<![0-9.])(10\.\d{4,9}\/[^\s<>"'，。；！？、】》」』）]+)/gi)) {
        const normalized = normalizeDoi(dm[1]);
        if (!isValidDoiSyntax(normalized)) continue;
        pushUnique({
          id: `src_${stableHash(`doi:${normalized.toLowerCase()}`)}`,
          target: `https://doi.org/${normalized}`,
          label: `DOI: ${normalized}`,
          kind: 'doi',
          tier: 'S0_primary',
          sourceState: 'cited_unverified',
          retractionStatus: 'not_checked',
          domain: 'doi.org',
          verifiedLive: false,
          echoRisk: 'low',
          rationale: '识别到学术 DOI 标识符（格式符合规范；需开启 L2 联网验真双源核查 Crossref 与 OpenAlex 存在性及撤稿状态）。',
          filePath: doc.path,
          line: i + 1,
        });
      }

      for (const am of line.matchAll(/\barXiv:\s*(\d{4}\.\d{4,5}(?:v\d+)?)\b/gi)) {
        const aid = am[1];
        pushUnique({
          id: `src_${stableHash(`arxiv:${aid}`)}`,
          target: `https://arxiv.org/abs/${aid}`,
          label: `arXiv:${aid}`,
          kind: 'arxiv',
          tier: 'S0_primary',
          sourceState: 'cited_unverified',
          domain: 'arxiv.org',
          verifiedLive: false,
          echoRisk: 'low',
          rationale: '识别到 arXiv 预印本编号（注意：预印本未经同行评审，且建议开启 L2 联网验真核对标题与作者）。',
          filePath: doc.path,
          line: i + 1,
        });
      }

      // 4. Anonymous / echo-chamber secondary attributions ("据网传/有自媒体称/某权威报告")
      const echoMatch = line.match(
        /(?:据网传|网传称|有自媒体(?:称|报道|指出)|某(?:权威|业内|知名)(?:机构|报告|专家)(?:称|显示|指出)|多方转述|朋友圈疯传|据外媒报道(?:称)?(?:（未具名）)?|据悉|据知情人士透露|据消息人士透露)/
      );
      if (echoMatch && !/(严禁|禁止|例如|示例)/.test(line)) {
        pushUnique({
          id: `src_${stableHash(`echo:${doc.path}:${i + 1}:${echoMatch[0]}`)}`,
          target: `${doc.path}#L${i + 1}`,
          label: `匿名转述：「${echoMatch[0]}」`,
          kind: 'vague_attribution',
          tier: 'S3_anonymous_echo',
          sourceState: 'cited_unverified',
          verifiedLive: false,
          echoRisk: 'high',
          rationale: '使用匿名或未具名转述表述且缺少一手原始链接，极易在 AI 洗稿与二次传播回声室中放大失真。',
          filePath: doc.path,
          line: i + 1,
        });
      }
    }

    // 5. Bibliography entries without DOI/URL
    const bib = extractBibliography(doc);
    for (const entry of bib.entries) {
      if (entry.doi || entry.arxivId || entry.url) continue;
      pushUnique({
        id: `src_${stableHash(`bib:${doc.path}:${entry.line}`)}`,
        target: entry.raw.slice(0, 120),
        label: entry.index ? `参考文献 [${entry.index}]` : `参考文献 L${entry.line}`,
        kind: 'bibliography_entry',
        tier: 'S1_reputable_secondary',
        sourceState: 'cited_unverified',
        author: entry.authorHint,
        publishedAt: entry.year,
        verifiedLive: false,
        echoRisk: 'medium',
        rationale: '文末列出学术参考文献但未附 DOI/URL（离线无法证实该文献真实存在，建议开启 L2 联网验真检索 OpenAlex/Crossref）。',
        filePath: doc.path,
        line: entry.line,
      });
    }
  }

  return evals;
}

export function summarizeSourceTiers(sources: SourceEvaluation[]): {
  counts: Record<SourceTier, number>;
  echoChamberRisk: 'low' | 'elevated' | 'high';
  echoChamberNote: string;
} {
  const counts: Record<SourceTier, number> = {
    S0_primary: 0,
    S1_reputable_secondary: 0,
    S2_named_opinion: 0,
    S3_anonymous_echo: 0,
    S4_broken_or_fabricated: 0,
  };

  for (const s of sources) {
    counts[s.tier]++;
  }

  let echoChamberRisk: 'low' | 'elevated' | 'high' = 'low';
  let echoChamberNote = '当前材料包含可追溯的一手或具名信源。';

  if (counts.S4_broken_or_fabricated > 0) {
    echoChamberRisk = 'high';
    echoChamberNote = `检出 ${counts.S4_broken_or_fabricated} 处失效、悬空或公开库查无此条的信源（S4），存在严重的虚假引用/幻觉污染风险。`;
  } else if (counts.S3_anonymous_echo >= 2 || (counts.S3_anonymous_echo >= 1 && counts.S0_primary === 0)) {
    echoChamberRisk = 'high';
    echoChamberNote = `检出 ${counts.S3_anonymous_echo} 处匿名转述/弱信源（S3）且缺乏一手原典（S0）锚定，处于高回声室失真风险区。`;
  } else if (counts.S0_primary === 0 && (counts.S2_named_opinion > 0 || counts.S3_anonymous_echo > 0)) {
    echoChamberRisk = 'elevated';
    echoChamberNote = '当前仅检测到二级专栏或弱信源，尚无一手原始数据/论文（S0）支撑核心结论，建议向上溯源一层。';
  } else if (sources.length === 0) {
    echoChamberRisk = 'elevated';
    echoChamberNote = '全文未检测到任何外部链接、DOI 或参考文献，事实主张处于“无源闭环”状态。';
  }

  return { counts, echoChamberRisk, echoChamberNote };
}
