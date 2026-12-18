import { buildDeterministicRewrites } from './actions.js';
import {
  cleanFinancialLabel,
  extractPeriodTag,
  extractUnitFromLabel,
  parseMeasuredNumber,
  type MeasuredNumber,
} from './financial-forensics.js';
import { buildTextAnchor, stableHash } from './parser.js';
import type {
  AnnotationItem,
  ExtractedTableRow,
  ParsedDocument,
  RuleDefinition,
} from './types.js';

/**
 * Package E1: Intra-Document Table-to-Prose Data Binding Mismatch Detector (AI04 / §7.1)
 * Detects deterministic data mismatches when a document includes both a source table and prose citing it:
 * 1) Right number bound to the wrong entity / table row (row mapping swap)
 * 2) Right number bound to the wrong year / period column
 * 3) Right digits bound to the wrong unit scale (e.g. 万元 vs 亿元 / 元)
 * 4) Right number swapped across similar metric columns (e.g. 成本 vs 毛利, 营收 vs 利润)
 * 5) Prose ranking/direction claim contradicting table values ("A 高于 B" while table has A < B)
 *
 * Honesty boundary: Only evaluates against data tables actually present inside the document.
 * External unprovided sources remain explicitly marked `cited_unverified` / `source_exists`.
 */

interface IndexedTableCell {
  tableIdx: number;
  line: number;
  rowKeyRaw: string;
  rowKeyNorm: string;
  colIdx: number;
  colHeaderRaw: string;
  colHeaderClean: string;
  period?: string;
  unit: string;
  measured: MeasuredNumber;
  rowText: string;
}

function makeMismatchId(ruleId: string, filePath: string, line: number, tag: string): string {
  return `ann_${stableHash(`${ruleId}:${filePath}:${line}:${tag.slice(0, 56)}`)}`;
}

function normKey(raw: string): string {
  return cleanFinancialLabel(raw)
    .replace(/(?:区域|地区|分公司|部门|模块|产品线)$/g, '')
    .replace(/\s+/g, '')
    .toLowerCase();
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function metricTokensMatch(colClean: string, textWindow: string): boolean {
  if (!colClean || colClean.length < 2) return false;
  if (textWindow.includes(colClean)) return true;
  const aliasGroups: RegExp[] = [
    /(?:营业收入|营业总收入|销售收入|总收入|营收|销售额|收入)/,
    /(?:营业成本|总成本|销售成本|成本)/,
    /(?:毛利|毛利润|毛利额)/,
    /(?:净利润|营业利润|利润总额|净利|利润)/,
    /(?:毛利率|综合毛利率)/,
    /(?:净利率|净利润率|利润率)/,
    /(?:销量|销售量|出货量)/,
    /(?:客户数|用户数|活跃用户)/,
    /(?:准确率|正确率|得分|评分|F1)/i,
    /(?:预算|金额|投资额|合同额)/,
  ];
  for (const grp of aliasGroups) {
    if (grp.test(colClean) && grp.test(textWindow)) return true;
  }
  return false;
}

function detectTableDefaultUnit(doc: ParsedDocument, tableStartLine: number): string {
  for (let i = Math.max(0, tableStartLine - 4); i < Math.min(doc.lines.length, tableStartLine); i++) {
    const u = extractUnitFromLabel(doc.lines[i]);
    if (u) return u;
  }
  return '';
}

export function runIntraDocDataMismatchChecks(
  doc: ParsedDocument,
  rule: RuleDefinition,
  now: string
): { annotations: AnnotationItem[]; matchedLines: Set<number> } {
  const out: AnnotationItem[] = [];
  const matchedLines = new Set<number>();
  if (doc.kind === 'image' || doc.kind === 'json' || doc.kind === 'csv' || doc.tableRows.length === 0) {
    return { annotations: out, matchedLines };
  }

  // Group rows into distinct tables
  const tables: ExtractedTableRow[][] = [];
  let cur: ExtractedTableRow[] = [];
  for (const r of doc.tableRows) {
    if (cur.length > 0 && r.line - cur[cur.length - 1].line > 3) {
      tables.push(cur);
      cur = [];
    }
    cur.push(r);
  }
  if (cur.length > 0) tables.push(cur);

  // Build indexed table cell repository
  const cells: IndexedTableCell[] = [];
  const tableLines = new Set<number>(doc.tableRows.map((r) => r.line));

  for (let tIdx = 0; tIdx < tables.length; tIdx++) {
    const rows = tables[tIdx];
    const startLine = Math.max(1, rows[0].line - 2);
    const defaultUnit = detectTableDefaultUnit(doc, startLine);
    const captionPeriod = extractPeriodTag(doc.lines.slice(Math.max(0, startLine - 3), startLine).join(' '));

    for (const row of rows) {
      const rowKeyRaw = cleanFinancialLabel(row.cells[0] ?? '');
      if (!rowKeyRaw || rowKeyRaw.length < 2) continue;
      if (/^(?:合计|总计|小计|汇总|total|sum|指标|项目|序号|编号)$/i.test(rowKeyRaw)) continue;
      const rowUnit = extractUnitFromLabel(row.cells[0] ?? '') || defaultUnit;

      for (let c = 1; c < row.cells.length; c++) {
        const headerRaw = row.headers[c] ?? '';
        const colUnit = extractUnitFromLabel(headerRaw) || rowUnit;
        const measured = parseMeasuredNumber(row.cells[c] ?? '', colUnit);
        if (!measured) continue;
        const colPeriod = extractPeriodTag(headerRaw) ?? extractPeriodTag(row.cells[0] ?? '') ?? captionPeriod;
        const colHeaderClean = cleanFinancialLabel(headerRaw)
          .replace(/(?:19|20)\d{2}\s*年?(?:Q[1-4]|第[一二三四]季度|上半年|下半年)?/gi, '')
          .replace(/^(?:的|年)/, '')
          .trim();

        cells.push({
          tableIdx: tIdx,
          line: row.line,
          rowKeyRaw,
          rowKeyNorm: normKey(rowKeyRaw),
          colIdx: c,
          colHeaderRaw: headerRaw,
          colHeaderClean: colHeaderClean || cleanFinancialLabel(headerRaw),
          period: colPeriod,
          unit: measured.unit || colUnit,
          measured,
          rowText: row.cells.join(' | ').slice(0, 140),
        });
      }
    }
  }

  if (cells.length === 0) return { annotations: out, matchedLines };

  // Collect unique row keys sorted by longest-first so "华东区" matches before "华东"
  const distinctRows = [...new Map(cells.map((c) => [c.rowKeyRaw, c.rowKeyNorm])).entries()].sort(
    (a, b) => b[0].length - a[0].length
  );

  for (const s of doc.sentences) {
    if (s.isTableHeader || s.isNoteLine || tableLines.has(s.lineStart)) continue;
    const text = s.text;
    // Skip prohibition or explicit delta/change comparison sentences like "由 320 增至 410"
    if (/(?:严禁|禁止|由\s*\d.*增至|从\s*\d.*增至|增长了|减少了|差额为|相比.*高出)/.test(text)) continue;

    // 1. Check prose numeric mentions bound to a table row key
    for (const [rowKeyRaw, rowKeyNorm] of distinctRows) {
      const shortKey = rowKeyRaw.replace(/(?:区|部|组|模块|公司)$/, '');
      const keyMatchRe = new RegExp(
        `(${escapeRegex(rowKeyRaw)}${shortKey.length >= 2 && shortKey !== rowKeyRaw ? `|${escapeRegex(shortKey)}` : ''})`
      );
      const km = text.match(keyMatchRe);
      if (!km || km.index === undefined) continue;

      // Inspect the clause right around/after the mentioned rowKey (stops before next distinct entity!)
      const afterStart = km.index;
      let clauseEnd = Math.min(text.length, afterStart + 72);
      // Clip clause before another distinct rowKey so we don't grab a neighbor entity's number!
      for (const [otherRaw] of distinctRows) {
        if (otherRaw === rowKeyRaw) continue;
        const otherPos = text.indexOf(otherRaw, afterStart + km[0].length);
        if (otherPos > 0 && otherPos < clauseEnd) {
          clauseEnd = otherPos;
        }
      }
      const clause = text.slice(Math.max(0, afterStart - 16), clauseEnd);
      const postEntityClause = text.slice(afterStart + km[0].length, clauseEnd);

      // Extract the first substantive non-year numeric value stated for this entity (handling "2026 年" without digit backtracking!)
      const valRe =
        /(?:达到|实现|录得|写成|写为|记为|标为|共计|为|达|约|是|占|[：:]|\s)\s*([¥￥$]?\d+(?:,\d{3})*(?:\.\d+)?)(?!\d|\.\d)\s*(亿元|万元|千元|亿美元|万美元|美元|人民币|元|万|亿|%|％|人|名|家|台|件|分|标箱|辆)?(?!\s*[年月日])/g;
      let valMatch: RegExpExecArray | null = null;
      for (const cand of postEntityClause.matchAll(valRe)) {
        if (!cand[2] && /^(?:19|20)\d{2}$/.test(cand[1])) continue;
        valMatch = cand;
        break;
      }
      if (!valMatch) continue;

      const rowCells = cells.filter((c) => c.rowKeyNorm === rowKeyNorm);
      if (rowCells.length === 0) continue;

      const mentionedPeriod = extractPeriodTag(clause);
      // Choose candidate target cells for this row matching period and/or metric column
      let targetCandidates = rowCells;
      if (mentionedPeriod) {
        const periodFiltered = targetCandidates.filter((c) => c.period === mentionedPeriod);
        if (periodFiltered.length > 0) targetCandidates = periodFiltered;
      }
      const metricFiltered = targetCandidates.filter((c) => metricTokensMatch(c.colHeaderClean, clause));
      if (metricFiltered.length > 0) targetCandidates = metricFiltered;

      // Require clear single expected cell (avoid guessing when ambiguous across multiple unspecified columns)
      if (targetCandidates.length !== 1) continue;
      const expectedCell = targetCandidates[0];
      const statedMeasured = parseMeasuredNumber(`${valMatch[1]}${valMatch[2] ?? ''}`, valMatch[2] ? '' : expectedCell.unit);
      if (!statedMeasured) continue;

      // Check if it already matches accurately (after unit normalization!)
      if (
        statedMeasured.unitGroup === expectedCell.measured.unitGroup &&
        Math.abs(statedMeasured.normalizedValue - expectedCell.measured.normalizedValue) <=
          Math.max(0.05, Math.abs(expectedCell.measured.normalizedValue) * 0.005)
      ) {
        continue;
      }

      // MISMATCH DETECTED! Now diagnose the EXACT mismatch type (§7.1)!
      matchedLines.add(s.lineStart);
      const anchor = buildTextAnchor(doc.path, doc.normalizedText, doc.lines, s.blockIndex, s.charStart, s.charEnd, s.text);

      // Diagnosis A: Wrong Unit Binding (same digits, different scale unit — e.g. 350万元 vs 350亿元 / 350元)
      const sameDigits = Math.abs(statedMeasured.rawValue - expectedCell.measured.rawValue) <= 0.01;
      const diffScale =
        Boolean(valMatch[2]) &&
        expectedCell.unit &&
        statedMeasured.unit !== expectedCell.unit &&
        statedMeasured.scale !== expectedCell.measured.scale;

      if (sameDigits && diffScale) {
        const ratio = Math.max(statedMeasured.scale, expectedCell.measured.scale) / Math.min(statedMeasured.scale, expectedCell.measured.scale);
        out.push({
          id: makeMismatchId(rule.id, doc.path, s.lineStart, `unit-mismatch-${rowKeyRaw}-${statedMeasured.rawText}`),
          ruleId: rule.id,
          title: `数据错配（单位错绑）：「${rowKeyRaw}」表内为 ${expectedCell.measured.rawText}${expectedCell.unit && !expectedCell.measured.rawText.includes(expectedCell.unit) ? expectedCell.unit : ''}，正文误写为 ${statedMeasured.rawText}`,
          marginNote: `🚨 单位错配：数值 ${statedMeasured.rawValue} 相同，但表内单位「${expectedCell.unit}」≠ 正文「${statedMeasured.unit}」`,
          status: 'conflict',
          severity: 'blocker',
          category: 'consistency',
          origin: 'deterministic',
          verificationLayer: 'L1_deterministic',
          anchor,
          explanation: `正文第 ${s.lineStart} 行引用「${rowKeyRaw}」的「${expectedCell.colHeaderRaw}」时，数字 ${statedMeasured.rawValue} 与表格第 ${expectedCell.line} 行一致，但单位由表格的「${expectedCell.unit}」误写为「${statedMeasured.unit}」（相差 ${ratio} 倍）。`,
          evidenceRefs: [
            {
              label: `原始表格第 ${expectedCell.line} 行（${expectedCell.colHeaderRaw}: ${expectedCell.measured.rawText}${expectedCell.unit && !expectedCell.measured.rawText.includes(expectedCell.unit) ? expectedCell.unit : ''}）`,
              kind: 'inline_citation',
              target: doc.path,
              line: expectedCell.line,
              excerpt: expectedCell.rowText,
            },
          ],
          suggestedQueries: [],
          rewriteOptions: buildDeterministicRewrites(s.text, 'internal_conflict', `将单位「${statedMeasured.unit}」更正为表格一致的「${expectedCell.unit}」`),
          createdAt: now,
        });
        break;
      }

      // Diagnosis B: Wrong Entity / Row Mapping (prose value matches ANOTHER row in the SAME column!)
      const sameColOtherRow = cells.find(
        (c) =>
          c.tableIdx === expectedCell.tableIdx &&
          c.colIdx === expectedCell.colIdx &&
          c.rowKeyNorm !== expectedCell.rowKeyNorm &&
          Math.abs(c.measured.normalizedValue - statedMeasured.normalizedValue) <= Math.max(0.05, Math.abs(c.measured.normalizedValue) * 0.005)
      );
      if (sameColOtherRow) {
        out.push({
          id: makeMismatchId(rule.id, doc.path, s.lineStart, `entity-swap-${rowKeyRaw}-${sameColOtherRow.rowKeyRaw}`),
          ruleId: rule.id,
          title: `数据错配（对象/行映射错误）：正文将「${sameColOtherRow.rowKeyRaw}」的 ${statedMeasured.rawText} 错绑至「${rowKeyRaw}」（表内应为 ${expectedCell.measured.rawText}${expectedCell.unit && !expectedCell.measured.rawText.includes(expectedCell.unit) ? expectedCell.unit : ''}）`,
          marginNote: `🚨 对象错绑：${statedMeasured.rawText} 实属「${sameColOtherRow.rowKeyRaw}」，「${rowKeyRaw}」表内为 ${expectedCell.measured.rawText}`,
          status: 'conflict',
          severity: 'blocker',
          category: 'consistency',
          origin: 'deterministic',
          verificationLayer: 'L1_deterministic',
          anchor,
          explanation: `确定性表文绑定核验检出行映射错配：表格第 ${expectedCell.line} 行显示「${rowKeyRaw}」的「${expectedCell.colHeaderRaw}」应为 ${expectedCell.measured.rawText}${expectedCell.unit && !expectedCell.measured.rawText.includes(expectedCell.unit) ? expectedCell.unit : ''}；正文所写的 ${statedMeasured.rawText} 实际对应表格第 ${sameColOtherRow.line} 行「${sameColOtherRow.rowKeyRaw}」的数值。`,
          evidenceRefs: [
            {
              label: `「${rowKeyRaw}」实际值（第 ${expectedCell.line} 行）`,
              kind: 'inline_citation',
              target: doc.path,
              line: expectedCell.line,
              excerpt: expectedCell.rowText,
            },
            {
              label: `错引来源行「${sameColOtherRow.rowKeyRaw}」（第 ${sameColOtherRow.line} 行）`,
              kind: 'inline_citation',
              target: doc.path,
              line: sameColOtherRow.line,
              excerpt: sameColOtherRow.rowText,
            },
          ],
          suggestedQueries: [],
          rewriteOptions: buildDeterministicRewrites(
            s.text,
            'internal_conflict',
            `将「${rowKeyRaw}」的数值修正为表内 ${expectedCell.measured.rawText}${expectedCell.unit && !expectedCell.measured.rawText.includes(expectedCell.unit) ? expectedCell.unit : ''}（或更正对应对象为「${sameColOtherRow.rowKeyRaw}」）`
          ),
          createdAt: now,
        });
        break;
      }

      // Diagnosis C: Wrong Year / Period Binding (prose value matches SAME row in a DIFFERENT period column!)
      const sameRowOtherPeriod = rowCells.find(
        (c) =>
          c.tableIdx === expectedCell.tableIdx &&
          c.colIdx !== expectedCell.colIdx &&
          c.period &&
          expectedCell.period &&
          c.period !== expectedCell.period &&
          Math.abs(c.measured.normalizedValue - statedMeasured.normalizedValue) <= Math.max(0.05, Math.abs(c.measured.normalizedValue) * 0.005)
      );
      if (sameRowOtherPeriod) {
        out.push({
          id: makeMismatchId(rule.id, doc.path, s.lineStart, `period-swap-${rowKeyRaw}-${sameRowOtherPeriod.period}-${expectedCell.period}`),
          ruleId: rule.id,
          title: `数据错配（年份/期间错绑）：正文将「${rowKeyRaw}」${sameRowOtherPeriod.period} 的 ${statedMeasured.rawText} 错写为 ${expectedCell.period}（应为 ${expectedCell.measured.rawText}${expectedCell.unit && !expectedCell.measured.rawText.includes(expectedCell.unit) ? expectedCell.unit : ''}）`,
          marginNote: `🚨 年份错配：${statedMeasured.rawText} 实为 ${sameRowOtherPeriod.period} 数据，${expectedCell.period} 应为 ${expectedCell.measured.rawText}`,
          status: 'conflict',
          severity: 'blocker',
          category: 'consistency',
          origin: 'deterministic',
          verificationLayer: 'L1_deterministic',
          anchor,
          explanation: `表文期间绑定核验失败：正文第 ${s.lineStart} 行将「${rowKeyRaw}」${expectedCell.period} 的数值写为 ${statedMeasured.rawText}，但表格第 ${expectedCell.line} 行显示 ${statedMeasured.rawText} 实为「${sameRowOtherPeriod.colHeaderRaw}」（${sameRowOtherPeriod.period}）数值，而「${expectedCell.colHeaderRaw}」（${expectedCell.period}）应为 ${expectedCell.measured.rawText}${expectedCell.unit && !expectedCell.measured.rawText.includes(expectedCell.unit) ? expectedCell.unit : ''}。`,
          evidenceRefs: [
            {
              label: `表格第 ${expectedCell.line} 行（${sameRowOtherPeriod.colHeaderRaw} vs ${expectedCell.colHeaderRaw}）`,
              kind: 'inline_citation',
              target: doc.path,
              line: expectedCell.line,
              excerpt: expectedCell.rowText,
            },
          ],
          suggestedQueries: [],
          rewriteOptions: buildDeterministicRewrites(s.text, 'internal_conflict', `核对 ${expectedCell.period} 数值为 ${expectedCell.measured.rawText}，或将年份更正为 ${sameRowOtherPeriod.period}`),
          createdAt: now,
        });
        break;
      }

      // Diagnosis D: Similar Metric Column Swap (prose value matches SAME row in a DIFFERENT metric column!)
      const sameRowOtherMetric = rowCells.find(
        (c) =>
          c.tableIdx === expectedCell.tableIdx &&
          c.colIdx !== expectedCell.colIdx &&
          Math.abs(c.measured.normalizedValue - statedMeasured.normalizedValue) <= Math.max(0.05, Math.abs(c.measured.normalizedValue) * 0.005)
      );
      if (sameRowOtherMetric) {
        out.push({
          id: makeMismatchId(rule.id, doc.path, s.lineStart, `metric-swap-${rowKeyRaw}-${sameRowOtherMetric.colHeaderRaw}`),
          ruleId: rule.id,
          title: `数据错配（相似指标错配）：正文将「${rowKeyRaw}」的「${sameRowOtherMetric.colHeaderRaw}」（${statedMeasured.rawText}）错写为「${expectedCell.colHeaderRaw}」（表内应为 ${expectedCell.measured.rawText}）`,
          marginNote: `🚨 指标串列：${statedMeasured.rawText} 实为「${sameRowOtherMetric.colHeaderRaw}」，非「${expectedCell.colHeaderRaw}」`,
          status: 'conflict',
          severity: 'blocker',
          category: 'consistency',
          origin: 'deterministic',
          verificationLayer: 'L1_deterministic',
          anchor,
          explanation: `表文指标绑定核验检出相似指标错配：表格第 ${expectedCell.line} 行显示「${rowKeyRaw}」的「${expectedCell.colHeaderRaw}」为 ${expectedCell.measured.rawText}，而正文写入的 ${statedMeasured.rawText} 实为同行另一列「${sameRowOtherMetric.colHeaderRaw}」的数值。`,
          evidenceRefs: [
            {
              label: `表格第 ${expectedCell.line} 行（${expectedCell.colHeaderRaw} vs ${sameRowOtherMetric.colHeaderRaw}）`,
              kind: 'inline_citation',
              target: doc.path,
              line: expectedCell.line,
              excerpt: expectedCell.rowText,
            },
          ],
          suggestedQueries: [],
          rewriteOptions: buildDeterministicRewrites(s.text, 'internal_conflict', `将「${expectedCell.colHeaderRaw}」数值核对为表内 ${expectedCell.measured.rawText}`),
          createdAt: now,
        });
        break;
      }

      // Diagnosis E: Direct Table-to-Prose Value Mismatch (even if value doesn't appear in another cell)
      if (/(?:上表|下表|如表|见表|表中|表格|据表)/.test(text) || mentionedPeriod || metricFiltered.length > 0) {
        out.push({
          id: makeMismatchId(rule.id, doc.path, s.lineStart, `val-mismatch-${rowKeyRaw}-${expectedCell.colHeaderRaw}`),
          ruleId: rule.id,
          title: `表文数据不一致：「${rowKeyRaw} · ${expectedCell.colHeaderRaw}」表内为 ${expectedCell.measured.rawText}${expectedCell.unit && !expectedCell.measured.rawText.includes(expectedCell.unit) ? expectedCell.unit : ''}，正文写为 ${statedMeasured.rawText}`,
          marginNote: `⚡ 表文不符：「${rowKeyRaw}」表内 ${expectedCell.measured.rawText} ≠ 正文 ${statedMeasured.rawText}`,
          status: 'conflict',
          severity: 'high',
          category: 'consistency',
          origin: 'deterministic',
          verificationLayer: 'L1_deterministic',
          anchor,
          explanation: `正文第 ${s.lineStart} 行陈述「${rowKeyRaw}」的「${expectedCell.colHeaderRaw}」为 ${statedMeasured.rawText}，与同文档表格第 ${expectedCell.line} 行记录（${expectedCell.measured.rawText}${expectedCell.unit && !expectedCell.measured.rawText.includes(expectedCell.unit) ? expectedCell.unit : ''}）不符。`,
          evidenceRefs: [
            {
              label: `表格第 ${expectedCell.line} 行`,
              kind: 'inline_citation',
              target: doc.path,
              line: expectedCell.line,
              excerpt: expectedCell.rowText,
            },
          ],
          suggestedQueries: [],
          rewriteOptions: buildDeterministicRewrites(s.text, 'internal_conflict', `与表格第 ${expectedCell.line} 行核对统一数值`),
          createdAt: now,
        });
        break;
      }
    }

    // 2. Check prose comparative ranking conclusion vs table ("A 高于/领先/超过 B" while table shows A < B!)
    let cmpMatch: RegExpMatchArray | null = null;
    if (distinctRows.length >= 2) {
      const escapeRe = (str: string) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const sortedRowRaws = [...distinctRows].sort((a, b) => b[0].length - a[0].length).map(([raw]) => escapeRe(raw));
      const rowAlt = sortedRowRaws.join('|');
      const cmpRe = new RegExp(`(${rowAlt})(?:[^。；\\n]{0,16}?)(高于|领先|超过|优于|低于|落后于)(?:[^。；\\n]{0,8}?)(${rowAlt})`);
      cmpMatch = text.match(cmpRe);
    }
    if (cmpMatch) {
      const leftRaw = cmpMatch[1];
      const op = cmpMatch[2];
      const rightRaw = cmpMatch[3];
      const leftRow = distinctRows.find(([raw]) => raw === leftRaw);
      const rightRow = distinctRows.find(([raw]) => raw === rightRaw);
      if (leftRow && rightRow && leftRow[1] !== rightRow[1]) {
        const period = extractPeriodTag(text);
        const leftCandidates = cells.filter(
          (c) => c.rowKeyNorm === leftRow[1] && (!period || c.period === period) && (metricTokensMatch(c.colHeaderClean, text) || cells.filter((x) => x.rowKeyNorm === leftRow[1]).length === 1)
        );
        const rightCandidates = cells.filter(
          (c) => c.rowKeyNorm === rightRow[1] && (!period || c.period === period) && (metricTokensMatch(c.colHeaderClean, text) || cells.filter((x) => x.rowKeyNorm === rightRow[1]).length === 1)
        );
        const lCell = leftCandidates[0];
        const rCell = lCell
          ? rightCandidates.find((c) => c.tableIdx === lCell.tableIdx && c.colIdx === lCell.colIdx)
          : undefined;
        if (lCell && rCell && lCell.measured.unitGroup === rCell.measured.unitGroup) {
          const claimsGreater = /(?:高于|领先|超过|优于)/.test(op);
          const contradicted =
            (claimsGreater && lCell.measured.normalizedValue < rCell.measured.normalizedValue) ||
            (!claimsGreater && lCell.measured.normalizedValue > rCell.measured.normalizedValue);
          if (contradicted) {
            matchedLines.add(s.lineStart);
            out.push({
              id: makeMismatchId(rule.id, doc.path, s.lineStart, `rank-contradiction-${leftRow[0]}-${rightRow[0]}`),
              ruleId: rule.id,
              title: `结论与表格数据方向相反：正文称「${leftRow[0]}」${op}「${rightRow[0]}」，但表内为 ${lCell.measured.rawText} vs ${rCell.measured.rawText}`,
              marginNote: `🚨 结论方向矛盾：表内 ${leftRow[0]}(${lCell.measured.rawText}) 与 ${rightRow[0]}(${rCell.measured.rawText}) 关系相反`,
              status: 'conflict',
              severity: 'blocker',
              category: 'consistency',
              origin: 'deterministic',
              verificationLayer: 'L1_deterministic',
              anchor: buildTextAnchor(doc.path, doc.normalizedText, doc.lines, s.blockIndex, s.charStart, s.charEnd, s.text),
              explanation: `正文第 ${s.lineStart} 行断言「${leftRow[0]}」${op}「${rightRow[0]}」，但表格（第 ${lCell.line} 行、第 ${rCell.line} 行）「${lCell.colHeaderRaw}」列显示 ${leftRow[0]} 为 ${lCell.measured.rawText}、${rightRow[0]} 为 ${rCell.measured.rawText}，结论方向与原始数据相反。`,
              evidenceRefs: [
                { label: `${leftRow[0]}（第 ${lCell.line} 行）`, kind: 'inline_citation', target: doc.path, line: lCell.line, excerpt: lCell.rowText },
                { label: `${rightRow[0]}（第 ${rCell.line} 行）`, kind: 'inline_citation', target: doc.path, line: rCell.line, excerpt: rCell.rowText },
              ],
              suggestedQueries: [],
              rewriteOptions: buildDeterministicRewrites(s.text, 'internal_conflict', `按表格实际大小关系更正「${leftRow[0]}」与「${rightRow[0]}」的对比结论`),
              createdAt: now,
            });
          }
        }
      }
    }
  }

  return { annotations: out, matchedLines };
}
