import { buildDeterministicRewrites, buildResearchQueries } from './actions.js';
import { buildCrossDocumentComparisons } from './comparison.js';
import { runDecisionTriageOnReport } from './decision-engine.js';
import {
  runEvidenceListClosureChecks,
  runExtendedArithmeticChecks,
  runGenericCrossDocConsistencyChecks,
  runInternalMetricConsistencyChecks,
} from './forensic-checks.js';
import { classifySentenceRegister, detectDocumentGenre, type GenreDetectionResult } from './genre.js';
import { inspectImageBytes } from './image-forensics.js';
import { runLiveSourceVerification } from './live-verifier.js';
import { buildTextAnchor, parseDocument, stableHash } from './parser.js';
import { detectProjectProfile, getProfile } from './profiles.js';
import { buildScholarSummary, extractThinkingAndTemplateSignals } from './scholar-notes.js';
import { classifyHostTier, evaluateDocumentSources, extractBibliography } from './source-provenance.js';
import { recommendTasksForProfile, resolveRuleIdsForTasks } from './tasks.js';
import { computeCountsAndVerdict } from './verdict.js';
import type {
  AnnotationItem,
  AuditMode,
  CoverageDeclaration,
  EvidenceReference,
  ExoskeletonPatch,
  ImageForensicResult,
  InputDocument,
  InspectionOptions,
  InspectionReport,
  OverallVerdict,
  ParsedDocument,
  ProfileId,
  ReportCounts,
  ReviewTaskId,
  RuleDefinition,
  StreamEvent,
} from './types.js';

const HARD_DATE_OR_STAT_REGEX =
  /(?:公元前?\s*\d{2,4}\s*年|(?:19|20)\d{2}\s*年(?:\d{1,2}月(?:\d{1,2}日)?)?|\d+(?:\.\d+)?%|\d{1,3}(?:,\d{3})+\s*(?:纯汉)?(?:元|美元|万|亿|人|次|件|字|斤|两|石|年|天|集)|\d+\s*\/\s*\d+\s*(?:集|项)|第[一二三四五六七八九十\d]+条|《[^》]{2,18}(?:令|法|律|条例|白皮书|报告)》)/;

const VAGUE_CITATION_REGEX =
  /(?:据史料(?:记载|记)|史书记载|研究表明|据最新研究|最新研究(?:表明|显示|发现)|专家(?:指出|认为)|数据显示|相关数据显示|统计显示|据不完全统计|有资料显示|据网传|网传称|有自媒体(?:称|报道)|据(?:消息人士|知情人士)(?:称|透露)|(?:消息人士|知情人士)(?:称|透露)|业内普遍认为|某(?:权威|知名)(?:机构|报告)(?:称|显示)|《[^》]{2,18}》(?:记载|记下|写到|提到|称)|according to (?:studies|research|experts|records|sources))/i;

const DIRECT_QUOTE_REGEX = /[“"]([^”"\n]{8,80})[”"]/;

const ABSOLUTIST_REGEX =
  /(?:100%|百分之百|全部完成|已经全部|零误差|零风险|零穿帮|零已知缺陷|绝对安全|绝对没有|完全没有|唯一一处|绝无仅有|所有人都|彻头彻尾|彻底解决|毫无瑕疵|全绿|全量通过|全面替代|全面采用|价值归零|不可逆转地取代|100%\s*(?:accurate|verified|complete)|\b(?:guaranteed|zero errors|zero risk|always true|never fails)\b)/i;

const MIND_READING_REGEX =
  /(?:心里(?:其实|隐约|一直|暗自|早)?(?:清楚|明白|以为|想着|怕|想的是)|比谁都清楚|真以为|真心以为|暗自(?:盘算|庆幸|下定决心)|生怕|吃准了?|满心以为|其实只是想|我?(?:后来|现在)(?:重读)?才(?:懂|明白|知道)|当年以为.*现在)/;

const GROWTH_RATE_TRAP_REGEX =
  /(?:同比|环比)?(?:增长|暴增|提升|扩大|上涨|飙升)\s*(?:了|达|超|超过|约)?\s*(\d+(?:\.\d+)?%|\d+(?:\.\d+)?\s*倍)/;

const BASELINE_DENOMINATOR_CUES =
  /(?:从\s*\d|由\s*\d|增至|基数|分母|去年同期为|上季为|样本量|N\s*=|\d+\s*(?:万|亿|人|家|台|例)\s*(?:增至|提升至|增长到))/i;

const METHODOLOGY_CLAIM_REGEX =
  /(?:调查显示|调研表明|问卷结果显示|实验表明|临床显示|用户调研|受访者中|显著提升|显著高于|显著优于|统计显著|实验组|\bp\s*[<＜]\s*0?\.\d+|\bp\s*=\s*0?\.\d+|p\s*值)/i;

const METHODOLOGY_DISCLOSURE_CUES =
  /(?:样本量|样本规模|N\s*=|n\s*=|\d+\s*(?:名|位|例|份|家|个样本|人参与|名受试者|名学生)|对照组|基准组|置信区间|统计周期|\d{4}\s*年\s*\d{1,2}\s*月[-–至]\d{1,2}\s*月)/i;

const TIER_RANK: Record<ParsedDocument['tier'], number> = {
  tier0_baseline: 0,
  tier1_ledger: 1,
  tier2_deliverable: 2,
  tier3_summary: 3,
};

function makeAnnotationId(ruleId: string, filePath: string, line: number, quote: string): string {
  return `ann_${stableHash(`${ruleId}:${filePath}:${line}:${quote.slice(0, 40)}`)}`;
}

function parseNumericCell(cell: string): number | null {
  const cleaned = cell.replace(/[,，￥$¥\s]/g, '').replace(/(?:万元|亿元|万|亿|元|人|次|个|项|件|%)$/, '');
  if (!/^-?\d+(?:\.\d+)?$/.test(cleaned)) return null;
  const val = Number(cleaned);
  return Number.isFinite(val) ? val : null;
}

function resolveActiveRules(
  profileId: ProfileId,
  options: InspectionOptions,
  hasBaselineDocs: boolean
): RuleDefinition[] {
  const profile = getProfile(profileId);
  const disabled = new Set(options.disabledRuleIds ?? []);
  const byId = new Map<string, RuleDefinition>();

  const hasExplicitTasks = Boolean(options.tasks && options.tasks.length > 0);
  const taskRuleIds = hasExplicitTasks ? resolveRuleIdsForTasks(options.tasks!) : null;

  for (const r of profile.rules) {
    if (taskRuleIds) {
      // Task-driven composition (Charter §2.2 & §6.1):
      // Single-doc Quick Review is never artificially crippled; cross-doc rules naturally no-op on 1 doc.
      byId.set(r.id, {
        ...r,
        enabled: taskRuleIds.has(r.id) && !disabled.has(r.id),
      });
    } else {
      const modeAllowed =
        options.mode === 'full' ||
        r.minMode === 'lite' ||
        (hasBaselineDocs && r.category === 'baseline');
      byId.set(r.id, {
        ...r,
        enabled: modeAllowed && r.enabled && !disabled.has(r.id),
      });
    }
  }

  for (const custom of options.customRules ?? []) {
    byId.set(custom.id, {
      ...custom,
      enabled: !disabled.has(custom.id) && custom.enabled,
    });
  }

  if (options.customRedlines && options.customRedlines.length > 0) {
    const existing = byId.get('rule:baseline-blacklist-scan');
    if (existing) {
      existing.enabled = true;
      existing.customTerms = [...(existing.customTerms ?? []), ...options.customRedlines];
    }
  }

  return [...byId.values()];
}

function isRuleEnabled(rules: RuleDefinition[], id: string): RuleDefinition | undefined {
  const rule = rules.find((r) => r.id === id);
  return rule?.enabled ? rule : undefined;
}

function isSentenceInsideScope(
  doc: ParsedDocument,
  lineNumber: number,
  scope: string | undefined
): boolean {
  if (!scope) return true;
  const scopeRe = new RegExp(`\\b${scope}\\b`, 'i');
  // Check the line itself or the nearest preceding heading / table row scope
  const targetLine = doc.lines[lineNumber - 1] ?? '';
  if (scopeRe.test(targetLine)) return true;

  // Check doc filename
  if (scopeRe.test(doc.path)) return true;

  // Look upwards for the nearest heading mentioning an episode scope
  for (let i = lineNumber - 2; i >= 0; i--) {
    const line = doc.lines[i];
    if (/^#{1,4}\s+/.test(line)) {
      const m = line.match(/\b(S\d+E\d+)\b/i);
      if (m) return m[1].toUpperCase() === scope.toUpperCase();
    }
  }

  // If the doc has explicit episode rows in a table, check only if line has NO other episode tag
  const otherEp = targetLine.match(/\b(S\d+E\d+)\b/i);
  if (otherEp) return otherEp[1].toUpperCase() === scope.toUpperCase();
  return false;
}

function runSingleDocRules(
  doc: ParsedDocument,
  rules: RuleDefinition[],
  genreResult: GenreDetectionResult,
  profileId: ProfileId,
  now: string
): { annotations: AnnotationItem[]; exemptedLiterarySentences: number } {
  const out: AnnotationItem[] = [];
  let exemptedLiterarySentences = 0;
  if (doc.kind === 'image' || doc.kind === 'json') {
    return { annotations: out, exemptedLiterarySentences };
  }

  const rVerified = isRuleEnabled(rules, 'rule:verified-citations');
  const rBib = isRuleEnabled(rules, 'rule:bibliography-integrity');
  const rDates = isRuleEnabled(rules, 'rule:unverified-dates-stats');
  const rQuotes = isRuleEnabled(rules, 'rule:unverified-quotes-citations');
  const rArith = isRuleEnabled(rules, 'rule:arithmetic-denominator-check');
  const rMethod = isRuleEnabled(rules, 'rule:research-methodology-gap');
  const rExecPlan = isRuleEnabled(rules, 'rule:executive-plan-vs-done');
  const rAiTemplate = isRuleEnabled(rules, 'rule:ai-template-vs-thinking');
  const rAbs = isRuleEnabled(rules, 'rule:absolutist-exaggeration');
  const rMind = isRuleEnabled(rules, 'rule:mind-reading-inference');
  const rInternal = isRuleEnabled(rules, 'rule:internal-consistency');

  // Skip running claim-noise rules against pure baseline/redline docs when reviewing deliverables
  const isPureBaselineRulebook = doc.tier === 'tier0_baseline' && doc.prohibitions.length >= 3;

  // 0. Closed-loop Bibliography Integrity Check (detect dangling [n] citations)
  const bib = extractBibliography(doc);
  const definedRefNums = new Set(bib.entries.map((e) => e.index).filter((n): n is number => typeof n === 'number'));

  if (rBib && !isPureBaselineRulebook && bib.inlineNumericRefs.length > 0) {
    const flaggedNums = new Set<number>();
    for (const ref of bib.inlineNumericRefs) {
      if (bib.hasReferencesSection && !definedRefNums.has(ref.num) && !flaggedNums.has(ref.num)) {
        flaggedNums.add(ref.num);
        const lineStr = doc.lines[ref.line - 1] ?? ref.text;
        const charIdx = Math.max(0, doc.normalizedText.indexOf(lineStr));
        out.push({
          id: makeAnnotationId(rBib.id, doc.path, ref.line, `dangling-ref-${ref.num}`),
          ruleId: rBib.id,
          title: `孤立 / 悬空引文编号：[${ref.num}]（文末参考文献查无此条）`,
          marginNote: `📚 孤立引文 [${ref.num}]：正文标注了编号，但参考文献区不存在第 ${ref.num} 条`,
          status: 'conflict',
          severity: rBib.defaultSeverity,
          category: 'citation',
          origin: 'deterministic',
          verificationLayer: 'L1_deterministic',
          sourceTier: 'S4_broken_or_fabricated',
          citationVerified: false,
          anchor: buildTextAnchor(
            doc.path,
            doc.normalizedText,
            doc.lines,
            0,
            charIdx,
            charIdx + lineStr.length,
            lineStr.trim()
          ),
          explanation: `正文第 ${ref.line} 行引用了文献编号 [${ref.num}]，但文末「参考文献」区域（共 ${bib.entries.length} 条）未定义编号 [${ref.num}]。这常见于删改未同步或 AI 生成时编造悬空编号。`,
          evidenceRefs: [],
          suggestedQueries: buildResearchQueries(lineStr, 'citation'),
          rewriteOptions: buildDeterministicRewrites(lineStr.trim(), 'unverified'),
          createdAt: now,
        });
      }
    }
  }

  // 0b. Table Column Arithmetic Sum Check (works for BOTH Markdown tables and CSV tables!)
  if (rArith && !isPureBaselineRulebook && doc.tableRows.length >= 3) {
    let tableGroup: typeof doc.tableRows = [];
    const flushTableGroup = (rows: typeof doc.tableRows) => {
      if (rows.length < 3) return;
      const totalRowIdx = rows.findIndex((r) =>
        /^(?:(?:合计|总计|小计|汇总)(?:$|[\s（(：:])|(?:total|sum)\b)/i.test((r.cells[0] ?? '').trim())
      );

      // Case A: Table has an explicit Total/合计 row — verify numeric sums AND share columns
      if (totalRowIdx >= 2) {
        const dataRows = rows.slice(0, totalRowIdx);
        const totalRow = rows[totalRowIdx];
        const colCount = Math.min(totalRow.cells.length, dataRows[0]?.cells.length ?? 0);

        for (let col = 1; col < colCount; col++) {
          const header = totalRow.headers[col] ?? `第 ${col + 1} 列`;
          const isShareCol = /(占比|份额|比例|构成|share|proportion)/i.test(header);
          const isOtherRateCol = !isShareCol && /(%|率|同比|环比|增速|均|ratio|rate|avg|growth)/i.test(header);
          if (isOtherRateCol) continue;
          if (!isShareCol && /%/.test(totalRow.cells[col] ?? '')) continue;

          const stated = parseNumericCell(totalRow.cells[col] ?? '');
          if (stated === null) continue;
          const nums: number[] = [];
          let allNumeric = true;
          for (const dr of dataRows) {
            const n = parseNumericCell(dr.cells[col] ?? '');
            if (n === null) {
              allNumeric = false;
              break;
            }
            nums.push(n);
          }
          if (!allNumeric || nums.length < 2) continue;
          const computed = Math.round(nums.reduce((a, b) => a + b, 0) * 1000) / 1000;
          const expectedTarget = isShareCol ? 100 : stated;
          const tolerance = isShareCol ? 1.5 : Math.max(0.05, Math.abs(stated) * 0.005);
          if (Math.abs(computed - expectedTarget) > tolerance) {
            const lineStr = doc.lines[totalRow.line - 1] ?? totalRow.cells.join(' | ');
            const charIdx = Math.max(0, doc.normalizedText.indexOf(lineStr));
            const suffix = isShareCol ? '%' : '';
            out.push({
              id: makeAnnotationId(rArith.id, doc.path, totalRow.line, `sum-${col}-${computed}-${expectedTarget}`),
              ruleId: rArith.id,
              title: isShareCol
                ? `占比构成加总偏离 100%（「${header}」：各分项之和为 ${computed}%）`
                : `表格算术加总不平（「${header}」：分项合计 ${computed} ≠ 表格总计 ${stated}）`,
              marginNote: isShareCol
                ? `📐 占比之和=${computed}%（偏离 100%）`
                : `📐 算术不平：「${header}」分项相加=${computed}，表格却写 ${stated}`,
              status: 'conflict',
              severity: rArith.defaultSeverity,
              category: 'arithmetic',
              origin: 'deterministic',
              verificationLayer: 'L1_deterministic',
              anchor: buildTextAnchor(
                doc.path,
                doc.normalizedText,
                doc.lines,
                0,
                charIdx,
                charIdx + lineStr.length,
                lineStr.trim()
              ),
              explanation: `对表格列「${header}」执行确定性法证加总核验：上方 ${nums.length} 个分项（${nums.join(' + ')}）实际之和为 ${computed}${suffix}，而预期合计为 ${expectedTarget}${suffix}（差额 ${(expectedTarget - computed).toFixed(2)}${suffix}）。请核对是否漏项、口径重复或录入错误。`,
              evidenceRefs: [
                {
                  label: `分项明细：${nums.join(' + ')} = ${computed}${suffix}`,
                  kind: 'inline_citation',
                  target: doc.path,
                  line: totalRow.line,
                },
              ],
              suggestedQueries: [],
              rewriteOptions: buildDeterministicRewrites(
                lineStr.trim(),
                'internal_conflict',
                `将「${header}」合计核对为 ${computed}${suffix}，或加注说明差额口径来源`
              ),
              createdAt: now,
            });
          }
        }
        return;
      }

      // Case B: No explicit Total row — still run forensic 100% share-sum check on share/proportion columns
      const colCount = rows[0]?.cells.length ?? 0;
      const lastRow = rows[rows.length - 1];
      for (let col = 1; col < colCount; col++) {
        const header = rows[0].headers[col] ?? `第 ${col + 1} 列`;
        const isShareCol = /(占比|份额|比例|构成|share|proportion)/i.test(header);
        if (!isShareCol) continue;
        const nums: number[] = [];
        let allPercent = true;
        for (const r of rows) {
          const cell = r.cells[col] ?? '';
          if (!/%/.test(cell)) {
            allPercent = false;
            break;
          }
          const n = parseNumericCell(cell);
          if (n === null) {
            allPercent = false;
            break;
          }
          nums.push(n);
        }
        if (!allPercent || nums.length < 3) continue;
        const computed = Math.round(nums.reduce((a, b) => a + b, 0) * 1000) / 1000;
        if (Math.abs(computed - 100) > 1.5) {
          const lineStr = doc.lines[lastRow.line - 1] ?? lastRow.cells.join(' | ');
          const charIdx = Math.max(0, doc.normalizedText.indexOf(lineStr));
          out.push({
            id: makeAnnotationId(rArith.id, doc.path, lastRow.line, `share-${col}-${computed}`),
            ruleId: rArith.id,
            title: `占比构成加总偏离 100%（「${header}」：${nums.length} 项之和为 ${computed}%）`,
            marginNote: `📐 占比之和=${computed}%（应接近 100%）`,
            status: 'conflict',
            severity: rArith.defaultSeverity,
            category: 'arithmetic',
            origin: 'deterministic',
            verificationLayer: 'L1_deterministic',
            anchor: buildTextAnchor(
              doc.path,
              doc.normalizedText,
              doc.lines,
              0,
              charIdx,
              charIdx + lineStr.length,
              lineStr.trim()
            ),
            explanation: `对表格占比列「${header}」执行确定性加总核验：${nums.length} 个构成项（${nums.join('% + ')}%）之和为 ${computed}%，偏离 100%（差额 ${(computed - 100).toFixed(2)}%）。请确认是否遗漏“其他”项、口径重叠或录入错误。`,
            evidenceRefs: [
              {
                label: `占比分项明细：${nums.join('% + ')}% = ${computed}%`,
                kind: 'inline_citation',
                target: doc.path,
                line: lastRow.line,
              },
            ],
            suggestedQueries: [],
            rewriteOptions: buildDeterministicRewrites(
              lineStr.trim(),
              'internal_conflict',
              `核对「${header}」各构成项占比之和使其等于 100%，或加注说明可多选/未计入“其他”项`
            ),
            createdAt: now,
          });
        }
      }
    };

    for (const row of doc.tableRows) {
      if (tableGroup.length > 0 && row.line - tableGroup[tableGroup.length - 1].line > 3) {
        flushTableGroup(tableGroup);
        tableGroup = [];
      }
      tableGroup.push(row);
    }
    flushTableGroup(tableGroup);
  }

  const isLegalDoc = genreResult.purpose === 'legal_dispute';
  const isNewsDoc = genreResult.purpose === 'news_public';

  // 0c. Extended forensic arithmetic checks (horizontal row sums, profit subtraction, ratio formulas, list totals)
  if (!isPureBaselineRulebook && (rArith || isLegalDoc)) {
    const effectiveArithRule: RuleDefinition = rArith ?? {
      id: 'rule:arithmetic-denominator-check',
      name: '报表与明细算术自洽校验',
      description: '确定性核验表格、公式与列表分项加总',
      category: 'arithmetic',
      defaultSeverity: 'blocker',
      enabled: true,
      minMode: 'lite',
    };
    out.push(...runExtendedArithmeticChecks(doc, effectiveArithRule, now));
  }

  if (doc.kind === 'csv') {
    return { annotations: out, exemptedLiterarySentences };
  }

  for (let sIdx = 0; sIdx < doc.sentences.length; sIdx++) {
    const s = doc.sentences[sIdx];
    // Ignore short table headers / metadata lines and bibliography lines themselves
    if (s.text.length < 8) continue;
    if (bib.hasReferencesSection && s.lineStart >= bib.sectionStartLine) continue;
    if (/^(?:\*\*)?(?:版本|日期|作者|适用范围|适用对象|文档版本|变更记录|定位说明|学号|指导教师|课程名称)/.test(s.text)) {
      continue;
    }

    const register = classifySentenceRegister(s.text, genreResult.genre);
    const isExemptRhetoric = genreResult.rhetoricExemptionActive && register === 'rhetoric_literary';
    if (isExemptRhetoric) {
      exemptedLiterarySentences++;
    }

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

    // 1. Honest citation recognition: distinguish local/closed-loop verified vs unchecked external citations!
    if (rVerified && s.hasCitation && !isPureBaselineRulebook && out.filter((a) => a.status === 'verified').length < 12) {
      const hasHardContent = HARD_DATE_OR_STAT_REGEX.test(s.text) || DIRECT_QUOTE_REGEX.test(s.text) || s.citations.length > 0;
      if (hasHardContent && !VAGUE_CITATION_REGEX.test(s.text)) {
        const firstUrl = s.citations.find((c) => /^https?:\/\//.test(c));
        const hasLocalDocLink = s.citations.some((c) => /\]\(\.?\/?[^)]+\.(?:md|json|csv|txt|ts|js)\)/.test(c));
        const hasPrimaryTag = s.citations.some((c) => /\[(?:史载|原典|史载\/原典|原典\/LOCKED)\]/.test(c));
        const isDanglingNumeric =
          bib.hasReferencesSection &&
          s.citations.every((c) => /^\[\d+\]$/.test(c)) &&
          s.citations.every((c) => !definedRefNums.has(Number(c.slice(1, -1))));

        if (!isDanglingNumeric) {
          const hostEval = firstUrl ? classifyHostTier(firstUrl) : undefined;
          const isLocallyVerified = hasLocalDocLink || hasPrimaryTag;
          const sourceState = isLocallyVerified ? 'source_supports' : 'cited_unverified';
          out.push({
            id: makeAnnotationId(rVerified.id, doc.path, s.lineStart, s.text),
            ruleId: rVerified.id,
            title: isLocallyVerified
              ? '已绑定本地/原典出处（可回溯）'
              : `已附出处·待核验（${hostEval ? hostEval.tier.slice(0, 2) : '外链/文献'}）`,
            marginNote: isLocallyVerified
              ? '✅ 已绑定本地/原典出处，可直接回溯'
              : `📎 已附出处（尚未联网核验${hostEval ? ` · ${hostEval.domain}` : ''}）：请点「联网查证来源」核实来源`,
            status: 'verified',
            severity: 'info',
            category: 'citation',
            origin: 'deterministic',
            verificationLayer: 'L1_deterministic',
            sourceTier: hostEval?.tier ?? (isLocallyVerified ? 'S0_primary' : 'S1_reputable_secondary'),
            sourceState,
            verificationRecord: {
              checkedAt: now,
              method: 'deterministic_rule',
              actor: 'verimark:deterministic',
              state: sourceState,
              note: isLocallyVerified ? '本地文件或权威原典闭环匹配' : '仅检测到引用形式，尚未联网核验来源真伪与支持关系',
            },
            register,
            citationVerified: isLocallyVerified,
            anchor,
            explanation: isLocallyVerified
              ? `该陈述已附带明确本地/原典引用标记（${s.citations.slice(0, 2).join('、')}），支持直接回溯核验。`
              : `该陈述已附带出处标记（${s.citations.slice(0, 2).join('、')}），但离线模式下尚未核验目标链接或文献是否真实存在、以及内容是否支持原句；请勿将「已附出处」等同于「已证实」。`,
            evidenceRefs: s.citations.map((c) => ({
              label: c,
              kind: /^https?:\/\//.test(c) ? 'url' : 'inline_citation',
              target: c,
              line: s.lineStart,
            })),
            suggestedQueries: [],
            rewriteOptions: [],
            createdAt: now,
          });
        }
      }
    }

    if (isPureBaselineRulebook) continue;

    // 2. Unverified direct quotes or vague/anonymous echo attributions
    const nextSentenceSameLineCited =
      sIdx + 1 < doc.sentences.length &&
      doc.sentences[sIdx + 1].lineStart === s.lineStart &&
      doc.sentences[sIdx + 1].hasCitation;
    let vagueCitationHit = false;
    const vagueMatch = rQuotes && !s.hasCitation && !nextSentenceSameLineCited ? s.text.match(VAGUE_CITATION_REGEX) : null;
    const isMetaQuotedVague =
      Boolean(vagueMatch) &&
      new RegExp(`[“"「『\`]${vagueMatch![0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[”"」』\`]`).test(s.text);
    if (rQuotes && vagueMatch && !isMetaQuotedVague) {
      vagueCitationHit = true;
      const m = vagueMatch[0] ?? '泛化出处';
      const isEcho = /(据网传|网传称|自媒体|某(?:权威|知名)|知情人士|消息人士)/.test(m);
      out.push({
        id: makeAnnotationId(rQuotes.id, doc.path, s.lineStart, s.text),
        ruleId: rQuotes.id,
        title: isEcho ? `匿名转述 / 回声室高危：「${m}」` : `悬空出处 / 泛化引述：「${m}」`,
        marginNote: isEcho
          ? `🔁 匿名转述「${m}」：典型回声室风险，必须追一手源`
          : `❓ 泛化背书「${m}」：未列具体作者/卷页/链接`,
        status: 'unverified',
        severity: rQuotes.defaultSeverity,
        category: 'citation',
        origin: 'deterministic',
        verificationLayer: 'L1_deterministic',
        sourceTier: 'S3_anonymous_echo',
        register,
        citationVerified: false,
        anchor,
        explanation:
          '该句使用“据史料/研究表明/据网传/知情人士称/《某书》记载”等泛化或匿名背书措辞，但未附具体卷次、作者年份或可点击一手链接，建议核对一手来源。',
        evidenceRefs: [],
        suggestedQueries: buildResearchQueries(s.text, 'citation'),
        rewriteOptions: buildDeterministicRewrites(s.text, 'unverified'),
        createdAt: now,
      });
    }

    // 3. Missing-denominator growth-rate trap (Executive / Research / Article)
    if (rArith && GROWTH_RATE_TRAP_REGEX.test(s.text) && !BASELINE_DENOMINATOR_CUES.test(s.text)) {
      const gm = s.text.match(GROWTH_RATE_TRAP_REGEX);
      const rawRate = gm?.[1] ?? '';
      const numericVal = Number.parseFloat(rawRate);
      const isLargeJump = rawRate.includes('倍') ? numericVal >= 1.5 : numericVal >= 50;
      if (isLargeJump) {
        out.push({
          id: makeAnnotationId(rArith.id, doc.path, s.lineStart, `denom-${rawRate}`),
          ruleId: rArith.id,
          title: `高增长率缺基数/分母：「${gm?.[0] ?? rawRate}」`,
          marginNote: `📐 只报「${gm?.[0]}」却无基数：先问分母绝对值与时间窗`,
          status: 'unverified',
          severity: profileId === 'executive-report' ? 'high' : 'medium',
          category: 'arithmetic',
          origin: 'deterministic',
          verificationLayer: 'L1_deterministic',
          register,
          anchor,
          explanation: `句中宣称「${gm?.[0]}」的大幅增长，但未给出原始基数/分母绝对值（例如从多少增至多少）。小基数往往会制造极具误导性的高百分比。`,
          evidenceRefs: [],
          suggestedQueries: buildResearchQueries(s.text, 'citation'),
          rewriteOptions: buildDeterministicRewrites(
            s.text,
            'internal_conflict',
            '补充基数绝对值（如“由 X 增至 Y，同比 +Z%”）与统计周期'
          ),
          createdAt: now,
        });
      }
    }

    // 4. Research methodology / statistical disclosure gap (P0-4: p-value explicitly requires sample size N!)
    const isPValueClaim = /(?:\bp\s*[<＜=]\s*0?\.\d+|p\s*值|统计显著)/i.test(s.text);
    const nearbyMethodCtx = [doc.lines[s.lineStart - 2] ?? '', s.text, doc.lines[s.lineStart] ?? ''].join(' ');
    const hasSampleSizeCue =
      /(?:样本量|样本规模|\b[Nn]\s*=\s*\d+|\d+\s*(?:名|位|例|份|家|个样本|人参与|名受试者|名学生|名参与者|人样本))/i.test(
        nearbyMethodCtx
      );
    const methodGapTriggered = isPValueClaim
      ? !hasSampleSizeCue
      : METHODOLOGY_CLAIM_REGEX.test(s.text) && !METHODOLOGY_DISCLOSURE_CUES.test(nearbyMethodCtx);

    if (rMethod && methodGapTriggered) {
      const mm = s.text.match(METHODOLOGY_CLAIM_REGEX)?.[0] ?? '统计显著性/调研结论';
      out.push({
        id: makeAnnotationId(rMethod.id, doc.path, s.lineStart, `method-${mm}`),
        ruleId: rMethod.id,
        title: isPValueClaim
          ? `统计显著性缺样本量披露：「${mm}」`
          : `科研/调研口径缺项（缺样本量/时间窗/对照组）：「${mm}」`,
        marginNote: isPValueClaim
          ? `🧪 报告了「${mm}」却未披露样本量 N：无法评估统计功效`
          : `🧪 「${mm}」缺样本量与时间窗：无法评估统计显著性`,
        status: 'unverified',
        severity: rMethod.defaultSeverity,
        category: 'provenance',
        origin: 'deterministic',
        verificationLayer: 'L1_deterministic',
        register,
        anchor,
        explanation: isPValueClaim
          ? `句中报告了统计显著性指标（「${mm}」），但同句及相邻上下文未披露样本量（N / 受试人数 / 样本数）。脱离样本量无法判断效应稳定性与统计功效。`
          : `句中给出调研或实验结论（「${mm}」），但未披露样本规模（N）、采集时间窗口或对照组设定，难以独立复现或判断偏差。`,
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

    // 5. Executive plan-vs-done inflation check
    if (
      rExecPlan &&
      /(?:计划|拟|预计|试点|灰度|筹备|即将)/.test(s.text) &&
      /(?:全面落地|圆满完成|已经完成|全面上线|彻底解决|实现闭环|100%)/.test(s.text)
    ) {
      out.push({
        id: makeAnnotationId(rExecPlan.id, doc.path, s.lineStart, 'plan-vs-done'),
        ruleId: rExecPlan.id,
        title: '汇报进度口径模糊（计划/试点与全面完成混写）',
        marginNote: '🎯 计划/试点与“已完成”混写：请拆分实际验收边界',
        status: 'conflict',
        severity: rExecPlan.defaultSeverity,
        category: 'epistemic',
        origin: 'deterministic',
        verificationLayer: 'L1_deterministic',
        register,
        anchor,
        explanation: '同一句中同时出现“计划/试点/预计”与“全面落地/已完成/闭环”，极易误导决策者将未完成事项当作已交付成果。',
        evidenceRefs: [],
        suggestedQueries: [],
        rewriteOptions: buildDeterministicRewrites(s.text, 'absolutist'),
        createdAt: now,
      });
    }

    const isMathSum100 = (matched: string, text: string) =>
      matched === '100%' &&
      /(?:偏离|等于|之和|总和|加总|合计|不等于|≠|!=|sum|total|add up)[^。，；]{0,16}100%/i.test(text);

    // 6. Unverified specific dates, stats, percentages, or statute titles
    //    (P1-3: Skip academic external-citation spam on legal filings whose evidence lives in internal exhibit lists;
    //     P2-2: Reduce benign recent dateline-year noise on news reports.)
    if (rDates && !isLegalDoc && !vagueCitationHit && HARD_DATE_OR_STAT_REGEX.test(s.text) && !s.hasCitation) {
      const m = s.text.match(HARD_DATE_OR_STAT_REGEX)?.[0] ?? '具体数据/年代';
      const isBenignNewsDateline =
        isNewsDoc &&
        /^(?:202\d)\s*年(?:\d{1,2}月(?:\d{1,2}日)?)?$/.test(m) &&
        !/(?:\d+(?:\.\d+)?%|\d{1,3}(?:,\d{3})+)/.test(s.text);
      if (!isMathSum100(m, s.text) && !isBenignNewsDateline) {
        out.push({
          id: makeAnnotationId(rDates.id, doc.path, s.lineStart, s.text),
          ruleId: rDates.id,
          title: `缺出处硬断言：「${m}」`,
          marginNote: `📌 裸奔硬数据「${m}」：未附一手来源，点开溯源`,
          status: 'unverified',
          severity: rDates.defaultSeverity,
          category: 'citation',
          origin: 'deterministic',
          verificationLayer: 'L1_deterministic',
          register,
          citationVerified: false,
          anchor,
          explanation: `句中包含具体年代、量化数值或专名法令（${m}），但同句及本段未检测到来源链接、文献卷次或脚注编号，建议补充出处或展开考据。`,
          evidenceRefs: [],
          suggestedQueries: buildResearchQueries(s.text, 'citation'),
          rewriteOptions: buildDeterministicRewrites(s.text, 'unverified'),
          createdAt: now,
        });
      }
    }

    // 7. Absolutist / exaggerated phrasing (AUTOMATICALLY EXEMPT for literary/artistic rhetoric!)
    if (rAbs && !isExemptRhetoric && ABSOLUTIST_REGEX.test(s.text)) {
      const m = s.text.match(ABSOLUTIST_REGEX)?.[0] ?? '绝对化措辞';
      if (!/(严禁|禁止|绝不|切忌|不要|避免|不可)/.test(s.text) && !isMathSum100(m, s.text)) {
        out.push({
          id: makeAnnotationId(rAbs.id, doc.path, s.lineStart, s.text),
          ruleId: rAbs.id,
          title: `绝对化 / 夸大风险：「${m}」`,
          marginNote: `⚖️ 绝对化措辞「${m}」：一个反例即可推翻，宜补边界`,
          status: 'conflict',
          severity: rAbs.defaultSeverity,
          category: 'epistemic',
          origin: 'deterministic',
          verificationLayer: 'L1_deterministic',
          register,
          anchor,
          explanation: `使用了无边界的绝对化表达（“${m}”）。若缺乏全量覆盖证据，在审阅或验收节点极易被单个反例推翻。`,
          evidenceRefs: [],
          suggestedQueries: buildResearchQueries(s.text, 'epistemic'),
          rewriteOptions: buildDeterministicRewrites(s.text, 'absolutist'),
          createdAt: now,
        });
      }
    }

    // 8. Psychological mind-reading / inference presented as fact (AUTOMATICALLY EXEMPT for literary/artistic rhetoric!)
    if (rMind && !isExemptRhetoric && MIND_READING_REGEX.test(s.text)) {
      const m = s.text.match(MIND_READING_REGEX)?.[0] ?? '心理揣测';
      if (!/(严禁|禁止|排雷|清零|删去)/.test(s.text)) {
        out.push({
          id: makeAnnotationId(rMind.id, doc.path, s.lineStart, s.text),
          ruleId: rMind.id,
          title: `推断 / 读心语态：「${m}」`,
          marginNote: `🧠 心理揣测「${m}」：属于主观推想而非客观史实`,
          status: 'inference',
          severity: rMind.defaultSeverity,
          category: 'epistemic',
          origin: 'deterministic',
          verificationLayer: 'L1_deterministic',
          register,
          anchor,
          explanation:
            '该句属于对人物内心动机的臆断或作者主观总结（非客观事实直载）。建议区隔事实与解读，显式标注推想语态。',
          evidenceRefs: [],
          suggestedQueries: [],
          rewriteOptions: buildDeterministicRewrites(s.text, 'mind_reading'),
          createdAt: now,
        });
      }
    }
  }

  // 9. Document-level Executive Risk/Cost Disclosure Check (detect overly rosy "报喜不报忧" reports)
  if (
    rExecPlan &&
    !isPureBaselineRulebook &&
    profileId === 'executive-report' &&
    doc.normalizedText.length >= 220 &&
    !/(风险|挑战|成本|预算|缺口|延期|阻塞|局限|未完成|待解决|瓶颈|反例|问题)/.test(doc.normalizedText)
  ) {
    const firstLine = doc.lines.find((l) => l.trim().length > 4) ?? doc.path;
    const lineIdx = Math.max(1, doc.lines.indexOf(firstLine) + 1);
    const charIdx = Math.max(0, doc.normalizedText.indexOf(firstLine));
    out.push({
      id: makeAnnotationId(rExecPlan.id, doc.path, lineIdx, 'missing-risk-cost'),
      ruleId: rExecPlan.id,
      title: '汇报结构缺项：全文未披露风险、成本或未闭环问题',
      marginNote: '⚠️ 报喜不报忧结构：全文未见风险、成本或局限披露',
      status: 'inference',
      severity: 'medium',
      category: 'epistemic',
      origin: 'deterministic',
      verificationLayer: 'L1_deterministic',
      anchor: buildTextAnchor(
        doc.path,
        doc.normalizedText,
        doc.lines,
        0,
        charIdx,
        charIdx + firstLine.length,
        firstLine.trim()
      ),
      explanation: '该汇报稿全文未提及任何风险项、资源成本、局限或未闭环事项。建议高管在审阅时追问核心成本与最坏情景预案。',
      evidenceRefs: [],
      suggestedQueries: [],
      rewriteOptions: [],
      createdAt: now,
    });
  }

  // 10. Transparent L3 AI-template filler clustering signal (never a fake AI % score!)
  if (rAiTemplate && !isPureBaselineRulebook) {
    const signals = extractThinkingAndTemplateSignals([doc]);
    if (signals.aiTemplateSignals.length >= 2) {
      const firstSig = signals.aiTemplateSignals[0];
      const lineStr = doc.lines[firstSig.line - 1] ?? firstSig.phrase;
      const charIdx = Math.max(0, doc.normalizedText.indexOf(lineStr));
      out.push({
        id: makeAnnotationId(rAiTemplate.id, doc.path, firstSig.line, `ai-tpl-${signals.aiTemplateSignals.length}`),
        ruleId: rAiTemplate.id,
        title: `高频模板套话聚集（${signals.aiTemplateSignals.length} 处信号 · 建议结合追问判断自主思考）`,
        marginNote: `💭 模板套话聚集（${signals.aiTemplateSignals.length} 处）vs 自主思考锚点 ${signals.originalThinkingAnchors.length} 处`,
        status: 'inference',
        severity: rAiTemplate.defaultSeverity,
        category: 'thinking',
        origin: 'deterministic',
        verificationLayer: 'L3_writing_signal',
        anchor: buildTextAnchor(
          doc.path,
          doc.normalizedText,
          doc.lines,
          0,
          charIdx,
          charIdx + lineStr.length,
          lineStr.trim()
        ),
        explanation: `全文检测到 ${signals.aiTemplateSignals.length} 处常见模板化衔接/平衡空话（如「${signals.aiTemplateSignals
          .slice(0, 3)
          .map((x) => x.phrase)
          .join('」「')}」），同时检出 ${signals.originalThinkingAnchors.length} 处具身/批判性思考锚点。声明：此项仅为 L3 写作结构信号，不可单独作为“AI 代写”定罪依据，请结合顶部追问清单由审阅者专业把关。`,
        evidenceRefs: signals.aiTemplateSignals.slice(0, 4).map((sig) => ({
          label: `第 ${sig.line} 行：${sig.phrase}`,
          kind: 'inline_citation',
          target: doc.path,
          line: sig.line,
        })),
        suggestedQueries: [],
        rewriteOptions: [],
        createdAt: now,
      });
    }
  }

  // 11. Internal consistency checks (same entity with conflicting age/year/count within same doc)
  if (rInternal && !isPureBaselineRulebook) {
    const entityNumbers = new Map<string, Array<{ value: string; unit: string; line: number; text: string; charStart: number; charEnd: number; blockIndex: number }>>();
    const pairRegex = /([\u4e00-\u9fa5]{2,5})(?:在?\d{4}年)?(?:年仅|时年|今年|一共|实际仅完成了?|已完成|为|约|是)?(\d{1,3})(周岁|虚岁|岁|个核心镜头|个镜头|项|集)/g;

    for (const s of doc.sentences) {
      if (/(严禁|禁止|改为|纠偏|原为|实为|并非|不是|vs)/i.test(s.text)) continue;
      pairRegex.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = pairRegex.exec(s.text)) !== null) {
        const entity = m[1];
        const value = m[2];
        const unit = m[3].replace(/^(?:周|虚)/, '');
        if (/[一二三四五六七八九十百千零]$/.test(entity)) continue;
        if (/^(?:今年|去年|当时|其中|目前|已经|一共|共计|只有|还有|超过|至少|大约|约有|全集|单集|其余|全部)$/.test(entity)) continue;
        const key = `${entity}::${unit}`;
        const list = entityNumbers.get(key) ?? [];
        list.push({
          value,
          unit,
          line: s.lineStart,
          text: s.text,
          charStart: s.charStart,
          charEnd: s.charEnd,
          blockIndex: s.blockIndex,
        });
        entityNumbers.set(key, list);
      }
    }

    for (const [key, occurrences] of entityNumbers.entries()) {
      const distinctValues = new Set(occurrences.map((o) => o.value));
      if (distinctValues.size >= 2) {
        const [entity, unit] = key.split('::');
        const first = occurrences[0];
        const second = occurrences.find((o) => o.value !== first.value)!;
        const anchor = buildTextAnchor(
          doc.path,
          doc.normalizedText,
          doc.lines,
          second.blockIndex,
          second.charStart,
          second.charEnd,
          second.text
        );
        out.push({
          id: makeAnnotationId(rInternal.id, doc.path, second.line, `${entity}:${first.value}:${second.value}`),
          ruleId: rInternal.id,
          title: `文内数值前后不一致：「${entity}」(${first.value}${unit} vs ${second.value}${unit})`,
          marginNote: `⚡ 文内打架：「${entity}」L${first.line} 写 ${first.value}${unit}，此处写 ${second.value}${unit}`,
          status: 'conflict',
          severity: rInternal.defaultSeverity,
          category: 'consistency',
          origin: 'deterministic',
          verificationLayer: 'L1_deterministic',
          anchor,
          explanation: `同一文档中对「${entity}」的数值记录出现不一致：第 ${first.line} 行写作「${first.value}${unit}」，而第 ${second.line} 行写作「${second.value}${unit}」。请确认是跨时间演化还是口径冲突。`,
          evidenceRefs: [
            {
              label: `前文对照（第 ${first.line} 行）`,
              kind: 'baseline_doc',
              target: doc.path,
              line: first.line,
              excerpt: first.text.slice(0, 120),
            },
          ],
          suggestedQueries: [],
          rewriteOptions: buildDeterministicRewrites(
            second.text,
            'internal_conflict',
            `与第 ${first.line} 行「${entity}${first.value}${unit}」核对统一口径`
          ),
          createdAt: now,
        });
      }
    }
  }

  // 12. Extended intra-document monetary/base/budget consistency (L04) & evidence-list closure (L03)
  if (!isPureBaselineRulebook && (rInternal || isLegalDoc)) {
    const effectiveInternalRule: RuleDefinition = rInternal ?? {
      id: 'rule:internal-consistency',
      name: '文内自洽校验',
      description: '校验文内同一口径数值与证据目录一致性',
      category: 'consistency',
      defaultSeverity: 'high',
      enabled: true,
      minMode: 'lite',
    };
    out.push(...runInternalMetricConsistencyChecks(doc, effectiveInternalRule, now));
    out.push(...runEvidenceListClosureChecks(doc, effectiveInternalRule, now));
  }

  return { annotations: out, exemptedLiterarySentences };
}

/**
 * Cross-document baseline blacklist back-propagation + asset ID split detection +
 * CSV/Markdown table key discrepancy check + missing reference blindspot scan +
 * software-delivery claim-vs-code alignment.
 */
function runCrossDocRules(
  parsedDocs: ParsedDocument[],
  imageForensics: ImageForensicResult[],
  rules: RuleDefinition[],
  options: InspectionOptions,
  now: string
): {
  annotations: AnnotationItem[];
  missingRefs: CoverageDeclaration['missingExternalRefs'];
} {
  const annotations: AnnotationItem[] = [];
  const missingRefs: CoverageDeclaration['missingExternalRefs'] = [];

  const baselineDocs = parsedDocs.filter((d) => d.tier === 'tier0_baseline');
  const lowerDocs = parsedDocs.filter((d) => d.tier !== 'tier0_baseline');
  const allKnownPaths = new Set([
    ...parsedDocs.map((d) => d.path),
    ...parsedDocs.map((d) => d.path.split('/').pop() ?? d.path),
    ...(options.workspaceFiles ?? []),
  ]);

  // 1. Baseline Blacklist Back-Propagation (Authority Tier0 -> Lower Tiers + Image Metadata!)
  const rBaseline = isRuleEnabled(rules, 'rule:baseline-blacklist-scan');
  if (rBaseline) {
    interface ProhibitionRule {
      term: string;
      scope?: string;
      sourceDoc: string;
      sourceLine: number;
      rawRule: string;
    }
    const rulesPool: ProhibitionRule[] = [];

    for (const bdoc of baselineDocs) {
      for (const p of bdoc.prohibitions) {
        rulesPool.push({
          term: p.term,
          scope: p.scope,
          sourceDoc: bdoc.path,
          sourceLine: p.line,
          rawRule: p.rawRule,
        });
      }
    }

    for (const customTerm of rBaseline.customTerms ?? []) {
      const clean = customTerm.trim();
      if (clean.length >= 2) {
        rulesPool.push({
          term: clean,
          sourceDoc: '用户自定义红线',
          sourceLine: 1,
          rawRule: `自定义禁用/红线词：${clean}`,
        });
      }
    }

    const targets = lowerDocs.length > 0 ? lowerDocs : parsedDocs;
    const hitDedup = new Set<string>();

    for (const target of targets) {
      if (target.kind === 'image') continue;
      for (const pr of rulesPool) {
        if (target.path === pr.sourceDoc) continue;
        // Skip generic 2-char stop terms that cause false positives
        if (/^(?:严禁|禁止|原文|画面|旁白|人物|历史|项目|文件|资料|问题|内容|时间|版本|标准|方式)$/.test(pr.term)) {
          continue;
        }
        const termLower = pr.term.toLowerCase();
        for (const s of target.sentences) {
          // Do not flag lines that themselves are stating a prohibition ("严禁出现XX", "已删XX")
          if (/(?:严禁|禁止|禁用|已删|删去|撤去|绝非|而非|非“|绝无|零|无)/.test(s.text)) {
            continue;
          }
          if (!s.text.toLowerCase().includes(termLower)) continue;
          if (!isSentenceInsideScope(target, s.lineStart, pr.scope)) continue;

          const dedupKey = `${target.path}:${s.lineStart}:${pr.term}`;
          if (hitDedup.has(dedupKey)) continue;
          hitDedup.add(dedupKey);

          const anchor = buildTextAnchor(
            target.path,
            target.normalizedText,
            target.lines,
            s.blockIndex,
            s.charStart,
            s.charEnd,
            s.text
          );
          annotations.push({
            id: makeAnnotationId(rBaseline.id, target.path, s.lineStart, pr.term),
            ruleId: rBaseline.id,
            title: `命中基准红线禁令：「${pr.term}」${pr.scope ? ` (${pr.scope})` : ''}`,
            status: 'conflict',
            severity: rBaseline.defaultSeverity,
            category: 'baseline',
            origin: 'baseline_rule',
            anchor,
            explanation: `高权威基准文档（${pr.sourceDoc} 第 ${pr.sourceLine} 行）已明确禁止或排除「${pr.term}」，但当前交付文档中仍存在残留表述。若原稿已封板不拟直接改动，建议挂载非破坏性外骨骼覆写补丁。`,
            evidenceRefs: [
              {
                label: `基准红线来源：${pr.sourceDoc} #L${pr.sourceLine}`,
                kind: 'baseline_doc',
                target: pr.sourceDoc,
                line: pr.sourceLine,
                excerpt: pr.rawRule,
              },
            ],
            suggestedQueries: [],
            rewriteOptions: buildDeterministicRewrites(
              s.text,
              'baseline_conflict',
              `${pr.sourceDoc} #L${pr.sourceLine}: ${pr.rawRule}`
            ),
            createdAt: now,
          });
        }
      }
    }

    // Also scan extracted image prompt metadata against baseline prohibitions!
    for (const img of imageForensics) {
      const searchableMeta = [img.prompt, img.software, ...Object.values(img.rawMetadata)]
        .filter(Boolean)
        .join('\n')
        .toLowerCase();
      if (!searchableMeta) continue;
      for (const pr of rulesPool) {
        if (!searchableMeta.includes(pr.term.toLowerCase())) continue;
        if (pr.scope && !img.filePath.toLowerCase().includes(pr.scope.toLowerCase())) {
          // Allow matching if filename doesn't specify another scope
          const otherEp = img.filePath.match(/S\d+E\d+/i);
          if (otherEp && otherEp[0].toUpperCase() !== pr.scope.toUpperCase()) continue;
        }
        const quote = img.prompt?.slice(0, 140) || `Image metadata contains "${pr.term}"`;
        annotations.push({
          id: makeAnnotationId('rule:image-baseline-conflict', img.filePath, 1, pr.term),
          ruleId: rBaseline.id,
          title: `图片元数据命中基准红线：「${pr.term}」`,
          status: 'conflict',
          severity: 'blocker',
          category: 'baseline',
          origin: 'image_metadata',
          anchor: {
            anchorId: `anc_${stableHash(`img:${img.filePath}:${pr.term}`)}`,
            filePath: img.filePath,
            blockIndex: 0,
            lineStart: 1,
            lineEnd: 1,
            charStart: 0,
            charEnd: quote.length,
            prefix: '',
            exactQuote: quote,
            suffix: '',
            imageRegion: { x: 0.12, y: 0.12, w: 0.76, h: 0.76 },
          },
          explanation: `图片二进制元数据（${img.generator ?? 'PNG/EXIF'} Prompt）中直接检出基准黑名单违规词「${pr.term}」，违背 ${pr.sourceDoc} #L${pr.sourceLine}。`,
          evidenceRefs: [
            {
              label: `基准禁令：${pr.sourceDoc} #L${pr.sourceLine}`,
              kind: 'baseline_doc',
              target: pr.sourceDoc,
              line: pr.sourceLine,
              excerpt: pr.rawRule,
            },
            {
              label: `图片元数据（${img.generator ?? img.format.toUpperCase()}）`,
              kind: 'image_chunk',
              target: img.filePath,
              excerpt: quote,
            },
          ],
          suggestedQueries: [],
          rewriteOptions: buildDeterministicRewrites(
            quote,
            'baseline_conflict',
            `移除违规 Prompt 词「${pr.term}」或挂载风险占位补丁`
          ),
          createdAt: now,
        });
      }
    }
  }

  // 2. Cross-Document Asset ID Splitting & Table Coordinate Consistency
  const rAsset = isRuleEnabled(rules, 'rule:asset-id-consistency');
  if (rAsset && parsedDocs.length >= 2) {
    // Check PROP-X## vs X-PROP-## dual-schema split
    const propXDocs = new Set<string>();
    const xPropDocs = new Set<string>();
    let sampleXProp: { doc: ParsedDocument; id: string; line: number; ctx: string } | undefined;

    for (const d of parsedDocs) {
      for (const a of d.assetIds) {
        if (/^PROP-X\d+$/.test(a.id)) propXDocs.add(d.path);
        if (/^X-PROP-\d+$/.test(a.id)) {
          xPropDocs.add(d.path);
          if (!sampleXProp) sampleXProp = { doc: d, id: a.id, line: a.line, ctx: a.context };
        }
      }
    }

    if (propXDocs.size > 0 && xPropDocs.size > 0 && sampleXProp) {
      const targetDoc = sampleXProp.doc;
      const lineStr = targetDoc.lines[sampleXProp.line - 1] ?? sampleXProp.ctx;
      const charIdx = Math.max(0, targetDoc.normalizedText.indexOf(lineStr));
      annotations.push({
        id: makeAnnotationId(rAsset.id, targetDoc.path, sampleXProp.line, 'prop-id-split'),
        ruleId: rAsset.id,
        title: '跨文件资产 ID 命名体系分裂（PROP-X* 与 X-PROP-* 混用）',
        status: 'conflict',
        severity: 'high',
        category: 'consistency',
        origin: 'deterministic',
        anchor: buildTextAnchor(
          targetDoc.path,
          targetDoc.normalizedText,
          targetDoc.lines,
          0,
          charIdx,
          charIdx + lineStr.length,
          lineStr.trim()
        ),
        explanation: `项目内并存两套跨季/道具编号规范：\`PROP-X*\` 出现在 ${[...propXDocs].slice(0, 3).join('、')}，而 \`X-PROP-*\` 出现在 ${[...xPropDocs].slice(0, 3).join('、')}，存在同号异物或同物异号的下游对接风险。`,
        evidenceRefs: [...propXDocs].slice(0, 3).map((p) => ({
          label: `PROP-X* 来源：${p}`,
          kind: 'baseline_doc',
          target: p,
        })),
        suggestedQueries: [],
        rewriteOptions: buildDeterministicRewrites(
          lineStr.trim(),
          'baseline_conflict',
          '建议通过外骨骼映射表统一 PROP-X* 与 X-PROP-* 的对应关系'
        ),
        createdAt: now,
      });
    }

    // Check CSV vs Markdown table discrepancies on shared keys (e.g. lesson numbers for S3E2 / S5E6, or shot status)
    const rowsByKey = new Map<string, Array<{ doc: ParsedDocument; line: number; cells: string[]; headers: string[] }>>();
    for (const d of parsedDocs) {
      for (const row of d.tableRows) {
        if (!row.key || !/^(?:S\d+E\d+|SPEC-\d+|REQ-\d+|SHOT-\d+)$/i.test(row.key)) continue;
        const k = row.key.toUpperCase();
        const arr = rowsByKey.get(k) ?? [];
        arr.push({ doc: d, line: row.line, cells: row.cells, headers: row.headers });
        rowsByKey.set(k, arr);
      }
    }

    for (const [key, entries] of rowsByKey.entries()) {
      if (entries.length < 2) continue;
      // Compare CSV authoritative coordinate row vs Markdown ledger row for lesson-number swaps
      const csvRow = entries.find((e) => e.doc.kind === 'csv');
      const mdRows = entries.filter((e) => e.doc.kind === 'markdown');
      if (csvRow && mdRows.length > 0) {
        const csvCoordCol = csvRow.cells[4] ?? csvRow.cells.join(' | ');
        const validNums = new Set<string>();
        for (const lm of csvCoordCol.matchAll(/第(\d+)课|诵读第(\d+)首/g)) {
          const n = lm[1] ?? lm[2];
          if (n) validNums.add(n);
        }
        if (validNums.size > 0) {
          const expectedDisplay = [...validNums].join('/');
          const primaryWork = csvRow.cells[3]?.replace(/[《》〈〉]/g, '').split('/')[0]?.slice(0, 4);
          for (const mdRow of mdRows) {
            const mdText = mdRow.cells.join(' | ');
            if (!primaryWork || !mdText.includes(primaryWork)) continue;
            const pairRe = new RegExp(`${primaryWork}[^×|\\n]{0,16}(?:选必[上中下]|必修[上下]|[七八九]上|[七八九]下|诵)\\D{0,2}(\\d+)`);
            const mdNum = mdText.match(pairRe)?.[1];
            if (mdNum && !validNums.has(mdNum)) {
              const lineStr = mdRow.doc.lines[mdRow.line - 1] ?? mdText;
              const charIdx = Math.max(0, mdRow.doc.normalizedText.indexOf(lineStr));
              annotations.push({
                id: makeAnnotationId(rAsset.id, mdRow.doc.path, mdRow.line, `${key}:${expectedDisplay}:${mdNum}`),
                ruleId: rAsset.id,
                title: `跨表坐标数值不一致（${key}：底表第 ${expectedDisplay} vs 台账 ${mdNum}）`,
                status: 'conflict',
                severity: 'high',
                category: 'consistency',
                origin: 'deterministic',
                anchor: buildTextAnchor(
                  mdRow.doc.path,
                  mdRow.doc.normalizedText,
                  mdRow.doc.lines,
                  0,
                  charIdx,
                  charIdx + lineStr.length,
                  lineStr.trim()
                ),
                explanation: `同一主键 ${key}（${primaryWork}）在 ${csvRow.doc.path} 第 ${csvRow.line} 行标注为第 ${expectedDisplay} 课/首，但在 ${mdRow.doc.path} 第 ${mdRow.line} 行写为 ${mdNum}。`,
                evidenceRefs: [
                  {
                    label: `底表坐标：${csvRow.doc.path} #L${csvRow.line}`,
                    kind: 'baseline_doc',
                    target: csvRow.doc.path,
                    line: csvRow.line,
                    excerpt: csvRow.cells.join(' | ').slice(0, 140),
                  },
                ],
                suggestedQueries: [],
                rewriteOptions: buildDeterministicRewrites(
                  lineStr.trim(),
                  'baseline_conflict',
                  `按 ${csvRow.doc.path} #L${csvRow.line} 统一为第 ${expectedDisplay}`
                ),
                createdAt: now,
              });
            }
          }
        }
      }
    }
  }

  // 3. Missing External References & Blindspot Detection
  const rMissing = isRuleEnabled(rules, 'rule:missing-refs-blindspots');
  const SELF_GENERATED_ARTIFACTS = new Set([
    '.verimark',
    '.verimark/',
    '.verimark/report.json',
    '.verimark/audit-report.md',
    '.verimark/effective-overrides.md',
    '.verimark/human-signoff.md',
    '.verimark/report.html',
    'report.json',
    'audit-report.md',
    'effective-overrides.md',
    'human-signoff.md',
    'report.html',
  ]);
  if (rMissing) {
    const resolveRelPosix = (fromFile: string, rel: string): string => {
      const baseParts = fromFile.split('/').slice(0, -1);
      const parts = rel.startsWith('/') ? [] : [...baseParts];
      for (const seg of rel.split('/')) {
        if (!seg || seg === '.') continue;
        if (seg === '..') {
          if (parts.length > 0) parts.pop();
        } else {
          parts.push(seg);
        }
      }
      return parts.join('/');
    };

    const missingDedup = new Set<string>();
    for (const d of parsedDocs) {
      for (const refObj of d.externalRefs) {
        const rawRef = refObj.ref.split('#')[0];
        if (!rawRef || rawRef.startsWith('http')) continue;
        const cleanRef = rawRef.startsWith('../') || rawRef.startsWith('./')
          ? resolveRelPosix(d.path, rawRef)
          : rawRef;
        if (!cleanRef) continue;
        if (options.workspaceFiles && SELF_GENERATED_ARTIFACTS.has(cleanRef)) continue;
        // Check if ref matches any known document path, directory prefix, or basename
        const trimmedDir = cleanRef.replace(/\/$/, '');
        const exists = [...allKnownPaths].some(
          (p) =>
            p === cleanRef ||
            p === trimmedDir ||
            p.startsWith(`${trimmedDir}/`) ||
            p.endsWith(`/${cleanRef}`) ||
            p.includes(cleanRef)
        );
        if (!exists) {
          const mk = `${d.path}::${cleanRef}`;
          if (missingDedup.has(mk)) continue;
          missingDedup.add(mk);
          missingRefs.push({
            ref: cleanRef,
            referencedIn: d.path,
            line: refObj.line,
          });

          // Surface missing file/image references directly as actionable annotations (cap per doc)
          if (refObj.kind !== 'book_ref' && annotations.filter((a) => a.ruleId === rMissing.id).length < 15) {
            const lineStr = d.lines[refObj.line - 1] ?? cleanRef;
            const charIdx = Math.max(0, d.normalizedText.indexOf(lineStr));
            annotations.push({
              id: makeAnnotationId(rMissing.id, d.path, refObj.line, cleanRef),
              ruleId: rMissing.id,
              title: `缺失引用文件 / 材料缺口：「${cleanRef}」`,
              status: 'unknown',
              severity: /\.(png|jpe?g|webp)$/i.test(cleanRef) ? 'high' : 'medium',
              category: 'delivery',
              origin: 'deterministic',
              anchor: buildTextAnchor(
                d.path,
                d.normalizedText,
                d.lines,
                0,
                charIdx,
                charIdx + lineStr.length,
                lineStr.trim()
              ),
              explanation: `文档中引用了「${cleanRef}」，但在本次提交审查的目录/材料包中未找到对应文件。这可能是交付缺口，也属于本次审查的外部盲区。`,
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

  // 4. Software Delivery Self-Check (SPEC-XX traceability & README command/path verification)
  const rCode = isRuleEnabled(rules, 'rule:claim-vs-code-check');
  if (rCode) {
    const specDocs = parsedDocs.filter((d) => /spec|traceability/i.test(d.path));
    const readmeDoc = parsedDocs.find((d) => /readme\.md$/i.test(d.path));
    const workspaceSet = new Set(options.workspaceFiles ?? []);

    for (const specDoc of specDocs) {
      for (const row of specDoc.tableRows) {
        if (!row.key || !/^(?:SPEC-\d+|V04-[A-Z]\d{2})$/i.test(row.key)) continue;
        // Extract expected implementation/test paths from the final column ("预期实现与测试载体")
        const implColumn = row.cells[row.cells.length - 1] ?? '';
        const expectedPaths =
          implColumn.match(/`?([a-zA-Z0-9_./-]+\.(?:json|ts|js|md|html|yml|yaml)|packages\/[a-zA-Z0-9_/-]+\/?|profiles\/|\.verimark\/)`?/g) ??
          [];
        const missingImpls = expectedPaths
          .map((p) => p.replace(/`/g, ''))
          .filter((p) => {
            if (p === '.verimark/') return false; // generated by self-check itself
            if (workspaceSet.size === 0) return false;
            return ![...workspaceSet].some((wf) => wf === p || wf.startsWith(p) || wf.endsWith(p));
          });

        const lineStr = specDoc.lines[row.line - 1] ?? row.cells.join(' | ');
        const charIdx = Math.max(0, specDoc.normalizedText.indexOf(lineStr));
        const anchor = buildTextAnchor(
          specDoc.path,
          specDoc.normalizedText,
          specDoc.lines,
          0,
          charIdx,
          charIdx + lineStr.length,
          lineStr.trim()
        );

        if (missingImpls.length > 0) {
          annotations.push({
            id: makeAnnotationId(rCode.id, specDoc.path, row.line, `${row.key}:missing`),
            ruleId: rCode.id,
            title: `规格缺口（${row.key}）：未找到预期实现文件 ${missingImpls.join(', ')}`,
            marginNote: `🛑 规格缺口 ${row.key}：缺少 ${missingImpls.join(', ')}`,
            status: 'conflict',
            severity: 'blocker',
            category: 'delivery',
            origin: 'baseline_rule',
            verificationLayer: 'L1_deterministic',
            anchor,
            explanation: `基准规格 ${row.key} 指定的实现载体（${missingImpls.join('、')}）在当前代码库中尚未落盘。`,
            evidenceRefs: [],
            suggestedQueries: [],
            rewriteOptions: [],
            createdAt: now,
          });
        } else if (expectedPaths.length > 0 && workspaceSet.size > 0) {
          annotations.push({
            id: makeAnnotationId(rCode.id, specDoc.path, row.line, `${row.key}:verified`),
            ruleId: rCode.id,
            title: `规格已映射实证（${row.key}）`,
            marginNote: `✅ ${row.key} 代码实现已定位实证`,
            status: 'verified',
            severity: 'info',
            category: 'delivery',
            origin: 'deterministic',
            verificationLayer: 'L1_deterministic',
            citationVerified: true,
            anchor,
            explanation: `${row.key} 对应的全部实现载体均已在当前仓库中定位核验。`,
            evidenceRefs: expectedPaths.map((ep) => ({
              label: ep.replace(/`/g, ''),
              kind: 'baseline_doc',
              target: ep.replace(/`/g, ''),
            })),
            suggestedQueries: [],
            rewriteOptions: [],
            createdAt: now,
          });
        }
      }
    }

    // Reverse-audit README CLI command claims against actually implemented CLI commands
    if (readmeDoc && options.knownCommands && options.knownCommands.length > 0) {
      const validCmds = new Set(options.knownCommands);
      const cmdRe = /verimark\s+([a-z][a-z0-9-]*)/g;
      for (let i = 0; i < readmeDoc.lines.length; i++) {
        const line = readmeDoc.lines[i];
        cmdRe.lastIndex = 0;
        let m: RegExpExecArray | null;
        while ((m = cmdRe.exec(line)) !== null) {
          const cmd = m[1];
          if (cmd.startsWith('-')) continue;
          if (!validCmds.has(cmd)) {
            const charIdx = Math.max(0, readmeDoc.normalizedText.indexOf(line));
            annotations.push({
              id: makeAnnotationId(rCode.id, readmeDoc.path, i + 1, `cmd:${cmd}`),
              ruleId: rCode.id,
              title: `README 宣称了未实现的 CLI 命令：「verimark ${cmd}」`,
              status: 'conflict',
              severity: 'blocker',
              category: 'delivery',
              origin: 'deterministic',
              anchor: buildTextAnchor(
                readmeDoc.path,
                readmeDoc.normalizedText,
                readmeDoc.lines,
                0,
                charIdx,
                charIdx + line.length,
                line.trim()
              ),
              explanation: `README 中展示了命令 \`verimark ${cmd}\`，但当前 CLI 实际仅实现了：${[...validCmds].join(', ')}。`,
              evidenceRefs: [],
              suggestedQueries: [],
              rewriteOptions: buildDeterministicRewrites(
                line.trim(),
                'baseline_conflict',
                `替换为已实现命令（${[...validCmds].join(' / ')}）或补充实现`
              ),
              createdAt: now,
            });
          }
        }
      }
    }
  }

  return { annotations, missingRefs };
}

export { computeCountsAndVerdict };

/**
 * Main streaming inspection entry point (deterministic layer + image forensics +
 * cross-doc baseline checks). Optionally extended by BYOK semantic checks.
 */
export async function* inspectDocumentsStream(
  documents: InputDocument[],
  options: InspectionOptions
): AsyncGenerator<StreamEvent, InspectionReport, void> {
  const now = new Date().toISOString();
  const parsedDocs = documents.map((d) => parseDocument(d));
  const hasBaselineDocs = parsedDocs.some((d) => d.tier === 'tier0_baseline');

  // Sort by authority tier for clean reporting
  const sortedDocs = [...parsedDocs].sort((a, b) => TIER_RANK[a.tier] - TIER_RANK[b.tier]);

  // 1. Profile auto-detection or explicit selection
  const autoDetect = detectProjectProfile(documents);
  const autoDetected = !options.profileId || options.profileId === 'auto';
  const resolvedProfileId: ProfileId =
    !options.profileId || options.profileId === 'auto'
      ? autoDetect.recommendedProfileId
      : options.profileId;
  const profileObj = getProfile(resolvedProfileId);

  yield {
    type: 'profile_detected',
    payload: {
      profileId: resolvedProfileId,
      name: profileObj.name,
      autoDetected,
      detection: autoDetect,
    },
  };

  const activeRules = resolveActiveRules(resolvedProfileId, options, hasBaselineDocs);
  const genreResult = detectDocumentGenre(
    sortedDocs,
    resolvedProfileId,
    options.genre,
    Boolean(options.disableLiteraryExemption)
  );
  const sourceEvaluations = evaluateDocumentSources(sortedDocs);
  const allAnnotations: AnnotationItem[] = [];
  const imageForensics: ImageForensicResult[] = [];
  let totalExemptedLiterary = 0;

  // 2. Stage 1: Image Binary Forensics
  const imageDocs = documents.filter(
    (d) => (d.kind === 'image' || /\.(png|jpe?g|webp)$/i.test(d.path)) && d.bytes
  );
  if (imageDocs.length > 0 && isRuleEnabled(activeRules, 'rule:image-metadata-audit')) {
    yield { type: 'stage_started', stage: 'image_forensics', payload: { count: imageDocs.length } };
    for (const imgDoc of imageDocs) {
      const forensic = inspectImageBytes(imgDoc.path, imgDoc.bytes!);
      imageForensics.push(forensic);
      yield { type: 'image_forensic', stage: 'image_forensics', payload: forensic };

      const status =
        forensic.provenanceStatus === 'metadata_absent'
          ? 'unknown'
          : 'verified';
      const title =
        forensic.provenanceStatus === 'ai_metadata_found'
          ? `图片检出 AI 生成元数据声明（${forensic.generator ?? 'AI Tool'}）`
          : forensic.provenanceStatus === 'c2pa_found'
            ? '图片检出 C2PA 元数据容器（未做密码学验签）'
            : forensic.provenanceStatus === 'camera_exif_found'
              ? `图片检出相机 EXIF 线索（${[forensic.cameraMake, forensic.cameraModel].filter(Boolean).join(' ')}）`
              : '图片元数据缺失（来源待人工认领）';

      const quote =
        forensic.prompt?.slice(0, 140) ||
        `${forensic.format.toUpperCase()} ${forensic.width ?? '?'}×${forensic.height ?? '?'} (${forensic.byteSize} bytes)`;

      const imgAnn: AnnotationItem = {
        id: makeAnnotationId('rule:image-metadata-audit', imgDoc.path, 1, forensic.provenanceStatus),
        ruleId: 'rule:image-metadata-audit',
        title,
        marginNote:
          forensic.provenanceStatus === 'ai_metadata_found'
            ? `🖼️ 检出 AI 生图元数据声明（${forensic.generator ?? 'AI'}）`
            : forensic.provenanceStatus === 'camera_exif_found'
              ? `📷 检出相机 EXIF 线索（${[forensic.cameraMake, forensic.cameraModel].filter(Boolean).join(' ')}）`
              : forensic.provenanceStatus === 'c2pa_found'
                ? '🛡️ 检出 C2PA 容器声明（未执行 CA 密码学验签）'
                : '❔ 图片元数据已清空（诚实标为来源未明）',
        status,
        severity: forensic.provenanceStatus === 'metadata_absent' ? 'medium' : 'info',
        category: 'provenance',
        origin: 'image_metadata',
        verificationLayer: 'L1_deterministic',
        sourceState: forensic.provenanceStatus === 'metadata_absent' ? 'unreachable' : 'source_exists',
        verificationRecord: {
          checkedAt: now,
          method: 'binary_metadata',
          actor: 'verimark:image-forensics',
          state: forensic.provenanceStatus === 'metadata_absent' ? 'unreachable' : 'source_exists',
          note: forensic.c2paVerificationStage ? `c2paStage=${forensic.c2paVerificationStage}` : undefined,
        },
        citationVerified: forensic.provenanceStatus !== 'metadata_absent',
        anchor: {
          anchorId: `anc_${stableHash(`img_meta:${imgDoc.path}`)}`,
          filePath: imgDoc.path,
          blockIndex: 0,
          lineStart: 1,
          lineEnd: 1,
          charStart: 0,
          charEnd: quote.length,
          prefix: '',
          exactQuote: quote,
          suffix: '',
          imageRegion: { x: 0.06, y: 0.06, w: 0.25, h: 0.14 },
        },
        explanation: forensic.notes.join(' '),
        evidenceRefs: Object.entries(forensic.rawMetadata)
          .slice(0, 5)
          .map(([k, v]) => ({
            label: `元数据块 ${k}`,
            kind: 'image_chunk' as const,
            target: imgDoc.path,
            excerpt: v.slice(0, 160),
          })),
        suggestedQueries: [],
        rewriteOptions: [],
        createdAt: now,
      };
      allAnnotations.push(imgAnn);
      yield { type: 'annotation', stage: 'image_forensics', payload: imgAnn };
    }
    yield { type: 'stage_completed', stage: 'image_forensics', payload: { count: imageForensics.length } };
  }

  // 3. Stage 2: Deterministic Single-Document Rules (with genre & artistic guardrail)
  yield { type: 'stage_started', stage: 'deterministic', payload: { fileCount: parsedDocs.length, genre: genreResult.genre } };
  for (const doc of sortedDocs) {
    const { annotations: docAnns, exemptedLiterarySentences } = runSingleDocRules(
      doc,
      activeRules,
      genreResult,
      resolvedProfileId,
      now
    );
    totalExemptedLiterary += exemptedLiterarySentences;
    for (const ann of docAnns) {
      allAnnotations.push(ann);
      yield { type: 'annotation', stage: 'deterministic', payload: ann };
    }
  }
  yield { type: 'stage_completed', stage: 'deterministic', payload: { count: allAnnotations.length } };

  // 4. Stage 3: Cross-Document Baseline & Consistency Rules
  yield { type: 'stage_started', stage: 'baseline_cross_check', payload: {} };
  const { annotations: crossAnns, missingRefs } = runCrossDocRules(
    sortedDocs,
    imageForensics,
    activeRules,
    options,
    now
  );
  for (const ann of crossAnns) {
    allAnnotations.push(ann);
    yield { type: 'annotation', stage: 'baseline_cross_check', payload: ann };
  }
  yield { type: 'stage_completed', stage: 'baseline_cross_check', payload: { count: crossAnns.length } };

  // Deduplicate annotations by id
  const deduped: AnnotationItem[] = [];
  const seenIds = new Set<string>();
  const pushDeduped = (a: AnnotationItem) => {
    if (seenIds.has(a.id)) return;
    seenIds.add(a.id);
    deduped.push(a);
  };
  for (const a of allAnnotations) pushDeduped(a);

  // Build cross-document comparisons & promote diverged shared table metrics / named metrics / completion tensions (P2-1, M01-M04)
  const crossDocComparisons = buildCrossDocumentComparisons(sortedDocs, deduped);
  const textDocsCount = sortedDocs.filter((d) => d.kind !== 'image').length;
  const rCrossMetric =
    isRuleEnabled(activeRules, 'rule:asset-id-consistency') ??
    isRuleEnabled(activeRules, 'rule:internal-consistency');
  if (textDocsCount >= 2 && (rCrossMetric || options.mode === 'full')) {
    const effectiveCrossRule: RuleDefinition = rCrossMetric ?? {
      id: 'rule:asset-id-consistency',
      name: '跨文件指标与表格口径一致性校验',
      description: '自动比对多文件共享表格主键、核心指标与完工状态冲突',
      category: 'consistency',
      defaultSeverity: 'high',
      enabled: true,
      minMode: 'full',
    };
    const xRes = runGenericCrossDocConsistencyChecks(sortedDocs, crossDocComparisons, effectiveCrossRule, now);
    for (const a of xRes.annotations) {
      pushDeduped(a);
      yield { type: 'annotation', stage: 'baseline_cross_check', payload: a };
    }
    crossDocComparisons.push(...xRes.extraComparisons);
  }

  const firstTextDoc = sortedDocs.find((d) => d.kind !== 'image') ?? sortedDocs[0];
  const makeDocLevelAnchor = (quote: string) => {
    const fp = firstTextDoc?.path ?? 'document';
    const firstLine = firstTextDoc?.lines.find((l) => l.trim().length > 0) ?? quote;
    const lineNum = firstTextDoc ? Math.max(1, firstTextDoc.lines.indexOf(firstLine) + 1) : 1;
    const charIdx = firstTextDoc ? Math.max(0, firstTextDoc.normalizedText.indexOf(firstLine)) : 0;
    return firstTextDoc
      ? buildTextAnchor(
          fp,
          firstTextDoc.normalizedText,
          firstTextDoc.lines,
          0,
          charIdx,
          charIdx + firstLine.length,
          firstLine.trim().slice(0, 140) || quote
        )
      : {
          anchorId: `anc_${stableHash(`${fp}:${quote}`)}`,
          filePath: fp,
          blockIndex: 0,
          lineStart: lineNum,
          lineEnd: lineNum,
          charStart: 0,
          charEnd: quote.length,
          prefix: '',
          exactQuote: quote,
          suffix: '',
        };
  };

  // Surface any non-fatal file load warnings (e.g. skipped malformed PDF in multi-file scan, AC-01)
  for (const lw of options.loadWarnings ?? []) {
    pushDeduped({
      id: makeAnnotationId('rule:file-load-warning', firstTextDoc?.path ?? 'workspace', 1, lw),
      ruleId: 'rule:file-load-warning',
      title: '部分文件解析失败（已隔离跳过，未覆盖该文件）',
      marginNote: '⚠️ 存在未能解析的文件：结果不含该文件核验',
      status: 'unknown',
      severity: 'medium',
      category: 'delivery',
      origin: 'deterministic',
      verificationLayer: 'L1_deterministic',
      anchor: makeDocLevelAnchor(lw.slice(0, 120)),
      explanation: lw,
      evidenceRefs: [],
      suggestedQueries: [],
      rewriteOptions: [],
      createdAt: now,
    });
  }

  // Surface explicit unsupported-domain guard (e.g. legal arbitration filings, P1-3 / AC-08)
  if (genreResult.unsupportedDomainNotice) {
    pushDeduped({
      id: makeAnnotationId('rule:unsupported-domain-guard', firstTextDoc?.path ?? 'document', 1, genreResult.purpose ?? 'domain'),
      ruleId: 'rule:unsupported-domain-guard',
      title: `适用范围提示：${genreResult.purposeLabel ?? '特殊专业文书'}（仅完成基础算术与结构校验）`,
      marginNote: '🛡️ 超出离线核验主适用范围：不替代专业人工判断',
      status: 'unknown',
      severity: 'info',
      category: 'epistemic',
      origin: 'deterministic',
      verificationLayer: 'L1_deterministic',
      anchor: makeDocLevelAnchor(genreResult.purposeLabel ?? '适用范围提示'),
      explanation: genreResult.unsupportedDomainNotice,
      evidenceRefs: [],
      suggestedQueries: [],
      rewriteOptions: [],
      createdAt: now,
    });
  }

  // Attach any pre-existing exoskeleton patches
  const patches: ExoskeletonPatch[] = [...(options.existingPatches ?? [])];
  for (const patch of patches) {
    if (patch.targetAnnotationId) {
      const targetAnn = deduped.find((a) => a.id === patch.targetAnnotationId);
      if (targetAnn) targetAnn.patchId = patch.id;
    }
  }

  // Honest PASS Guard (P0-5 / AC-05):
  // Never emit a silent comforting PASS on a substantive document that has 0 grounded verified claims
  // and 0 actionable findings (e.g., all citations unverified offline, or complex doc outside rule patterns).
  const totalTextChars = sortedDocs
    .filter((d) => d.kind !== 'image')
    .reduce((acc, d) => acc + d.normalizedText.trim().length, 0);
  const totalSentencesCount = sortedDocs
    .filter((d) => d.kind !== 'image')
    .reduce((acc, d) => acc + d.sentences.length, 0);
  const preActionableCount = deduped.filter((a) => a.status !== 'verified').length;
  const preGroundedVerifiedCount = deduped.filter(
    (a) => a.status === 'verified' && a.sourceState !== 'cited_unverified' && a.citationVerified !== false
  ).length;
  const preCitedPendingCount = deduped.filter(
    (a) => a.status === 'verified' && (a.sourceState === 'cited_unverified' || a.citationVerified === false)
  ).length;

  if (
    totalTextChars >= 60 &&
    totalSentencesCount >= 2 &&
    preActionableCount === 0 &&
    preGroundedVerifiedCount === 0 &&
    !options.verifyLive
  ) {
    const guardExplanation =
      preCitedPendingCount > 0
        ? `全文检测到 ${preCitedPendingCount} 处引用形式，但尚未执行联网来源核验（cited_unverified）。为防止把“仅附出处形式”误判为“已证实通过”，离线模式下保留为「建议复核」，请点击「联网查证来源」或人工核对原文。`
        : '当前离线确定性规则在该材料中未检出硬冲突，但也未找到可回溯的本地/公开实证出处（0 条已核实依据）。为防止“未覆盖却误报通过”，结论保守保持为「建议复核」，请结合人工专业判断或补充对照基准文件。';
    pushDeduped({
      id: makeAnnotationId('rule:coverage-insufficiency-guard', firstTextDoc?.path ?? 'document', 1, 'zero-grounded'),
      ruleId: 'rule:coverage-insufficiency-guard',
      title:
        preCitedPendingCount > 0
          ? '引用尚未联网核验（不能仅凭引用格式签发通过）'
          : '零核实依据覆盖提醒（未检出硬伤不等于内容已证实）',
      marginNote:
        preCitedPendingCount > 0
          ? '🔎 仅附出处未联网核验：请开启「联网查证来源」后再定论'
          : '🔎 0 条已核实依据：未发现硬伤不代表全文可靠，建议人工把关',
      status: 'unknown',
      severity: 'info',
      category: 'epistemic',
      origin: 'deterministic',
      verificationLayer: 'L1_deterministic',
      anchor: makeDocLevelAnchor(guardExplanation.slice(0, 90)),
      explanation: guardExplanation,
      evidenceRefs: [],
      suggestedQueries: [],
      rewriteOptions: [],
      createdAt: now,
    });
  }

  const scholarSummary = buildScholarSummary({
    profileId: resolvedProfileId,
    docs: sortedDocs,
    genreResult,
    annotations: deduped,
    sources: sourceEvaluations,
    exemptedLiterarySentences: totalExemptedLiterary,
  });

  const { counts, verdict, verdictSummary } = computeCountsAndVerdict(deduped);

  // Build honest, mandatory Coverage & Blindspot declaration (plain-language wording aligned with V0.4 UI)
  const checkedScopes: string[] = [
    `本地自动核算与规则检查：文体与用途识别（${genreResult.genreLabel}${genreResult.purposeLabel ? ` · ${genreResult.purposeLabel}` : ''}${genreResult.rhetoricExemptionActive ? ' · 已保护纯文学修辞' : ''}）、来源可靠度初评、引文与证据编号闭环、表格/利润/比率/列表算术验算与文内前后一致检查（共覆盖 ${textDocsCount} 份文本文档）`,
  ];
  if (textDocsCount >= 2) {
    checkedScopes.push(`跨文件口径一致性比对（覆盖 ${textDocsCount} 份文本文档的共享表格主键、核心指标与完工状态）`);
  }
  if (imageForensics.length > 0) {
    checkedScopes.push(`图片元数据读取（PNG/EXIF/XMP/IPTC/C2PA 容器声明提取，覆盖 ${imageForensics.length} 张图片；未执行 CA 证书密码学验签）`);
  }
  if (hasBaselineDocs || (options.customRedlines?.length ?? 0) > 0) {
    checkedScopes.push('权威基准红线回扫与多文件口径一致性对照');
  }

  const uncheckedBlindSpots: string[] = [];
  for (const lw of options.loadWarnings ?? []) {
    uncheckedBlindSpots.push(lw);
  }
  if (genreResult.unsupportedDomainNotice) {
    uncheckedBlindSpots.push(genreResult.unsupportedDomainNotice);
  }
  if (!options.verifyLive && !options.byok?.enableWebGrounding) {
    uncheckedBlindSpots.push('尚未执行免费公开库联网查证：文内文献/DOI/网页链接仅完成离线结构与来源初评，点击「联网查证来源」即可免配置核查公开学术库（含撤稿检测）与链接存活。');
  }
  if (!options.byok?.apiKey) {
    uncheckedBlindSpots.push('未连接可选 AI 辅助模型：未执行深层语义交叉推理与隐性语境压力测试（可在右上角「AI 辅助设置」按需开启）。');
  }
  if (imageForensics.length > 0) {
    uncheckedBlindSpots.push('图片仅完成元数据声明提取，未执行 C2PA CA 证书链密码学验签与像素级画面语义审图。');
  }
  if (!hasBaselineDocs) {
    uncheckedBlindSpots.push('未附带对照基准文件（如立项母本/规范原典），本次仅基于当前材料内部自洽与来源完整度进行审校。');
  }
  if (missingRefs.length > 0) {
    uncheckedBlindSpots.push(
      `发现 ${missingRefs.length} 处指向包外缺失文档/文件的引用（如 ${missingRefs
        .slice(0, 3)
        .map((r) => r.ref)
        .join('、')}），相关外部依赖未能核验。`
    );
  }

  // Pick primary display document (prefer non-baseline deliverable or first document)
  const primaryInput =
    documents.find((d) => (d.tier ?? parseDocument(d).tier) === 'tier3_summary') ??
    documents.find((d) => (d.tier ?? parseDocument(d).tier) === 'tier2_deliverable') ??
    documents[0];
  const primaryParsed = parsedDocs.find((p) => p.path === primaryInput?.path);

  const activeTasks: ReviewTaskId[] =
    options.tasks && options.tasks.length > 0
      ? [...new Set(options.tasks)]
      : recommendTasksForProfile(resolvedProfileId, {
          hasMultipleDocs: documents.length > 1,
          hasImages: imageDocs.length > 0,
        });

  let report: InspectionReport = {
    schemaVersion: '0.4.0',
    toolVersion: '0.4.1',
    reportId: `rep_${stableHash(`${now}:${documents.map((d) => d.path).join('|')}`)}`,
    generatedAt: now,
    mode: options.mode,
    workflow: options.mode === 'full' ? 'project_audit' : 'quick_review',
    activeTasks,
    profile: {
      id: resolvedProfileId,
      name: profileObj.name,
      autoDetected,
      detectionReasons: autoDetect.reasons,
    },
    verdict,
    verdictSummary,
    counts,
    scholarSummary,
    sourceEvaluations,
    crossDocComparisons,
    primaryDocument: primaryInput
      ? {
          path: primaryInput.path,
          kind: primaryParsed?.kind ?? 'text',
          content: primaryParsed?.normalizedText ?? primaryInput.content,
          dataUrl: primaryInput.dataUrl,
          sourceUrl: primaryInput.sourceUrl,
          sourceAuthor: primaryInput.sourceAuthor,
          sourcePlatform: primaryInput.sourcePlatform,
        }
      : undefined,
    documents: sortedDocs.map((d) => ({
      path: d.path,
      kind: d.kind,
      tier: d.tier,
      lineCount: d.lines.length,
      charCount: d.normalizedText.length,
      sourceUrl: d.sourceUrl,
    })),
    annotations: deduped,
    imageForensics,
    patches,
    coverage: {
      checkedFiles: sortedDocs.map((d) => d.path),
      baselineFiles: sortedDocs.filter((d) => d.tier === 'tier0_baseline').map((d) => d.path),
      checkedScopes,
      uncheckedBlindSpots,
      missingExternalRefs: missingRefs,
      apiUsed: false,
      liveVerificationUsed: false,
      liveCheckedSources: 0,
      exemptedLiterarySentences: totalExemptedLiterary,
      rejectedUnanchoredLlmFindings: 0,
    },
    activeRules: activeRules.map((r) => ({
      id: r.id,
      name: r.name,
      enabled: r.enabled,
      category: r.category,
    })),
  };

  // Optional Stage 4: L2 Opt-in Live Public Registry Verification (zero API key!)
  if (options.verifyLive) {
    yield { type: 'stage_started', stage: 'live_verification', payload: { sources: sourceEvaluations.length } };
    report = await runLiveSourceVerification(report, documents);
    yield {
      type: 'stage_completed',
      stage: 'live_verification',
      payload: { checked: report.coverage.liveCheckedSources },
    };
  }

  // Optional Stage 5: Horizontal Decision Engine Triage (pluggable ProbabilisticTriageAdapter)
  if (options.decisionAdapter) {
    yield {
      type: 'stage_started',
      stage: 'decision_triage',
      payload: {
        provider: options.decisionAdapter.provider,
        modelId: options.decisionAdapter.modelId,
      },
    };
    const pdfBytesByPath = new Map<string, { bytes: Uint8Array; pageCount?: number }>();
    for (const doc of documents) {
      if (doc.kind === 'pdf' && doc.bytes) {
        pdfBytesByPath.set(doc.path, {
          bytes: doc.bytes,
          pageCount: doc.pageStarts?.length || undefined,
        });
      }
    }
    const triaged = await runDecisionTriageOnReport(report, sortedDocs, options.decisionAdapter, {
      pdfBytesByPath,
      thresholds: options.decisionThresholds,
    });
    report = triaged.report;
    for (const w of triaged.warnings) {
      yield { type: 'warning', stage: 'decision_triage', payload: { message: w } };
    }
    yield {
      type: 'stage_completed',
      stage: 'decision_triage',
      payload: {
        evaluated: report.decisionTriage?.totalClaimsEvaluated ?? 0,
        escalatedToL4: report.decisionTriage?.escalatedToL4ClaimIds.length ?? 0,
        deterministicOverrides: report.decisionTriage?.deterministicOverrides ?? 0,
      },
    };
  }

  yield { type: 'report_ready', payload: report };
  return report;
}

export async function inspectDocuments(
  documents: InputDocument[],
  options: InspectionOptions
): Promise<InspectionReport> {
  const gen = inspectDocumentsStream(documents, options);
  let step = await gen.next();
  while (!step.done) {
    step = await gen.next();
  }
  return step.value;
}
