import { buildDeterministicRewrites } from './actions.js';
import { buildTextAnchor, stableHash } from './parser.js';
import type {
  AnnotationItem,
  CrossDocumentComparisonItem,
  ParsedDocument,
  RuleDefinition,
} from './types.js';

/**
 * Extended deterministic forensic checks addressing RWBV-1.1 diagnostic findings:
 * - Horizontal table row sums (P0-6)
 * - Financial profit/subtraction balance equations (F02)
 * - Explicit numerator/denominator ratio & growth-rate recomputation (F04)
 * - Bullet-list & inline explicit addition totals (L01, weekly reports)
 * - Extended intra-document monetary/base/count consistency (L04)
 * - Evidence-list / exhibit numbering & page-range closure (L03)
 * - Generic cross-document table divergence, named metric conflict, & completion tension (M01-M04)
 */

function makeForensicId(ruleId: string, filePath: string, line: number, tag: string): string {
  return `ann_${stableHash(`${ruleId}:${filePath}:${line}:${tag.slice(0, 48)}`)}`;
}

function parseNum(raw: string): number | null {
  const cleaned = raw
    .replace(/[,，￥$¥\s]/g, '')
    .replace(/(?:万元|亿元|万|亿|元|美元|人民币|人|次|个|项|件|集|页|%|％)$/, '');
  if (!/^-?\d+(?:\.\d+)?$/.test(cleaned)) return null;
  const v = Number(cleaned);
  return Number.isFinite(v) ? v : null;
}

function normalizeCurrencyToYuan(rawNum: number, unit: string): { value: number; unitGroup: string } {
  const u = unit.trim();
  if (u === '亿元' || u === '亿') return { value: rawNum * 100_000_000, unitGroup: 'currency' };
  if (u === '万元' || u === '万') return { value: rawNum * 10_000, unitGroup: 'currency' };
  if (u === '元' || u === '人民币') return { value: rawNum, unitGroup: 'currency' };
  if (u === '美元') return { value: rawNum, unitGroup: 'usd' };
  return { value: rawNum, unitGroup: u || 'plain' };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Extended single-document arithmetic checks:
 * 1) Horizontal table row sums (last column = 合计/总计/Total)
 * 2) Columnar & row-oriented financial subtraction equations (营收 - 成本 = 毛利 / 利润)
 * 3) Explicit numerator/denominator ratio & growth-rate formula checks (毛利率 = 毛利/营收)
 * 4) Bullet-list & inline explicit addition totals (e.g. monthly wages or regional breakdowns)
 */
export function runExtendedArithmeticChecks(
  doc: ParsedDocument,
  rule: RuleDefinition,
  now: string
): AnnotationItem[] {
  const out: AnnotationItem[] = [];
  if (doc.kind === 'image' || doc.kind === 'json') return out;

  const conflictSeverity = rule.defaultSeverity === 'blocker' ? 'blocker' : 'high';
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
  const tables: Array<typeof doc.tableRows> = [];
  let curTable: typeof doc.tableRows = [];
  for (const row of doc.tableRows) {
    if (curTable.length > 0 && row.line - curTable[curTable.length - 1].line > 3) {
      tables.push(curTable);
      curTable = [];
    }
    curTable.push(row);
  }
  if (curTable.length > 0) tables.push(curTable);

  for (const rows of tables) {
    if (rows.length === 0) continue;
    const headers = rows[0].headers ?? [];

    // 1. Horizontal Row Sum Check (when last column is a Total/合计 column)
    const lastCol = headers.length - 1;
    if (
      lastCol >= 3 &&
      /^(?:(?:合计|总计|小计|汇总|全年合计|年度合计|总和)(?:$|[\s（(：:])|(?:total|sum)\b)/i.test(
        (headers[lastCol] ?? '').trim()
      )
    ) {
      for (const row of rows) {
        if (row.cells.length <= lastCol) continue;
        const stated = parseNum(row.cells[lastCol] ?? '');
        if (stated === null) continue;
        const parts: number[] = [];
        let validRow = true;
        for (let c = 1; c < lastCol; c++) {
          const h = headers[c] ?? '';
          if (/(%|率|占比|同比|环比|均|ratio|rate|avg)/i.test(h) || /%/.test(row.cells[c] ?? '')) {
            validRow = false;
            break;
          }
          const n = parseNum(row.cells[c] ?? '');
          if (n === null) {
            validRow = false;
            break;
          }
          parts.push(n);
        }
        if (!validRow || parts.length < 2) continue;
        const computed = Math.round(parts.reduce((a, b) => a + b, 0) * 1000) / 1000;
        const tol = Math.max(0.05, Math.abs(stated) * 0.005);
        if (Math.abs(computed - stated) > tol) {
          const rowName = row.cells[0] || `第 ${row.line} 行`;
          out.push({
            id: makeForensicId(rule.id, doc.path, row.line, `hsum-${computed}-${stated}`),
            ruleId: rule.id,
            title: `表格横向行加总不平（「${rowName}」：分项合计 ${computed} ≠ ${headers[lastCol]} ${stated}）`,
            marginNote: `📐 行加总不平：「${rowName}」相加=${computed}，表内写 ${stated}`,
            status: 'conflict',
            severity: 'blocker',
            category: 'arithmetic',
            origin: 'deterministic',
            verificationLayer: 'L1_deterministic',
            anchor: makeLineAnchor(row.line, row.cells.join(' | ')),
            explanation: `对表格「${rowName}」执行横向加总核验：各分列之和（${parts.join(' + ')}）= ${computed}，但「${headers[lastCol]}」列写为 ${stated}（差额 ${round2(stated - computed)}）。`,
            evidenceRefs: [
              {
                label: `横向分项明细：${parts.join(' + ')} = ${computed}`,
                kind: 'inline_citation',
                target: doc.path,
                line: row.line,
              },
            ],
            suggestedQueries: [],
            rewriteOptions: buildDeterministicRewrites(
              doc.lines[row.line - 1] ?? row.cells.join(' | '),
              'internal_conflict',
              `将「${rowName}」横向合计核对为 ${computed}，或说明差额口径`
            ),
            createdAt: now,
          });
        }
      }
    }

    // 2A. Columnar Profit & Margin Formula Check (营收 - 成本 = 毛利/利润; 毛利率 = 毛利/营收)
    const revCol = headers.findIndex((h) => /(?:营业收入|总收入|营收|销售收入|revenue|sales)/i.test(h) && !/(率|%)/.test(h));
    const costCol = headers.findIndex((h) => /(?:营业成本|总成本|成本|总费用|支出|cost|expense)/i.test(h) && !/(率|%)/.test(h));
    const profitCol = headers.findIndex(
      (h) => /(?:毛利|营业利润|净利润|利润|净利|profit|net income)/i.test(h) && !/(率|%)/.test(h)
    );
    const marginRateCol = headers.findIndex((h) => /(?:毛利率|净利率|利润率|profit margin|gross margin)/i.test(h));

    if (revCol >= 0 && costCol >= 0 && profitCol >= 0) {
      // Only enforce direct rev - cost = profit when there isn't an extra unmodeled expense column between cost and net profit
      const hasOtherExpenseCol =
        /净利/.test(headers[profitCol] ?? '') &&
        headers.some((h, idx) => idx !== costCol && /(?:费用|税费|折旧|研发|管理费用|销售费用|tax)/i.test(h));

      if (!hasOtherExpenseCol) {
        for (const row of rows) {
          const rev = parseNum(row.cells[revCol] ?? '');
          const cost = parseNum(row.cells[costCol] ?? '');
          const profit = parseNum(row.cells[profitCol] ?? '');
          if (rev === null || cost === null || profit === null) continue;
          const expected = Math.round((rev - cost) * 1000) / 1000;
          const tol = Math.max(0.05, Math.abs(rev) * 0.005);
          if (Math.abs(expected - profit) > tol) {
            const label = row.cells[0] || `第 ${row.line} 行`;
            out.push({
              id: makeForensicId(rule.id, doc.path, row.line, `col-profit-${rev}-${cost}-${profit}`),
              ruleId: rule.id,
              title: `财务利润公式不平（「${label}」：${headers[revCol]} ${rev} - ${headers[costCol]} ${cost} = ${expected} ≠ ${headers[profitCol]} ${profit}）`,
              marginNote: `📐 利润不平：${rev} - ${cost} = ${expected}，表内写 ${profit}`,
              status: 'conflict',
              severity: 'blocker',
              category: 'arithmetic',
              origin: 'deterministic',
              verificationLayer: 'L1_deterministic',
              anchor: makeLineAnchor(row.line, row.cells.join(' | ')),
              explanation: `确定性财务公式核验：${headers[revCol]}（${rev}）减去 ${headers[costCol]}（${cost}）应为 ${expected}，而表格中「${headers[profitCol]}」记录为 ${profit}（偏差 ${round2(profit - expected)}）。请检查是否遗漏扣项或计算错误。`,
              evidenceRefs: [
                {
                  label: `复算公式：${rev} - ${cost} = ${expected}（表内为 ${profit}）`,
                  kind: 'inline_citation',
                  target: doc.path,
                  line: row.line,
                },
              ],
              suggestedQueries: [],
              rewriteOptions: buildDeterministicRewrites(
                doc.lines[row.line - 1] ?? row.cells.join(' | '),
                'internal_conflict',
                `核对「${headers[profitCol]}」为 ${expected}，或补充说明未列示的调节项`
              ),
              createdAt: now,
            });
          }
        }
      }
    }

    if (revCol >= 0 && profitCol >= 0 && marginRateCol >= 0) {
      for (const row of rows) {
        const rev = parseNum(row.cells[revCol] ?? '');
        const profit = parseNum(row.cells[profitCol] ?? '');
        const rawRate = row.cells[marginRateCol] ?? '';
        if (!/%|％/.test(rawRate) && !/率/.test(headers[marginRateCol] ?? '')) continue;
        const statedRate = parseNum(rawRate);
        if (rev === null || rev === 0 || profit === null || statedRate === null) continue;
        const computedRate = round2((profit / rev) * 100);
        if (Math.abs(computedRate - statedRate) > 1.0) {
          const label = row.cells[0] || `第 ${row.line} 行`;
          out.push({
            id: makeForensicId(rule.id, doc.path, row.line, `col-margin-${computedRate}-${statedRate}`),
            ruleId: rule.id,
            title: `比率公式计算不平（「${label}」：${headers[profitCol]}/${headers[revCol]} = ${computedRate}% ≠ 表内 ${statedRate}%）`,
            marginNote: `📐 公式不平：${profit}/${rev} = ${computedRate}%，表内却写 ${statedRate}%`,
            status: 'conflict',
            severity: 'blocker',
            category: 'arithmetic',
            origin: 'deterministic',
            verificationLayer: 'L1_deterministic',
            anchor: makeLineAnchor(row.line, row.cells.join(' | ')),
            explanation: `确定性比率复算：${headers[profitCol]}（${profit}）÷ ${headers[revCol]}（${rev}）= ${computedRate}%，但表格「${headers[marginRateCol]}」写为 ${statedRate}%（偏差 ${round2(statedRate - computedRate)} 个百分点）。`,
            evidenceRefs: [
              {
                label: `复算比率：${profit} / ${rev} × 100% = ${computedRate}%`,
                kind: 'inline_citation',
                target: doc.path,
                line: row.line,
              },
            ],
            suggestedQueries: [],
            rewriteOptions: buildDeterministicRewrites(
              doc.lines[row.line - 1] ?? row.cells.join(' | '),
              'internal_conflict',
              `核对「${headers[marginRateCol]}」为 ${computedRate}%`
            ),
            createdAt: now,
          });
        }
      }
    }

    // 2B. Row-oriented Financial Statement Check (Metric name in col 0, numeric values in col 1..N)
    if (rows.length >= 3 && headers.length >= 2) {
      const findRow = (re: RegExp, excludeRe?: RegExp) =>
        rows.find((r) => {
          const k = (r.cells[0] ?? '').trim();
          return re.test(k) && (!excludeRe || !excludeRe.test(k));
        });

      const revRow = findRow(/^(?:营业收入|营业总收入|总收入|销售收入|营收|收入|revenue|total revenue)$/i, /率|%/);
      const costRow = findRow(/^(?:营业成本|总成本|销售成本|直接成本|成本|cost|cost of revenue)$/i, /率|%/);
      const expenseRow = findRow(/^(?:期间费用|营业费用|运营费用|总费用|费用合计|费用|支出|operating expenses?)$/i, /率|%/);
      const grossProfitRow = findRow(/^(?:毛利|毛利润|gross profit)$/i, /率|%/);
      const netProfitRow = findRow(/^(?:净利润|营业利润|利润总额|利润|净利|结余|net profit|net income|operating profit)$/i, /率|%/);
      const grossMarginRow = findRow(/^(?:毛利率|gross margin)$/i);
      const netMarginRow = findRow(/^(?:净利率|净利润率|利润率|net margin|profit margin)$/i);

      const numCols = Math.min(4, headers.length);
      for (let col = 1; col < numCols; col++) {
        if (/(%|率|同比|环比|增速|备注|说明|note)/i.test(headers[col] ?? '')) continue;
        const rev = revRow ? parseNum(revRow.cells[col] ?? '') : null;
        const cost = costRow ? parseNum(costRow.cells[col] ?? '') : null;
        const exp = expenseRow ? parseNum(expenseRow.cells[col] ?? '') : null;
        const gp = grossProfitRow ? parseNum(grossProfitRow.cells[col] ?? '') : null;
        const np = netProfitRow ? parseNum(netProfitRow.cells[col] ?? '') : null;

        // Gross profit = Revenue - Cost
        if (rev !== null && cost !== null && gp !== null && grossProfitRow) {
          const expectedGp = Math.round((rev - cost) * 1000) / 1000;
          const tol = Math.max(0.05, Math.abs(rev) * 0.005);
          if (Math.abs(expectedGp - gp) > tol) {
            out.push({
              id: makeForensicId(rule.id, doc.path, grossProfitRow.line, `row-gp-${col}-${expectedGp}-${gp}`),
              ruleId: rule.id,
              title: `财务毛利计算不平（${revRow!.cells[0]} ${rev} - ${costRow!.cells[0]} ${cost} = ${expectedGp} ≠ ${grossProfitRow.cells[0]} ${gp}）`,
              marginNote: `📐 毛利不平：${rev} - ${cost} = ${expectedGp}，表内写 ${gp}`,
              status: 'conflict',
              severity: 'blocker',
              category: 'arithmetic',
              origin: 'deterministic',
              verificationLayer: 'L1_deterministic',
              anchor: makeLineAnchor(grossProfitRow.line, grossProfitRow.cells.join(' | ')),
              explanation: `确定性利润表复算：${revRow!.cells[0]}（${rev}）减去 ${costRow!.cells[0]}（${cost}）应得毛利 ${expectedGp}，但表格写为 ${gp}（偏差 ${round2(gp - expectedGp)}）。`,
              evidenceRefs: [
                {
                  label: `复算明细：${rev} - ${cost} = ${expectedGp} ≠ ${gp}`,
                  kind: 'inline_citation',
                  target: doc.path,
                  line: grossProfitRow.line,
                },
              ],
              suggestedQueries: [],
              rewriteOptions: buildDeterministicRewrites(
                doc.lines[grossProfitRow.line - 1] ?? grossProfitRow.cells.join(' | '),
                'internal_conflict',
                `将毛利核对为 ${expectedGp}，或补注未列示的成本调节项`
              ),
              createdAt: now,
            });
          }
        }

        // Net profit = Revenue - Cost (- Expense) when no tax/other rows exist
        const hasTaxOrOther = rows.some((r) => /(?:税|所得税|其他收益|投资收益|减值|非经常|tax|other income)/i.test(r.cells[0] ?? ''));
        if (!hasTaxOrOther && rev !== null && np !== null && netProfitRow) {
          let expectedNp: number | null = null;
          let formulaText = '';
          if (cost !== null && exp !== null) {
            expectedNp = Math.round((rev - cost - exp) * 1000) / 1000;
            formulaText = `${rev} - ${cost} - ${exp} = ${expectedNp}`;
          } else if (cost !== null && !expenseRow) {
            expectedNp = Math.round((rev - cost) * 1000) / 1000;
            formulaText = `${rev} - ${cost} = ${expectedNp}`;
          } else if (exp !== null && !costRow) {
            expectedNp = Math.round((rev - exp) * 1000) / 1000;
            formulaText = `${rev} - ${exp} = ${expectedNp}`;
          }
          if (expectedNp !== null) {
            const tol = Math.max(0.05, Math.abs(rev) * 0.005);
            if (Math.abs(expectedNp - np) > tol) {
              out.push({
                id: makeForensicId(rule.id, doc.path, netProfitRow.line, `row-np-${col}-${expectedNp}-${np}`),
                ruleId: rule.id,
                title: `财务利润计算不平（复算 ${formulaText} ≠ 表内 ${netProfitRow.cells[0]} ${np}）`,
                marginNote: `📐 利润不平：复算 ${expectedNp}，表内写 ${np}`,
                status: 'conflict',
                severity: 'blocker',
                category: 'arithmetic',
                origin: 'deterministic',
                verificationLayer: 'L1_deterministic',
                anchor: makeLineAnchor(netProfitRow.line, netProfitRow.cells.join(' | ')),
                explanation: `确定性利润表复算：按表内列示的收入与成本/费用计算（${formulaText}），但「${netProfitRow.cells[0]}」行写为 ${np}（偏差 ${round2(np - expectedNp)}）。`,
                evidenceRefs: [
                  {
                    label: `利润复算：${formulaText}（表内 ${np}）`,
                    kind: 'inline_citation',
                    target: doc.path,
                    line: netProfitRow.line,
                  },
                ],
                suggestedQueries: [],
                rewriteOptions: buildDeterministicRewrites(
                  doc.lines[netProfitRow.line - 1] ?? netProfitRow.cells.join(' | '),
                  'internal_conflict',
                  `将「${netProfitRow.cells[0]}」核对为 ${expectedNp}，或补充税费/其他损益明细`
                ),
                createdAt: now,
              });
            }
          }
        }

        // Margin percentage rows
        if (rev !== null && rev !== 0 && gp !== null && grossMarginRow) {
          const statedGm = parseNum(grossMarginRow.cells[col] ?? '');
          if (statedGm !== null && /%|％/.test(grossMarginRow.cells[col] ?? '')) {
            const expectedGm = round2((gp / rev) * 100);
            if (Math.abs(expectedGm - statedGm) > 1.0) {
              out.push({
                id: makeForensicId(rule.id, doc.path, grossMarginRow.line, `row-gm-${col}-${expectedGm}-${statedGm}`),
                ruleId: rule.id,
                title: `毛利率公式计算不平（${gp} / ${rev} = ${expectedGm}% ≠ 表内 ${statedGm}%）`,
                marginNote: `📐 毛利率公式不平：实算 ${expectedGm}%，表内写 ${statedGm}%`,
                status: 'conflict',
                severity: 'blocker',
                category: 'arithmetic',
                origin: 'deterministic',
                verificationLayer: 'L1_deterministic',
                anchor: makeLineAnchor(grossMarginRow.line, grossMarginRow.cells.join(' | ')),
                explanation: `毛利率复算：毛利（${gp}）÷ 营业收入（${rev}）= ${expectedGm}%，但表中写为 ${statedGm}%（偏差 ${round2(statedGm - expectedGm)} 个百分点）。`,
                evidenceRefs: [
                  {
                    label: `毛利率公式：${gp} / ${rev} × 100% = ${expectedGm}%`,
                    kind: 'inline_citation',
                    target: doc.path,
                    line: grossMarginRow.line,
                  },
                ],
                suggestedQueries: [],
                rewriteOptions: buildDeterministicRewrites(
                  doc.lines[grossMarginRow.line - 1] ?? grossMarginRow.cells.join(' | '),
                  'internal_conflict',
                  `将毛利率核对为 ${expectedGm}%`
                ),
                createdAt: now,
              });
            }
          }
        }

        if (rev !== null && rev !== 0 && np !== null && netMarginRow) {
          const statedNm = parseNum(netMarginRow.cells[col] ?? '');
          if (statedNm !== null && /%|％/.test(netMarginRow.cells[col] ?? '')) {
            const expectedNm = round2((np / rev) * 100);
            if (Math.abs(expectedNm - statedNm) > 1.0) {
              out.push({
                id: makeForensicId(rule.id, doc.path, netMarginRow.line, `row-nm-${col}-${expectedNm}-${statedNm}`),
                ruleId: rule.id,
                title: `净利率公式计算不平（${np} / ${rev} = ${expectedNm}% ≠ 表内 ${statedNm}%）`,
                marginNote: `📐 净利率公式不平：实算 ${expectedNm}%，表内写 ${statedNm}%`,
                status: 'conflict',
                severity: 'blocker',
                category: 'arithmetic',
                origin: 'deterministic',
                verificationLayer: 'L1_deterministic',
                anchor: makeLineAnchor(netMarginRow.line, netMarginRow.cells.join(' | ')),
                explanation: `净利率复算：净利润（${np}）÷ 营业收入（${rev}）= ${expectedNm}%，但表中写为 ${statedNm}%（偏差 ${round2(statedNm - expectedNm)} 个百分点）。`,
                evidenceRefs: [
                  {
                    label: `净利率公式：${np} / ${rev} × 100% = ${expectedNm}%`,
                    kind: 'inline_citation',
                    target: doc.path,
                    line: netMarginRow.line,
                  },
                ],
                suggestedQueries: [],
                rewriteOptions: buildDeterministicRewrites(
                  doc.lines[netMarginRow.line - 1] ?? netMarginRow.cells.join(' | '),
                  'internal_conflict',
                  `将净利率核对为 ${expectedNm}%`
                ),
                createdAt: now,
              });
            }
          }
        }
      }
    }
  }

  // 3. Prose explicit financial equations & growth-rate recomputation (F02 / F04 in narrative text)
  for (const s of doc.sentences) {
    // 3a. Prose revenue - cost = profit
    const proseRev = s.text.match(/(?:营业收入|总收入|营收|销售收入)[：:为达约\s]*(\d+(?:,\d{3})*(?:\.\d+)?)\s*(万元|亿元|万|亿|元)/);
    const proseCost = s.text.match(/(?:营业成本|总成本|成本|总费用|总支出)[：:为达约\s]*(\d+(?:,\d{3})*(?:\.\d+)?)\s*(万元|亿元|万|亿|元)/);
    const proseProfit = s.text.match(/(?:实现|录得|达到)?(毛利|净利润|营业利润|利润)[：:为达约\s]*(\d+(?:,\d{3})*(?:\.\d+)?)\s*(万元|亿元|万|亿|元)/);

    if (proseRev && proseCost && proseProfit && !/(?:税费|所得税|研发费用|管理费用|销售费用|折旧|其他收益)/.test(s.text)) {
      const rVal = normalizeCurrencyToYuan(Number(proseRev[1].replace(/,/g, '')), proseRev[2]);
      const cVal = normalizeCurrencyToYuan(Number(proseCost[1].replace(/,/g, '')), proseCost[2]);
      const pVal = normalizeCurrencyToYuan(Number(proseProfit[2].replace(/,/g, '')), proseProfit[3]);
      if (rVal.unitGroup === cVal.unitGroup && rVal.unitGroup === pVal.unitGroup) {
        const expected = rVal.value - cVal.value;
        const tol = Math.max(1, Math.abs(rVal.value) * 0.005);
        if (Math.abs(expected - pVal.value) > tol) {
          const scale = proseProfit[3] === '万元' || proseProfit[3] === '万' ? 10_000 : proseProfit[3] === '亿元' || proseProfit[3] === '亿' ? 100_000_000 : 1;
          const expDisp = `${round2(expected / scale)}${proseProfit[3]}`;
          out.push({
            id: makeForensicId(rule.id, doc.path, s.lineStart, `prose-profit-${expDisp}-${proseProfit[2]}`),
            ruleId: rule.id,
            title: `正文利润公式不平（营收减去成本应为 ${expDisp}，原文写 ${proseProfit[2]}${proseProfit[3]}）`,
            marginNote: `📐 利润不平：实算 ${expDisp}，原文写 ${proseProfit[2]}${proseProfit[3]}`,
            status: 'conflict',
            severity: 'blocker',
            category: 'arithmetic',
            origin: 'deterministic',
            verificationLayer: 'L1_deterministic',
            anchor: buildTextAnchor(doc.path, doc.normalizedText, doc.lines, s.blockIndex, s.charStart, s.charEnd, s.text),
            explanation: `确定性利润复算：原文列明收入 ${proseRev[1]}${proseRev[2]}、成本 ${proseCost[1]}${proseCost[2]}，差额应为 ${expDisp}，但原文写「${proseProfit[1]} ${proseProfit[2]}${proseProfit[3]}」。`,
            evidenceRefs: [
              {
                label: `正文利润公式复算：应为 ${expDisp}`,
                kind: 'inline_citation',
                target: doc.path,
                line: s.lineStart,
              },
            ],
            suggestedQueries: [],
            rewriteOptions: buildDeterministicRewrites(s.text, 'internal_conflict', `核对${proseProfit[1]}为 ${expDisp}，或补充说明差额构成项`),
            createdAt: now,
          });
        }
      }
    }

    // 3b. Prose margin rate recomputation (营收 + 毛利/利润 + 毛利率/利润率)
    const proseMargin = s.text.match(/(毛利率|净利率|利润率)[：:为达约\s]*(\d+(?:\.\d+)?)\s*[%％]/);
    if (proseRev && proseProfit && proseMargin) {
      const rVal = normalizeCurrencyToYuan(Number(proseRev[1].replace(/,/g, '')), proseRev[2]);
      const pVal = normalizeCurrencyToYuan(Number(proseProfit[2].replace(/,/g, '')), proseProfit[3]);
      const statedRate = Number(proseMargin[2]);
      if (rVal.value > 0 && rVal.unitGroup === pVal.unitGroup) {
        const expectedRate = round2((pVal.value / rVal.value) * 100);
        if (Math.abs(expectedRate - statedRate) > 1.0) {
          out.push({
            id: makeForensicId(rule.id, doc.path, s.lineStart, `prose-margin-${expectedRate}-${statedRate}`),
            ruleId: rule.id,
            title: `${proseMargin[1]}公式计算不平（${proseProfit[2]}${proseProfit[3]} / ${proseRev[1]}${proseRev[2]} = ${expectedRate}% ≠ 原文 ${statedRate}%）`,
            marginNote: `📐 公式不平：${proseMargin[1]}实算 ${expectedRate}%，原文写 ${statedRate}%`,
            status: 'conflict',
            severity: 'blocker',
            category: 'arithmetic',
            origin: 'deterministic',
            verificationLayer: 'L1_deterministic',
            anchor: buildTextAnchor(doc.path, doc.normalizedText, doc.lines, s.blockIndex, s.charStart, s.charEnd, s.text),
            explanation: `比率公式复算：按句中给出的${proseProfit[1]}（${proseProfit[2]}${proseProfit[3]}）除以收入（${proseRev[1]}${proseRev[2]}），${proseMargin[1]}应为 ${expectedRate}%，而非原文所写的 ${statedRate}%。`,
            evidenceRefs: [
              {
                label: `比率复算：${expectedRate}%（原文 ${statedRate}%）`,
                kind: 'inline_citation',
                target: doc.path,
                line: s.lineStart,
              },
            ],
            suggestedQueries: [],
            rewriteOptions: buildDeterministicRewrites(s.text, 'internal_conflict', `将${proseMargin[1]}修正为 ${expectedRate}%`),
            createdAt: now,
          });
        }
      }
    }

    // 3c. Prose explicit growth-rate formula check ("从 A 增至 B，增长 C%")
    const growthFromTo = s.text.match(
      /(?:从|由)\s*(\d+(?:,\d{3})*(?:\.\d+)?)\s*(万元|亿元|万|亿|元|人|家|台)?\s*(?:增长到|增至|提升至|上升至|降至|减少到)\s*(\d+(?:,\d{3})*(?:\.\d+)?)\s*(万元|亿元|万|亿|元|人|家|台)?[^。；\n]{0,18}?(?:同比|环比)?(?:增长|提升|上涨|扩大|下降|减少)\s*(?:了|达|约)?\s*(\d+(?:\.\d+)?)\s*[%％]/
    );
    if (growthFromTo) {
      const a = Number(growthFromTo[1].replace(/,/g, ''));
      const u1 = growthFromTo[2] ?? growthFromTo[4] ?? '';
      const b = Number(growthFromTo[3].replace(/,/g, ''));
      const u2 = growthFromTo[4] ?? growthFromTo[2] ?? '';
      const statedPct = Number(growthFromTo[5]);
      if (a > 0 && u1 === u2) {
        const expectedPct = round2((Math.abs(b - a) / a) * 100);
        if (Math.abs(expectedPct - statedPct) > 1.5) {
          out.push({
            id: makeForensicId(rule.id, doc.path, s.lineStart, `prose-growth-${expectedPct}-${statedPct}`),
            ruleId: rule.id,
            title: `增长率公式计算不平（由 ${a} 变至 ${b} 实算 ${expectedPct}% ≠ 原文 ${statedPct}%）`,
            marginNote: `📐 增长率不平：(${b}-${a})/${a} = ${expectedPct}%，原文写 ${statedPct}%`,
            status: 'conflict',
            severity: 'blocker',
            category: 'arithmetic',
            origin: 'deterministic',
            verificationLayer: 'L1_deterministic',
            anchor: buildTextAnchor(doc.path, doc.normalizedText, doc.lines, s.blockIndex, s.charStart, s.charEnd, s.text),
            explanation: `确定性增长率复算：基数由 ${a}${u1} 变动至 ${b}${u2}，变动幅度为 |${b} - ${a}| / ${a} = ${expectedPct}%，但原文写为 ${statedPct}%（偏差 ${round2(statedPct - expectedPct)} 个百分点）。`,
            evidenceRefs: [
              {
                label: `增长率公式：|${b} - ${a}| / ${a} × 100% = ${expectedPct}%`,
                kind: 'inline_citation',
                target: doc.path,
                line: s.lineStart,
              },
            ],
            suggestedQueries: [],
            rewriteOptions: buildDeterministicRewrites(s.text, 'internal_conflict', `核对变动幅度为 ${expectedPct}%`),
            createdAt: now,
          });
        }
      }
    }

    // 3d. Explicit inline addition equation ("a + b + c = d")
    const eqMatch = s.text.match(/(\d+(?:,\d{3})*(?:\.\d+)?(?:\s*[+＋]\s*\d+(?:,\d{3})*(?:\.\d+)?){1,12})\s*[=＝]\s*(\d+(?:,\d{3})*(?:\.\d+)?)/);
    if (eqMatch) {
      const terms = eqMatch[1]
        .split(/[+＋]/)
        .map((t) => Number(t.replace(/[,，\s]/g, '')))
        .filter((n) => Number.isFinite(n));
      const stated = Number(eqMatch[2].replace(/[,，\s]/g, ''));
      if (terms.length >= 2 && Number.isFinite(stated)) {
        const computed = Math.round(terms.reduce((acc, v) => acc + v, 0) * 1000) / 1000;
        const tol = Math.max(0.02, Math.abs(stated) * 0.001);
        if (Math.abs(computed - stated) > tol) {
          out.push({
            id: makeForensicId(rule.id, doc.path, s.lineStart, `inline-eq-${computed}-${stated}`),
            ruleId: rule.id,
            title: `行内算式加总错误（${terms.join(' + ')} = ${computed} ≠ ${stated}）`,
            marginNote: `📐 算式错误：相加=${computed}，原文写=${stated}`,
            status: 'conflict',
            severity: 'blocker',
            category: 'arithmetic',
            origin: 'deterministic',
            verificationLayer: 'L1_deterministic',
            anchor: buildTextAnchor(doc.path, doc.normalizedText, doc.lines, s.blockIndex, s.charStart, s.charEnd, s.text),
            explanation: `行内显式加法算式复算失败：${terms.join(' + ')} 实际等于 ${computed}，而非原文所写的 ${stated}（差额 ${round2(stated - computed)}）。`,
            evidenceRefs: [
              {
                label: `复算：${terms.join(' + ')} = ${computed}`,
                kind: 'inline_citation',
                target: doc.path,
                line: s.lineStart,
              },
            ],
            suggestedQueries: [],
            rewriteOptions: buildDeterministicRewrites(s.text, 'internal_conflict', `将算式结果修正为 ${computed}`),
            createdAt: now,
          });
        }
      }
    }
  }

  // 4. Bullet / Numbered List Explicit Total Check (L01 wages / weekly reports without Markdown tables)
  const listEntries: Array<{ line: number; text: string; value: number; unit: string; isTotal: boolean }> = [];
  const flushListGroup = (group: typeof listEntries) => {
    const totalIdx = group.findIndex((g) => g.isTotal);
    if (totalIdx < 2) return;
    const parts = group.slice(0, totalIdx);
    const totalItem = group[totalIdx];
    const normTotal = normalizeCurrencyToYuan(totalItem.value, totalItem.unit);
    const normParts = parts.map((p) => normalizeCurrencyToYuan(p.value, p.unit));
    if (!normParts.every((p) => p.unitGroup === normTotal.unitGroup)) return;

    const computedRaw = normParts.reduce((a, b) => a + b.value, 0);
    const tol = Math.max(0.05, Math.abs(normTotal.value) * 0.005);
    if (Math.abs(computedRaw - normTotal.value) > tol) {
      const scale = totalItem.unit === '万元' || totalItem.unit === '万' ? 10_000 : totalItem.unit === '亿元' || totalItem.unit === '亿' ? 100_000_000 : 1;
      const computedDisp = round2(computedRaw / scale);
      out.push({
        id: makeForensicId(rule.id, doc.path, totalItem.line, `list-sum-${computedDisp}-${totalItem.value}`),
        ruleId: rule.id,
        title: `列表明细加总不平（上方 ${parts.length} 项之和 ${computedDisp}${totalItem.unit} ≠ 合计 ${totalItem.value}${totalItem.unit}）`,
        marginNote: `📐 列表加总不平：分项相加=${computedDisp}${totalItem.unit}，合计写 ${totalItem.value}${totalItem.unit}`,
        status: 'conflict',
        severity: 'blocker',
        category: 'arithmetic',
        origin: 'deterministic',
        verificationLayer: 'L1_deterministic',
        anchor: makeLineAnchor(totalItem.line, totalItem.text),
        explanation: `对列表分项执行确定性加总核验：上方 ${parts.length} 项明细（${parts.map((p) => `${p.value}${p.unit}`).join(' + ')}）实际之和为 ${computedDisp}${totalItem.unit}，与合计行所写的 ${totalItem.value}${totalItem.unit} 存在差额 ${round2(totalItem.value - computedDisp)}${totalItem.unit}。`,
        evidenceRefs: [
          {
            label: `分项明细求和：${computedDisp}${totalItem.unit}（合计行：${totalItem.value}${totalItem.unit}）`,
            kind: 'inline_citation',
            target: doc.path,
            line: totalItem.line,
          },
        ],
        suggestedQueries: [],
        rewriteOptions: buildDeterministicRewrites(
          totalItem.text,
          'internal_conflict',
          `核对列表合计金额为 ${computedDisp}${totalItem.unit}，或补充差额明细`
        ),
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
    // Extract the primary currency/quantity value (prefer explicit money/quantity unit at end of clause)
    const amountMatch = rawLine.match(
      /(?:[：:为达约¥￥$]\s*|\s+)(\d+(?:,\d{3})*(?:\.\d+)?)\s*(万元|亿元|万|亿|元|美元|人|个|项|件|集)(?=$|[\s，。,；;（(])/
    );
    if (!amountMatch) {
      if (curList.length > 0 && !isTotal) {
        flushListGroup(curList);
        curList = [];
      }
      continue;
    }
    const val = Number(amountMatch[1].replace(/,/g, ''));
    if (!Number.isFinite(val)) continue;
    curList.push({
      line: i + 1,
      text: rawLine,
      value: val,
      unit: amountMatch[2],
      isTotal,
    });
    if (isTotal) {
      flushListGroup(curList);
      curList = [];
    }
  }
  if (curList.length > 0) flushListGroup(curList);

  void conflictSeverity;
  return out;
}

/**
 * Extended intra-document consistency for named financial/legal/project metrics (L04):
 * catches conflicting values stated for the same named base/wage/budget/episode count within one document.
 */
export function runInternalMetricConsistencyChecks(
  doc: ParsedDocument,
  rule: RuleDefinition,
  now: string
): AnnotationItem[] {
  const out: AnnotationItem[] = [];
  if (doc.kind === 'image' || doc.kind === 'json' || doc.kind === 'csv') return out;

  const patterns: Array<{ keyName: string; re: RegExp; unitFallback: string }> = [
    {
      keyName: '月工资/薪酬基数',
      re: /(?:月工资(?:标准)?|月薪(?:标准)?|工资基数|补偿基数|经济补偿(?:金)?计算基数|月均工资)[：:为按标准约\s]*(\d+(?:,\d{3})*(?:\.\d+)?)\s*(元|万元)/g,
      unitFallback: '元',
    },
    {
      keyName: '项目总集数',
      re: /(?:全剧共|总计|全宇宙共|本季共|共计)[：:\s]*(\d{1,4})\s*集/g,
      unitFallback: '集',
    },
    {
      keyName: '项目总预算',
      re: /(?:总预算|项目预算|总投资|合同总额)[：:为达约\s]*(\d+(?:,\d{3})*(?:\.\d+)?)\s*(万元|亿元|元)/g,
      unitFallback: '万元',
    },
  ];

  for (const pat of patterns) {
    const hits: Array<{
      normVal: number;
      display: string;
      line: number;
      text: string;
      blockIndex: number;
      charStart: number;
      charEnd: number;
    }> = [];

    for (const s of doc.sentences) {
      // Skip sentences explicitly describing an adjustment/comparison/prohibition
      if (/(?:调整为|变更为|上调至|下调至|由.*增至|原为.*现为|并非|不是|严禁|禁止|vs)/i.test(s.text)) continue;
      pat.re.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = pat.re.exec(s.text)) !== null) {
        const raw = Number(m[1].replace(/,/g, ''));
        if (!Number.isFinite(raw)) continue;
        const unit = m[2] ?? pat.unitFallback;
        const norm = normalizeCurrencyToYuan(raw, unit).value;
        hits.push({
          normVal: norm,
          display: `${m[1]}${unit}`,
          line: s.lineStart,
          text: s.text,
          blockIndex: s.blockIndex,
          charStart: s.charStart,
          charEnd: s.charEnd,
        });
      }
    }

    if (hits.length >= 2) {
      const first = hits[0];
      const conflict = hits.find((h) => Math.abs(h.normVal - first.normVal) > Math.max(0.01, first.normVal * 0.001));
      if (conflict) {
        out.push({
          id: makeForensicId(rule.id, doc.path, conflict.line, `metric-${pat.keyName}-${first.display}-${conflict.display}`),
          ruleId: rule.id,
          title: `文内同一口径数值矛盾：「${pat.keyName}」（${first.display} vs ${conflict.display}）`,
          marginNote: `⚡ 口径打架：「${pat.keyName}」第 ${first.line} 行写 ${first.display}，此处写 ${conflict.display}`,
          status: 'conflict',
          severity: 'high',
          category: 'consistency',
          origin: 'deterministic',
          verificationLayer: 'L1_deterministic',
          anchor: buildTextAnchor(
            doc.path,
            doc.normalizedText,
            doc.lines,
            conflict.blockIndex,
            conflict.charStart,
            conflict.charEnd,
            conflict.text
          ),
          explanation: `同一文档对「${pat.keyName}」前后给出不一致数值：第 ${first.line} 行写为 ${first.display}，而第 ${conflict.line} 行写为 ${conflict.display}。请核对计算基数或说明调整原因。`,
          evidenceRefs: [
            {
              label: `前文口径（第 ${first.line} 行）`,
              kind: 'baseline_doc',
              target: doc.path,
              line: first.line,
              excerpt: first.text.slice(0, 120),
            },
          ],
          suggestedQueries: [],
          rewriteOptions: buildDeterministicRewrites(
            conflict.text,
            'internal_conflict',
            `与第 ${first.line} 行「${pat.keyName} ${first.display}」统一口径`
          ),
          createdAt: now,
        });
      }
    }
  }

  return out;
}

/**
 * Lightweight Evidence-List / Exhibit Numbering & Page-Range Closure Check (L03):
 * detects dangling exhibit numbers referenced in body text and contradictory page counts/ranges.
 */
export function runEvidenceListClosureChecks(
  doc: ParsedDocument,
  rule: RuleDefinition,
  now: string
): AnnotationItem[] {
  const out: AnnotationItem[] = [];
  if (doc.kind === 'image' || doc.kind === 'json' || doc.kind === 'csv') return out;

  const listHeadingIdx = doc.lines.findIndex((l) => /^(?:#{1,4}\s*)?(?:证据目录|证据清单|附件目录|附件清单)/.test(l.trim()));
  const definedExhibits = new Set<number>();
  if (listHeadingIdx >= 0) {
    for (let i = listHeadingIdx + 1; i < doc.lines.length; i++) {
      const line = doc.lines[i];
      const em = line.match(/(?:证据|附件)\s*(\d{1,3})\b|^\|\s*(\d{1,3})\s*\|/);
      if (em) {
        const n = Number(em[1] ?? em[2]);
        if (Number.isFinite(n)) definedExhibits.add(n);
      }

      // Check explicit page-range vs page-count mismatch on evidence rows: e.g., "共 5 页（第 1-8 页）" or "第 10-8 页"
      const rangeMatch = line.match(/第\s*(\d+)\s*[-–至~]\s*(\d+)\s*页/);
      if (rangeMatch) {
        const pStart = Number(rangeMatch[1]);
        const pEnd = Number(rangeMatch[2]);
        const charIdx = Math.max(0, doc.normalizedText.indexOf(line));
        if (pEnd < pStart) {
          out.push({
            id: makeForensicId(rule.id, doc.path, i + 1, `page-inverted-${pStart}-${pEnd}`),
            ruleId: rule.id,
            title: `证据目录页码范围倒置（第 ${pStart}-${pEnd} 页）`,
            marginNote: `📄 页码倒置：第 ${pStart}-${pEnd} 页`,
            status: 'conflict',
            severity: 'high',
            category: 'consistency',
            origin: 'deterministic',
            verificationLayer: 'L1_deterministic',
            anchor: buildTextAnchor(doc.path, doc.normalizedText, doc.lines, 0, charIdx, charIdx + line.length, line.trim()),
            explanation: `证据目录第 ${i + 1} 行标注页码范围为「第 ${pStart}-${pEnd} 页」，终止页码小于起始页码。`,
            evidenceRefs: [],
            suggestedQueries: [],
            rewriteOptions: [],
            createdAt: now,
          });
        } else {
          const countMatch = line.match(/(?:共|计)\s*(\d+)\s*页/);
          if (countMatch) {
            const statedCount = Number(countMatch[1]);
            const rangeCount = pEnd - pStart + 1;
            if (statedCount !== rangeCount) {
              out.push({
                id: makeForensicId(rule.id, doc.path, i + 1, `page-count-${statedCount}-${rangeCount}`),
                ruleId: rule.id,
                title: `证据目录页数与页码范围不一致（写共 ${statedCount} 页，但第 ${pStart}-${pEnd} 页实际为 ${rangeCount} 页）`,
                marginNote: `📄 页数不平：写共 ${statedCount} 页 ≠ 第 ${pStart}-${pEnd} 页（${rangeCount} 页）`,
                status: 'conflict',
                severity: 'high',
                category: 'consistency',
                origin: 'deterministic',
                verificationLayer: 'L1_deterministic',
                anchor: buildTextAnchor(doc.path, doc.normalizedText, doc.lines, 0, charIdx, charIdx + line.length, line.trim()),
                explanation: `第 ${i + 1} 行同时写明「共 ${statedCount} 页」与页码范围「第 ${pStart}-${pEnd} 页」（实际覆盖 ${rangeCount} 页），请核对证据装订页码。`,
                evidenceRefs: [],
                suggestedQueries: [],
                rewriteOptions: [],
                createdAt: now,
              });
            }
          }
        }
      }
    }

    // Check body references to exhibit numbers missing from the evidence list
    if (definedExhibits.size > 0) {
      const flagged = new Set<number>();
      for (let i = 0; i < listHeadingIdx; i++) {
        const line = doc.lines[i];
        for (const m of line.matchAll(/(?:见|详见|附)?(?:证据|附件)\s*(\d{1,3})\b/g)) {
          const num = Number(m[1]);
          if (!definedExhibits.has(num) && !flagged.has(num)) {
            flagged.add(num);
            const charIdx = Math.max(0, doc.normalizedText.indexOf(line));
            out.push({
              id: makeForensicId(rule.id, doc.path, i + 1, `dangling-exhibit-${num}`),
              ruleId: rule.id,
              title: `正文引用悬空证据/附件编号：证据 ${num}（证据目录查无此项）`,
              marginNote: `📎 悬空证据编号 ${num}：目录仅列 ${definedExhibits.size} 项`,
              status: 'conflict',
              severity: 'high',
              category: 'consistency',
              origin: 'deterministic',
              verificationLayer: 'L1_deterministic',
              anchor: buildTextAnchor(doc.path, doc.normalizedText, doc.lines, 0, charIdx, charIdx + line.length, line.trim()),
              explanation: `正文第 ${i + 1} 行引用了「证据/附件 ${num}」，但文末证据目录中未定义编号 ${num}。`,
              evidenceRefs: [],
              suggestedQueries: [],
              rewriteOptions: [],
              createdAt: now,
            });
          }
        }
      }
    }
  }

  return out;
}

/**
 * Generic Cross-Document Consistency Engine (P2-1, addressing M01-M04):
 * 1) Promotes diverged shared table keys across 2+ files into concrete conflict annotations
 * 2) Detects conflicting named project metrics (episode counts, budgets, headcount, word counts) across files
 * 3) Detects completion-status tension (e.g. progress doc says 52/54 or unresolved items while summary claims "全部完成")
 */
export function runGenericCrossDocConsistencyChecks(
  parsedDocs: ParsedDocument[],
  existingComparisons: CrossDocumentComparisonItem[],
  rule: RuleDefinition,
  now: string
): { annotations: AnnotationItem[]; extraComparisons: CrossDocumentComparisonItem[] } {
  const annotations: AnnotationItem[] = [];
  const extraComparisons: CrossDocumentComparisonItem[] = [];

  const textDocs = parsedDocs.filter((d) => d.kind !== 'image');
  if (textDocs.length < 2) return { annotations, extraComparisons };

  // 1. Schema-aware Cross-Document Table Comparison:
  //    Match rows sharing the same primary key across 2+ files AND compare only columns with matching
  //    normalized headers where substantive numeric values or completion statuses genuinely diverge.
  const normalizeHeader = (h: string): string =>
    h
      .replace(/[（(][^）)]*[）)]/g, '')
      .replace(/[\s*_`：:]/g, '')
      .toLowerCase();

  const extractNumbersSignature = (cell: string): number[] => {
    const nums: number[] = [];
    for (const m of cell.matchAll(/-?\d+(?:,\d{3})*(?:\.\d+)?/g)) {
      const n = Number(m[0].replace(/,/g, ''));
      if (Number.isFinite(n)) nums.push(n);
    }
    return nums;
  };

  const rowsByKey = new Map<string, Array<{ doc: ParsedDocument; line: number; headers: string[]; cells: string[] }>>();
  for (const doc of textDocs) {
    for (const row of doc.tableRows) {
      const k = row.key?.replace(/\*\*/g, '').trim();
      if (!k || k.length < 2 || /^(?:合计|总计|小计|汇总|total|sum|指标|项目|编号|id|name)$/i.test(k)) continue;
      const list = rowsByKey.get(k) ?? [];
      list.push({ doc, line: row.line, headers: row.headers, cells: row.cells });
      rowsByKey.set(k, list);
    }
  }

  for (const [key, entries] of rowsByKey.entries()) {
    const distinctFiles = new Set(entries.map((e) => e.doc.path));
    if (distinctFiles.size < 2) continue;

    // Compare each shared header column across first file vs subsequent files
    const ref = entries[0];
    const refByHeader = new Map<string, { headerRaw: string; cell: string }>();
    for (let c = 1; c < ref.cells.length; c++) {
      const hNorm = normalizeHeader(ref.headers[c] ?? '');
      if (!hNorm) continue;
      refByHeader.set(hNorm, { headerRaw: ref.headers[c] ?? hNorm, cell: (ref.cells[c] ?? '').trim() });
    }

    for (const other of entries.slice(1)) {
      if (other.doc.path === ref.doc.path) continue;
      for (let c = 1; c < other.cells.length; c++) {
        const hNorm = normalizeHeader(other.headers[c] ?? '');
        const refCol = refByHeader.get(hNorm);
        if (!refCol) continue;
        // Skip free-form coordinate/description columns already handled by dedicated specialized parsers
        if (/(?:坐标|备注|说明|描述|摘要|note|desc)/.test(hNorm)) continue;

        const otherCell = (other.cells[c] ?? '').trim();
        if (!refCol.cell || !otherCell) continue;

        const refNums = extractNumbersSignature(refCol.cell);
        const otherNums = extractNumbersSignature(otherCell);

        let diverged = false;
        if (refNums.length === 1 && otherNums.length === 1) {
          const tol = Math.max(0.01, Math.abs(refNums[0]) * 0.001);
          if (Math.abs(refNums[0] - otherNums[0]) > tol) diverged = true;
        } else if (/(?:状态|进度|结论|验收|status)/.test(hNorm)) {
          const aDone = /(?:已完成|全部完成|通过|已上线|完成)/.test(refCol.cell) && !/(?:未完成|待|部分)/.test(refCol.cell);
          const aPending = /(?:未完成|进行中|待整改|延迟|阻塞|部分完成|未通过)/.test(refCol.cell);
          const bDone = /(?:已完成|全部完成|通过|已上线|完成)/.test(otherCell) && !/(?:未完成|待|部分)/.test(otherCell);
          const bPending = /(?:未完成|进行中|待整改|延迟|阻塞|部分完成|未通过)/.test(otherCell);
          if ((aDone && bPending) || (aPending && bDone)) diverged = true;
        }

        if (!diverged) continue;

        const targetDoc = other.doc;
        const lineStr = targetDoc.lines[other.line - 1] ?? other.cells.join(' | ');
        const charIdx = Math.max(0, targetDoc.normalizedText.indexOf(lineStr));
        const annId = makeForensicId(rule.id, targetDoc.path, other.line, `xtbl-${key}-${hNorm}`);

        // Link existing comparison item if present
        const matchingCmp = existingComparisons.find(
          (cm) => cm.kind === 'table_metric' && cm.topic.includes(key) && !cm.targetAnnotationId
        );
        if (matchingCmp) {
          matchingCmp.status = 'diverged';
          matchingCmp.targetAnnotationId = annId;
        }

        annotations.push({
          id: annId,
          ruleId: rule.id,
          title: `跨文件表格口径不一致：「${key}」·「${refCol.headerRaw}」（${refCol.cell} vs ${otherCell}）`,
          marginNote: `⚡ 跨文件表格冲突：「${key}」在 ${ref.doc.path} 为 ${refCol.cell}，此处为 ${otherCell}`,
          status: 'conflict',
          severity: 'high',
          category: 'consistency',
          origin: 'deterministic',
          verificationLayer: 'L1_deterministic',
          anchor: buildTextAnchor(
            targetDoc.path,
            targetDoc.normalizedText,
            targetDoc.lines,
            0,
            charIdx,
            charIdx + lineStr.length,
            lineStr.trim() || other.cells.join(' | ')
          ),
          explanation: `跨文件共享条目「${key}」的「${refCol.headerRaw}」列数值/状态不一致：「${ref.doc.path}」（第 ${ref.line} 行）记为「${refCol.cell}」，而「${targetDoc.path}」（第 ${other.line} 行）记为「${otherCell}」。`,
          evidenceRefs: [
            {
              label: `对照文件：${ref.doc.path} #L${ref.line}（${refCol.headerRaw}: ${refCol.cell}）`,
              kind: 'baseline_doc',
              target: ref.doc.path,
              line: ref.line,
              excerpt: ref.cells.join(' | ').slice(0, 140),
            },
          ],
          suggestedQueries: [],
          rewriteOptions: buildDeterministicRewrites(
            lineStr.trim() || other.cells.join(' | '),
            'baseline_conflict',
            `与 ${ref.doc.path} #L${ref.line} 核对统一「${key}」的「${refCol.headerRaw}」口径`
          ),
          createdAt: now,
        });
        break;
      }
    }
  }

  // 2. Generic Cross-Document Named Metric Conflict Check (total episodes, budget, headcount, word count, etc.)
  const metricSpecs: Array<{ label: string; re: RegExp; unitDefault: string }> = [
    {
      label: '项目总集数/总期数',
      re: /(?:总纲|全宇宙|全剧|本季|分集目录|预算表|制作进度(?:表)?|总计|共计|总共|共包含)[^\n。；，|]{0,12}?(\d{1,4})\s*(集|期|章)/g,
      unitDefault: '集',
    },
    {
      label: '项目总预算/合同总额',
      re: /(?:总预算|项目预算|总投资|合同总额|预算总额)[：:为达约按\s]*(\d+(?:,\d{3})*(?:\.\d+)?)\s*(万元|亿元|元)/g,
      unitDefault: '万元',
    },
    {
      label: '项目总人数/样本总量',
      re: /(?:总人数|团队总人数|样本总量|受访总人数|员工总数)[：:为达约共\s]*(\d+(?:,\d{3})*)\s*(人|名|例|份)/g,
      unitDefault: '人',
    },
    {
      label: '文档总字数',
      re: /(?:总字数|纯汉字(?:总量)?|全文共)[：:为达约\s]*(\d+(?:,\d{3})*)\s*(?:纯汉)?(字)/g,
      unitDefault: '字',
    },
  ];

  for (const spec of metricSpecs) {
    const perDocValue = new Map<
      string,
      { doc: ParsedDocument; line: number; normVal: number; display: string; excerpt: string }
    >();

    for (const doc of textDocs) {
      for (const s of doc.sentences) {
        spec.re.lastIndex = 0;
        let m: RegExpExecArray | null;
        while ((m = spec.re.exec(s.text)) !== null) {
          const matchStart = m.index;
          const localPrefix = s.text.slice(Math.max(0, matchStart - 10), matchStart + m[0].length);
          // Ignore sub-slice or completed-so-far fractions right next to this metric
          if (/(?:已完成|仅完成|还差|剩余|其中|单集|部分|计划新增)/.test(localPrefix)) continue;
          const raw = Number(m[1].replace(/,/g, ''));
          if (!Number.isFinite(raw) || raw <= 0) continue;
          const unit = m[2] ?? spec.unitDefault;
          const norm = normalizeCurrencyToYuan(raw, unit).value;
          if (!perDocValue.has(doc.path)) {
            perDocValue.set(doc.path, {
              doc,
              line: s.lineStart,
              normVal: norm,
              display: `${m[1]}${unit}`,
              excerpt: s.text.slice(0, 120),
            });
          }
          break;
        }
      }
    }

    if (perDocValue.size >= 2) {
      const entries = [...perDocValue.values()];
      const first = entries[0];
      const diverged = entries.find((e) => Math.abs(e.normVal - first.normVal) > Math.max(0.01, first.normVal * 0.001));
      if (diverged) {
        const lineStr = diverged.doc.lines[diverged.line - 1] ?? diverged.excerpt;
        const charIdx = Math.max(0, diverged.doc.normalizedText.indexOf(lineStr));
        const annId = makeForensicId(rule.id, diverged.doc.path, diverged.line, `xmetric-${spec.label}`);
        annotations.push({
          id: annId,
          ruleId: rule.id,
          title: `跨文件关键指标冲突：「${spec.label}」（${first.display} vs ${diverged.display}）`,
          marginNote: `⚡ 跨文件指标冲突：${first.doc.path} 写 ${first.display}，本文件写 ${diverged.display}`,
          status: 'conflict',
          severity: 'high',
          category: 'consistency',
          origin: 'deterministic',
          verificationLayer: 'L1_deterministic',
          anchor: buildTextAnchor(
            diverged.doc.path,
            diverged.doc.normalizedText,
            diverged.doc.lines,
            0,
            charIdx,
            charIdx + lineStr.length,
            lineStr.trim() || diverged.excerpt
          ),
          explanation: `多份文件对「${spec.label}」的口径不一致：「${first.doc.path}」（第 ${first.line} 行）记为 ${first.display}，而「${diverged.doc.path}」（第 ${diverged.line} 行）记为 ${diverged.display}。`,
          evidenceRefs: [
            {
              label: `对照文件：${first.doc.path} #L${first.line}（${first.display}）`,
              kind: 'baseline_doc',
              target: first.doc.path,
              line: first.line,
              excerpt: first.excerpt,
            },
          ],
          suggestedQueries: [],
          rewriteOptions: buildDeterministicRewrites(
            diverged.excerpt,
            'baseline_conflict',
            `与 ${first.doc.path} #L${first.line} 统一「${spec.label}」口径`
          ),
          createdAt: now,
        });

        extraComparisons.push({
          id: `cmp_xmetric_${extraComparisons.length + 1}`,
          kind: 'cross_doc_metric',
          topic: `跨文件关键指标「${spec.label}」`,
          status: 'diverged',
          summary: `在 ${entries.length} 份文件中存在数值分歧（${entries.map((e) => `${e.doc.path}: ${e.display}`).join(' vs ')}）。`,
          targetAnnotationId: annId,
          entries: entries.slice(0, 4).map((e) => ({
            filePath: e.doc.path,
            tier: e.doc.tier,
            line: e.line,
            value: e.display,
            excerpt: e.excerpt,
          })),
        });
      }
    }
  }

  // 3. Cross-Document Completion-Status Tension Check
  let incompleteRef: { doc: ParsedDocument; line: number; excerpt: string; detail: string } | undefined;
  let fullCompleteRef: { doc: ParsedDocument; line: number; excerpt: string; claim: string } | undefined;

  for (const doc of textDocs) {
    for (const s of doc.sentences) {
      if (!incompleteRef) {
        const frac = s.text.match(/(?:已完成|完成进度|制作进度|交付进度)[^\n。；]{0,12}?(\d{1,4})\s*\/\s*(\d{1,4})/);
        if (frac && Number(frac[1]) < Number(frac[2])) {
          incompleteRef = { doc, line: s.lineStart, excerpt: s.text.slice(0, 120), detail: `进度 ${frac[1]}/${frac[2]}` };
        } else {
          const rem = s.text.match(/(?:仍有|尚有|还有)\s*\d+\s*(?:项|处|集|个)?(?:未完成|未解决|待整改|未闭环|缺口)/);
          if (rem) {
            incompleteRef = { doc, line: s.lineStart, excerpt: s.text.slice(0, 120), detail: rem[0] };
          }
        }
      }
      if (!fullCompleteRef && !/(?:严禁|禁止|计划|预计|拟|目标)/.test(s.text)) {
        const doneClaim = s.text.match(/(?:已全部完成|全部完成|100%\s*完成|全量通过|验收全部通过|圆满收官零遗留)/);
        if (doneClaim) {
          fullCompleteRef = { doc, line: s.lineStart, excerpt: s.text.slice(0, 120), claim: doneClaim[0] };
        }
      }
    }
  }

  if (incompleteRef && fullCompleteRef && incompleteRef.doc.path !== fullCompleteRef.doc.path) {
    const targetDoc = fullCompleteRef.doc;
    const lineStr = targetDoc.lines[fullCompleteRef.line - 1] ?? fullCompleteRef.excerpt;
    const charIdx = Math.max(0, targetDoc.normalizedText.indexOf(lineStr));
    const annId = makeForensicId(rule.id, targetDoc.path, fullCompleteRef.line, 'cross-doc-completion-tension');
    annotations.push({
      id: annId,
      ruleId: rule.id,
      title: `跨文件完工状态矛盾（「${fullCompleteRef.claim}」vs「${incompleteRef.detail}」）`,
      marginNote: `⚡ 跨文件状态冲突：${incompleteRef.doc.path} 仍记「${incompleteRef.detail}」，本稿却写「${fullCompleteRef.claim}」`,
      status: 'conflict',
      severity: 'high',
      category: 'consistency',
      origin: 'deterministic',
      verificationLayer: 'L1_deterministic',
      anchor: buildTextAnchor(
        targetDoc.path,
        targetDoc.normalizedText,
        targetDoc.lines,
        0,
        charIdx,
        charIdx + lineStr.length,
        lineStr.trim() || fullCompleteRef.excerpt
      ),
      explanation: `「${incompleteRef.doc.path}」（第 ${incompleteRef.line} 行）明确记录「${incompleteRef.detail}」，但「${fullCompleteRef.doc.path}」（第 ${fullCompleteRef.line} 行）宣称「${fullCompleteRef.claim}」。请核对实际验收边界并同步修订汇总稿。`,
      evidenceRefs: [
        {
          label: `未完工记录：${incompleteRef.doc.path} #L${incompleteRef.line}`,
          kind: 'baseline_doc',
          target: incompleteRef.doc.path,
          line: incompleteRef.line,
          excerpt: incompleteRef.excerpt,
        },
      ],
      suggestedQueries: [],
      rewriteOptions: buildDeterministicRewrites(
        fullCompleteRef.excerpt,
        'baseline_conflict',
        `按 ${incompleteRef.doc.path} #L${incompleteRef.line} 拆分已完成项与未闭环项`
      ),
      createdAt: now,
    });

    extraComparisons.push({
      id: `cmp_xstatus_${extraComparisons.length + 1}`,
      kind: 'cross_doc_metric',
      topic: '跨文件项目完工状态',
      status: 'diverged',
      summary: `${incompleteRef.doc.path} 记录「${incompleteRef.detail}」，与 ${fullCompleteRef.doc.path} 宣称「${fullCompleteRef.claim}」冲突。`,
      targetAnnotationId: annId,
      entries: [
        {
          filePath: incompleteRef.doc.path,
          tier: incompleteRef.doc.tier,
          line: incompleteRef.line,
          value: incompleteRef.detail,
          excerpt: incompleteRef.excerpt,
        },
        {
          filePath: fullCompleteRef.doc.path,
          tier: fullCompleteRef.doc.tier,
          line: fullCompleteRef.line,
          value: fullCompleteRef.claim,
          excerpt: fullCompleteRef.excerpt,
        },
      ],
    });
  }

  return { annotations, extraComparisons };
}
