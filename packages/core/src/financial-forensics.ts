import { buildDeterministicRewrites } from './actions.js';
import { buildTextAnchor, stableHash } from './parser.js';
import type {
  AnnotationItem,
  ExtractedTableRow,
  ParsedDocument,
  RuleDefinition,
} from './types.js';

/**
 * Package C: Layered Deterministic Financial Forensic Engine (RWBV-1.1-RECT-02 §5)
 * - C1: Structured data recognition (metric, raw value, unit, normalized value, period, entity, caliber, source)
 * - C2: Deterministic calculations (row/col sums, subtotals/totals, revenue-cost-expense=profit,
 *       gross/net margins including (rev-cost)/rev inference, share sums, YoY/MoM, explicit written formulas)
 * - C3: Business caliber guards (unit mismatch refusal, period isolation, tax/consolidation caliber separation,
 *       precision/rounding tolerance, missing-basis honesty)
 */

export type FinancialUnitGroup = 'cny' | 'usd' | 'percent' | 'count' | 'plain';

export interface MeasuredNumber {
  rawText: string;
  rawValue: number;
  unit: string;
  scale: number;
  normalizedValue: number;
  unitGroup: FinancialUnitGroup;
  decimals: number;
}

export interface FinancialCaliber {
  tax?: 'inclusive' | 'exclusive';
  consolidation?: 'consolidated' | 'standalone';
  accounting?: 'non_gaap' | 'gaap';
  period?: string;
}

export interface FinancialFact {
  canonicalMetric:
    | 'revenue'
    | 'cost'
    | 'expense'
    | 'gross_profit'
    | 'net_profit'
    | 'gross_margin'
    | 'net_margin';
  rawLabel: string;
  measured: MeasuredNumber;
  caliber: FinancialCaliber;
  line: number;
  sectionHeading: string;
  locationLabel: string;
  excerpt: string;
  sourceKind: 'table' | 'prose';
}

function makeFinId(ruleId: string, filePath: string, line: number, tag: string): string {
  return `ann_${stableHash(`${ruleId}:${filePath}:${line}:${tag.slice(0, 56)}`)}`;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

export function extractUnitFromLabel(label: string): string {
  const m = label.match(
    /(?:单位\s*[：:]\s*|[（(]\s*(?:单位\s*[：:]\s*)?)(亿元|万元|千元|美元|万美元|元|人民币|RMB|USD|%|％|万|亿)(?:\s*[）)]|\s*$)/i
  );
  return m?.[1]?.trim() ?? '';
}

export function cleanFinancialLabel(raw: string): string {
  return raw
    .replace(/\*\*/g, '')
    .replace(/`/g, '')
    .replace(/^(?:[一二三四五六七八九十]+[、.．]|\d+[.、)）]|[（(][一二三四五六七八九十\d]+[）)]|[-*•·]\s*)/, '')
    .replace(/^(?:其中|减|加|Less|Add)\s*[:：]\s*/i, '')
    .replace(/[（(][^）)]*(?:元|万|亿|%|％|RMB|USD|单位|含税|不含税|合并|单体)[^）)]*[）)]/gi, '')
    .replace(/[\s:：]+$/g, '')
    .trim();
}

export function extractPeriodTag(text: string): string | undefined {
  const m =
    text.match(/((?:19|20)\d{2}\s*年?\s*(?:Q[1-4]|第[一二三四1-4]季度|上半年|下半年|全?年|\d{1,2}\s*[-–至]\s*\d{1,2}\s*月|\d{1,2}\s*月))/i) ??
    text.match(/((?:19|20)\d{2}\s*年度?)/) ??
    text.match(/\b(Q[1-4]|H[12]|FY\d{2,4})\b/i) ??
    text.match(/(第[一二三四1-4]季度|上半年|下半年|本季度|上季度|本年度|上年度|去年同期|本期|上期|全年)/);
  if (!m) return undefined;
  return m[1]
    .replace(/\s+/g, '')
    .replace(/第一季度/g, 'Q1')
    .replace(/第二季度/g, 'Q2')
    .replace(/第三季度/g, 'Q3')
    .replace(/第四季度/g, 'Q4')
    .replace(/年(Q[1-4])/gi, '$1')
    .replace(/年度$/g, '年')
    .toUpperCase();
}

export function extractFinancialCaliber(text: string): FinancialCaliber {
  const caliber: FinancialCaliber = {};
  if (/不含税|未税|除税|税前口径/.test(text)) caliber.tax = 'exclusive';
  else if (/含税|税后含/.test(text)) caliber.tax = 'inclusive';

  if (/单体|母公司口径|非合并/.test(text)) caliber.consolidation = 'standalone';
  else if (/合并报表|合并口径/.test(text)) caliber.consolidation = 'consolidated';

  if (/Non-?GAAP|非会计准则|调整后/i.test(text)) caliber.accounting = 'non_gaap';
  else if (/\bGAAP\b|会计准则|法定口径/i.test(text)) caliber.accounting = 'gaap';

  const period = extractPeriodTag(text);
  if (period) caliber.period = period;
  return caliber;
}

export function calibersCompatible(a: FinancialCaliber, b: FinancialCaliber): { ok: boolean; reason?: string } {
  if (a.tax && b.tax && a.tax !== b.tax) {
    return { ok: false, reason: '含税与不含税口径不同' };
  }
  if (a.consolidation && b.consolidation && a.consolidation !== b.consolidation) {
    return { ok: false, reason: '合并与单体口径不同' };
  }
  if (a.accounting && b.accounting && a.accounting !== b.accounting) {
    return { ok: false, reason: 'GAAP 与调整后(Non-GAAP)口径不同' };
  }
  if (a.period && b.period && a.period !== b.period) {
    return { ok: false, reason: `统计期间不同（${a.period} vs ${b.period}）` };
  }
  return { ok: true };
}

function unitInfo(unitRaw: string): { unit: string; scale: number; unitGroup: FinancialUnitGroup } {
  const u = unitRaw.trim();
  if (/^(?:亿元|亿)$/i.test(u)) return { unit: '亿元', scale: 100_000_000, unitGroup: 'cny' };
  if (/^(?:万元|万)$/i.test(u)) return { unit: '万元', scale: 10_000, unitGroup: 'cny' };
  if (/^(?:千元|千)$/i.test(u)) return { unit: '千元', scale: 1_000, unitGroup: 'cny' };
  if (/^(?:元|人民币|RMB|¥|￥)$/i.test(u)) return { unit: '元', scale: 1, unitGroup: 'cny' };
  if (/^(?:亿美元)$/i.test(u)) return { unit: '亿美元', scale: 100_000_000, unitGroup: 'usd' };
  if (/^(?:万美元)$/i.test(u)) return { unit: '万美元', scale: 10_000, unitGroup: 'usd' };
  if (/^(?:美元|USD|\$)$/i.test(u)) return { unit: '美元', scale: 1, unitGroup: 'usd' };
  if (/^(?:%|％)$/.test(u)) return { unit: '%', scale: 1, unitGroup: 'percent' };
  if (/^(?:人|名|家|台|件|套|例|份|个|项|次|集|页|标箱|辆)$/.test(u)) {
    return { unit: u, scale: 1, unitGroup: 'count' };
  }
  return { unit: u, scale: 1, unitGroup: 'plain' };
}

export function parseMeasuredNumber(
  rawCell: string,
  inheritedUnit = ''
): MeasuredNumber | null {
  const trimmed = rawCell.replace(/\*\*/g, '').replace(/`/g, '').trim();
  if (!trimmed) return null;

  // Match optional currency symbol prefix, signed number with optional commas, and optional unit suffix
  const m = trimmed.match(
    /^([¥￥$])?\s*(-?\d+(?:,\d{3})*(?:\.\d+)?)\s*(亿元|万元|千元|亿美元|万美元|美元|人民币|RMB|USD|元|万|亿|千|%|％|人|名|家|台|件|套|例|份|个|项|次|集|页)?$/i
  );
  if (!m) return null;

  const prefixSym = m[1] ?? '';
  const numStr = m[2].replace(/,/g, '');
  const rawValue = Number(numStr);
  if (!Number.isFinite(rawValue)) return null;

  const suffixUnit = m[3] ?? '';
  let effectiveUnit = suffixUnit;
  if (!effectiveUnit && prefixSym) {
    effectiveUnit = prefixSym === '$' ? '美元' : '元';
  }
  if (!effectiveUnit && inheritedUnit) {
    effectiveUnit = inheritedUnit;
  }

  const decPart = numStr.split('.')[1];
  const decimals = decPart ? decPart.length : 0;
  const info = unitInfo(effectiveUnit);

  return {
    rawText: trimmed,
    rawValue,
    unit: info.unit,
    scale: info.scale,
    normalizedValue: rawValue * info.scale,
    unitGroup: info.unitGroup,
    decimals,
  };
}

function formatInUnit(normalizedValue: number, target: MeasuredNumber): string {
  const scaled = target.scale > 0 ? normalizedValue / target.scale : normalizedValue;
  const disp = Math.abs(scaled - Math.round(scaled)) < 1e-6 ? String(Math.round(scaled)) : String(round2(scaled));
  return `${disp}${target.unit}`;
}

function formatNineFieldEvidence(params: {
  filePath: string;
  location: string;
  metrics: string;
  rawValues: string;
  formula: string;
  computed: string;
  reported: string;
  diff: string;
  assumptions: string;
}): string {
  return [
    `【文件】${params.filePath}`,
    `【位置】${params.location}`,
    `【涉及指标】${params.metrics}`,
    `【原始数值】${params.rawValues}`,
    `【采用计算关系】${params.formula}`,
    `【实际计算结果】${params.computed}`,
    `【文档报告结果】${params.reported}`,
    `【差异数值】${params.diff}`,
    `【单位/期间/精度假设】${params.assumptions}`,
  ].join('；');
}

function classifyFinancialRowRole(
  cleanName: string
): FinancialFact['canonicalMetric'] | null {
  if (/^(?:毛利率|综合毛利率|主营业务毛利率|产品毛利率|gross\s*margin)$/i.test(cleanName)) return 'gross_margin';
  if (/^(?:净利率|净利润率|销售净利率|利润率|net\s*margin|profit\s*margin)$/i.test(cleanName)) return 'net_margin';
  if (/率|%/.test(cleanName)) return null;
  if (/^(?:营业收入|营业总收入|主营业务收入|总收入|销售收入|营收|收入|收入合计|total\s*revenue|revenue|sales)$/i.test(cleanName)) {
    return 'revenue';
  }
  if (/^(?:营业成本|营业总成本|主营业务成本|总成本|销售成本|直接成本|成本|成本合计|cost\s*of\s*(?:revenue|sales|goods\s*sold)|cogs|cost)$/i.test(cleanName)) {
    return 'cost';
  }
  if (/^(?:期间费用|营业费用|运营费用|总费用|费用合计|三项费用|管理及销售费用|费用|支出|operating\s*expenses?|opex)$/i.test(cleanName)) {
    return 'expense';
  }
  if (/^(?:毛利|毛利润|毛利额|主营业务毛利|gross\s*profit)$/i.test(cleanName)) return 'gross_profit';
  if (/^(?:净利润|营业利润|利润总额|归母净利润|利润|净利|结余|net\s*profit|net\s*income|operating\s*profit)$/i.test(cleanName)) {
    return 'net_profit';
  }
  return null;
}

function getSectionHeading(lines: string[], lineNumber: number): string {
  for (let i = Math.min(lines.length - 1, lineNumber - 1); i >= 0; i--) {
    const t = lines[i].trim();
    if (/^#{1,6}\s+/.test(t)) return t.replace(/^#{1,6}\s+/, '').trim();
  }
  return '全文';
}

function detectTableDefaultUnit(doc: ParsedDocument, tableStartLine: number): string {
  for (let i = Math.max(0, tableStartLine - 4); i < Math.min(doc.lines.length, tableStartLine); i++) {
    const u = extractUnitFromLabel(doc.lines[i]);
    if (u) return u;
  }
  return '';
}

function computeRoundingTolerance(terms: MeasuredNumber[], target: MeasuredNumber): number {
  const maxDecimals = Math.min(2, Math.min(...terms.map((t) => t.decimals), target.decimals));
  const unitStep = Math.pow(10, -maxDecimals) * target.scale;
  // Standard half-ULP rounding accumulation across terms + tiny relative buffer
  const roundingBound = 0.5 * unitStep * (terms.length + 1);
  return Math.max(roundingBound, Math.abs(target.normalizedValue) * 0.002);
}

/**
 * Runs complete C1/C2/C3 deterministic financial calculation & formula verification on a single document.
 * Also returns a set of line numbers where a specific formula/margin error was already emitted
 * so generic "bare percentage" noise can be suppressed cleanly on those lines.
 */
export function runFinancialForensicChecks(
  doc: ParsedDocument,
  rule: RuleDefinition,
  now: string
): { annotations: AnnotationItem[]; formulaErrorLines: Set<number> } {
  const out: AnnotationItem[] = [];
  const formulaErrorLines = new Set<number>();
  if (doc.kind === 'image' || doc.kind === 'json') {
    return { annotations: out, formulaErrorLines };
  }

  const makeLineAnchor = (lineNum: number, quoteFallback: string) => {
    const lineStr = doc.lines[lineNum - 1] ?? quoteFallback;
    const charIdx = Math.max(0, doc.normalizedText.indexOf(lineStr));
    return buildTextAnchor(
      doc.path,
      doc.normalizedText,
      doc.lines,
      0,
      charIdx,
      charIdx + lineStr.length,
      lineStr.trim() || quoteFallback
    );
  };

  // Group contiguous table rows into distinct tables
  const tables: Array<ExtractedTableRow[]> = [];
  let curTable: ExtractedTableRow[] = [];
  for (const row of doc.tableRows) {
    if (curTable.length > 0 && row.line - curTable[curTable.length - 1].line > 3) {
      tables.push(curTable);
      curTable = [];
    }
    curTable.push(row);
  }
  if (curTable.length > 0) tables.push(curTable);

  // Track table-derived margin formulas for C-FIN-08 (table vs prose formula consistency)
  const tableGrossMargins: Array<{
    period?: string;
    statedRate: number;
    expectedRate: number;
    revDisp: string;
    gpDisp: string;
    line: number;
  }> = [];

  for (let tIdx = 0; tIdx < tables.length; tIdx++) {
    const rows = tables[tIdx];
    if (rows.length === 0) continue;
    const headers = rows[0].headers ?? [];
    const tableStartLine = Math.max(1, rows[0].line - 2);
    const tableHeading = getSectionHeading(doc.lines, tableStartLine);
    const tableDefaultUnit = detectTableDefaultUnit(doc, tableStartLine);
    const tableCaliber = extractFinancialCaliber(`${tableHeading}\n${doc.lines.slice(Math.max(0, tableStartLine - 3), tableStartLine).join(' ')}`);
    const tableLoc = `表格 #${tIdx + 1}（${tableHeading}）`;

    // --- 1. Column Arithmetic Sum Check (with Subtotal awareness & Unit Normalization / Refusal) ---
    if (rows.length >= 3) {
      const totalRowIndices: number[] = [];
      const subtotalRowIndices: number[] = [];
      rows.forEach((r, idx) => {
        const k = cleanFinancialLabel(r.cells[0] ?? '');
        if (/^(?:合计|总计|汇总|total|sum|grand\s*total)$/i.test(k)) totalRowIndices.push(idx);
        else if (/^(?:小计|subtotal)$/i.test(k)) subtotalRowIndices.push(idx);
      });

      const verifyColumnSum = (
        targetIdx: number,
        partIndices: number[],
        kindLabel: string
      ) => {
        if (partIndices.length < 2) return;
        const totalRow = rows[targetIdx];
        const colCount = Math.min(totalRow.cells.length, headers.length);

        for (let col = 1; col < colCount; col++) {
          const header = headers[col] ?? `第 ${col + 1} 列`;
          const headerUnit = extractUnitFromLabel(header) || tableDefaultUnit;
          const isShareCol = /(占比|份额|比例|构成|share|proportion)/i.test(header);
          const isOtherRateCol = !isShareCol && /(%|率|同比|环比|增速|均|ratio|rate|avg|growth)/i.test(header);
          if (isOtherRateCol) continue;
          if (!isShareCol && /%|％/.test(totalRow.cells[col] ?? '')) continue;

          const totalUnit = extractUnitFromLabel(totalRow.cells[0] ?? '') || headerUnit;
          const stated = parseMeasuredNumber(totalRow.cells[col] ?? '', totalUnit);
          if (!stated) continue;

          const parts: MeasuredNumber[] = [];
          let validCol = true;
          for (const pi of partIndices) {
            const dr = rows[pi];
            const rowUnit = extractUnitFromLabel(dr.cells[0] ?? '') || headerUnit;
            const m = parseMeasuredNumber(dr.cells[col] ?? '', rowUnit);
            if (!m) {
              validCol = false;
              break;
            }
            parts.push(m);
          }
          if (!validCol || parts.length < 2) continue;

          // C-FIN-05: Refuse to directly add incompatible unit groups (e.g., USD + CNY, or 元 + 件)
          const unitGroups = new Set([stated.unitGroup, ...parts.map((p) => p.unitGroup)].filter((g) => g !== 'plain'));
          if (unitGroups.size > 1) {
            out.push({
              id: makeFinId(rule.id, doc.path, totalRow.line, `unit-incompat-col-${col}`),
              ruleId: rule.id,
              title: `表格存在异质单位混加风险（「${header}」包含不同单位量纲，不可直接相加）`,
              marginNote: `📐 单位口径冲突：「${header}」混用不同量纲单位，不得直接加总`,
              status: 'conflict',
              severity: 'high',
              category: 'arithmetic',
              origin: 'deterministic',
              verificationLayer: 'L1_deterministic',
              anchor: makeLineAnchor(totalRow.line, totalRow.cells.join(' | ')),
              explanation: formatNineFieldEvidence({
                filePath: doc.path,
                location: `${tableLoc} 第 ${totalRow.line} 行「${header}」列`,
                metrics: `${kindLabel}（${header}）`,
                rawValues: parts.map((p) => p.rawText).join(' + '),
                formula: '不同量纲/币种不可直接算术相加',
                computed: '无法直接相加（需先统一单位/汇率）',
                reported: stated.rawText,
                diff: '单位量纲不一致',
                assumptions: `检测到单位组：${[...unitGroups].join(' vs ')}`,
              }),
              evidenceRefs: [{ label: `异质单位分项：${parts.map((p) => p.rawText).join('、')}`, kind: 'inline_citation', target: doc.path, line: totalRow.line }],
              suggestedQueries: [],
              rewriteOptions: buildDeterministicRewrites(doc.lines[totalRow.line - 1] ?? '', 'internal_conflict', '先统一所有分项与合计行的计量单位/币种后再加总'),
              createdAt: now,
            });
            continue;
          }

          const computedNorm = round3(parts.reduce((acc, p) => acc + p.normalizedValue, 0));
          const targetNorm = isShareCol ? 100 : stated.normalizedValue;
          const tol = isShareCol ? Math.max(0.5, 0.05 * parts.length) : computeRoundingTolerance(parts, stated);

          if (Math.abs(computedNorm - targetNorm) > tol) {
            const compDisp = isShareCol ? `${round2(computedNorm)}%` : formatInUnit(computedNorm, stated);
            const repDisp = isShareCol ? `${stated.rawValue}%` : formatInUnit(stated.normalizedValue, stated);
            const diffDisp = isShareCol
              ? `${round2(stated.rawValue - computedNorm)} 个百分点`
              : formatInUnit(stated.normalizedValue - computedNorm, stated);
            out.push({
              id: makeFinId(rule.id, doc.path, totalRow.line, `colsum-${col}-${round2(computedNorm)}-${round2(targetNorm)}`),
              ruleId: rule.id,
              title: isShareCol
                ? `占比构成加总偏离 100%（「${header}」：各分项之和为 ${compDisp}）`
                : `表格列${kindLabel}不平（「${header}」：分项合计 ${compDisp} ≠ 表内 ${repDisp}）`,
              marginNote: isShareCol
                ? `📐 占比之和=${compDisp}（偏离 100%）`
                : `📐 列加总不平：「${header}」实算 ${compDisp}，表内写 ${repDisp}`,
              status: 'conflict',
              severity: rule.defaultSeverity === 'blocker' ? 'blocker' : 'high',
              category: 'arithmetic',
              origin: 'deterministic',
              verificationLayer: 'L1_deterministic',
              anchor: makeLineAnchor(totalRow.line, totalRow.cells.join(' | ')),
              explanation: formatNineFieldEvidence({
                filePath: doc.path,
                location: `${tableLoc} 第 ${totalRow.line} 行「${header}」列`,
                metrics: `${header}（${kindLabel}）`,
                rawValues: parts.map((p) => p.rawText).join(' + '),
                formula: isShareCol ? '各构成项占比之和 = 100%' : '列分项统一单位后求和 = 合计行',
                computed: compDisp,
                reported: repDisp,
                diff: diffDisp,
                assumptions: `统一换算单位：${stated.unit || '原值'}；期间：${extractPeriodTag(header) ?? tableCaliber.period ?? '表内同期'}；四舍五入容差：±${formatInUnit(tol, stated)}`,
              }),
              evidenceRefs: [{ label: `分项求和：${parts.map((p) => p.rawText).join(' + ')} = ${compDisp}`, kind: 'inline_citation', target: doc.path, line: totalRow.line }],
              suggestedQueries: [],
              rewriteOptions: buildDeterministicRewrites(doc.lines[totalRow.line - 1] ?? '', 'internal_conflict', `核对「${header}」${kindLabel}为 ${compDisp}，或补充差额与单位说明`),
              createdAt: now,
            });
          }
        }
      };

      // Check each subtotal against its preceding leaf rows
      let prevEnd = -1;
      for (const sIdx of subtotalRowIndices) {
        const partIndices: number[] = [];
        for (let r = prevEnd + 1; r < sIdx; r++) {
          if (!totalRowIndices.includes(r)) partIndices.push(r);
        }
        verifyColumnSum(sIdx, partIndices, '小计');
        prevEnd = sIdx;
      }

      // Check grand total against either all subtotals (if present) or all leaf rows before it
      for (const tRowIdx of totalRowIndices) {
        const precedingSubtotals = subtotalRowIndices.filter((s) => s < tRowIdx);
        const partIndices =
          precedingSubtotals.length >= 2
            ? precedingSubtotals
            : Array.from({ length: tRowIdx }, (_, idx) => idx).filter((idx) => !subtotalRowIndices.includes(idx) && !totalRowIndices.includes(idx));
        verifyColumnSum(tRowIdx, partIndices, '合计');
      }

      // Share column sum without explicit Total row
      if (totalRowIndices.length === 0) {
        const colCount = rows[0]?.cells.length ?? 0;
        const lastRow = rows[rows.length - 1];
        for (let col = 1; col < colCount; col++) {
          const header = headers[col] ?? `第 ${col + 1} 列`;
          if (!/(占比|份额|比例|构成|share|proportion)/i.test(header)) continue;
          const nums: MeasuredNumber[] = [];
          let allPct = true;
          for (const r of rows) {
            if (!/%|％/.test(r.cells[col] ?? '')) {
              allPct = false;
              break;
            }
            const m = parseMeasuredNumber(r.cells[col] ?? '', '%');
            if (!m) {
              allPct = false;
              break;
            }
            nums.push(m);
          }
          if (!allPct || nums.length < 3) continue;
          const computed = round3(nums.reduce((a, b) => a + b.rawValue, 0));
          const tol = Math.max(1.0, 0.05 * nums.length);
          if (Math.abs(computed - 100) > tol) {
            out.push({
              id: makeFinId(rule.id, doc.path, lastRow.line, `share-nototal-${col}-${computed}`),
              ruleId: rule.id,
              title: `占比构成加总偏离 100%（「${header}」：${nums.length} 项之和为 ${round2(computed)}%）`,
              marginNote: `📐 占比之和=${round2(computed)}%（应接近 100%）`,
              status: 'conflict',
              severity: rule.defaultSeverity,
              category: 'arithmetic',
              origin: 'deterministic',
              verificationLayer: 'L1_deterministic',
              anchor: makeLineAnchor(lastRow.line, lastRow.cells.join(' | ')),
              explanation: formatNineFieldEvidence({
                filePath: doc.path,
                location: `${tableLoc}「${header}」列`,
                metrics: header,
                rawValues: nums.map((n) => n.rawText).join(' + '),
                formula: '各分项占比之和 = 100%',
                computed: `${round2(computed)}%`,
                reported: '100%（完整构成预期）',
                diff: `${round2(computed - 100)} 个百分点`,
                assumptions: `精度容差 ±${round2(tol)}%`,
              }),
              evidenceRefs: [{ label: `占比明细：${nums.map((n) => n.rawText).join(' + ')} = ${round2(computed)}%`, kind: 'inline_citation', target: doc.path, line: lastRow.line }],
              suggestedQueries: [],
              rewriteOptions: buildDeterministicRewrites(doc.lines[lastRow.line - 1] ?? '', 'internal_conflict', '核对各构成项占比之和使其等于 100%，或加注说明可多选/未列示其他项'),
              createdAt: now,
            });
          }
        }
      }
    }

    // --- 2. Order-Agnostic Horizontal Row Sum Check (R02 / C-FIN-04: works regardless of column order!) ---
    const totalColIdx = headers.findIndex(
      (h, idx) =>
        idx >= 1 &&
        /^(?:(?:合计|总计|小计|汇总|全年合计|年度合计|全年|总和)(?:$|[\s（(：:])|(?:total|sum)\b)/i.test(
          cleanFinancialLabel(h)
        )
    );
    if (totalColIdx >= 1 && headers.length >= 4) {
      const partColIndices = headers
        .map((h, idx) => ({ h, idx }))
        .filter(
          ({ h, idx }) =>
            idx >= 1 &&
            idx !== totalColIdx &&
            !/(%|率|占比|同比|环比|增速|均|备注|说明|ratio|rate|avg|note|margin)/i.test(h)
        )
        .map(({ idx }) => idx);

      if (partColIndices.length >= 2) {
        for (const row of rows) {
          if (row.cells.length <= totalColIdx) continue;
          const rowUnit = extractUnitFromLabel(row.cells[0] ?? '') || tableDefaultUnit;
          const totalHeaderUnit = extractUnitFromLabel(headers[totalColIdx] ?? '') || rowUnit;
          const stated = parseMeasuredNumber(row.cells[totalColIdx] ?? '', totalHeaderUnit);
          if (!stated || stated.unitGroup === 'percent') continue;

          const parts: MeasuredNumber[] = [];
          let validRow = true;
          for (const c of partColIndices) {
            if (/%|％/.test(row.cells[c] ?? '')) {
              validRow = false;
              break;
            }
            const hUnit = extractUnitFromLabel(headers[c] ?? '') || rowUnit;
            const m = parseMeasuredNumber(row.cells[c] ?? '', hUnit);
            if (!m) {
              validRow = false;
              break;
            }
            parts.push(m);
          }
          if (!validRow || parts.length < 2) continue;

          const groups = new Set([stated.unitGroup, ...parts.map((p) => p.unitGroup)].filter((g) => g !== 'plain'));
          if (groups.size > 1) continue; // incompatible units across row columns

          const computedNorm = round3(parts.reduce((a, b) => a + b.normalizedValue, 0));
          const tol = computeRoundingTolerance(parts, stated);
          if (Math.abs(computedNorm - stated.normalizedValue) > tol) {
            const rowName = cleanFinancialLabel(row.cells[0] || `第 ${row.line} 行`);
            const compDisp = formatInUnit(computedNorm, stated);
            const repDisp = formatInUnit(stated.normalizedValue, stated);
            const diffDisp = formatInUnit(stated.normalizedValue - computedNorm, stated);
            out.push({
              id: makeFinId(rule.id, doc.path, row.line, `hsum-${round2(computedNorm)}-${round2(stated.normalizedValue)}`),
              ruleId: rule.id,
              title: `表格横向行加总不平（「${rowName}」：分项合计 ${compDisp} ≠ ${headers[totalColIdx]} ${repDisp}）`,
              marginNote: `📐 行加总不平：「${rowName}」相加=${compDisp}，表内写 ${repDisp}`,
              status: 'conflict',
              severity: 'blocker',
              category: 'arithmetic',
              origin: 'deterministic',
              verificationLayer: 'L1_deterministic',
              anchor: makeLineAnchor(row.line, row.cells.join(' | ')),
              explanation: formatNineFieldEvidence({
                filePath: doc.path,
                location: `${tableLoc} 第 ${row.line} 行「${rowName}」`,
                metrics: `${partColIndices.map((c) => headers[c]).join(' + ')} vs ${headers[totalColIdx]}`,
                rawValues: parts.map((p) => p.rawText).join(' + '),
                formula: `${partColIndices.map((c) => headers[c]).join(' + ')} = ${headers[totalColIdx]}`,
                computed: compDisp,
                reported: repDisp,
                diff: diffDisp,
                assumptions: `按列名语义匹配（不受列顺序影响）；单位：${stated.unit || '原值'}；精度容差：±${formatInUnit(tol, stated)}`,
              }),
              evidenceRefs: [{ label: `横向分项求和：${parts.map((p) => p.rawText).join(' + ')} = ${compDisp}`, kind: 'inline_citation', target: doc.path, line: row.line }],
              suggestedQueries: [],
              rewriteOptions: buildDeterministicRewrites(doc.lines[row.line - 1] ?? '', 'internal_conflict', `将「${rowName}」横向合计核对为 ${compDisp}`),
              createdAt: now,
            });
          }
        }
      }
    }

    // --- 3A. Columnar Profit & Margin Formula Check (Revenue, Cost, Expense, Profit, Margin in columns) ---
    const revCol = headers.findIndex((h) => classifyFinancialRowRole(cleanFinancialLabel(h)) === 'revenue');
    const costCol = headers.findIndex((h) => classifyFinancialRowRole(cleanFinancialLabel(h)) === 'cost');
    const expCol = headers.findIndex((h) => classifyFinancialRowRole(cleanFinancialLabel(h)) === 'expense');
    const gpCol = headers.findIndex((h) => classifyFinancialRowRole(cleanFinancialLabel(h)) === 'gross_profit');
    const npCol = headers.findIndex((h) => classifyFinancialRowRole(cleanFinancialLabel(h)) === 'net_profit');
    const gmCol = headers.findIndex((h) => classifyFinancialRowRole(cleanFinancialLabel(h)) === 'gross_margin');
    const nmCol = headers.findIndex((h) => classifyFinancialRowRole(cleanFinancialLabel(h)) === 'net_margin');

    const hasTaxOrOtherCol = headers.some((h) => /(?:税|所得税|折旧|摊销|利息|其他收益|非经常|tax)/i.test(h));

    for (const row of rows) {
      const label = cleanFinancialLabel(row.cells[0] || `第 ${row.line} 行`);
      const rowCal = extractFinancialCaliber(`${row.cells[0] ?? ''} ${tableHeading}`);
      const rowUnit = extractUnitFromLabel(row.cells[0] ?? '') || tableDefaultUnit;
      const rev = revCol >= 0 ? parseMeasuredNumber(row.cells[revCol] ?? '', extractUnitFromLabel(headers[revCol]) || rowUnit) : null;
      const cost = costCol >= 0 ? parseMeasuredNumber(row.cells[costCol] ?? '', extractUnitFromLabel(headers[costCol]) || rowUnit) : null;
      const exp = expCol >= 0 ? parseMeasuredNumber(row.cells[expCol] ?? '', extractUnitFromLabel(headers[expCol]) || rowUnit) : null;
      const gp = gpCol >= 0 ? parseMeasuredNumber(row.cells[gpCol] ?? '', extractUnitFromLabel(headers[gpCol]) || rowUnit) : null;
      const np = npCol >= 0 ? parseMeasuredNumber(row.cells[npCol] ?? '', extractUnitFromLabel(headers[npCol]) || rowUnit) : null;

      // Gross profit = Revenue - Cost
      if (rev && cost && gp && rev.unitGroup === cost.unitGroup && rev.unitGroup === gp.unitGroup) {
        const expected = round3(rev.normalizedValue - cost.normalizedValue);
        const tol = computeRoundingTolerance([rev, cost], gp);
        if (Math.abs(expected - gp.normalizedValue) > tol) {
          formulaErrorLines.add(row.line);
          const expDisp = formatInUnit(expected, gp);
          const repDisp = formatInUnit(gp.normalizedValue, gp);
          const diffDisp = formatInUnit(gp.normalizedValue - expected, gp);
          out.push({
            id: makeFinId(rule.id, doc.path, row.line, `col-gp-${round2(expected)}-${round2(gp.normalizedValue)}`),
            ruleId: rule.id,
            title: `财务毛利计算不平（「${label}」：${rev.rawText} - ${cost.rawText} = ${expDisp} ≠ 表内 ${repDisp}）`,
            marginNote: `📐 毛利不平：实算 ${expDisp}，表内写 ${repDisp}`,
            status: 'conflict',
            severity: 'blocker',
            category: 'arithmetic',
            origin: 'deterministic',
            verificationLayer: 'L1_deterministic',
            anchor: makeLineAnchor(row.line, row.cells.join(' | ')),
            explanation: formatNineFieldEvidence({
              filePath: doc.path,
              location: `${tableLoc} 第 ${row.line} 行「${label}」`,
              metrics: `${headers[revCol]}、${headers[costCol]}、${headers[gpCol]}`,
              rawValues: `${headers[revCol]}=${rev.rawText}，${headers[costCol]}=${cost.rawText}`,
              formula: '毛利 = 营业收入 - 营业成本',
              computed: expDisp,
              reported: repDisp,
              diff: diffDisp,
              assumptions: `统一单位换算（${gp.unit || '同列单位'}）；期间：${rowCal.period ?? tableCaliber.period ?? '同行同期'}；容差 ±${formatInUnit(tol, gp)}`,
            }),
            evidenceRefs: [{ label: `复算公式：${rev.rawText} - ${cost.rawText} = ${expDisp}（表内 ${repDisp}）`, kind: 'inline_citation', target: doc.path, line: row.line }],
            suggestedQueries: [],
            rewriteOptions: buildDeterministicRewrites(doc.lines[row.line - 1] ?? '', 'internal_conflict', `将「${headers[gpCol]}」核对为 ${expDisp}`),
            createdAt: now,
          });
        }
      }

      // Net / Operating profit = Revenue - Cost (- Expense) when no tax/other columns exist
      if (!hasTaxOrOtherCol && rev && np && rev.unitGroup === np.unitGroup) {
        let expected: number | null = null;
        let formulaDesc = '';
        let rawVals = '';
        let terms: MeasuredNumber[] = [];
        if (cost && exp && cost.unitGroup === rev.unitGroup && exp.unitGroup === rev.unitGroup) {
          expected = round3(rev.normalizedValue - cost.normalizedValue - exp.normalizedValue);
          formulaDesc = '利润 = 营业收入 - 营业成本 - 期间费用';
          rawVals = `${headers[revCol]}=${rev.rawText}，${headers[costCol]}=${cost.rawText}，${headers[expCol]}=${exp.rawText}`;
          terms = [rev, cost, exp];
        } else if (cost && expCol < 0 && cost.unitGroup === rev.unitGroup) {
          expected = round3(rev.normalizedValue - cost.normalizedValue);
          formulaDesc = '利润 = 营业收入 - 营业成本';
          rawVals = `${headers[revCol]}=${rev.rawText}，${headers[costCol]}=${cost.rawText}`;
          terms = [rev, cost];
        }
        if (expected !== null) {
          const tol = computeRoundingTolerance(terms, np);
          if (Math.abs(expected - np.normalizedValue) > tol) {
            formulaErrorLines.add(row.line);
            const expDisp = formatInUnit(expected, np);
            const repDisp = formatInUnit(np.normalizedValue, np);
            const diffDisp = formatInUnit(np.normalizedValue - expected, np);
            out.push({
              id: makeFinId(rule.id, doc.path, row.line, `col-np-${round2(expected)}-${round2(np.normalizedValue)}`),
              ruleId: rule.id,
              title: `财务利润计算不平（「${label}」：复算 ${expDisp} ≠ 表内 ${headers[npCol]} ${repDisp}）`,
              marginNote: `📐 利润不平：复算 ${expDisp}，表内写 ${repDisp}`,
              status: 'conflict',
              severity: 'blocker',
              category: 'arithmetic',
              origin: 'deterministic',
              verificationLayer: 'L1_deterministic',
              anchor: makeLineAnchor(row.line, row.cells.join(' | ')),
              explanation: formatNineFieldEvidence({
                filePath: doc.path,
                location: `${tableLoc} 第 ${row.line} 行「${label}」`,
                metrics: `${headers[revCol]}、${costCol >= 0 ? headers[costCol] : ''}${expCol >= 0 ? `、${headers[expCol]}` : ''}、${headers[npCol]}`,
                rawValues: rawVals,
                formula: formulaDesc,
                computed: expDisp,
                reported: repDisp,
                diff: diffDisp,
                assumptions: `未见税费/其他损益调节列；单位：${np.unit || '同行单位'}；期间：${rowCal.period ?? tableCaliber.period ?? '同行同期'}；容差 ±${formatInUnit(tol, np)}`,
              }),
              evidenceRefs: [{ label: `复算结果：${expDisp} ≠ 表内 ${repDisp}`, kind: 'inline_citation', target: doc.path, line: row.line }],
              suggestedQueries: [],
              rewriteOptions: buildDeterministicRewrites(doc.lines[row.line - 1] ?? '', 'internal_conflict', `核对「${headers[npCol]}」为 ${expDisp}，或补充税费/其他损益明细`),
              createdAt: now,
            });
          }
        }
      }

      // Columnar Gross Margin = GrossProfit / Revenue OR (Revenue - Cost) / Revenue
      if (rev && rev.normalizedValue > 0 && gmCol >= 0) {
        const statedGm = parseMeasuredNumber(row.cells[gmCol] ?? '', '%');
        const effectiveGpNorm = gp
          ? gp.normalizedValue
          : cost && cost.unitGroup === rev.unitGroup
            ? rev.normalizedValue - cost.normalizedValue
            : null;
        if (statedGm && effectiveGpNorm !== null) {
          const expectedGm = round2((effectiveGpNorm / rev.normalizedValue) * 100);
          const gpDisp = gp ? gp.rawText : formatInUnit(effectiveGpNorm, rev);
          tableGrossMargins.push({
            period: rowCal.period ?? tableCaliber.period,
            statedRate: statedGm.rawValue,
            expectedRate: expectedGm,
            revDisp: rev.rawText,
            gpDisp,
            line: row.line,
          });
          if (Math.abs(expectedGm - statedGm.rawValue) > 0.5) {
            formulaErrorLines.add(row.line);
            const costMarkupHint =
              cost && cost.normalizedValue > 0 && Math.abs(round2((effectiveGpNorm / cost.normalizedValue) * 100) - statedGm.rawValue) <= 1.0
                ? '（高度疑似错用「毛利 ÷ 成本」代替标准毛利率公式「毛利 ÷ 营收」）'
                : cost && Math.abs(round2((cost.normalizedValue / rev.normalizedValue) * 100) - statedGm.rawValue) <= 1.0
                  ? '（高度疑似错用「成本 ÷ 营收」代替标准毛利率公式「毛利 ÷ 营收」）'
                  : '';
            out.push({
              id: makeFinId(rule.id, doc.path, row.line, `col-gm-${expectedGm}-${statedGm.rawValue}`),
              ruleId: rule.id,
              title: `毛利率公式计算不平（「${label}」：${gpDisp} ÷ ${rev.rawText} = ${expectedGm}% ≠ 表内 ${statedGm.rawValue}%）${costMarkupHint}`,
              marginNote: `📐 毛利率公式错误：实算 ${expectedGm}%，表内写 ${statedGm.rawValue}%`,
              status: 'conflict',
              severity: 'blocker',
              category: 'arithmetic',
              origin: 'deterministic',
              verificationLayer: 'L1_deterministic',
              anchor: makeLineAnchor(row.line, row.cells.join(' | ')),
              explanation: formatNineFieldEvidence({
                filePath: doc.path,
                location: `${tableLoc} 第 ${row.line} 行「${label}」`,
                metrics: `${headers[revCol]}、${gpCol >= 0 ? headers[gpCol] : headers[costCol]}、${headers[gmCol]}`,
                rawValues: `营收=${rev.rawText}，毛利=${gpDisp}${cost ? `，成本=${cost.rawText}` : ''}`,
                formula: gp ? '毛利率 = 毛利 ÷ 营业收入 × 100%' : '毛利率 = (营业收入 - 营业成本) ÷ 营业收入 × 100%',
                computed: `${expectedGm}%`,
                reported: `${statedGm.rawValue}%`,
                diff: `${round2(statedGm.rawValue - expectedGm)} 个百分点${costMarkupHint}`,
                assumptions: `期间：${rowCal.period ?? tableCaliber.period ?? '同行同期'}；比率容差 ±0.5 个百分点`,
              }),
              evidenceRefs: [{ label: `毛利率复算：${gpDisp} / ${rev.rawText} × 100% = ${expectedGm}%`, kind: 'inline_citation', target: doc.path, line: row.line }],
              suggestedQueries: [],
              rewriteOptions: buildDeterministicRewrites(doc.lines[row.line - 1] ?? '', 'internal_conflict', `将「${headers[gmCol]}」修正为 ${expectedGm}%`),
              createdAt: now,
            });
          }
        }
      }

      // Columnar Net Margin = NetProfit / Revenue
      if (rev && rev.normalizedValue > 0 && np && nmCol >= 0 && rev.unitGroup === np.unitGroup) {
        const statedNm = parseMeasuredNumber(row.cells[nmCol] ?? '', '%');
        if (statedNm) {
          const expectedNm = round2((np.normalizedValue / rev.normalizedValue) * 100);
          if (Math.abs(expectedNm - statedNm.rawValue) > 0.5) {
            formulaErrorLines.add(row.line);
            out.push({
              id: makeFinId(rule.id, doc.path, row.line, `col-nm-${expectedNm}-${statedNm.rawValue}`),
              ruleId: rule.id,
              title: `净利率公式计算不平（「${label}」：${np.rawText} ÷ ${rev.rawText} = ${expectedNm}% ≠ 表内 ${statedNm.rawValue}%）`,
              marginNote: `📐 净利率公式错误：实算 ${expectedNm}%，表内写 ${statedNm.rawValue}%`,
              status: 'conflict',
              severity: 'blocker',
              category: 'arithmetic',
              origin: 'deterministic',
              verificationLayer: 'L1_deterministic',
              anchor: makeLineAnchor(row.line, row.cells.join(' | ')),
              explanation: formatNineFieldEvidence({
                filePath: doc.path,
                location: `${tableLoc} 第 ${row.line} 行「${label}」`,
                metrics: `${headers[revCol]}、${headers[npCol]}、${headers[nmCol]}`,
                rawValues: `营收=${rev.rawText}，净利=${np.rawText}`,
                formula: '净利率 = 净利润 ÷ 营业收入 × 100%',
                computed: `${expectedNm}%`,
                reported: `${statedNm.rawValue}%`,
                diff: `${round2(statedNm.rawValue - expectedNm)} 个百分点`,
                assumptions: `期间：${rowCal.period ?? tableCaliber.period ?? '同行同期'}；比率容差 ±0.5 个百分点`,
              }),
              evidenceRefs: [{ label: `净利率复算：${np.rawText} / ${rev.rawText} × 100% = ${expectedNm}%`, kind: 'inline_citation', target: doc.path, line: row.line }],
              suggestedQueries: [],
              rewriteOptions: buildDeterministicRewrites(doc.lines[row.line - 1] ?? '', 'internal_conflict', `将「${headers[nmCol]}」修正为 ${expectedNm}%`),
              createdAt: now,
            });
          }
        }
      }
    }

    // --- 3B. Row-Oriented Financial Statement Check (Metric in col 0, ALL numeric cols 1..headers.length-1!) ---
    if (rows.length >= 2 && headers.length >= 2) {
      const findByRole = (role: FinancialFact['canonicalMetric']) =>
        rows.find((r) => classifyFinancialRowRole(cleanFinancialLabel(r.cells[0] ?? '')) === role);

      const revRow = findByRole('revenue');
      const costRow = findByRole('cost');
      const expRow = findByRole('expense');
      const gpRow = findByRole('gross_profit');
      const npRow = findByRole('net_profit');
      const gmRow = findByRole('gross_margin');
      const nmRow = findByRole('net_margin');
      const hasTaxOrOtherRow = rows.some((r) =>
        /(?:税|所得税|其他收益|投资收益|减值|营业外|公允价值|非经常|tax|other\s*income)/i.test(r.cells[0] ?? '')
      );

      for (let col = 1; col < headers.length; col++) {
        const colHeader = headers[col] ?? `第 ${col + 1} 列`;
        if (/(%|率|同比|环比|增速|备注|说明|note|ratio|change)/i.test(colHeader)) continue;
        const colUnit = extractUnitFromLabel(colHeader) || tableDefaultUnit;
        const colPeriod = extractPeriodTag(colHeader) ?? tableCaliber.period;

        const readCell = (row?: ExtractedTableRow): MeasuredNumber | null => {
          if (!row) return null;
          const rUnit = extractUnitFromLabel(row.cells[0] ?? '') || colUnit;
          return parseMeasuredNumber(row.cells[col] ?? '', rUnit);
        };

        const rev = readCell(revRow);
        const cost = readCell(costRow);
        const exp = readCell(expRow);
        const gp = readCell(gpRow);
        const np = readCell(npRow);

        const revCal = revRow ? extractFinancialCaliber(revRow.cells[0] ?? '') : {};
        const costCal = costRow ? extractFinancialCaliber(costRow.cells[0] ?? '') : {};
        const gpCal = gpRow ? extractFinancialCaliber(gpRow.cells[0] ?? '') : {};
        const npCal = npRow ? extractFinancialCaliber(npRow.cells[0] ?? '') : {};

        // Gross Profit = Revenue - Cost
        if (rev && cost && gp && revRow && costRow && gpRow) {
          const compat = calibersCompatible(revCal, costCal).ok && calibersCompatible(revCal, gpCal).ok;
          if (compat && rev.unitGroup === cost.unitGroup && rev.unitGroup === gp.unitGroup) {
            const expected = round3(rev.normalizedValue - cost.normalizedValue);
            const tol = computeRoundingTolerance([rev, cost], gp);
            if (Math.abs(expected - gp.normalizedValue) > tol) {
              formulaErrorLines.add(gpRow.line);
              const expDisp = formatInUnit(expected, gp);
              const repDisp = formatInUnit(gp.normalizedValue, gp);
              const diffDisp = formatInUnit(gp.normalizedValue - expected, gp);
              out.push({
                id: makeFinId(rule.id, doc.path, gpRow.line, `row-gp-${col}-${round2(expected)}-${round2(gp.normalizedValue)}`),
                ruleId: rule.id,
                title: `财务毛利计算不平（${revRow.cells[0]} ${rev.rawText} - ${costRow.cells[0]} ${cost.rawText} = ${expDisp} ≠ ${gpRow.cells[0]} ${repDisp}）`,
                marginNote: `📐 毛利不平：实算 ${expDisp}，表内写 ${repDisp}`,
                status: 'conflict',
                severity: 'blocker',
                category: 'arithmetic',
                origin: 'deterministic',
                verificationLayer: 'L1_deterministic',
                anchor: makeLineAnchor(gpRow.line, gpRow.cells.join(' | ')),
                explanation: formatNineFieldEvidence({
                  filePath: doc.path,
                  location: `${tableLoc} 第 ${gpRow.line} 行「${colHeader}」列`,
                  metrics: `${revRow.cells[0]}、${costRow.cells[0]}、${gpRow.cells[0]}`,
                  rawValues: `${revRow.cells[0]}=${rev.rawText}${rev.unit && !rev.rawText.includes(rev.unit) ? rev.unit : ''}，${costRow.cells[0]}=${cost.rawText}${cost.unit && !cost.rawText.includes(cost.unit) ? cost.unit : ''}`,
                  formula: '毛利 = 营业收入 - 营业成本',
                  computed: expDisp,
                  reported: repDisp,
                  diff: diffDisp,
                  assumptions: `统一单位：${gp.unit || '同列单位'}；期间：${colPeriod ?? '同列同期'}；容差 ±${formatInUnit(tol, gp)}`,
                }),
                evidenceRefs: [{ label: `利润表复算：${rev.rawText} - ${cost.rawText} = ${expDisp} ≠ ${repDisp}`, kind: 'inline_citation', target: doc.path, line: gpRow.line }],
                suggestedQueries: [],
                rewriteOptions: buildDeterministicRewrites(doc.lines[gpRow.line - 1] ?? '', 'internal_conflict', `将毛利核对为 ${expDisp}，或补注成本调节项`),
                createdAt: now,
              });
            }
          }
        }

        // Net Profit = Revenue - Cost (- Expense) when no tax/other rows exist
        if (!hasTaxOrOtherRow && rev && np && revRow && npRow) {
          const compat = calibersCompatible(revCal, npCal).ok && (!costRow || calibersCompatible(revCal, costCal).ok);
          if (compat && rev.unitGroup === np.unitGroup) {
            let expected: number | null = null;
            let formulaDesc = '';
            let rawVals = '';
            let terms: MeasuredNumber[] = [];
            if (cost && exp && cost.unitGroup === rev.unitGroup && exp.unitGroup === rev.unitGroup) {
              expected = round3(rev.normalizedValue - cost.normalizedValue - exp.normalizedValue);
              formulaDesc = '利润 = 营业收入 - 营业成本 - 期间费用';
              rawVals = `${revRow.cells[0]}=${rev.rawText}，${costRow!.cells[0]}=${cost.rawText}，${expRow!.cells[0]}=${exp.rawText}`;
              terms = [rev, cost, exp];
            } else if (cost && !expRow && cost.unitGroup === rev.unitGroup) {
              expected = round3(rev.normalizedValue - cost.normalizedValue);
              formulaDesc = '利润 = 营业收入 - 营业成本';
              rawVals = `${revRow.cells[0]}=${rev.rawText}，${costRow!.cells[0]}=${cost.rawText}`;
              terms = [rev, cost];
            } else if (exp && !costRow && exp.unitGroup === rev.unitGroup) {
              expected = round3(rev.normalizedValue - exp.normalizedValue);
              formulaDesc = '利润 = 营业收入 - 期间费用';
              rawVals = `${revRow.cells[0]}=${rev.rawText}，${expRow!.cells[0]}=${exp.rawText}`;
              terms = [rev, exp];
            }
            if (expected !== null) {
              const tol = computeRoundingTolerance(terms, np);
              if (Math.abs(expected - np.normalizedValue) > tol) {
                formulaErrorLines.add(npRow.line);
                const expDisp = formatInUnit(expected, np);
                const repDisp = formatInUnit(np.normalizedValue, np);
                const diffDisp = formatInUnit(np.normalizedValue - expected, np);
                out.push({
                  id: makeFinId(rule.id, doc.path, npRow.line, `row-np-${col}-${round2(expected)}-${round2(np.normalizedValue)}`),
                  ruleId: rule.id,
                  title: `财务利润计算不平（复算 ${expDisp} ≠ 表内 ${npRow.cells[0]} ${repDisp}）`,
                  marginNote: `📐 利润不平：复算 ${expDisp}，表内写 ${repDisp}`,
                  status: 'conflict',
                  severity: 'blocker',
                  category: 'arithmetic',
                  origin: 'deterministic',
                  verificationLayer: 'L1_deterministic',
                  anchor: makeLineAnchor(npRow.line, npRow.cells.join(' | ')),
                  explanation: formatNineFieldEvidence({
                    filePath: doc.path,
                    location: `${tableLoc} 第 ${npRow.line} 行「${colHeader}」列`,
                    metrics: `${revRow.cells[0]}、${costRow ? costRow.cells[0] : ''}${expRow ? `、${expRow.cells[0]}` : ''}、${npRow.cells[0]}`,
                    rawValues: rawVals,
                    formula: formulaDesc,
                    computed: expDisp,
                    reported: repDisp,
                    diff: diffDisp,
                    assumptions: `表内未列示税费/营业外调节项；单位：${np.unit || '同列单位'}；期间：${colPeriod ?? '同列同期'}；容差 ±${formatInUnit(tol, np)}`,
                  }),
                  evidenceRefs: [{ label: `利润复算：${expDisp} ≠ 表内 ${repDisp}`, kind: 'inline_citation', target: doc.path, line: npRow.line }],
                  suggestedQueries: [],
                  rewriteOptions: buildDeterministicRewrites(doc.lines[npRow.line - 1] ?? '', 'internal_conflict', `将「${npRow.cells[0]}」核对为 ${expDisp}，或补充税费/其他损益明细`),
                  createdAt: now,
                });
              }
            }
          }
        }

        // Gross Margin Row = GrossProfit / Revenue OR (Revenue - Cost) / Revenue!
        if (rev && rev.normalizedValue > 0 && gmRow) {
          const statedGm = parseMeasuredNumber(gmRow.cells[col] ?? '', '%');
          const effectiveGpNorm = gp
            ? gp.normalizedValue
            : cost && cost.unitGroup === rev.unitGroup
              ? rev.normalizedValue - cost.normalizedValue
              : null;
          if (statedGm && effectiveGpNorm !== null) {
            const expectedGm = round2((effectiveGpNorm / rev.normalizedValue) * 100);
            const gpDisp = gp ? formatInUnit(gp.normalizedValue, gp) : formatInUnit(effectiveGpNorm, rev);
            const revDisp = formatInUnit(rev.normalizedValue, rev);
            tableGrossMargins.push({
              period: colPeriod,
              statedRate: statedGm.rawValue,
              expectedRate: expectedGm,
              revDisp,
              gpDisp,
              line: gmRow.line,
            });
            if (Math.abs(expectedGm - statedGm.rawValue) > 0.5) {
              formulaErrorLines.add(gmRow.line);
              const costMarkupHint =
                cost && cost.normalizedValue > 0 && Math.abs(round2((effectiveGpNorm / cost.normalizedValue) * 100) - statedGm.rawValue) <= 1.0
                  ? '（高度疑似错用「毛利 ÷ 成本」代替标准公式「毛利 ÷ 营收」）'
                  : cost && Math.abs(round2((cost.normalizedValue / rev.normalizedValue) * 100) - statedGm.rawValue) <= 1.0
                    ? '（高度疑似错用「成本 ÷ 营收」代替标准公式「毛利 ÷ 营收」）'
                    : '';
              out.push({
                id: makeFinId(rule.id, doc.path, gmRow.line, `row-gm-${col}-${expectedGm}-${statedGm.rawValue}`),
                ruleId: rule.id,
                title: `毛利率公式计算不平（${gpDisp} ÷ ${revDisp} = ${expectedGm}% ≠ 表内 ${statedGm.rawValue}%）${costMarkupHint}`,
                marginNote: `📐 毛利率公式错误：实算 ${expectedGm}%，表内写 ${statedGm.rawValue}%`,
                status: 'conflict',
                severity: 'blocker',
                category: 'arithmetic',
                origin: 'deterministic',
                verificationLayer: 'L1_deterministic',
                anchor: makeLineAnchor(gmRow.line, gmRow.cells.join(' | ')),
                explanation: formatNineFieldEvidence({
                  filePath: doc.path,
                  location: `${tableLoc} 第 ${gmRow.line} 行「${colHeader}」列`,
                  metrics: `${revRow!.cells[0]}、${gpRow ? gpRow.cells[0] : costRow!.cells[0]}、${gmRow.cells[0]}`,
                  rawValues: `营收=${revDisp}，毛利=${gpDisp}${cost ? `，成本=${formatInUnit(cost.normalizedValue, cost)}` : ''}`,
                  formula: gp ? '毛利率 = 毛利 ÷ 营业收入 × 100%' : '毛利率 = (营业收入 - 营业成本) ÷ 营业收入 × 100%',
                  computed: `${expectedGm}%`,
                  reported: `${statedGm.rawValue}%`,
                  diff: `${round2(statedGm.rawValue - expectedGm)} 个百分点${costMarkupHint}`,
                  assumptions: `期间：${colPeriod ?? '同列同期'}；比率容差 ±0.5 个百分点`,
                }),
                evidenceRefs: [{ label: `毛利率公式复算：${gpDisp} / ${revDisp} × 100% = ${expectedGm}%`, kind: 'inline_citation', target: doc.path, line: gmRow.line }],
                suggestedQueries: [],
                rewriteOptions: buildDeterministicRewrites(doc.lines[gmRow.line - 1] ?? '', 'internal_conflict', `将毛利率修正为 ${expectedGm}%`),
                createdAt: now,
              });
            }
          }
        }

        // Net Margin Row = NetProfit / Revenue
        if (rev && rev.normalizedValue > 0 && np && nmRow && rev.unitGroup === np.unitGroup) {
          const statedNm = parseMeasuredNumber(nmRow.cells[col] ?? '', '%');
          if (statedNm) {
            const expectedNm = round2((np.normalizedValue / rev.normalizedValue) * 100);
            if (Math.abs(expectedNm - statedNm.rawValue) > 0.5) {
              formulaErrorLines.add(nmRow.line);
              const npDisp = formatInUnit(np.normalizedValue, np);
              const revDisp = formatInUnit(rev.normalizedValue, rev);
              out.push({
                id: makeFinId(rule.id, doc.path, nmRow.line, `row-nm-${col}-${expectedNm}-${statedNm.rawValue}`),
                ruleId: rule.id,
                title: `净利率公式计算不平（${npDisp} ÷ ${revDisp} = ${expectedNm}% ≠ 表内 ${statedNm.rawValue}%）`,
                marginNote: `📐 净利率公式错误：实算 ${expectedNm}%，表内写 ${statedNm.rawValue}%`,
                status: 'conflict',
                severity: 'blocker',
                category: 'arithmetic',
                origin: 'deterministic',
                verificationLayer: 'L1_deterministic',
                anchor: makeLineAnchor(nmRow.line, nmRow.cells.join(' | ')),
                explanation: formatNineFieldEvidence({
                  filePath: doc.path,
                  location: `${tableLoc} 第 ${nmRow.line} 行「${colHeader}」列`,
                  metrics: `${revRow!.cells[0]}、${npRow!.cells[0]}、${nmRow.cells[0]}`,
                  rawValues: `营收=${revDisp}，净利=${npDisp}`,
                  formula: '净利率 = 净利润 ÷ 营业收入 × 100%',
                  computed: `${expectedNm}%`,
                  reported: `${statedNm.rawValue}%`,
                  diff: `${round2(statedNm.rawValue - expectedNm)} 个百分点`,
                  assumptions: `期间：${colPeriod ?? '同列同期'}；比率容差 ±0.5 个百分点`,
                }),
                evidenceRefs: [{ label: `净利率公式复算：${npDisp} / ${revDisp} × 100% = ${expectedNm}%`, kind: 'inline_citation', target: doc.path, line: nmRow.line }],
                suggestedQueries: [],
                rewriteOptions: buildDeterministicRewrites(doc.lines[nmRow.line - 1] ?? '', 'internal_conflict', `将净利率修正为 ${expectedNm}%`),
                createdAt: now,
              });
            }
          }
        }
      }
    }
  }

  // --- 4. Explicit Written Formula Definition Verification (C-FIN-02 / F04 / C-FIN-08) ---
  for (const s of doc.sentences) {
    if (s.isTableHeader) continue;
    const text = s.text;

    // 4a. Catch explicitly wrong Gross Margin formula definitions (e.g. 毛利率 = 毛利 / 成本, 毛利率（毛利/成本）, 毛利率 = 成本 / 营收)
    const wrongGmCostDenom = text.match(
      /毛利率[^。；\n]{0,14}(?:[=＝为按（(]|公式[：:为]?)\s*(?:\(?\s*(?:毛利|营业收入\s*[-－]\s*营业成本|收入\s*[-－]\s*成本|营收\s*[-－]\s*成本)\s*\)?)\s*[\/÷除以]\s*(?:营业成本|总成本|销售成本|成本)/
    );
    const wrongGmCostOverRev = text.match(
      /毛利率[^。；\n]{0,14}(?:[=＝为按（(]|公式[：:为]?)\s*(?:营业成本|总成本|成本)\s*[\/÷除以]\s*(?:营业收入|总收入|营收|收入)/
    );
    const wrongNmCostDenom = text.match(
      /(?:净利率|净利润率)[^。；\n]{0,14}(?:[=＝为按（(]|公式[：:为]?)\s*(?:净利润|净利|利润)\s*[\/÷除以]\s*(?:营业成本|总成本|成本)/
    );
    const wrongGrowthDenom = text.match(
      /(?:同比增长率|环比增长率|增长率)[^。；\n]{0,14}(?:[=＝为按（(]|公式[：:为]?)\s*\(?[^)）\n]{2,20}\)?\s*[\/÷除以]\s*(?:本期|当期|今年|本季度)/
    );

    if (wrongGmCostDenom || wrongGmCostOverRev) {
      formulaErrorLines.add(s.lineStart);
      const matchedFormula = (wrongGmCostDenom ?? wrongGmCostOverRev)![0];
      const tableConflictNote =
        tableGrossMargins.length > 0
          ? `；且与表格第 ${tableGrossMargins[0].line} 行标准毛利率计算口径（${tableGrossMargins[0].expectedRate}%）冲突`
          : '';
      out.push({
        id: makeFinId(rule.id, doc.path, s.lineStart, `wrong-formula-gm`),
        ruleId: rule.id,
        title: `毛利率公式定义错误（原文误用「${matchedFormula.slice(0, 32)}」）`,
        marginNote: '📐 公式定义错误：标准毛利率应为「毛利 ÷ 营业收入」，不可除以成本',
        status: 'conflict',
        severity: 'blocker',
        category: 'arithmetic',
        origin: 'deterministic',
        verificationLayer: 'L1_deterministic',
        anchor: buildTextAnchor(doc.path, doc.normalizedText, doc.lines, s.blockIndex, s.charStart, s.charEnd, s.text),
        explanation: formatNineFieldEvidence({
          filePath: doc.path,
          location: `正文第 ${s.lineStart} 行（${getSectionHeading(doc.lines, s.lineStart)}）`,
          metrics: '毛利率公式定义',
          rawValues: matchedFormula,
          formula: '标准毛利率 = (营业收入 - 营业成本) ÷ 营业收入 × 100% = 毛利 ÷ 营业收入 × 100%',
          computed: '分母应为营业收入',
          reported: `${matchedFormula}${tableConflictNote}`,
          diff: wrongGmCostDenom ? '混淆成本加成率（毛利÷成本）与毛利率（毛利÷营收）' : '混淆成本率（成本÷营收）与毛利率（毛利÷营收）',
          assumptions: '通用企业会计准则毛利率定义',
        }),
        evidenceRefs: [{ label: `错误公式片段：${matchedFormula}`, kind: 'inline_citation', target: doc.path, line: s.lineStart }],
        suggestedQueries: [],
        rewriteOptions: buildDeterministicRewrites(s.text, 'internal_conflict', '将毛利率公式更正为「毛利率 = (营业收入 - 营业成本) ÷ 营业收入 × 100%」并重新计算结果'),
        createdAt: now,
      });
    } else if (wrongNmCostDenom) {
      formulaErrorLines.add(s.lineStart);
      out.push({
        id: makeFinId(rule.id, doc.path, s.lineStart, `wrong-formula-nm`),
        ruleId: rule.id,
        title: `净利率公式定义错误（分母误用成本：「${wrongNmCostDenom[0].slice(0, 32)}」）`,
        marginNote: '📐 公式定义错误：净利率分母应为营业收入而非成本',
        status: 'conflict',
        severity: 'blocker',
        category: 'arithmetic',
        origin: 'deterministic',
        verificationLayer: 'L1_deterministic',
        anchor: buildTextAnchor(doc.path, doc.normalizedText, doc.lines, s.blockIndex, s.charStart, s.charEnd, s.text),
        explanation: formatNineFieldEvidence({
          filePath: doc.path,
          location: `正文第 ${s.lineStart} 行`,
          metrics: '净利率公式定义',
          rawValues: wrongNmCostDenom[0],
          formula: '净利率 = 净利润 ÷ 营业收入 × 100%',
          computed: '分母应为营业收入',
          reported: wrongNmCostDenom[0],
          diff: '分母错用为成本',
          assumptions: '通用财务比率定义',
        }),
        evidenceRefs: [{ label: wrongNmCostDenom[0], kind: 'inline_citation', target: doc.path, line: s.lineStart }],
        suggestedQueries: [],
        rewriteOptions: buildDeterministicRewrites(s.text, 'internal_conflict', '将净利率公式更正为「净利润 ÷ 营业收入 × 100%」'),
        createdAt: now,
      });
    } else if (wrongGrowthDenom) {
      formulaErrorLines.add(s.lineStart);
      out.push({
        id: makeFinId(rule.id, doc.path, s.lineStart, `wrong-formula-growth`),
        ruleId: rule.id,
        title: `增长率公式分母错误（除以本期而非基期：「${wrongGrowthDenom[0].slice(0, 32)}」）`,
        marginNote: '📐 公式定义错误：增长率分母应为基期/上期而非本期',
        status: 'conflict',
        severity: 'blocker',
        category: 'arithmetic',
        origin: 'deterministic',
        verificationLayer: 'L1_deterministic',
        anchor: buildTextAnchor(doc.path, doc.normalizedText, doc.lines, s.blockIndex, s.charStart, s.charEnd, s.text),
        explanation: formatNineFieldEvidence({
          filePath: doc.path,
          location: `正文第 ${s.lineStart} 行`,
          metrics: '增长率公式定义',
          rawValues: wrongGrowthDenom[0],
          formula: '增长率 = (本期 - 上期/基期) ÷ 上期/基期 × 100%',
          computed: '分母应为上期/基期',
          reported: wrongGrowthDenom[0],
          diff: '分母错用为本期',
          assumptions: '通用同比/环比增长率定义',
        }),
        evidenceRefs: [{ label: wrongGrowthDenom[0], kind: 'inline_citation', target: doc.path, line: s.lineStart }],
        suggestedQueries: [],
        rewriteOptions: buildDeterministicRewrites(s.text, 'internal_conflict', '将增长率公式分母更正为基期/上期数值'),
        createdAt: now,
      });
    }

    // 4b. Explicit inline arithmetic equations ("a + b + c = d", "a - b = c", "a / b = c%")
    const addEq = text.match(/(\d+(?:,\d{3})*(?:\.\d+)?(?:\s*[+＋]\s*\d+(?:,\d{3})*(?:\.\d+)?){1,12})\s*[=＝]\s*(\d+(?:,\d{3})*(?:\.\d+)?)/);
    if (addEq) {
      const terms = addEq[1].split(/[+＋]/).map((t) => Number(t.replace(/[,，\s]/g, ''))).filter(Number.isFinite);
      const stated = Number(addEq[2].replace(/[,，\s]/g, ''));
      if (terms.length >= 2 && Number.isFinite(stated)) {
        const computed = round3(terms.reduce((acc, v) => acc + v, 0));
        const tol = Math.max(0.02, Math.abs(stated) * 0.001);
        if (Math.abs(computed - stated) > tol) {
          formulaErrorLines.add(s.lineStart);
          out.push({
            id: makeFinId(rule.id, doc.path, s.lineStart, `inline-add-${computed}-${stated}`),
            ruleId: rule.id,
            title: `行内算式加总错误（${terms.join(' + ')} = ${computed} ≠ ${stated}）`,
            marginNote: `📐 算式错误：相加=${computed}，原文写=${stated}`,
            status: 'conflict',
            severity: 'blocker',
            category: 'arithmetic',
            origin: 'deterministic',
            verificationLayer: 'L1_deterministic',
            anchor: buildTextAnchor(doc.path, doc.normalizedText, doc.lines, s.blockIndex, s.charStart, s.charEnd, s.text),
            explanation: formatNineFieldEvidence({
              filePath: doc.path,
              location: `正文第 ${s.lineStart} 行`,
              metrics: '行内显式加法算式',
              rawValues: addEq[1],
              formula: `${terms.join(' + ')}`,
              computed: String(computed),
              reported: String(stated),
              diff: String(round2(stated - computed)),
              assumptions: `精确算术容差 ±${round2(tol)}`,
            }),
            evidenceRefs: [{ label: `复算：${terms.join(' + ')} = ${computed}`, kind: 'inline_citation', target: doc.path, line: s.lineStart }],
            suggestedQueries: [],
            rewriteOptions: buildDeterministicRewrites(s.text, 'internal_conflict', `将算式结果修正为 ${computed}`),
            createdAt: now,
          });
        }
      }
    }

    const divPctEq = text.match(/(\d+(?:,\d{3})*(?:\.\d+)?)\s*[\/÷]\s*(\d+(?:,\d{3})*(?:\.\d+)?)\s*(?:[×xX*]\s*100%?)?\s*[=＝]\s*(\d+(?:\.\d+)?)\s*[%％]/);
    if (divPctEq) {
      const a = Number(divPctEq[1].replace(/,/g, ''));
      const b = Number(divPctEq[2].replace(/,/g, ''));
      const stated = Number(divPctEq[3]);
      if (b > 0 && Number.isFinite(a) && Number.isFinite(stated)) {
        const computed = round2((a / b) * 100);
        if (Math.abs(computed - stated) > 0.5) {
          formulaErrorLines.add(s.lineStart);
          out.push({
            id: makeFinId(rule.id, doc.path, s.lineStart, `inline-div-${computed}-${stated}`),
            ruleId: rule.id,
            title: `行内比率算式结果错误（${a} ÷ ${b} = ${computed}% ≠ 原文 ${stated}%）`,
            marginNote: `📐 比率算式错误：${a}/${b} = ${computed}%，原文写 ${stated}%`,
            status: 'conflict',
            severity: 'blocker',
            category: 'arithmetic',
            origin: 'deterministic',
            verificationLayer: 'L1_deterministic',
            anchor: buildTextAnchor(doc.path, doc.normalizedText, doc.lines, s.blockIndex, s.charStart, s.charEnd, s.text),
            explanation: formatNineFieldEvidence({
              filePath: doc.path,
              location: `正文第 ${s.lineStart} 行`,
              metrics: '行内比率算式',
              rawValues: `分子=${a}，分母=${b}`,
              formula: `${a} ÷ ${b} × 100%`,
              computed: `${computed}%`,
              reported: `${stated}%`,
              diff: `${round2(stated - computed)} 个百分点`,
              assumptions: '比率精度容差 ±0.5 个百分点',
            }),
            evidenceRefs: [{ label: `复算：${a} / ${b} × 100% = ${computed}%`, kind: 'inline_citation', target: doc.path, line: s.lineStart }],
            suggestedQueries: [],
            rewriteOptions: buildDeterministicRewrites(s.text, 'internal_conflict', `将算式结果修正为 ${computed}%`),
            createdAt: now,
          });
        }
      }
    }

    // 4c. Growth rate formula ("从 A 增至 B，增长 C%") with unit normalization!
    const growthFromTo = text.match(
      /(?:从|由)\s*(\d+(?:,\d{3})*(?:\.\d+)?)\s*(亿元|万元|千元|元|万|亿|人|家|台|辆)?\s*(?:增长到|增至|提升至|上升至|降至|减少到)\s*(\d+(?:,\d{3})*(?:\.\d+)?)\s*(亿元|万元|千元|元|万|亿|人|家|台|辆)?[^。；\n]{0,20}?(?:同比|环比)?(?:增长|提升|上涨|扩大|下降|减少)\s*(?:了|达|约)?\s*(\d+(?:\.\d+)?)\s*[%％]/
    );
    if (growthFromTo) {
      const mA = parseMeasuredNumber(`${growthFromTo[1]}${growthFromTo[2] ?? growthFromTo[4] ?? ''}`);
      const mB = parseMeasuredNumber(`${growthFromTo[3]}${growthFromTo[4] ?? growthFromTo[2] ?? ''}`);
      const statedPct = Number(growthFromTo[5]);
      if (mA && mB && mA.normalizedValue > 0 && mA.unitGroup === mB.unitGroup) {
        const expectedPct = round2((Math.abs(mB.normalizedValue - mA.normalizedValue) / mA.normalizedValue) * 100);
        if (Math.abs(expectedPct - statedPct) > 1.0) {
          formulaErrorLines.add(s.lineStart);
          out.push({
            id: makeFinId(rule.id, doc.path, s.lineStart, `prose-growth-${expectedPct}-${statedPct}`),
            ruleId: rule.id,
            title: `增长率公式计算不平（由 ${mA.rawText} 变至 ${mB.rawText} 实算 ${expectedPct}% ≠ 原文 ${statedPct}%）`,
            marginNote: `📐 增长率不平：实算 ${expectedPct}%，原文写 ${statedPct}%`,
            status: 'conflict',
            severity: 'blocker',
            category: 'arithmetic',
            origin: 'deterministic',
            verificationLayer: 'L1_deterministic',
            anchor: buildTextAnchor(doc.path, doc.normalizedText, doc.lines, s.blockIndex, s.charStart, s.charEnd, s.text),
            explanation: formatNineFieldEvidence({
              filePath: doc.path,
              location: `正文第 ${s.lineStart} 行`,
              metrics: '增长率/变动幅度',
              rawValues: `基期=${mA.rawText}，本期=${mB.rawText}`,
              formula: '|本期 - 基期| ÷ 基期 × 100%',
              computed: `${expectedPct}%`,
              reported: `${statedPct}%`,
              diff: `${round2(statedPct - expectedPct)} 个百分点`,
              assumptions: `统一换算单位后复算；精度容差 ±1.0 个百分点`,
            }),
            evidenceRefs: [{ label: `增长率复算：${expectedPct}%（原文 ${statedPct}%）`, kind: 'inline_citation', target: doc.path, line: s.lineStart }],
            suggestedQueries: [],
            rewriteOptions: buildDeterministicRewrites(s.text, 'internal_conflict', `核对变动幅度为 ${expectedPct}%`),
            createdAt: now,
          });
        }
      }
    }
  }

  // --- 5. Section-Level Multi-Sentence & Multi-Line Bullet Financial Fact Aggregation (Fixes F02 & F04 across lines!) ---
  const factsBySection = new Map<string, FinancialFact[]>();
  const nonTableLines = new Set<number>(doc.tableRows.map((r) => r.line));

  const metricExtractors: Array<{ role: FinancialFact['canonicalMetric']; re: RegExp; isPercent?: boolean }> = [
    {
      role: 'gross_margin',
      re: /(?:综合|主营业务)?(毛利率)(?:[：:\s]|为|达到|达|约|录得|实现|至|报|系)*(\d+(?:\.\d+)?)\s*([%％])/g,
      isPercent: true,
    },
    {
      role: 'net_margin',
      re: /(?:销售)?(净利率|净利润率|利润率)(?:[：:\s]|为|达到|达|约|录得|实现|至|报|系)*(\d+(?:\.\d+)?)\s*([%％])/g,
      isPercent: true,
    },
    {
      role: 'revenue',
      re: /(?:实现|录得|取得)?(营业总收入|主营业务收入|营业收入|总收入|销售收入|营收)(?:[：:\s]|为|达到|达|约|录得|实现|至|报|系)*([¥￥$]?\s*-?\d+(?:,\d{3})*(?:\.\d+)?)\s*(亿元|万元|千元|亿美元|万美元|美元|人民币|元|万|亿)/g,
    },
    {
      role: 'cost',
      re: /(?:发生|计入)?(营业总成本|主营业务成本|营业成本|总成本|销售成本|直接成本|成本)(?:[：:\s]|为|达到|达|约|录得|实现|至|报|系)*([¥￥$]?\s*-?\d+(?:,\d{3})*(?:\.\d+)?)\s*(亿元|万元|千元|亿美元|万美元|美元|人民币|元|万|亿)/g,
    },
    {
      role: 'expense',
      re: /(?:发生|计入)?(期间费用|营业费用|运营费用|总费用|三项费用|费用合计)(?:[：:\s]|为|达到|达|约|录得|实现|至|报|系)*([¥￥$]?\s*-?\d+(?:,\d{3})*(?:\.\d+)?)\s*(亿元|万元|千元|亿美元|万美元|美元|人民币|元|万|亿)/g,
    },
    {
      role: 'gross_profit',
      re: /(?:实现|录得|达到)?(毛利润|毛利额|毛利)(?:[：:\s]|为|达到|达|约|录得|实现|至|报|系)*([¥￥$]?\s*-?\d+(?:,\d{3})*(?:\.\d+)?)\s*(亿元|万元|千元|亿美元|万美元|美元|人民币|元|万|亿)/g,
    },
    {
      role: 'net_profit',
      re: /(?:实现|录得|达到)?(归母净利润|净利润|营业利润|利润总额|利润|净利)(?:[：:\s]|为|达到|达|约|录得|实现|至|报|系)*([¥￥$]?\s*-?\d+(?:,\d{3})*(?:\.\d+)?)\s*(亿元|万元|千元|亿美元|万美元|美元|人民币|元|万|亿)/g,
    },
  ];

  for (let i = 0; i < doc.lines.length; i++) {
    const lineNum = i + 1;
    if (nonTableLines.has(lineNum)) continue;
    const rawLine = doc.lines[i].trim();
    if (!rawLine || rawLine.startsWith('|') || /^#{1,6}\s+/.test(rawLine)) continue;
    const secHeading = getSectionHeading(doc.lines, lineNum);
    const secCal = extractFinancialCaliber(secHeading);
    const lineCal = extractFinancialCaliber(rawLine);

    for (const ext of metricExtractors) {
      ext.re.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = ext.re.exec(rawLine)) !== null) {
        // Avoid matching "毛利率" as "毛利" or "净利率" as "净利"
        const afterEnd = rawLine.slice(m.index + m[0].length, m.index + m[0].length + 2);
        if (!ext.isPercent && /^率/.test(afterEnd)) continue;
        // Narrow local caliber around this match (for multi-period sentences like "2025年营收...，2026年营收...")
        const localSlice = rawLine.slice(Math.max(0, m.index - 24), Math.min(rawLine.length, m.index + m[0].length + 18));
        const localCal = extractFinancialCaliber(localSlice);
        const mergedCal: FinancialCaliber = {
          tax: localCal.tax ?? lineCal.tax ?? secCal.tax,
          consolidation: localCal.consolidation ?? lineCal.consolidation ?? secCal.consolidation,
          accounting: localCal.accounting ?? lineCal.accounting ?? secCal.accounting,
          period: localCal.period ?? lineCal.period ?? secCal.period,
        };
        const measured = parseMeasuredNumber(`${m[2]}${m[3]}`);
        if (!measured) continue;

        const list = factsBySection.get(secHeading) ?? [];
        list.push({
          canonicalMetric: ext.role,
          rawLabel: m[1],
          measured,
          caliber: mergedCal,
          line: lineNum,
          sectionHeading: secHeading,
          locationLabel: `正文「${secHeading}」第 ${lineNum} 行`,
          excerpt: rawLine.slice(0, 140),
          sourceKind: 'prose',
        });
        factsBySection.set(secHeading, list);
      }
    }
  }

  for (const [secHeading, facts] of factsBySection.entries()) {
    // Group facts inside this section by period (C-FIN-06: NEVER cross-compare different periods!)
    const byPeriod = new Map<string, FinancialFact[]>();
    for (const f of facts) {
      const pk = f.caliber.period ?? '__DEFAULT__';
      const arr = byPeriod.get(pk) ?? [];
      arr.push(f);
      byPeriod.set(pk, arr);
    }

    const sectionLinesText = facts.map((f) => f.excerpt).join('\n');
    const secHasTaxOrOther = /(?:税费|所得税|折旧|摊销|投资收益|其他收益|营业外|减值|非经常)/.test(sectionLinesText);

    for (const [periodKey, pFacts] of byPeriod.entries()) {
      const rev = pFacts.find((f) => f.canonicalMetric === 'revenue');
      const cost = pFacts.find((f) => f.canonicalMetric === 'cost');
      const exp = pFacts.find((f) => f.canonicalMetric === 'expense');
      const gp = pFacts.find((f) => f.canonicalMetric === 'gross_profit');
      const np = pFacts.find((f) => f.canonicalMetric === 'net_profit');
      const gm = pFacts.find((f) => f.canonicalMetric === 'gross_margin');
      const nm = pFacts.find((f) => f.canonicalMetric === 'net_margin');
      const periodDisp = periodKey === '__DEFAULT__' ? '本节同期' : periodKey;

      // 5a. Prose Gross Profit = Revenue - Cost
      if (rev && cost && gp) {
        const c1 = calibersCompatible(rev.caliber, cost.caliber);
        const c2 = calibersCompatible(rev.caliber, gp.caliber);
        if (c1.ok && c2.ok && rev.measured.unitGroup === cost.measured.unitGroup && rev.measured.unitGroup === gp.measured.unitGroup) {
          const expected = round3(rev.measured.normalizedValue - cost.measured.normalizedValue);
          const tol = computeRoundingTolerance([rev.measured, cost.measured], gp.measured);
          if (Math.abs(expected - gp.measured.normalizedValue) > tol) {
            formulaErrorLines.add(gp.line);
            const expDisp = formatInUnit(expected, gp.measured);
            const repDisp = formatInUnit(gp.measured.normalizedValue, gp.measured);
            const diffDisp = formatInUnit(gp.measured.normalizedValue - expected, gp.measured);
            out.push({
              id: makeFinId(rule.id, doc.path, gp.line, `sec-gp-${round2(expected)}-${round2(gp.measured.normalizedValue)}`),
              ruleId: rule.id,
              title: `正文毛利计算不平（${rev.rawLabel} ${rev.measured.rawText} - ${cost.rawLabel} ${cost.measured.rawText} = ${expDisp} ≠ 原文 ${repDisp}）`,
              marginNote: `📐 毛利不平：实算 ${expDisp}，原文写 ${repDisp}`,
              status: 'conflict',
              severity: 'blocker',
              category: 'arithmetic',
              origin: 'deterministic',
              verificationLayer: 'L1_deterministic',
              anchor: makeLineAnchor(gp.line, gp.excerpt),
              explanation: formatNineFieldEvidence({
                filePath: doc.path,
                location: `${gp.locationLabel}（关联 L${rev.line}、L${cost.line}）`,
                metrics: `${rev.rawLabel}、${cost.rawLabel}、${gp.rawLabel}`,
                rawValues: `${rev.rawLabel}=${rev.measured.rawText}，${cost.rawLabel}=${cost.measured.rawText}`,
                formula: '毛利 = 营业收入 - 营业成本',
                computed: expDisp,
                reported: repDisp,
                diff: diffDisp,
                assumptions: `统一换算单位：${gp.measured.unit}；期间：${periodDisp}；容差 ±${formatInUnit(tol, gp.measured)}`,
              }),
              evidenceRefs: [
                { label: `${rev.rawLabel}（L${rev.line}）：${rev.measured.rawText}`, kind: 'inline_citation', target: doc.path, line: rev.line },
                { label: `${cost.rawLabel}（L${cost.line}）：${cost.measured.rawText}`, kind: 'inline_citation', target: doc.path, line: cost.line },
              ],
              suggestedQueries: [],
              rewriteOptions: buildDeterministicRewrites(gp.excerpt, 'internal_conflict', `核对${gp.rawLabel}为 ${expDisp}`),
              createdAt: now,
            });
          }
        }
      }

      // 5b. Prose Net / Operating Profit = Revenue - Cost (- Expense)
      if (!secHasTaxOrOther && rev && np) {
        const compat = calibersCompatible(rev.caliber, np.caliber).ok && (!cost || calibersCompatible(rev.caliber, cost.caliber).ok);
        if (compat && rev.measured.unitGroup === np.measured.unitGroup) {
          let expected: number | null = null;
          let formulaDesc = '';
          let rawVals = '';
          let terms: MeasuredNumber[] = [];
          if (cost && exp && cost.measured.unitGroup === rev.measured.unitGroup && exp.measured.unitGroup === rev.measured.unitGroup) {
            expected = round3(rev.measured.normalizedValue - cost.measured.normalizedValue - exp.measured.normalizedValue);
            formulaDesc = '利润 = 营业收入 - 营业成本 - 期间费用';
            rawVals = `${rev.rawLabel}=${rev.measured.rawText}，${cost.rawLabel}=${cost.measured.rawText}，${exp.rawLabel}=${exp.measured.rawText}`;
            terms = [rev.measured, cost.measured, exp.measured];
          } else if (cost && !exp && cost.measured.unitGroup === rev.measured.unitGroup) {
            expected = round3(rev.measured.normalizedValue - cost.measured.normalizedValue);
            formulaDesc = '利润 = 营业收入 - 营业成本';
            rawVals = `${rev.rawLabel}=${rev.measured.rawText}，${cost.rawLabel}=${cost.measured.rawText}`;
            terms = [rev.measured, cost.measured];
          }
          if (expected !== null) {
            const tol = computeRoundingTolerance(terms, np.measured);
            if (Math.abs(expected - np.measured.normalizedValue) > tol) {
              formulaErrorLines.add(np.line);
              const expDisp = formatInUnit(expected, np.measured);
              const repDisp = formatInUnit(np.measured.normalizedValue, np.measured);
              const diffDisp = formatInUnit(np.measured.normalizedValue - expected, np.measured);
              out.push({
                id: makeFinId(rule.id, doc.path, np.line, `sec-np-${round2(expected)}-${round2(np.measured.normalizedValue)}`),
                ruleId: rule.id,
                title: `正文利润计算不平（复算 ${expDisp} ≠ 原文 ${np.rawLabel} ${repDisp}）`,
                marginNote: `📐 利润不平：复算 ${expDisp}，原文写 ${repDisp}`,
                status: 'conflict',
                severity: 'blocker',
                category: 'arithmetic',
                origin: 'deterministic',
                verificationLayer: 'L1_deterministic',
                anchor: makeLineAnchor(np.line, np.excerpt),
                explanation: formatNineFieldEvidence({
                  filePath: doc.path,
                  location: `${np.locationLabel}（关联 L${rev.line}${cost ? `、L${cost.line}` : ''}${exp ? `、L${exp.line}` : ''}）`,
                  metrics: `${rev.rawLabel}、${cost ? cost.rawLabel : ''}${exp ? `、${exp.rawLabel}` : ''}、${np.rawLabel}`,
                  rawValues: rawVals,
                  formula: formulaDesc,
                  computed: expDisp,
                  reported: repDisp,
                  diff: diffDisp,
                  assumptions: `本节未列示税费/其他损益调节项；统一单位：${np.measured.unit}；期间：${periodDisp}；容差 ±${formatInUnit(tol, np.measured)}`,
                }),
                evidenceRefs: [
                  { label: `${rev.rawLabel}（L${rev.line}）：${rev.measured.rawText}`, kind: 'inline_citation', target: doc.path, line: rev.line },
                  ...(cost ? [{ label: `${cost.rawLabel}（L${cost.line}）：${cost.measured.rawText}`, kind: 'inline_citation' as const, target: doc.path, line: cost.line }] : []),
                  ...(exp ? [{ label: `${exp.rawLabel}（L${exp.line}）：${exp.measured.rawText}`, kind: 'inline_citation' as const, target: doc.path, line: exp.line }] : []),
                ],
                suggestedQueries: [],
                rewriteOptions: buildDeterministicRewrites(np.excerpt, 'internal_conflict', `核对${np.rawLabel}为 ${expDisp}，或补充税费/调节项说明`),
                createdAt: now,
              });
            }
          }
        }
      }

      // 5c. Prose Gross Margin = GrossProfit / Revenue OR (Revenue - Cost) / Revenue (works ACROSS sentences!)
      if (gm && rev && rev.measured.normalizedValue > 0) {
        const effectiveGpNorm = gp
          ? gp.measured.normalizedValue
          : cost && cost.measured.unitGroup === rev.measured.unitGroup
            ? rev.measured.normalizedValue - cost.measured.normalizedValue
            : null;
        if (effectiveGpNorm !== null && calibersCompatible(rev.caliber, gm.caliber).ok) {
          const expectedGm = round2((effectiveGpNorm / rev.measured.normalizedValue) * 100);
          const gpDisp = gp ? gp.measured.rawText : formatInUnit(effectiveGpNorm, rev.measured);
          if (Math.abs(expectedGm - gm.measured.rawValue) > 0.5) {
            formulaErrorLines.add(gm.line);
            const costMarkupHint =
              cost && cost.measured.normalizedValue > 0 && Math.abs(round2((effectiveGpNorm / cost.measured.normalizedValue) * 100) - gm.measured.rawValue) <= 1.0
                ? '（高度疑似错用「毛利 ÷ 成本」代替标准毛利率公式「毛利 ÷ 营收」）'
                : '';
            out.push({
              id: makeFinId(rule.id, doc.path, gm.line, `sec-gm-${expectedGm}-${gm.measured.rawValue}`),
              ruleId: rule.id,
              title: `毛利率公式计算不平（${gpDisp} ÷ ${rev.measured.rawText} = ${expectedGm}% ≠ 原文 ${gm.measured.rawValue}%）${costMarkupHint}`,
              marginNote: `📐 毛利率公式错误：实算 ${expectedGm}%，原文写 ${gm.measured.rawValue}%`,
              status: 'conflict',
              severity: 'blocker',
              category: 'arithmetic',
              origin: 'deterministic',
              verificationLayer: 'L1_deterministic',
              anchor: makeLineAnchor(gm.line, gm.excerpt),
              explanation: formatNineFieldEvidence({
                filePath: doc.path,
                location: `${gm.locationLabel}（关联 L${rev.line}${gp ? `、L${gp.line}` : cost ? `、L${cost.line}` : ''}）`,
                metrics: `${rev.rawLabel}、${gp ? gp.rawLabel : cost!.rawLabel}、${gm.rawLabel}`,
                rawValues: `营收=${rev.measured.rawText}，毛利=${gpDisp}${cost ? `，成本=${cost.measured.rawText}` : ''}`,
                formula: gp ? '毛利率 = 毛利 ÷ 营业收入 × 100%' : '毛利率 = (营业收入 - 营业成本) ÷ 营业收入 × 100%',
                computed: `${expectedGm}%`,
                reported: `${gm.measured.rawValue}%`,
                diff: `${round2(gm.measured.rawValue - expectedGm)} 个百分点${costMarkupHint}`,
                assumptions: `期间：${periodDisp}；比率容差 ±0.5 个百分点`,
              }),
              evidenceRefs: [{ label: `毛利率复算：${gpDisp} / ${rev.measured.rawText} × 100% = ${expectedGm}%`, kind: 'inline_citation', target: doc.path, line: gm.line }],
              suggestedQueries: [],
              rewriteOptions: buildDeterministicRewrites(gm.excerpt, 'internal_conflict', `将毛利率修正为 ${expectedGm}%`),
              createdAt: now,
            });
          }
        }
      } else if (gm && !rev && tableGrossMargins.length > 0) {
        // C-FIN-08: Prose states gross margin while Revenue/GP are in a table above -> check Table vs Prose consistency!
        const tblGm = tableGrossMargins.find((t) => !t.period || !gm.caliber.period || t.period === gm.caliber.period);
        if (tblGm && Math.abs(tblGm.expectedRate - gm.measured.rawValue) > 0.5) {
          formulaErrorLines.add(gm.line);
          out.push({
            id: makeFinId(rule.id, doc.path, gm.line, `tbl-vs-prose-gm-${tblGm.expectedRate}-${gm.measured.rawValue}`),
            ruleId: rule.id,
            title: `表格与正文毛利率公式/结果不一致（表算 ${tblGm.expectedRate}% ≠ 正文 ${gm.measured.rawValue}%）`,
            marginNote: `📐 表文公式不一致：按表数据实算 ${tblGm.expectedRate}%，正文写 ${gm.measured.rawValue}%`,
            status: 'conflict',
            severity: 'blocker',
            category: 'arithmetic',
            origin: 'deterministic',
            verificationLayer: 'L1_deterministic',
            anchor: makeLineAnchor(gm.line, gm.excerpt),
            explanation: formatNineFieldEvidence({
              filePath: doc.path,
              location: `正文第 ${gm.line} 行 vs 表格第 ${tblGm.line} 行`,
              metrics: '毛利率（表格 vs 正文）',
              rawValues: `表内营收=${tblGm.revDisp}，毛利=${tblGm.gpDisp}`,
              formula: '毛利率 = 毛利 ÷ 营业收入 × 100%',
              computed: `${tblGm.expectedRate}%`,
              reported: `${gm.measured.rawValue}%`,
              diff: `${round2(gm.measured.rawValue - tblGm.expectedRate)} 个百分点`,
              assumptions: `期间：${tblGm.period ?? periodDisp}；表文口径一致前提`,
            }),
            evidenceRefs: [{ label: `对照表格第 ${tblGm.line} 行`, kind: 'inline_citation', target: doc.path, line: tblGm.line }],
            suggestedQueries: [],
            rewriteOptions: buildDeterministicRewrites(gm.excerpt, 'internal_conflict', `将正文毛利率与表格复算结果 ${tblGm.expectedRate}% 对齐`),
            createdAt: now,
          });
        }
      } else if (gm && !rev && tableGrossMargins.length === 0) {
        // C-FIN-09: Only reported margin result with NO calculation basis (missing revenue/cost/gross profit) -> honest unknown, NEVER pretend formula verified!
        formulaErrorLines.add(gm.line);
        out.push({
          id: makeFinId(rule.id, doc.path, gm.line, `missing-basis-gm`),
          ruleId: rule.id,
          title: `毛利率缺少计算依据（仅报结果 ${gm.measured.rawValue}%，未披露营收与成本/毛利，无法完成公式核验）`,
          marginNote: `❔ 缺计算依据：只报毛利率 ${gm.measured.rawValue}%，缺营收/成本，无法复算`,
          status: 'unknown',
          severity: 'medium',
          category: 'arithmetic',
          origin: 'deterministic',
          verificationLayer: 'L1_deterministic',
          anchor: makeLineAnchor(gm.line, gm.excerpt),
          explanation: `正文「${secHeading}」第 ${gm.line} 行报告了毛利率 ${gm.measured.rawValue}%，但同期间上下文及表格中均未披露营业收入、营业成本或毛利绝对值。按诚实边界原则，系统未编造公式，也未完成确定性公式核验，请补充计算依据。`,
          evidenceRefs: [],
          suggestedQueries: [],
          rewriteOptions: buildDeterministicRewrites(gm.excerpt, 'unverified', '补充同期营业收入、营业成本或毛利数值以支持公式核验'),
          createdAt: now,
        });
      }

      // 5d. Prose Net Margin
      if (nm && rev && np && rev.measured.normalizedValue > 0 && rev.measured.unitGroup === np.measured.unitGroup) {
        if (calibersCompatible(rev.caliber, nm.caliber).ok && calibersCompatible(rev.caliber, np.caliber).ok) {
          const expectedNm = round2((np.measured.normalizedValue / rev.measured.normalizedValue) * 100);
          if (Math.abs(expectedNm - nm.measured.rawValue) > 0.5) {
            formulaErrorLines.add(nm.line);
            out.push({
              id: makeFinId(rule.id, doc.path, nm.line, `sec-nm-${expectedNm}-${nm.measured.rawValue}`),
              ruleId: rule.id,
              title: `净利率公式计算不平（${np.measured.rawText} ÷ ${rev.measured.rawText} = ${expectedNm}% ≠ 原文 ${nm.measured.rawValue}%）`,
              marginNote: `📐 净利率公式错误：实算 ${expectedNm}%，原文写 ${nm.measured.rawValue}%`,
              status: 'conflict',
              severity: 'blocker',
              category: 'arithmetic',
              origin: 'deterministic',
              verificationLayer: 'L1_deterministic',
              anchor: makeLineAnchor(nm.line, nm.excerpt),
              explanation: formatNineFieldEvidence({
                filePath: doc.path,
                location: `${nm.locationLabel}（关联 L${rev.line}、L${np.line}）`,
                metrics: `${rev.rawLabel}、${np.rawLabel}、${nm.rawLabel}`,
                rawValues: `营收=${rev.measured.rawText}，净利=${np.measured.rawText}`,
                formula: '净利率 = 净利润 ÷ 营业收入 × 100%',
                computed: `${expectedNm}%`,
                reported: `${nm.measured.rawValue}%`,
                diff: `${round2(nm.measured.rawValue - expectedNm)} 个百分点`,
                assumptions: `期间：${periodDisp}；比率容差 ±0.5 个百分点`,
              }),
              evidenceRefs: [{ label: `净利率复算：${expectedNm}%`, kind: 'inline_citation', target: doc.path, line: nm.line }],
              suggestedQueries: [],
              rewriteOptions: buildDeterministicRewrites(nm.excerpt, 'internal_conflict', `将净利率修正为 ${expectedNm}%`),
              createdAt: now,
            });
          }
        }
      }
    }
  }

  // --- 6. Bullet / Numbered List Explicit Total Check (L01 wages / itemized budgets with unit normalization!) ---
  const listEntries: Array<{ line: number; text: string; measured: MeasuredNumber; isTotal: boolean }> = [];
  const flushListGroup = (group: typeof listEntries) => {
    const totalIdx = group.findIndex((g) => g.isTotal);
    if (totalIdx < 2) return;
    const parts = group.slice(0, totalIdx);
    const totalItem = group[totalIdx];
    const groups = new Set([totalItem.measured.unitGroup, ...parts.map((p) => p.measured.unitGroup)].filter((g) => g !== 'plain'));
    if (groups.size > 1) return;

    const computedNorm = round3(parts.reduce((a, b) => a + b.measured.normalizedValue, 0));
    const tol = computeRoundingTolerance(parts.map((p) => p.measured), totalItem.measured);
    if (Math.abs(computedNorm - totalItem.measured.normalizedValue) > tol) {
      const compDisp = formatInUnit(computedNorm, totalItem.measured);
      const repDisp = formatInUnit(totalItem.measured.normalizedValue, totalItem.measured);
      const diffDisp = formatInUnit(totalItem.measured.normalizedValue - computedNorm, totalItem.measured);
      out.push({
        id: makeFinId(rule.id, doc.path, totalItem.line, `list-sum-${round2(computedNorm)}-${round2(totalItem.measured.normalizedValue)}`),
        ruleId: rule.id,
        title: `列表明细加总不平（上方 ${parts.length} 项之和 ${compDisp} ≠ 合计 ${repDisp}）`,
        marginNote: `📐 列表加总不平：分项相加=${compDisp}，合计写 ${repDisp}`,
        status: 'conflict',
        severity: 'blocker',
        category: 'arithmetic',
        origin: 'deterministic',
        verificationLayer: 'L1_deterministic',
        anchor: makeLineAnchor(totalItem.line, totalItem.text),
        explanation: formatNineFieldEvidence({
          filePath: doc.path,
          location: `列表第 ${totalItem.line} 行`,
          metrics: '列表分项明细与合计行',
          rawValues: parts.map((p) => p.measured.rawText).join(' + '),
          formula: '各分项统一单位后求和 = 合计',
          computed: compDisp,
          reported: repDisp,
          diff: diffDisp,
          assumptions: `统一换算单位：${totalItem.measured.unit || '原值'}；精度容差 ±${formatInUnit(tol, totalItem.measured)}`,
        }),
        evidenceRefs: [{ label: `分项明细求和：${compDisp}（合计行：${repDisp}）`, kind: 'inline_citation', target: doc.path, line: totalItem.line }],
        suggestedQueries: [],
        rewriteOptions: buildDeterministicRewrites(totalItem.text, 'internal_conflict', `核对列表合计金额为 ${compDisp}，或补充差额明细`),
        createdAt: now,
      });
    }
  };

  let curList: typeof listEntries = [];
  for (let i = 0; i < doc.lines.length; i++) {
    const rawLine = doc.lines[i].trim();
    if (!rawLine || rawLine.startsWith('|')) {
      if (curList.length > 0) {
        flushListGroup(curList);
        curList = [];
      }
      continue;
    }
    const isListOrTotalLine =
      /^(?:[-*•·]|\d+[.、)）]|[（(]\d+[)）])/.test(rawLine) ||
      /^(?:\*\*)?(?:合计|总计|共计|小计|汇总|总额|总金额)/.test(rawLine);
    if (!isListOrTotalLine) {
      if (curList.length > 0) {
        flushListGroup(curList);
        curList = [];
      }
      continue;
    }
    const isTotal = /(?:合计|总计|共计|小计|汇总|总额|总金额|total)/i.test(rawLine);
    const amountMatch = rawLine.match(
      /(?:[：:为达约¥￥$]\s*|\s+)([¥￥$]?\d+(?:,\d{3})*(?:\.\d+)?)\s*(亿元|万元|千元|亿美元|万美元|美元|元|万|亿|人|个|项|件|集)(?=$|[\s，。,；;（(])/
    );
    if (!amountMatch) {
      if (curList.length > 0 && !isTotal) {
        flushListGroup(curList);
        curList = [];
      }
      continue;
    }
    const measured = parseMeasuredNumber(`${amountMatch[1]}${amountMatch[2]}`);
    if (!measured) continue;
    curList.push({
      line: i + 1,
      text: rawLine,
      measured,
      isTotal,
    });
    if (isTotal) {
      flushListGroup(curList);
      curList = [];
    }
  }
  if (curList.length > 0) flushListGroup(curList);

  return { annotations: out, formulaErrorLines };
}
