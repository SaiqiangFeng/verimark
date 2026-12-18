import type {
  AuthorityTier,
  DocumentKind,
  DocumentNote,
  ExtractedTableRow,
  InputDocument,
  ParsedBlock,
  ParsedDocument,
  ParsedSentence,
  TextAnchor,
} from './types.js';

/**
 * Lightweight FNV-1a hash for stable, zero-dependency W3C-style anchor IDs.
 */
export function stableHash(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36).padStart(7, '0');
}

export function inferDocumentKind(path: string, content = ''): DocumentKind {
  const lower = path.toLowerCase();
  if (/\.(png|jpe?g|webp|gif)$/i.test(lower)) return 'image';
  if (/\.docx$/i.test(lower)) return 'docx';
  if (/\.pdf$/i.test(lower)) return 'pdf';
  if (/\.csv$/i.test(lower)) return 'csv';
  if (/\.json$/i.test(lower)) return 'json';
  if (/\.html?$/i.test(lower)) return 'html';
  if (/\.(md|mdx|markdown)$/i.test(lower)) return 'markdown';
  if (/^\s*<!doctype html|^\s*<html[\s>]/i.test(content)) return 'html';
  return 'text';
}

export function inferAuthorityTier(path: string, content = ''): AuthorityTier {
  const base = path.split('/').pop() ?? path;
  if (/^readme\.md$|summary|pitch|汇报|呈报|报告|report/i.test(base)) {
    return 'tier3_summary';
  }
  if (/locked|母版|标准母版|spec-?v?\d|principles|排雷底本|终审裁决|基准|baseline|红线|清零表|考据|设定指导|character-?bible|style-?guide/i.test(path)) {
    return 'tier0_baseline';
  }
  if (/台账|底表|账本|ledger|inventory|bible|清单|\.csv$/i.test(path)) {
    return 'tier1_ledger';
  }
  const head = content.slice(0, 600);
  if (/已确认（LOCKED|权威基准|排雷底本|终审裁决/i.test(head)) {
    return 'tier0_baseline';
  }
  return 'tier2_deliverable';
}

/**
 * Cleanly converts HTML into structured line-preserved readable text while
 * removing script/style/navigation noise.
 */
export function extractReadableTextFromHtml(html: string): string {
  const withoutNoise = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '');

  const withLinks = withoutNoise.replace(
    /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi,
    (_m, href: string, label: string) => {
      const cleanLabel = label.replace(/<[^>]+>/g, '').trim();
      return cleanLabel ? `[${cleanLabel}](${href})` : href;
    }
  );

  const blockBroken = withLinks
    .replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_m, lvl: string, txt: string) => {
      const hashes = '#'.repeat(Number(lvl));
      return `\n${hashes} ${txt.replace(/<[^>]+>/g, '').trim()}\n`;
    })
    .replace(/<\/(p|div|li|tr|blockquote|section|article|header|footer)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '- ')
    .replace(/<[^>]+>/g, '');

  return decodeHtmlEntities(blockBroken)
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#(\d+);/g, (_m, code: string) => String.fromCharCode(Number(code)));
}

/**
 * Simple RFC-4180 compliant CSV row splitter supporting quoted fields.
 */
export function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

const CITATION_PATTERNS = [
  /https?:\/\/(?:[^\s()<>（），。；]|(?:\([^\s()<>（）]*\)))+/g,
  /\[[^\]]+\]\((https?:\/\/(?:[^\s()<>（），。；]|(?:\([^\s()<>（）]*\)))+|\.?\/?[^)]+\.(?:md|json|csv|txt|pdf|docx|ts|js))\)/g,
  /\bdoi:\s*10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+/gi,
  /\barXiv:\s*\d{4}\.\d{4,5}(?:v\d+)?/gi,
  /《[^》]{1,30}》(?:[·•][^，。；\s]{1,20})?(?:卷[一二三四五六七八九十百零\d]+|第[一二三四五六七八九十百零\d]+[卷回折章节页条行课])/g,
  /\[\d{1,3}(?:\s*[,，\-–]\s*\d{1,3})*\]/g,
  /\([A-Z][A-Za-z\-]+(?:\s+et\s+al\.)?,?\s*(?:19|20)\d{2}[a-z]?\)/g,
  /\[(?:史载|原典|史载\/原典|原典\/通说|通说|原典\/LOCKED)\]/g,
  /见[《`][^》`]+[》`]|详见|出处[:：]|来源[:：]|参考[:：]|依据[:：]/g,
];

export function extractInlineCitations(text: string): string[] {
  const found = new Set<string>();
  for (const regex of CITATION_PATTERNS) {
    regex.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(text)) !== null) {
      found.add(match[0]);
    }
  }
  return [...found];
}

export function resolvePageNumber(lineNumber: number, pageStarts?: number[]): number | undefined {
  if (!pageStarts || pageStarts.length === 0) return undefined;
  let page = 1;
  for (let i = 0; i < pageStarts.length; i++) {
    if (lineNumber >= pageStarts[i]) page = i + 1;
    else break;
  }
  return page;
}

export function buildTextAnchor(
  filePath: string,
  normalizedText: string,
  lines: string[],
  blockIndex: number,
  charStart: number,
  charEnd: number,
  exactQuote: string,
  pageNumber?: number
): TextAnchor {
  const prefix = normalizedText.slice(Math.max(0, charStart - 18), charStart).replace(/\n/g, ' ');
  const suffix = normalizedText.slice(charEnd, Math.min(normalizedText.length, charEnd + 18)).replace(/\n/g, ' ');

  // Compute 1-indexed lineStart and lineEnd from character offsets
  let offset = 0;
  let lineStart = 1;
  let lineEnd = 1;
  for (let i = 0; i < lines.length; i++) {
    const lineLen = lines[i].length + 1; // including '\n'
    if (charStart >= offset && charStart < offset + lineLen) {
      lineStart = i + 1;
    }
    if (charEnd > offset && charEnd <= offset + lineLen) {
      lineEnd = i + 1;
      break;
    }
    offset += lineLen;
  }
  if (lineEnd < lineStart) lineEnd = lineStart;

  const anchorId = `anc_${stableHash(`${filePath}:${lineStart}:${exactQuote.slice(0, 48)}`)}`;
  return {
    anchorId,
    filePath,
    blockIndex,
    lineStart,
    lineEnd,
    charStart,
    charEnd,
    prefix,
    exactQuote,
    suffix,
    w3cSelector: {
      type: 'TextQuoteSelector',
      exact: exactQuote,
      prefix,
      suffix,
    },
    ...(pageNumber ? { pageNumber } : {}),
  };
}

/**
 * Extracts explicit prohibition/redline terms declared inside authoritative documents
 * (e.g. "严禁出现“乌篷船”", "禁用「竹简」", "严禁画成‘十七岁幼女’", "MUST NOT ...").
 */
export function extractProhibitions(
  lines: string[]
): Array<{ term: string; scope?: string; line: number; rawRule: string }> {
  const results: Array<{ term: string; scope?: string; line: number; rawRule: string }> = [];
  let currentScope: string | undefined;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // Track episode/section scope headers such as S3E1, S3E2, etc.
    const scopeHeading = line.match(/^#{1,4}\s+.*?\b(S\d+E\d+)\b/i);
    if (scopeHeading) {
      currentScope = scopeHeading[1].toUpperCase();
    }

    if (!/(严禁|禁止|绝对黑名单|禁用|一律(?:直接)?硬删|绝不可|MUST NOT|DO NOT)/i.test(line)) {
      continue;
    }

    // Inline scope mention overrides heading scope
    const inlineScope = line.match(/\b(S\d+E\d+)\b/i)?.[1]?.toUpperCase() ?? currentScope;

    // Split line by sentence/semicolon/colon boundaries and inspect ONLY clauses that actually begin/contain a prohibition verb,
    // scanning ONLY the substring AFTER the prohibition verb (and stopping before requirement pivots like "必须/改为/统一/采用").
    const clauses = line.split(/[。；;]/);
    for (const rawClause of clauses) {
      const clause = rawClause.replace(/\*\*/g, '');
      const verbMatch = clause.match(/(严禁(?:出现|画成|标成|使用|宣称|输出|提及|说或演成|将|把)?|禁止(?:出现|使用)?|绝对黑名单|禁用|MUST NOT|DO NOT)/i);
      if (!verbMatch || verbMatch.index === undefined) continue;
      let afterVerb = clause.slice(verbMatch.index + verbMatch[0].length);
      // Stop before requirement/replacement pivot words so replacement terms aren't treated as banned!
      const pivotIdx = afterVerb.search(/(?:改为|改作|改用|统一为|必须|应当|一律采用|仅限|限定|只用|只画|实为|系)/);
      if (pivotIdx > 0) afterVerb = afterVerb.slice(0, pivotIdx);

      // Extract quoted prohibited phrases ("...", “...”, 「...」)
      const quoteRegex = /["“「『]([^"”」』\n]{2,24})["”」』]/g;
      let matchedQuotedInClause = false;
      let m: RegExpExecArray | null;
      while ((m = quoteRegex.exec(afterVerb)) !== null) {
        const candidate = m[1].trim();
        if (
          candidate.length >= 2 &&
          !/^\d{4}$/.test(candidate) &&
          !/^(PASS|FAIL|NEEDS_HUMAN|LOCKED|史载|通说|推想|虚构|通过|未通过|待人审)$/.test(candidate)
        ) {
          matchedQuotedInClause = true;
          results.push({
            term: candidate,
            scope: inlineScope,
            line: i + 1,
            rawRule: line.trim().slice(0, 180),
          });
        }
      }

      // Fall back to short direct object phrases right after prohibition verbs ONLY when no quoted phrase was given
      if (!matchedQuotedInClause) {
        const directRegex = /(?:严禁(?:出现|画成|标成|使用|宣称|输出)|禁止(?:出现|使用)|禁用)\s*([\u4e00-\u9fa5A-Za-z0-9\-·]{2,12})/g;
        let dm: RegExpExecArray | null;
        while ((dm = directRegex.exec(clause)) !== null) {
          const candidate = dm[1].trim();
          if (
            candidate.length >= 2 &&
            !/^\d{4}$/.test(candidate) &&
            !/^(任何|一切|以下|所有|出现|使用|画成|标成|采用|把|将|在|对|为|以|伪精确|静态)/.test(candidate)
          ) {
            results.push({
              term: candidate,
              scope: inlineScope,
              line: i + 1,
              rawRule: line.trim().slice(0, 180),
            });
          }
        }
      }
    }
  }

  // Deduplicate by (scope + term)
  const seen = new Set<string>();
  return results.filter((item) => {
    const key = `${item.scope ?? 'GLOBAL'}::${item.term}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Extracts structured footnotes, endnotes, table notes, and appendix statistical notes
 * so downstream checks (e.g. Package A sample-size linking) can bind claims accurately
 * instead of relying on brittle ±1-line proximity windows.
 */
export function extractDocumentNotes(
  lines: string[],
  tableRows: ExtractedTableRow[]
): DocumentNote[] {
  const notes: DocumentNote[] = [];
  const seenLines = new Set<number>();

  // Build contiguous table line ranges for attaching table notes right below tables
  const tableRanges: Array<{ startLine: number; endLine: number }> = [];
  let tStart = -1;
  let tEnd = -1;
  for (const row of tableRows) {
    if (tStart === -1) {
      tStart = Math.max(1, row.line - 2);
      tEnd = row.line;
    } else if (row.line - tEnd <= 3) {
      tEnd = row.line;
    } else {
      tableRanges.push({ startLine: tStart, endLine: tEnd });
      tStart = Math.max(1, row.line - 2);
      tEnd = row.line;
    }
  }
  if (tStart !== -1) {
    tableRanges.push({ startLine: tStart, endLine: tEnd });
  }

  let activeSection: 'none' | 'footnote' | 'endnote' | 'appendix' = 'none';
  let sawHorizontalRule = false;

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const trimmed = raw.trim();
    const lineNum = i + 1;
    if (!trimmed) continue;

    if (/^-{3,}$|^\*{3,}$|^_{3,}$/.test(trimmed)) {
      sawHorizontalRule = true;
      continue;
    }

    if (/^#{1,6}\s+/.test(trimmed)) {
      const heading = trimmed.replace(/^#{1,6}\s+/, '').trim();
      if (/^(?:脚注|注释|附注|Footnotes?)\b/i.test(heading)) activeSection = 'footnote';
      else if (/^(?:尾注|Endnotes?)\b/i.test(heading)) activeSection = 'endnote';
      else if (/^(?:附录|统计说明|样本说明|方法说明|Appendix|Statistical\s+Notes?)/i.test(heading)) activeSection = 'appendix';
      else activeSection = 'none';
      continue;
    }

    // 1. Markdown footnote definition: [^1]: ... (with optional indented continuation lines)
    const mdFn = trimmed.match(/^\[\^([^\]]+)\]:\s*(.+)$/);
    if (mdFn) {
      let body = mdFn[2].trim();
      let j = i + 1;
      while (j < lines.length && /^(?:\s{2,}|\t)\S/.test(lines[j])) {
        body += ' ' + lines[j].trim();
        j++;
      }
      seenLines.add(lineNum);
      notes.push({
        id: `note_${stableHash(`fn:${lineNum}:${mdFn[1]}`)}`,
        kind: mdFn[1].toLowerCase().startsWith('end-') ? 'endnote' : 'footnote',
        marker: mdFn[1].trim(),
        line: lineNum,
        text: body,
      });
      continue;
    }

    // 2. Table footnote immediately following a Markdown/CSV table (within 3 lines of table end)
    const attachedTable = tableRanges.find((tr) => lineNum > tr.endLine && lineNum <= tr.endLine + 3);
    if (attachedTable && !trimmed.startsWith('|')) {
      const tblNoteMatch = trimmed.match(
        /^(?:\*\*)?(?:表注|表格?脚注|注|附注|说明|Notes?)\s*(\d{0,2})\s*(?:\*\*)?[:：]\s*(.+)$/i
      ) ?? trimmed.match(/^([*†‡]{1,2}|[¹²³⁴⁵⁶⁷⁸⁹①②③④⑤])\s*(.+)$/);
      if (tblNoteMatch) {
        seenLines.add(lineNum);
        notes.push({
          id: `note_${stableHash(`tn:${lineNum}`)}`,
          kind: 'table_note',
          marker: tblNoteMatch[1]?.trim() || '注',
          line: lineNum,
          text: tblNoteMatch[2].trim(),
          attachedTableStartLine: attachedTable.startLine,
          attachedTableEndLine: attachedTable.endLine,
        });
        continue;
      }
    }

    // 3. Explicit footnote / endnote / appendix sections
    if (activeSection !== 'none' && !trimmed.startsWith('|')) {
      const markerMatch =
        trimmed.match(/^\[(?:注\s*)?(\d{1,3})\]\s*(.+)$/) ??
        trimmed.match(/^([①②③④⑤⑥⑦⑧⑨⑩¹²³⁴⁵⁶⁷⁸⁹])\s*(.+)$/) ??
        trimmed.match(/^([*†‡]{1,2})\s+(.+)$/) ??
        trimmed.match(/^(\d{1,3})[.、)）]\s*(.+)$/);
      seenLines.add(lineNum);
      notes.push({
        id: `note_${stableHash(`sec:${lineNum}`)}`,
        kind: activeSection === 'appendix' ? 'appendix_note' : activeSection,
        marker: markerMatch ? markerMatch[1].trim() : undefined,
        line: lineNum,
        text: (markerMatch ? markerMatch[2] : trimmed).trim(),
      });
      continue;
    }

    // 4. Standalone inline-styled footnote line (e.g. "注1：...", "* 样本量...", "① ...", or after horizontal rule)
    const standaloneNote =
      trimmed.match(/^(?:脚注|尾注|注)\s*(\d{0,2})\s*[:：]\s*(.+)$/) ??
      trimmed.match(/^([①②③④⑤⑥⑦⑧⑨⑩¹²³⁴⁵⁶⁷⁸⁹])\s*(.+)$/) ??
      (sawHorizontalRule ? trimmed.match(/^([*†‡]{1,2}|\[\d{1,2}\]|\d{1,2}\.)\s*(.+)$/) : null) ??
      trimmed.match(/^([*†‡]{1,2})\s+(.*(?:样本|N\s*[=＝]|p\s*[<＜=]|受试|对照组|注|表).*)$/i);
    if (standaloneNote && !seenLines.has(lineNum)) {
      seenLines.add(lineNum);
      notes.push({
        id: `note_${stableHash(`st:${lineNum}`)}`,
        kind: 'footnote',
        marker: standaloneNote[1]?.trim() || '注',
        line: lineNum,
        text: standaloneNote[2].trim(),
      });
    }
  }

  return notes;
}

/**
 * Parses any text/markdown/html/csv/json InputDocument into a rich, indexed ParsedDocument.
 */
export function parseDocument(doc: InputDocument): ParsedDocument {
  const kind = doc.kind ?? inferDocumentKind(doc.path, doc.content);
  const tier = doc.tier ?? inferAuthorityTier(doc.path, doc.content);

  if (kind === 'image') {
    return {
      path: doc.path,
      kind,
      tier,
      rawText: '',
      normalizedText: '',
      lines: [],
      blocks: [],
      sentences: [],
      tableRows: [],
      notes: [],
      assetIds: [],
      externalRefs: [],
      prohibitions: [],
    };
  }

  const rawText = (doc.content ?? '').replace(/\r\n/g, '\n');
  const normalizedText = kind === 'html' ? extractReadableTextFromHtml(rawText) : rawText;
  const lines = normalizedText.split('\n');

  const blocks: ParsedBlock[] = [];
  const sentences: ParsedSentence[] = [];
  const tableRows: ExtractedTableRow[] = [];
  const assetIds: Array<{ id: string; line: number; context: string }> = [];
  const externalRefs: Array<{ ref: string; kind: 'markdown_link' | 'book_ref' | 'file_ref'; line: number }> = [];

  let offset = 0;
  let inCodeFence = false;
  let currentMdTableHeaders: string[] = [];
  let csvHeaders: string[] = [];

  const assetRegex = /\b(?:X-PROP-\d+|PROP-X\d+|X-LINK-[A-Z0-9-]+|X-RULE-[A-Z0-9-]+|CHAR-[A-Z0-9_/-]+|SUP-S\d+E\d+-\d+|SPEC-\d+|REQ-\d+|SHOT-\d+)\b/g;

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    const lineStart = i + 1;
    const charStart = offset;
    const charEnd = offset + rawLine.length;
    offset += rawLine.length + 1;

    const trimmed = rawLine.trim();
    if (/^```/.test(trimmed)) {
      inCodeFence = !inCodeFence;
      continue;
    }
    if (!trimmed) {
      currentMdTableHeaders = [];
      continue;
    }

    // Asset ID extraction
    assetRegex.lastIndex = 0;
    let am: RegExpExecArray | null;
    while ((am = assetRegex.exec(rawLine)) !== null) {
      assetIds.push({
        id: am[0],
        line: lineStart,
        context: trimmed.slice(0, 120),
      });
    }

    // External markdown links / relative file references
    const mdLinkRegex = /\[([^\]]+)\]\(([^)\s]+)\)/g;
    let lm: RegExpExecArray | null;
    while ((lm = mdLinkRegex.exec(rawLine)) !== null) {
      const target = lm[2];
      if (!/^https?:\/\/|^#|^mailto:/i.test(target)) {
        externalRefs.push({ ref: target, kind: 'markdown_link', line: lineStart });
      }
    }

    // Explicit image / file references in text or CSV (never capture http(s)://...html URLs!)
    const lineWithoutUrls = rawLine.replace(/https?:\/\/[^\s)）>\]"']+/gi, ' ');
    const fileRefRegex = /(?<![A-Za-z0-9_./:-])(\.?[A-Za-z0-9_./-]+\.(?:png|jpe?g|webp|md|csv|json|html))(?![A-Za-z0-9_./-])/gi;
    let fm: RegExpExecArray | null;
    while ((fm = fileRefRegex.exec(lineWithoutUrls)) !== null) {
      const ref = fm[1];
      if (!/^https?:/i.test(ref) && !ref.startsWith('//')) {
        externalRefs.push({ ref, kind: 'file_ref', line: lineStart });
      }
    }

    // Referenced sibling packages like 《00号总包》 / 《包裹 B》
    const pkgRefRegex = /《((?:0[0-9]号(?:总包|卫星文档|文档)|包裹\s*[A-Z]|遗产\s*\d+)[^》]{0,16})》/g;
    let pm: RegExpExecArray | null;
    while ((pm = pkgRefRegex.exec(rawLine)) !== null) {
      externalRefs.push({ ref: pm[1].trim(), kind: 'book_ref', line: lineStart });
    }

    if (kind === 'csv') {
      const cells = parseCsvLine(rawLine);
      if (i === 0) {
        csvHeaders = cells;
      } else if (cells.length > 0) {
        const key = cells[0]?.match(/^(S\d+E\d+|SPEC-\d+|REQ-\d+|SHOT-\d+|#\d+)/i)?.[1] ?? cells[0];
        tableRows.push({
          filePath: doc.path,
          line: lineStart,
          headers: csvHeaders,
          cells,
          key,
        });
      }
      blocks.push({
        index: blocks.length,
        kind: 'csv_row',
        text: trimmed,
        rawText: rawLine,
        lineStart,
        lineEnd: lineStart,
        charStart,
        charEnd,
      });
      continue;
    }

    if (inCodeFence) {
      blocks.push({
        index: blocks.length,
        kind: 'code',
        text: rawLine,
        rawText: rawLine,
        lineStart,
        lineEnd: lineStart,
        charStart,
        charEnd,
      });
      continue;
    }

    // Markdown table handling
    if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
      const cells = trimmed
        .slice(1, -1)
        .split('|')
        .map((c) => c.replace(/\*\*/g, '').replace(/`/g, '').trim());
      const isSeparator = cells.every((c) => /^:?-{2,}:?$/.test(c));
      if (isSeparator) continue;
      let isHeaderRow = false;
      if (currentMdTableHeaders.length === 0) {
        currentMdTableHeaders = cells;
        isHeaderRow = true;
      } else {
        const key = cells[0]?.match(/(S\d+E\d+|SPEC-\d+|REQ-\d+|SHOT-\d+|#\d+)/i)?.[1] ?? cells[0];
        tableRows.push({
          filePath: doc.path,
          line: lineStart,
          headers: currentMdTableHeaders,
          cells,
          key,
        });
      }
      blocks.push({
        index: blocks.length,
        kind: 'table_row',
        text: trimmed,
        rawText: rawLine,
        lineStart,
        lineEnd: lineStart,
        charStart,
        charEnd,
      });
      // Still parse sentences inside table cells for claims/blacklists, tagging header rows cleanly
      const tableCitations = extractInlineCitations(rawLine);
      sentences.push({
        blockIndex: blocks.length - 1,
        text: trimmed,
        lineStart,
        lineEnd: lineStart,
        charStart,
        charEnd,
        hasCitation: tableCitations.length > 0,
        citations: tableCitations,
        pageNumber: resolvePageNumber(lineStart, doc.pageStarts),
        isTableHeader: isHeaderRow,
      });
      continue;
    } else {
      currentMdTableHeaders = [];
    }

    const blockKind: ParsedBlock['kind'] = /^#{1,6}\s+/.test(trimmed)
      ? 'heading'
      : /^>\s*/.test(trimmed)
        ? 'blockquote'
        : /^[-*+]\s+|^\d+[.)]\s+/.test(trimmed)
          ? 'list_item'
          : 'paragraph';

    const blockIndex = blocks.length;
    blocks.push({
      index: blockIndex,
      kind: blockKind,
      text: trimmed,
      rawText: rawLine,
      lineStart,
      lineEnd: lineStart,
      charStart,
      charEnd,
    });

    if (blockKind === 'heading') continue;

    // Split line into sentences (preserving character offsets cleanly)
    const sentenceRegex = /[^。！？!?\n]+(?:[。！？!?]+|$)/g;
    let sm: RegExpExecArray | null;
    while ((sm = sentenceRegex.exec(rawLine)) !== null) {
      const segRaw = sm[0];
      const leadingWs = segRaw.length - segRaw.trimStart().length;
      const segTrimmed = segRaw.trim();
      if (segTrimmed.length < 4) continue;
      const sStart = charStart + sm.index + leadingWs;
      const sEnd = sStart + segTrimmed.length;
      const citations = extractInlineCitations(segTrimmed);
      // Also inherit line-level citations (e.g. footnote or source at end of bullet/paragraph)
      const lineCitations = citations.length > 0 ? citations : extractInlineCitations(rawLine);
      sentences.push({
        blockIndex,
        text: segTrimmed,
        lineStart,
        lineEnd: lineStart,
        charStart: sStart,
        charEnd: sEnd,
        hasCitation: lineCitations.length > 0,
        citations: lineCitations,
        pageNumber: resolvePageNumber(lineStart, doc.pageStarts),
      });
    }
  }

  // Extract structured notes (footnotes, endnotes, table notes, appendix notes) and tag note sentences
  const notes = extractDocumentNotes(lines, tableRows);
  const noteLineSet = new Set(notes.map((n) => n.line));
  for (const s of sentences) {
    if (noteLineSet.has(s.lineStart)) {
      s.isNoteLine = true;
    }
  }

  return {
    path: doc.path,
    kind,
    tier,
    rawText,
    normalizedText,
    lines,
    blocks,
    sentences,
    tableRows,
    notes,
    assetIds,
    externalRefs,
    prohibitions: extractProhibitions(lines),
    sourceUrl: doc.sourceUrl,
    sourceAuthor: doc.sourceAuthor,
    sourcePlatform: doc.sourcePlatform,
    sourcePublishedAt: doc.sourcePublishedAt,
    pageStarts: doc.pageStarts,
  };
}
