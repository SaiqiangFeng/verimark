import { buildDeterministicRewrites, buildResearchQueries } from './actions.js';
import { buildTextAnchor, stableHash } from './parser.js';
import type {
  AnnotationItem,
  DocumentNote,
  ExtractedTableRow,
  ParsedDocument,
  ParsedSentence,
  RuleDefinition,
} from './types.js';

export interface SampleSizeOccurrence {
  raw: string;
  value: number;
  line: number;
  sourceKind: 'body' | 'table' | 'table_note' | 'footnote' | 'endnote' | 'appendix';
  sectionHeading: string;
  marker?: string;
  scopeTokens: string[];
  isTotalExplicit: boolean;
  isArmBreakdown: boolean;
  attachedTableStartLine?: number;
  attachedTableEndLine?: number;
  excerpt: string;
}

export interface StatisticalDisclosureEvaluation {
  status: 'disclosed' | 'missing' | 'foreign_scope_only' | 'ambiguous_multiple';
  matched: SampleSizeOccurrence[];
  foreign: SampleSizeOccurrence[];
  reason: string;
}

const P_VALUE_CLAIM_REGEX = /(?:\bp\s*[<＜=＝]\s*0?\.\d+|\bp\s*值\s*(?:为|小于|低于|[<＜=＝])\s*0?\.\d+|统计(?:学)?显著|显著(?:高于|低于|优于|提升|差异))/i;

const METHODOLOGY_CLAIM_REGEX =
  /(?:调查显示|调研表明|问卷结果显示|实验表明|临床显示|用户调研|受访者中|显著提升|显著高于|显著优于|统计显著|实验组|\bp\s*[<＜=＝]\s*0?\.\d+|p\s*值)/i;

const METHODOLOGY_DISCLOSURE_CUES =
  /(?:样本量|样本规模|总样本|样本数|\b[Nn]\s*[=＝]\s*\d+|\d+\s*(?:名|位|例|份|家|个样本|人参与|名受试者|名学生|名参与者|例患者|例受试者|份问卷)|对照组|基准组|置信区间|统计周期|\d{4}\s*年\s*\d{1,2}\s*月[-–至]\d{1,2}\s*月)/i;

const SUPERSCRIPT_DIGITS: Record<string, string> = {
  '¹': '1',
  '²': '2',
  '³': '3',
  '⁴': '4',
  '⁵': '5',
  '⁶': '6',
  '⁷': '7',
  '⁸': '8',
  '⁹': '9',
  '①': '1',
  '②': '2',
  '③': '3',
  '④': '4',
  '⑤': '5',
  '⑥': '6',
  '⑦': '7',
  '⑧': '8',
  '⑨': '9',
  '⑩': '10',
};

function normalizeMarker(raw: string): string {
  const trimmed = raw.trim().replace(/^\[?\^?|\]$/g, '').replace(/^注\s*/, '');
  if (SUPERSCRIPT_DIGITS[trimmed]) return SUPERSCRIPT_DIGITS[trimmed];
  return trimmed.toLowerCase();
}

function extractInlineNoteMarkers(text: string): string[] {
  const markers = new Set<string>();
  for (const m of text.matchAll(/\[\^([^\]]+)\]/g)) {
    markers.add(normalizeMarker(m[1]));
  }
  for (const m of text.matchAll(/\[注\s*(\d{1,2})\]|（注\s*(\d{1,2})）|\(注\s*(\d{1,2})\)/g)) {
    const num = m[1] ?? m[2] ?? m[3];
    if (num) markers.add(normalizeMarker(num));
  }
  for (const m of text.matchAll(/([¹²³⁴⁵⁶⁷⁸⁹①②③④⑤⑥⑦⑧⑨⑩])/g)) {
    markers.add(normalizeMarker(m[1]));
  }
  // Trailing footnote asterisk attached to p-value or clause end, e.g., p < 0.01* or 显著*
  if (/(?:p\s*[<＜=＝]\s*0?\.\d+|显著|对照|实验|结果|差异|[)）])\s*([*†‡]{1,2})(?=$|[\s，。,；;])/i.test(text)) {
    const am = text.match(/(?:p\s*[<＜=＝]\s*0?\.\d+|显著|对照|实验|结果|差异|[)）])\s*([*†‡]{1,2})(?=$|[\s，。,；;])/i);
    if (am?.[1]) markers.add(am[1]);
  }
  return [...markers];
}

function extractScopeTokens(text: string): string[] {
  const tokens = new Set<string>();
  const patterns = [
    /(?:研究|实验|试验|测试|队列|分组|子研究|子样本|方案|模型|阶段|调研|调查|检验|表)\s*[一二三四五六七八九十\dA-Za-z]{1,4}/gi,
    /(?:Study|Experiment|Trial|Cohort|Group|Model|Table|Test)\s*[A-Za-z0-9]{1,4}\b/gi,
    /(?:[A-Za-z甲乙丙丁一二三四])\s*组/g,
    /(?:历史基线|基线调研|预实验|前测|后测|问卷调查|用户访谈|线上AB测试|临床试验|随机对照|另[一]?组|其他组|外部调查)/g,
  ];
  for (const re of patterns) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      tokens.add(m[0].replace(/\s+/g, '').toLowerCase());
    }
  }
  return [...tokens];
}

function getSectionHeadingForLine(lines: string[], lineNumber: number): string {
  for (let i = Math.min(lines.length - 1, lineNumber - 1); i >= 0; i--) {
    const trimmed = lines[i].trim();
    if (/^#{1,6}\s+/.test(trimmed)) {
      return trimmed.replace(/^#{1,6}\s+/, '').trim();
    }
  }
  return '';
}

function extractSampleSizesFromText(
  text: string,
  line: number,
  sourceKind: SampleSizeOccurrence['sourceKind'],
  sectionHeading: string,
  extraScopeTokens: string[] = [],
  meta?: { marker?: string; attachedTableStartLine?: number; attachedTableEndLine?: number }
): SampleSizeOccurrence[] {
  const results: SampleSizeOccurrence[] = [];
  const seenKey = new Set<string>();
  const baseScopes = [...new Set([...extractScopeTokens(text), ...extraScopeTokens])];

  const pushOcc = (raw: string, numStr: string, matchIdx: number) => {
    const val = Number(numStr.replace(/,/g, ''));
    if (!Number.isFinite(val) || val <= 0) return;
    // Narrow local context around this specific N mention for scope & decomposition detection
    const localStart = Math.max(0, matchIdx - 28);
    const localEnd = Math.min(text.length, matchIdx + raw.length + 24);
    const localCtx = text.slice(localStart, localEnd);
    const localScopes = extractScopeTokens(localCtx);
    const key = `${line}:${val}:${matchIdx}`;
    if (seenKey.has(key)) return;
    seenKey.add(key);

    const isTotalExplicit =
      /(?:总样本|总人数|总计|共计|共纳入|全样本|合计|overall|total)/i.test(localCtx) ||
      (/\bN\s*[=＝]/.test(raw) && !/(?:实验组|对照组|干预组|控制组|其中|各|子样本)/.test(localCtx));
    const isArmBreakdown =
      /(?:实验组|对照组|干预组|控制组|治疗组|安慰剂组|其中|两组各|每组各|各\s*\d+|子样本|亚组|\bn\s*[=＝])/i.test(localCtx);

    results.push({
      raw: raw.trim(),
      value: val,
      line,
      sourceKind,
      sectionHeading,
      marker: meta?.marker,
      scopeTokens: localScopes.length > 0 ? localScopes : baseScopes,
      isTotalExplicit,
      isArmBreakdown,
      attachedTableStartLine: meta?.attachedTableStartLine,
      attachedTableEndLine: meta?.attachedTableEndLine,
      excerpt: text.trim().slice(0, 140),
    });
  };

  // Pattern 1: Explicit N = 420 / n = 210
  for (const m of text.matchAll(/\b([Nn]\s*[=＝]\s*(\d+(?:,\d{3})*))\b/g)) {
    pushOcc(m[1], m[2], m.index ?? 0);
  }
  // Pattern 2: Chinese explicit sample size label ("样本量 320" / "样本规模为 150 例")
  for (const m of text.matchAll(
    /((?:总样本量|总样本数|总样本|样本量|样本规模|样本总数|样本数)[：:为达共约\s]*(\d+(?:,\d{3})*)\s*(?:名|位|例|份|家|人|个)?)/g
  )) {
    pushOcc(m[1], m[2], m.index ?? 0);
  }
  // Pattern 3: Direct participant counts ("共 320 例受试者", "120 名学生参与") when not already captured right next to N=
  for (const m of text.matchAll(
    /(?:共|纳入|招募|抽取|回收|覆盖|基于|针对)?\s*(\d+(?:,\d{3})*)\s*(名受试者|例受试者|例患者|名参与者|名学生|份有效问卷|份问卷|个样本|人参与|人样本)/g
  )) {
    const val = Number(m[1].replace(/,/g, ''));
    const alreadySameLineVal = results.some((r) => r.line === line && r.value === val);
    if (!alreadySameLineVal) {
      pushOcc(`${m[1]}${m[2]}`, m[1], m.index ?? 0);
    }
  }

  return results;
}

function getTableRanges(tableRows: ExtractedTableRow[]): Array<{ startLine: number; endLine: number; rows: ExtractedTableRow[] }> {
  const ranges: Array<{ startLine: number; endLine: number; rows: ExtractedTableRow[] }> = [];
  let current: ExtractedTableRow[] = [];
  for (const row of tableRows) {
    if (current.length > 0 && row.line - current[current.length - 1].line > 3) {
      ranges.push({
        startLine: Math.max(1, current[0].line - 2),
        endLine: current[current.length - 1].line,
        rows: current,
      });
      current = [];
    }
    current.push(row);
  }
  if (current.length > 0) {
    ranges.push({
      startLine: Math.max(1, current[0].line - 2),
      endLine: current[current.length - 1].line,
      rows: current,
    });
  }
  return ranges;
}

/**
 * Collects all sample-size disclosures across body prose, tables (N columns & cells),
 * table notes, footnotes, endnotes, and appendix sections with full scope metadata.
 */
export function collectDocumentSampleSizes(doc: ParsedDocument): SampleSizeOccurrence[] {
  const all: SampleSizeOccurrence[] = [];
  const noteLines = new Set<number>((doc.notes ?? []).map((n) => n.line));
  const tableRanges = getTableRanges(doc.tableRows);
  const tableRowLines = new Set<number>(doc.tableRows.map((r) => r.line));

  // 1. Structured notes (footnotes, endnotes, table notes, appendix notes)
  for (const note of doc.notes ?? []) {
    const heading = getSectionHeadingForLine(doc.lines, note.line);
    const kind: SampleSizeOccurrence['sourceKind'] =
      note.kind === 'table_note'
        ? 'table_note'
        : note.kind === 'endnote'
          ? 'endnote'
          : note.kind === 'appendix_note'
            ? 'appendix'
            : 'footnote';
    all.push(
      ...extractSampleSizesFromText(note.text, note.line, kind, heading, extractScopeTokens(heading), {
        marker: note.marker ? normalizeMarker(note.marker) : undefined,
        attachedTableStartLine: note.attachedTableStartLine,
        attachedTableEndLine: note.attachedTableEndLine,
      })
    );
  }

  // 2. Table cells & explicit Sample Size / N columns
  for (const tr of tableRanges) {
    const heading = getSectionHeadingForLine(doc.lines, tr.startLine);
    const captionLine = doc.lines[Math.max(0, tr.startLine - 2)] ?? '';
    const tableScopes = [...new Set([...extractScopeTokens(heading), ...extractScopeTokens(captionLine)])];

    for (const row of tr.rows) {
      const rowKey = (row.cells[0] ?? '').trim();
      const rowScopes = [...new Set([...tableScopes, ...extractScopeTokens(rowKey)])];
      for (let c = 0; c < row.cells.length; c++) {
        const header = (row.headers[c] ?? '').trim();
        const cell = (row.cells[c] ?? '').trim();
        const isSampleCol =
          /(?:样本量|样本数|样本规模|受试者数|sample\s*size|\(\s*N\s*\)|（\s*N\s*）)/i.test(header) ||
          /^N$/i.test(header);
        if (isSampleCol) {
          const numMatch = cell.match(/^(?:[Nn]\s*[=＝]\s*)?(\d+(?:,\d{3})*)\s*(?:名|位|例|份|人|个)?$/);
          if (numMatch) {
            const val = Number(numMatch[1].replace(/,/g, ''));
            if (Number.isFinite(val) && val > 0) {
              all.push({
                raw: `${header}=${cell}`,
                value: val,
                line: row.line,
                sourceKind: 'table',
                sectionHeading: heading,
                scopeTokens: rowScopes,
                isTotalExplicit: /(?:合计|总计|总样本|all|total)/i.test(rowKey),
                isArmBreakdown: !/(?:合计|总计|总样本|all|total)/i.test(rowKey),
                attachedTableStartLine: tr.startLine,
                attachedTableEndLine: tr.endLine,
                excerpt: row.cells.join(' | ').slice(0, 140),
              });
              continue;
            }
          }
        }
        // Also extract inline N=... inside any table cell
        all.push(
          ...extractSampleSizesFromText(cell, row.line, 'table', heading, rowScopes, {
            attachedTableStartLine: tr.startLine,
            attachedTableEndLine: tr.endLine,
          })
        );
      }
    }
  }

  // 3. Body prose lines (excluding lines already parsed as notes or table rows)
  for (let i = 0; i < doc.lines.length; i++) {
    const lineNum = i + 1;
    if (noteLines.has(lineNum) || tableRowLines.has(lineNum)) continue;
    const rawLine = doc.lines[i].trim();
    if (!rawLine || /^#{1,6}\s+/.test(rawLine)) continue;
    const heading = getSectionHeadingForLine(doc.lines, lineNum);
    const sourceKind: SampleSizeOccurrence['sourceKind'] = /(?:附录|统计说明|样本说明|Appendix)/i.test(heading)
      ? 'appendix'
      : 'body';
    all.push(
      ...extractSampleSizesFromText(rawLine, lineNum, sourceKind, heading, extractScopeTokens(heading))
    );
  }

  return all;
}

/**
 * Checks whether a set of sample-size occurrences represents genuinely conflicting/ambiguous
 * distinct N values (A-STAT-04) vs a coherent total+subgroup decomposition (e.g. N=420 = 210+210,
 * or paired arms N=120 / N=120).
 */
function hasAmbiguousMultipleN(occurrences: SampleSizeOccurrence[]): boolean {
  const uniqueVals = [...new Set(occurrences.map((o) => o.value))];
  if (uniqueVals.length <= 1) return false;

  // Coherent case 1: One value is explicit total and the remaining arm values sum to it (e.g. N=420, n1=210, n2=210)
  const maxVal = Math.max(...uniqueVals);
  const nonMax = occurrences.filter((o) => o.value !== maxVal);
  const sumArms = nonMax.reduce((acc, o) => acc + o.value, 0);
  if (sumArms === maxVal && nonMax.length >= 2) return false;
  // Also handle "N=420 (两组各 210)" where 210 appears once with "各"
  if (nonMax.length === 1 && nonMax[0].value * 2 === maxVal && /两组各|每组各|各\s*\d+/.test(nonMax[0].excerpt)) {
    return false;
  }

  // Coherent case 2: All occurrences are on the SAME line and explicitly describe arm breakdown (e.g. 实验组 n=120，对照组 n=100)
  const distinctLines = new Set(occurrences.map((o) => o.line));
  if (
    distinctLines.size === 1 &&
    occurrences.every((o) => o.isArmBreakdown || /(?:实验组|对照组|干预组|治疗组|其中|共)/.test(o.excerpt))
  ) {
    return false;
  }

  // Otherwise: different lines (e.g. body vs footnote) carry different unlinked N values!
  return true;
}

function scopesConflict(claimScopes: string[], candScopes: string[]): boolean {
  if (claimScopes.length === 0 || candScopes.length === 0) return false;
  // If they share ANY scope token, they are aligned
  if (claimScopes.some((t) => candScopes.includes(t))) return false;
  // If both carry explicit study/experiment/group identifiers (e.g. 研究一 vs 研究二, A组 vs B组) with zero overlap -> conflict!
  const idTokenRe = /(?:研究|实验|试验|测试|队列|模型|组|study|experiment|trial|cohort|group|model|表|table)/i;
  const claimHasId = claimScopes.some((t) => idTokenRe.test(t));
  const candHasId = candScopes.some((t) => idTokenRe.test(t));
  return claimHasId && candHasId;
}

/**
 * Evaluates whether a statistical significance claim sentence has an unambiguous, properly
 * linked sample-size disclosure across body, table, table footnote, footnote, endnote, or appendix.
 */
export function evaluateStatisticalSampleSizeDisclosure(
  doc: ParsedDocument,
  sentence: ParsedSentence,
  allSamples: SampleSizeOccurrence[],
  allPValueLines: number[]
): StatisticalDisclosureEvaluation {
  const heading = getSectionHeadingForLine(doc.lines, sentence.lineStart);
  const fullLine = doc.lines[sentence.lineStart - 1] ?? sentence.text;
  const claimMarkers = [...new Set([...extractInlineNoteMarkers(sentence.text), ...extractInlineNoteMarkers(fullLine)])];
  const claimScopes = [...new Set([...extractScopeTokens(sentence.text), ...extractScopeTokens(fullLine), ...extractScopeTokens(heading)])];
  const tableRanges = getTableRanges(doc.tableRows);
  const enclosingTable = tableRanges.find(
    (tr) => sentence.lineStart >= tr.startLine && sentence.lineStart <= tr.endLine
  );

  // Also check if another paragraph/section has an explicit "other dataset / another group" cue
  const foreignCueRe = /(?:另[一]?组|另一项|其他组|外部问卷|历史基线|基线调研|预调研)/;

  const matched: SampleSizeOccurrence[] = [];
  const foreign: SampleSizeOccurrence[] = [];

  // 1. Direct same-sentence / same-line sample size
  const sameLineSamples = allSamples.filter((o) => o.line === sentence.lineStart);
  for (const occ of sameLineSamples) {
    if (scopesConflict(claimScopes, occ.scopeTokens)) {
      foreign.push(occ);
    } else {
      matched.push(occ);
    }
  }

  // 2. Explicitly referenced footnote / endnote markers (e.g. [^1], *, ①, [注1])
  if (claimMarkers.length > 0) {
    for (const occ of allSamples) {
      if (occ.marker && claimMarkers.includes(occ.marker)) {
        if (scopesConflict(claimScopes, occ.scopeTokens)) foreign.push(occ);
        else matched.push(occ);
      }
    }
  }

  // 3. If sentence is inside a table: check same-table sample column & attached table notes
  if (enclosingTable) {
    for (const occ of allSamples) {
      if (occ.line === sentence.lineStart) continue;
      if (
        occ.attachedTableStartLine === enclosingTable.startLine &&
        occ.attachedTableEndLine === enclosingTable.endLine
      ) {
        if (occ.sourceKind === 'table_note') {
          if (scopesConflict(claimScopes, occ.scopeTokens)) foreign.push(occ);
          else matched.push(occ);
        } else if (occ.sourceKind === 'table' && occ.line === sentence.lineStart) {
          matched.push(occ);
        }
      }
    }
    // Check caption line right above table
    for (const occ of allSamples) {
      if (occ.sourceKind === 'body' && occ.line >= enclosingTable.startLine - 2 && occ.line < enclosingTable.startLine) {
        if (!scopesConflict(claimScopes, occ.scopeTokens)) matched.push(occ);
      }
    }
  }

  // 4. Body prose referencing a table (A-STAT-05) or adjacent/same-section disclosure
  if (!enclosingTable) {
    const referencesTable = /(?:上表|下表|如表|见表|表中|表格|表\s*\d|Table\s*\d)/i.test(sentence.text);
    for (const occ of allSamples) {
      if (matched.includes(occ) || foreign.includes(occ)) continue;

      if (occ.sourceKind === 'table' || occ.sourceKind === 'table_note') {
        const sameSection = !heading || !occ.sectionHeading || occ.sectionHeading === heading;
        if (scopesConflict(claimScopes, occ.scopeTokens)) {
          foreign.push(occ);
        } else if (referencesTable || sameSection) {
          matched.push(occ);
        } else {
          foreign.push(occ);
        }
        continue;
      }

      if (occ.sourceKind === 'footnote' || occ.sourceKind === 'endnote' || occ.sourceKind === 'appendix') {
        // Unmarked footnote/appendix explicitly referencing statistical test / current scope
        const explicitlyExplainsTest =
          /(?:上述|本(?:项|次)?(?:实验|研究|检验|统计)|p\s*[<＜=＝]|显著|样本量|受试者)/i.test(occ.excerpt);
        if (scopesConflict(claimScopes, occ.scopeTokens)) {
          foreign.push(occ);
        } else if (
          claimMarkers.length === 0 &&
          (explicitlyExplainsTest || (occ.scopeTokens.length > 0 && occ.scopeTokens.some((t) => claimScopes.includes(t))))
        ) {
          // Only auto-bind unmarked footnote/appendix when there isn't a different p-value test closer to another scope
          if (allPValueLines.length <= 1 || occ.scopeTokens.some((t) => claimScopes.includes(t))) {
            matched.push(occ);
          } else {
            foreign.push(occ);
          }
        } else if (occ.marker && claimMarkers.length > 0 && !claimMarkers.includes(occ.marker)) {
          // Belongs to a DIFFERENT footnote marker -> foreign!
          foreign.push(occ);
        } else {
          foreign.push(occ);
        }
        continue;
      }

      // Body prose sample size on another line
      const lineDist = Math.abs(occ.line - sentence.lineStart);
      const sameSection = occ.sectionHeading === heading;
      const isExplicitForeignPhrase = foreignCueRe.test(occ.excerpt) && !foreignCueRe.test(sentence.text);
      const anotherTestCloser = allPValueLines.some(
        (otherLine) => otherLine !== sentence.lineStart && Math.abs(occ.line - otherLine) < lineDist
      );

      if (scopesConflict(claimScopes, occ.scopeTokens) || isExplicitForeignPhrase || anotherTestCloser) {
        foreign.push(occ);
      } else if (sameSection && lineDist <= 2) {
        // Directly adjacent context in the same paragraph/section with no conflicting scope
        matched.push(occ);
      } else {
        foreign.push(occ);
      }
    }
  } else {
    // Table row: also check unmarked footnotes/appendix only if nothing matched yet
    if (matched.length === 0) {
      for (const occ of allSamples) {
        if (matched.includes(occ) || foreign.includes(occ)) continue;
        if (
          (occ.sourceKind === 'footnote' || occ.sourceKind === 'endnote' || occ.sourceKind === 'appendix') &&
          !scopesConflict(claimScopes, occ.scopeTokens) &&
          /(?:上述|本表|表格|检验|p\s*[<＜=＝]|受试者|样本量)/i.test(occ.excerpt)
        ) {
          matched.push(occ);
        } else {
          foreign.push(occ);
        }
      }
    }
  }

  // Deduplicate matched list
  const uniqueMatched = matched.filter(
    (item, idx, arr) => arr.findIndex((x) => x.line === item.line && x.value === item.value) === idx
  );
  const uniqueForeign = foreign.filter(
    (item, idx, arr) => arr.findIndex((x) => x.line === item.line && x.value === item.value) === idx
  );

  if (uniqueMatched.length > 0) {
    // Check A-STAT-04: multiple conflicting N values across body & footnote / different lines
    if (hasAmbiguousMultipleN(uniqueMatched)) {
      const vals = [...new Set(uniqueMatched.map((m) => `N=${m.value}(L${m.line})`))].join(' vs ');
      return {
        status: 'ambiguous_multiple',
        matched: uniqueMatched,
        foreign: uniqueForeign,
        reason: `正文/表格/脚注中同时出现多个不同样本量（${vals}），且未说明分组汇总关系，需人工确认哪一样本量对应当前统计检验。`,
      };
    }
    return {
      status: 'disclosed',
      matched: uniqueMatched,
      foreign: uniqueForeign,
      reason: `已关联到样本量披露：${uniqueMatched.map((m) => `${m.raw}（第 ${m.line} 行，${m.sourceKind}）`).join('、')}。`,
    };
  }

  if (uniqueForeign.length > 0) {
    const fDesc = uniqueForeign
      .slice(0, 3)
      .map((f) => `${f.raw}（第 ${f.line} 行${f.scopeTokens.length > 0 ? ` · ${f.scopeTokens[0]}` : ''}）`)
      .join('、');
    return {
      status: 'foreign_scope_only',
      matched: [],
      foreign: uniqueForeign,
      reason: `当前统计检验未明确披露对应样本量；文内虽出现其他分组/研究或未建立对应关系的样本量（${fDesc}），但不得直接混用，请明确标注当前检验的样本量 N。`,
    };
  }

  return {
    status: 'missing',
    matched: [],
    foreign: [],
    reason: '全文正文、表格、表注、脚注、尾注及附录中均未发现与该统计检验对应的样本量（N）披露。',
  };
}

/**
 * Runs Package A statistical completeness checks with structured footnote/table/appendix linking.
 */
export function runStatisticalDisclosureChecks(
  doc: ParsedDocument,
  rule: RuleDefinition,
  now: string,
  classifyRegister: (text: string) => AnnotationItem['register']
): AnnotationItem[] {
  const out: AnnotationItem[] = [];
  if (doc.kind === 'image' || doc.kind === 'json' || doc.kind === 'csv') return out;

  const allSamples = collectDocumentSampleSizes(doc);
  const pValueLines = doc.sentences
    .filter((s) => !s.isTableHeader && !s.isNoteLine && P_VALUE_CLAIM_REGEX.test(s.text))
    .map((s) => s.lineStart);

  for (const s of doc.sentences) {
    if (s.text.length < 6) continue;
    // Never flag table headers (e.g. "| 指标 | 实验组 | 对照组 | p 值 |") or footnote definition lines themselves
    if (s.isTableHeader || s.isNoteLine) continue;

    const isPValueClaim = P_VALUE_CLAIM_REGEX.test(s.text);
    const isMethodClaim = METHODOLOGY_CLAIM_REGEX.test(s.text);
    if (!isPValueClaim && !isMethodClaim) continue;

    const register = classifyRegister(s.text);
    const anchor = buildTextAnchor(
      doc.path,
      doc.normalizedText,
      doc.lines,
      s.blockIndex,
      s.charStart,
      s.charEnd,
      s.text,
      s.pageNumber
    );

    if (isPValueClaim) {
      const evalRes = evaluateStatisticalSampleSizeDisclosure(doc, s, allSamples, pValueLines);
      if (evalRes.status === 'disclosed') {
        continue;
      }

      const mm = s.text.match(P_VALUE_CLAIM_REGEX)?.[0] ?? '统计显著性';
      const isAmbiguous = evalRes.status === 'ambiguous_multiple';
      const isForeign = evalRes.status === 'foreign_scope_only';

      const title = isAmbiguous
        ? `样本量对应关系待确认（多处不同 N）：「${mm}」`
        : isForeign
          ? `统计检验样本量归属不明确（文内仅有其他组/研究 N）：「${mm}」`
          : `统计显著性缺样本量披露：「${mm}」`;

      const marginNote = isAmbiguous
        ? `🧪 检出多个不同 N（${evalRes.matched.map((m) => `N=${m.value}`).join(' vs ')}）：请确认哪项对应「${mm}」`
        : isForeign
          ? `🧪 「${mm}」未绑定自身样本量 N（文内仅见其他分组 N，不得混用）`
          : `🧪 报告了「${mm}」却全文未披露样本量 N：无法评估统计功效`;

      const refs = [...evalRes.matched, ...evalRes.foreign].slice(0, 4).map((o) => ({
        label: `候选样本量：${o.raw}（第 ${o.line} 行 · ${o.sourceKind}）`,
        kind: 'inline_citation' as const,
        target: doc.path,
        line: o.line,
        excerpt: o.excerpt,
      }));

      out.push({
        id: `ann_${stableHash(`${rule.id}:${doc.path}:${s.lineStart}:stat-${evalRes.status}-${mm}`)}`,
        ruleId: rule.id,
        title,
        marginNote,
        status: 'unverified',
        severity: isAmbiguous ? 'medium' : rule.defaultSeverity,
        category: 'provenance',
        origin: 'deterministic',
        verificationLayer: 'L1_deterministic',
        register,
        anchor,
        explanation: evalRes.reason,
        evidenceRefs: refs,
        suggestedQueries: buildResearchQueries(s.text, 'citation'),
        rewriteOptions: buildDeterministicRewrites(
          s.text,
          'unverified',
          isAmbiguous || isForeign
            ? '在句中或对应脚注中明确指明该统计检验使用的具体样本量 N 及其分组归属'
            : '补充样本量（N=...）、采样时间窗与对照口径'
        ),
        createdAt: now,
      });
      continue;
    }

    // Non-p-value methodology claims (e.g., "调研表明 / 问卷结果显示")
    const nearbyCtx = [
      doc.lines[s.lineStart - 2] ?? '',
      s.text,
      doc.lines[s.lineStart] ?? '',
    ].join(' ');
    const hasLinkedNoteDisclosure =
      extractInlineNoteMarkers(s.text).some((mk) =>
        (doc.notes ?? []).some((n) => n.marker && normalizeMarker(n.marker) === mk && METHODOLOGY_DISCLOSURE_CUES.test(n.text))
      );

    if (!METHODOLOGY_DISCLOSURE_CUES.test(nearbyCtx) && !hasLinkedNoteDisclosure && allSamples.length === 0) {
      const mm = s.text.match(METHODOLOGY_CLAIM_REGEX)?.[0] ?? '调研/实验结论';
      out.push({
        id: `ann_${stableHash(`${rule.id}:${doc.path}:${s.lineStart}:method-${mm}`)}`,
        ruleId: rule.id,
        title: `科研/调研口径缺项（缺样本量/时间窗/对照组）：「${mm}」`,
        marginNote: `🧪 「${mm}」缺样本量与时间窗：无法评估统计显著性`,
        status: 'unverified',
        severity: rule.defaultSeverity,
        category: 'provenance',
        origin: 'deterministic',
        verificationLayer: 'L1_deterministic',
        register,
        anchor,
        explanation: `句中给出调研或实验结论（「${mm}」），但同句、相邻上下文及关联脚注均未披露样本规模（N）、采集时间窗口或对照组设定，难以独立复现或判断偏差。`,
        evidenceRefs: [],
        suggestedQueries: buildResearchQueries(s.text, 'citation'),
        rewriteOptions: buildDeterministicRewrites(
          s.text,
          'unverified',
          '补充样本量（N=...）、采样时间窗与对照口径'
        ),
        createdAt: now,
      });
    }
  }

  return out;
}
