import { buildDeterministicRewrites } from './actions.js';
import {
  calibersCompatible,
  cleanFinancialLabel,
  extractFinancialCaliber,
  extractPeriodTag,
  extractUnitFromLabel,
  parseMeasuredNumber,
  type FinancialCaliber,
  type MeasuredNumber,
} from './financial-forensics.js';
import { buildTextAnchor, stableHash } from './parser.js';
import type {
  AnnotationItem,
  CrossDocumentComparisonItem,
  ParsedDocument,
  RuleDefinition,
} from './types.js';

/**
 * Package D: Structured Cross-Document Consistency Engine (RWBV-1.1-RECT-02 §6)
 * - Builds normalized fact tuples across BOTH tables AND prose in all documents:
 *   (entity, canonicalMetric, value/date/status, unit, period, caliber, version, definition, citedFile)
 * - Enforces §6.2 equivalence pre-checks BEFORE asserting conflict so period differences (R03 / D-CROSS-02),
 *   tax/caliber differences (D-CROSS-03), version differences (D-CROSS-04), event-vs-disclosure dates (D-CROSS-05),
 *   and same-name different-definition metrics (D-CROSS-09) are NEVER falsely flagged as contradictions.
 * - Outputs all 8 mandatory §6.4 forensic fields on every cross-document conflict.
 */

export interface CrossDocFact {
  filePath: string;
  docTier: ParsedDocument['tier'];
  line: number;
  sourceKind: 'table' | 'prose';
  entity: string;
  rawEntity: string;
  canonicalMetric: string;
  metricLabel: string;
  rawMetric: string;
  valueKind: 'number' | 'date' | 'status';
  measured?: MeasuredNumber;
  dateIso?: string;
  dateRole?: 'event' | 'disclosure' | 'launch' | 'deadline' | 'generic';
  statusPolarity?: 'done_active' | 'pending_blocked';
  rawValue: string;
  period?: string;
  caliber: FinancialCaliber;
  versionTag?: string;
  definitionTag?: string;
  citedFileHint?: string;
  excerpt: string;
}

interface MetricAliasSpec {
  canonical: string;
  label: string;
  synonyms: RegExp;
  valueKind: 'number' | 'date';
  dateRole?: CrossDocFact['dateRole'];
}

const METRIC_ALIAS_SPECS: MetricAliasSpec[] = [
  {
    canonical: 'gross_margin',
    label: '毛利率',
    synonyms: /(?:综合毛利率|主营业务毛利率|毛利率|gross\s*margin)/i,
    valueKind: 'number',
  },
  {
    canonical: 'net_margin',
    label: '净利率',
    synonyms: /(?:销售净利率|净利润率|净利率|利润率|net\s*margin)/i,
    valueKind: 'number',
  },
  {
    canonical: 'revenue',
    label: '营业收入/营收',
    synonyms: /(?:营业总收入|主营业务收入|营业收入|销售收入|总收入|总营收|营收|销售额|total\s*revenue|revenue)/i,
    valueKind: 'number',
  },
  {
    canonical: 'cost',
    label: '营业成本/成本',
    synonyms: /(?:营业总成本|主营业务成本|营业成本|总成本|销售成本|直接成本)/i,
    valueKind: 'number',
  },
  {
    canonical: 'gross_profit',
    label: '毛利',
    synonyms: /(?:毛利润|毛利额|毛利|gross\s*profit)/i,
    valueKind: 'number',
  },
  {
    canonical: 'net_profit',
    label: '净利润/利润',
    synonyms: /(?:归母净利润|净利润|营业利润|利润总额|净利|利润|net\s*profit|net\s*income)/i,
    valueKind: 'number',
  },
  {
    canonical: 'budget',
    label: '预算/合同金额',
    synonyms: /(?:项目总预算|总预算|项目预算|模块预算|预算总额|预算金额|预算|总投资|合同总额|合同金额|签约额|金额)/i,
    valueKind: 'number',
  },
  {
    canonical: 'active_users',
    label: '活跃用户数',
    synonyms: /(?:活跃用户总数|活跃用户数|活跃用户|active\s*users?)/i,
    valueKind: 'number',
  },
  {
    canonical: 'customers',
    label: '客户/用户数',
    synonyms: /(?:客户总数|签约客户数|付费客户数|客户数|用户总数|用户数|注册用户数)/i,
    valueKind: 'number',
  },
  {
    canonical: 'headcount',
    label: '团队人数/样本总量',
    synonyms: /(?:团队总人数|员工总数|总人数|样本总量|受访总人数|总样本量)/i,
    valueKind: 'number',
  },
  {
    canonical: 'unit_price',
    label: '单价/报价',
    synonyms: /(?:客单价|单价|售价|报价|unit\s*price)/i,
    valueKind: 'number',
  },
  {
    canonical: 'episodes',
    label: '项目总集数/总期数',
    synonyms: /(?:总集数|全剧集数|本季集数|总期数)/i,
    valueKind: 'number',
  },
  {
    canonical: 'word_count',
    label: '文档总字数',
    synonyms: /(?:总字数|纯汉字总量)/i,
    valueKind: 'number',
  },
  {
    canonical: 'launch_date',
    label: '上线/交付日期',
    synonyms: /(?:上线日期|上线时间|发布日期|交付日期|截止日期|验收日期|launch\s*date)/i,
    valueKind: 'date',
    dateRole: 'launch',
  },
  {
    canonical: 'event_date',
    label: '事件发生日期',
    synonyms: /(?:发生日期|发生时间|事故日期|签署日期|签约日期|成立日期|开工日期)/i,
    valueKind: 'date',
    dateRole: 'event',
  },
  {
    canonical: 'disclosure_date',
    label: '披露/公告日期',
    synonyms: /(?:披露日期|披露时间|公告日期|公布日期|通报日期|发布公告日期)/i,
    valueKind: 'date',
    dateRole: 'disclosure',
  },
];

function makeCrossId(ruleId: string, filePath: string, line: number, tag: string): string {
  return `ann_${stableHash(`${ruleId}:${filePath}:${line}:${tag.slice(0, 56)}`)}`;
}

function normalizeEntity(raw: string): string {
  const cleaned = raw
    .replace(/\*\*/g, '')
    .replace(/`/g, '')
    .replace(/^(?:本|该|我司|本公司|公司|项目)\s*/, '')
    .replace(/(?:模块|子系统|系统|项目组|部门|区域|地区|分公司|事业部)$/g, '')
    .replace(/[\s：:（）()]/g, '')
    .toLowerCase();
  return cleaned || '__DOC__';
}

function extractVersionTag(filePath: string, text: string): string | undefined {
  const combined = `${filePath} ${text}`;
  const vNum = combined.match(/\b[vV](\d+(?:\.\d+)?)\b/);
  if (vNum) return `v${vNum[1]}`;
  if (/(?:终稿|定稿|最终版|最新版|修订版|更新版|final|revised)/i.test(combined)) return 'final';
  if (/(?:初稿|草稿|旧版|历史版|原始版|一稿|draft|old)/i.test(combined)) return 'draft';
  const revNum = combined.match(/第([一二三四五1-5])版/);
  if (revNum) return `rev${revNum[1]}`;
  return undefined;
}

function extractDefinitionTag(text: string): string | undefined {
  if (/\bDAU\b|日活|日活跃/i.test(text)) return 'DAU_daily';
  if (/\bMAU\b|月活|月活跃/i.test(text)) return 'MAU_monthly';
  if (/\bWAU\b|周活|周活跃/i.test(text)) return 'WAU_weekly';
  if (/付费(?:用户|客户)/.test(text)) return 'paid_only';
  if (/注册(?:用户|客户)/.test(text)) return 'registered_all';
  if (/仅含自营|自营口径/.test(text)) return 'self_operated';
  if (/含第三方|全平台口径|GMV口径/i.test(text)) return 'platform_gmv';
  if (/含研发|含期权/.test(text)) return 'incl_rd';
  if (/不含研发|不含期权/.test(text)) return 'excl_rd';
  const explicitDef = text.match(/(?:口径定义为|定义为|按[「“"]([^」”"]{2,14})[」”"]口径|（([^）]{2,14}(?:口径|定义|仅含|不含))）)/);
  if (explicitDef) {
    return (explicitDef[1] ?? explicitDef[2] ?? explicitDef[0]).trim();
  }
  return undefined;
}

function parseChineseDate(raw: string): string | undefined {
  const ymd = raw.match(/((?:19|20)\d{2})\s*[年\-/.]\s*(\d{1,2})\s*[月\-/.]\s*(\d{1,2})\s*日?/);
  if (ymd) {
    return `${ymd[1]}-${ymd[2].padStart(2, '0')}-${ymd[3].padStart(2, '0')}`;
  }
  const ym = raw.match(/((?:19|20)\d{2})\s*[年\-/.]\s*(\d{1,2})\s*月/);
  if (ym) {
    return `${ym[1]}-${ym[2].padStart(2, '0')}`;
  }
  return undefined;
}

function classifyCanonicalMetric(rawHeaderOrLabel: string): MetricAliasSpec | undefined {
  const clean = cleanFinancialLabel(rawHeaderOrLabel);
  for (const spec of METRIC_ALIAS_SPECS) {
    if (spec.synonyms.test(clean)) return spec;
  }
  return undefined;
}

function extractCitedFileHint(line: string, allDocPaths: string[], selfPath: string): string | undefined {
  // Check explicit mention of another document's filename or stem or Chinese title after 引用/据/见/根据
  const hasCiteCue = /(?:据|根据|引用|引自|见|详见|摘自|对照|源自)/.test(line);
  if (!hasCiteCue) return undefined;

  for (const p of allDocPaths) {
    if (p === selfPath) continue;
    const base = p.split('/').pop() ?? p;
    const stem = base.replace(/\.[^.]+$/, '');
    if (line.includes(base) || (stem.length >= 2 && line.includes(stem))) {
      return p;
    }
  }
  // Also match Chinese doc title 《...》 against first heading of other docs
  const bookTitle = line.match(/《([^》]{2,32})》/)?.[1];
  if (bookTitle) return bookTitle;
  return undefined;
}

function formatEightFieldCrossDocEvidence(params: {
  fileA: string;
  lineA: number;
  fileB: string;
  lineB: number;
  entity: string;
  metric: string;
  scopeAndPeriod: string;
  diff: string;
  basis: string;
  sufficiency: string;
}): string {
  return [
    `【文件 A】${params.fileA} #L${params.lineA}`,
    `【文件 B】${params.fileB} #L${params.lineB}`,
    `【对比对象】${params.entity}`,
    `【对比指标】${params.metric}`,
    `【统计口径与期间】${params.scopeAndPeriod}`,
    `【具体差异】${params.diff}`,
    `【判断依据】${params.basis}`,
    `【证据充分性】${params.sufficiency}`,
  ].join('；');
}

function isSpecOrChangelogDoc(path: string): boolean {
  return /(?:changelog|traceability|spec-?v?\d|principles|readme\.md|audit-report)/i.test(path);
}

/**
 * Extracts structured cross-document facts (metrics, dates, entity statuses, explicit cross-file quotes)
 * from both tables and prose sentences across a document.
 */
export function extractCrossDocFacts(
  doc: ParsedDocument,
  allDocPaths: string[]
): CrossDocFact[] {
  const facts: CrossDocFact[] = [];
  if (doc.kind === 'image' || doc.kind === 'json') return facts;

  const docHeadText = doc.lines.slice(0, 6).join(' ');
  const docVersion = extractVersionTag(doc.path, docHeadText);
  const docPeriod = extractPeriodTag(`${doc.path} ${docHeadText}`);
  const docCaliber = extractFinancialCaliber(docHeadText);

  const getHeading = (lineNum: number) => {
    for (let i = Math.min(doc.lines.length - 1, lineNum - 1); i >= 0; i--) {
      const t = doc.lines[i].trim();
      if (/^#{1,6}\s+/.test(t)) return t.replace(/^#{1,6}\s+/, '').trim();
    }
    return '';
  };

  // 1. Extract structured facts from Markdown & CSV tables
  for (const row of doc.tableRows) {
    const rawKey = (row.cells[0] ?? '').trim();
    if (!rawKey || /^(?:合计|总计|小计|汇总|total|sum|指标|项目|编号|id|name)$/i.test(cleanFinancialLabel(rawKey))) {
      continue;
    }
    const heading = getHeading(row.line);
    const rowVersion = extractVersionTag(doc.path, `${heading} ${rawKey}`) ?? docVersion;
    const rowCal = extractFinancialCaliber(`${docHeadText} ${heading} ${rawKey}`);
    const rowUnitFallback = extractUnitFromLabel(rawKey);
    const rowDef = extractDefinitionTag(`${heading} ${row.cells.join(' ')}`);

    // Detect if this table is row-oriented (col 0 = metric name like "营业收入", col 1..N = periods/values)
    const rowAsMetric = classifyCanonicalMetric(rawKey);
    if (rowAsMetric && row.headers.length >= 2) {
      for (let c = 1; c < row.cells.length; c++) {
        const header = row.headers[c] ?? '';
        if (/(?:备注|说明|来源|note|desc)/i.test(header)) continue;
        const cell = (row.cells[c] ?? '').trim();
        if (!cell) continue;
        const colPeriod = extractPeriodTag(header) ?? rowCal.period ?? docPeriod;
        const colCal = extractFinancialCaliber(`${header} ${rawKey}`);
        const mergedCal: FinancialCaliber = {
          tax: colCal.tax ?? rowCal.tax ?? docCaliber.tax,
          consolidation: colCal.consolidation ?? rowCal.consolidation ?? docCaliber.consolidation,
          accounting: colCal.accounting ?? rowCal.accounting ?? docCaliber.accounting,
          period: colPeriod,
        };
        const unit = extractUnitFromLabel(header) || rowUnitFallback;
        const measured = parseMeasuredNumber(cell, unit);
        if (measured) {
          facts.push({
            filePath: doc.path,
            docTier: doc.tier,
            line: row.line,
            sourceKind: 'table',
            entity: '__DOC__',
            rawEntity: '整体/主体',
            canonicalMetric: rowAsMetric.canonical,
            metricLabel: rowAsMetric.label,
            rawMetric: cleanFinancialLabel(rawKey),
            valueKind: 'number',
            measured,
            rawValue: `${cell}${unit && !cell.includes(unit) ? unit : ''}`,
            period: colPeriod,
            caliber: mergedCal,
            versionTag: rowVersion,
            definitionTag: extractDefinitionTag(`${header} ${rawKey}`) ?? rowDef,
            excerpt: row.cells.join(' | ').slice(0, 140),
          });
        }
      }
      continue;
    }

    // Columnar table (col 0 = Entity, col 1..N = Metrics / Status / Dates)
    const entityNorm = normalizeEntity(rawKey);
    for (let c = 1; c < row.cells.length; c++) {
      const header = row.headers[c] ?? '';
      const cell = (row.cells[c] ?? '').trim();
      if (!header || !cell) continue;
      if (/(?:坐标|备注|说明|描述|摘要|负责人|owner|note|desc)/i.test(header)) continue;

      const colPeriod = extractPeriodTag(header) ?? extractPeriodTag(rawKey) ?? rowCal.period ?? docPeriod;
      const colCal = extractFinancialCaliber(`${header} ${cell}`);
      const mergedCal: FinancialCaliber = {
        tax: colCal.tax ?? rowCal.tax ?? docCaliber.tax,
        consolidation: colCal.consolidation ?? rowCal.consolidation ?? docCaliber.consolidation,
        accounting: colCal.accounting ?? rowCal.accounting ?? docCaliber.accounting,
        period: colPeriod,
      };
      const defTag = extractDefinitionTag(`${header} ${cell}`) ?? rowDef;

      // Status column
      if (/(?:状态|进度|结论|验收|status)/i.test(header)) {
        const isDone = /(?:已完成|全部完成|已上线|已验收|验收通过|正常运行|已发布|已批准|通过)/.test(cell) && !/(?:未|待|部分|延期|阻塞|暂停|驳回)/.test(cell);
        const isPending = /(?:未完成|未上线|延期|阻塞|待整改|进行中|暂停|搁置|驳回|未通过|部分完成|风险)/.test(cell);
        if (isDone || isPending) {
          facts.push({
            filePath: doc.path,
            docTier: doc.tier,
            line: row.line,
            sourceKind: 'table',
            entity: entityNorm,
            rawEntity: cleanFinancialLabel(rawKey),
            canonicalMetric: 'entity_status',
            metricLabel: '对象状态',
            rawMetric: cleanFinancialLabel(header),
            valueKind: 'status',
            statusPolarity: isDone ? 'done_active' : 'pending_blocked',
            rawValue: cell,
            period: colPeriod,
            caliber: mergedCal,
            versionTag: rowVersion,
            definitionTag: defTag,
            excerpt: row.cells.join(' | ').slice(0, 140),
          });
        }
        continue;
      }

      // Date column
      const dateIso = parseChineseDate(cell);
      const spec = classifyCanonicalMetric(header);
      if (dateIso) {
        facts.push({
          filePath: doc.path,
          docTier: doc.tier,
          line: row.line,
          sourceKind: 'table',
          entity: entityNorm,
          rawEntity: cleanFinancialLabel(rawKey),
          canonicalMetric: spec?.canonical ?? `col:${cleanFinancialLabel(header).toLowerCase()}`,
          metricLabel: spec?.label ?? cleanFinancialLabel(header),
          rawMetric: cleanFinancialLabel(header),
          valueKind: 'date',
          dateIso,
          dateRole: spec?.dateRole ?? 'generic',
          rawValue: cell,
          period: colPeriod,
          caliber: mergedCal,
          versionTag: rowVersion,
          definitionTag: defTag,
          excerpt: row.cells.join(' | ').slice(0, 140),
        });
        continue;
      }

      // Numeric column
      const colUnit = extractUnitFromLabel(header) || rowUnitFallback;
      const measured = parseMeasuredNumber(cell, colUnit);
      if (measured) {
        facts.push({
          filePath: doc.path,
          docTier: doc.tier,
          line: row.line,
          sourceKind: 'table',
          entity: entityNorm,
          rawEntity: cleanFinancialLabel(rawKey),
          canonicalMetric: spec?.canonical ?? `col:${cleanFinancialLabel(header).toLowerCase()}`,
          metricLabel: spec?.label ?? cleanFinancialLabel(header),
          rawMetric: cleanFinancialLabel(header),
          valueKind: 'number',
          measured,
          rawValue: `${cell}${colUnit && !cell.includes(colUnit) ? colUnit : ''}`,
          period: colPeriod,
          caliber: mergedCal,
          versionTag: rowVersion,
          definitionTag: defTag,
          excerpt: row.cells.join(' | ').slice(0, 140),
        });
      }
    }
  }

  // 2. Extract structured facts from Prose sentences (numbers, dates, entity statuses, explicit cross-file quotes)
  const tableLines = new Set(doc.tableRows.map((r) => r.line));
  for (const s of doc.sentences) {
    if (s.isTableHeader || tableLines.has(s.lineStart)) continue;
    const text = s.text;
    // Skip prohibition / comparison meta-sentences
    if (/(?:严禁|禁止|并非|不是|调整为|变更为|上调至|下调至|由.*增至|vs)/i.test(text)) continue;

    const heading = getHeading(s.lineStart);
    const lineVersion = extractVersionTag(doc.path, `${heading} ${text}`) ?? docVersion;
    const lineCal = extractFinancialCaliber(`${docHeadText} ${heading} ${text}`);
    const linePeriod = extractPeriodTag(text) ?? extractPeriodTag(heading) ?? docPeriod;
    const lineDef = extractDefinitionTag(`${heading} ${text}`);
    const citedHint = extractCitedFileHint(text, allDocPaths, doc.path);

    // 2a. Named numeric metrics in prose (with optional entity prefix)
    const proseMetricRe =
      /(?:([\u4e00-\u9fa5A-Za-z0-9_-]{2,12}?)(?:模块|产品|区域|项目|业务线|部门)?(?:的)?)?(综合毛利率|主营业务毛利率|毛利率|净利率|净利润率|营业总收入|主营业务收入|营业收入|总营收|销售收入|总收入|营收|销售额|营业成本|总成本|毛利润|毛利额|毛利|归母净利润|净利润|营业利润|利润总额|项目总预算|总预算|项目预算|模块预算|预算总额|预算金额|预算|总投资|合同总额|合同金额|签约额|活跃用户总数|活跃用户数|活跃用户|客户总数|客户数|用户总数|用户数|团队总人数|员工总数|总人数|样本总量|客单价|单价|售价|报价|总集数|总期数|总字数)(?:（([^）]{1,16})）)?(?:\s*(?:为|达|达到|约|约合|共计|共计约|共计为|是|[：:])\s*|\s+)([¥￥$]?\s*-?\d+(?:,\d{3})*(?:\.\d+)?)\s*(亿元|万元|千元|亿美元|万美元|美元|人民币|元|万|亿|%|％|人|名|家|户|个|集|期|字)/gi;

    let pm: RegExpExecArray | null;
    while ((pm = proseMetricRe.exec(text)) !== null) {
      const rawPrefix = (pm[1] ?? '').trim();
      const rawMetric = pm[2].trim();
      const parenQual = pm[3] ?? '';
      const rawNum = pm[4].trim();
      const rawUnit = pm[5].trim();
      const matchStart = pm.index;
      const localSlice = text.slice(Math.max(0, matchStart - 26), Math.min(text.length, matchStart + pm[0].length + 24));
      if (/(?:已完成|仅完成|还差|剩余|其中|单集|部分|计划新增)/.test(localSlice)) continue;

      const spec = classifyCanonicalMetric(rawMetric);
      if (!spec) continue;
      const measured = parseMeasuredNumber(`${rawNum}${rawUnit}`);
      if (!measured) continue;

      // Clean entity prefix: discard generic time/discourse words like "2026年Q1公司", "本季度", "据报告"
      const cleanedPrefix = rawPrefix
        .replace(/^(?:据|根据|截至|在|于|到|目前|当前|本季度|本年度|今年|去年|同期|该|此|公司|本公司|我司|上表|下表|报告中|文件中|其中)+/, '')
        .replace(/^(?:19|20)\d{2}年?(?:Q[1-4]|第[一二三四]季度|上半年|下半年|\d{1,2}月)?/i, '')
        .replace(/^(?:公司|本公司|项目|全剧|本季|整体)/, '')
        .trim();
      const isGenericEntity =
        !cleanedPrefix ||
        cleanedPrefix.length < 2 ||
        /^(?:公司|本公司|我们|项目|产品|整体|全司|同期|当期|报告|文档|汇总|合计|预计|实际|累计|年度|季度|月度)$/.test(cleanedPrefix);
      const entityNorm = isGenericEntity ? '__DOC__' : normalizeEntity(cleanedPrefix);
      const rawEntity = isGenericEntity ? '整体/主体' : cleanedPrefix;

      const localCal = extractFinancialCaliber(`${localSlice} ${parenQual}`);
      const localPeriod = extractPeriodTag(localSlice) ?? linePeriod;
      const localDef = extractDefinitionTag(`${localSlice} ${parenQual}`) ?? lineDef;

      facts.push({
        filePath: doc.path,
        docTier: doc.tier,
        line: s.lineStart,
        sourceKind: 'prose',
        entity: entityNorm,
        rawEntity,
        canonicalMetric: spec.canonical,
        metricLabel: spec.label,
        rawMetric,
        valueKind: 'number',
        measured,
        rawValue: `${rawNum}${rawUnit}`,
        period: localPeriod,
        caliber: {
          tax: localCal.tax ?? lineCal.tax ?? docCaliber.tax,
          consolidation: localCal.consolidation ?? lineCal.consolidation ?? docCaliber.consolidation,
          accounting: localCal.accounting ?? lineCal.accounting ?? docCaliber.accounting,
          period: localPeriod,
        },
        versionTag: lineVersion,
        definitionTag: localDef,
        citedFileHint: citedHint,
        excerpt: text.slice(0, 140),
      });
    }

    // 2b. Named dates in prose (distinguishing event date vs disclosure date vs launch/deadline date — D-CROSS-05!)
    const proseDateRe =
      /(?:([\u4e00-\u9fa5A-Za-z0-9_-]{2,10}?)(?:模块|项目|事件|合同)?(?:的)?)?(上线日期|上线时间|发布日期|交付日期|截止日期|验收日期|发生日期|发生时间|事故日期|签署日期|签约日期|披露日期|披露时间|公告日期|公布日期)[：:为定于在系\s]*((?:19|20)\d{2}\s*[年\-/.]\s*\d{1,2}\s*[月\-/.]\s*\d{1,2}\s*日?|(?:19|20)\d{2}\s*年\s*\d{1,2}\s*月)/g;
    let dm: RegExpExecArray | null;
    while ((dm = proseDateRe.exec(text)) !== null) {
      const rawPrefix = (dm[1] ?? '').trim();
      const rawMetric = dm[2].trim();
      const rawDate = dm[3].trim();
      const dateIso = parseChineseDate(rawDate);
      const spec = classifyCanonicalMetric(rawMetric);
      if (!dateIso || !spec) continue;
      const cleanedPrefix = rawPrefix
        .replace(/^(?:本|该|项目|公司|事件|合同|正式|计划|最终|实际)/, '')
        .trim();
      const isGeneric = !cleanedPrefix || cleanedPrefix.length < 2 || /^(?:计划|预计|实际|最终|正式|原定|定为)$/.test(cleanedPrefix);
      facts.push({
        filePath: doc.path,
        docTier: doc.tier,
        line: s.lineStart,
        sourceKind: 'prose',
        entity: isGeneric ? '__DOC__' : normalizeEntity(cleanedPrefix),
        rawEntity: isGeneric ? '整体/主体' : cleanedPrefix,
        canonicalMetric: spec.canonical,
        metricLabel: spec.label,
        rawMetric,
        valueKind: 'date',
        dateIso,
        dateRole: spec.dateRole,
        rawValue: rawDate,
        period: linePeriod,
        caliber: lineCal,
        versionTag: lineVersion,
        definitionTag: lineDef,
        citedFileHint: citedHint,
        excerpt: text.slice(0, 140),
      });
    }

    // 2c. Named entity status in prose (D-CROSS-06: e.g. "支付网关模块目前已顺利上线并通过验收" vs "支付网关：延期阻塞")
    const statusRe =
      /([\u4e00-\u9fa5A-Za-z0-9_-]{2,12}?)(?:模块|子系统|系统|项目|功能|服务|接口|平台)(?:[^。；\n]{0,20}?)(已顺利上线|已正式上线|已上线|已通过验收|通过验收|已验收|已全部完成|已完成交付|正常运行|延期阻塞|延期|阻塞|未上线|尚未上线|未完成|已暂停|暂停开发|已被驳回|验收未通过|待整改)/g;
    let sm: RegExpExecArray | null;
    while ((sm = statusRe.exec(text)) !== null) {
      const rawEntity = sm[1].replace(/^(?:该|本|目前|当前|此外|另外|以及|其中)/, '').trim();
      const rawStatus = sm[2].trim();
      if (rawEntity.length < 2 || /(?:计划|拟|预计|如果|若)/.test(text.slice(Math.max(0, sm.index - 10), sm.index + sm[0].length))) {
        continue;
      }
      const isDone = /(?:已顺利上线|已正式上线|已上线|已通过验收|通过验收|已验收|已全部完成|已完成交付|正常运行)/.test(rawStatus);
      facts.push({
        filePath: doc.path,
        docTier: doc.tier,
        line: s.lineStart,
        sourceKind: 'prose',
        entity: normalizeEntity(rawEntity),
        rawEntity,
        canonicalMetric: 'entity_status',
        metricLabel: '对象状态',
        rawMetric: '状态',
        valueKind: 'status',
        statusPolarity: isDone ? 'done_active' : 'pending_blocked',
        rawValue: rawStatus,
        period: linePeriod,
        caliber: lineCal,
        versionTag: lineVersion,
        definitionTag: lineDef,
        citedFileHint: citedHint,
        excerpt: text.slice(0, 140),
      });
    }
  }

  return facts;
}

/**
 * Runs Package D structured cross-document consistency verification across 2+ text documents.
 */
export function runStructuredCrossDocChecks(
  parsedDocs: ParsedDocument[],
  existingComparisons: CrossDocumentComparisonItem[],
  rule: RuleDefinition,
  now: string
): { annotations: AnnotationItem[]; extraComparisons: CrossDocumentComparisonItem[] } {
  const annotations: AnnotationItem[] = [];
  const extraComparisons: CrossDocumentComparisonItem[] = [];

  const textDocs = parsedDocs.filter((d) => d.kind !== 'image' && d.kind !== 'json');
  if (textDocs.length < 2) return { annotations, extraComparisons };

  // Skip running prose cross-doc numeric matching across pure software-delivery spec/changelog pairs
  // (those are verified by SPEC traceability rules; historical version notes intentionally mention past metrics)
  const nonMetaDocs = textDocs.filter((d) => !isSpecOrChangelogDoc(d.path));
  const candidateDocs = nonMetaDocs.length >= 2 ? nonMetaDocs : textDocs;
  const allPaths = candidateDocs.map((d) => d.path);
  const docByPath = new Map(candidateDocs.map((d) => [d.path, d]));

  const allFacts: CrossDocFact[] = [];
  for (const doc of candidateDocs) {
    allFacts.push(...extractCrossDocFacts(doc, allPaths));
  }

  const emittedPairs = new Set<string>();
  const makeAnchor = (doc: ParsedDocument, lineNum: number, fallback: string) => {
    const lineStr = doc.lines[lineNum - 1] ?? fallback;
    const charIdx = Math.max(0, doc.normalizedText.indexOf(lineStr));
    return buildTextAnchor(
      doc.path,
      doc.normalizedText,
      doc.lines,
      0,
      charIdx,
      charIdx + lineStr.length,
      lineStr.trim() || fallback
    );
  };

  // Group facts by (entity, canonicalMetric) across different files
  const grouped = new Map<string, CrossDocFact[]>();
  for (const f of allFacts) {
    const key = `${f.entity}::${f.canonicalMetric}`;
    const arr = grouped.get(key) ?? [];
    arr.push(f);
    grouped.set(key, arr);
  }

  for (const [, group] of grouped.entries()) {
    const distinctFiles = new Set(group.map((g) => g.filePath));
    if (distinctFiles.size < 2) continue;

    // Pairwise compare first representative per (file, period, version, caliber, definition) across distinct files
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        const a = group[i];
        const b = group[j];
        if (a.filePath === b.filePath) continue;
        if (a.valueKind !== b.valueKind) continue;

        const pairKey = [
          `${a.filePath}:${a.line}`,
          `${b.filePath}:${b.line}`,
          a.canonicalMetric,
        ]
          .sort()
          .join('|');
        if (emittedPairs.has(pairKey)) continue;

        // Determine whether values actually differ
        let valuesDiffer = false;
        let diffSummary = '';

        if (a.valueKind === 'number' && a.measured && b.measured) {
          // Incompatible unit groups (e.g., USD vs CNY or count vs percent) -> skip direct numeric conflict unless explicit
          const groups = new Set([a.measured.unitGroup, b.measured.unitGroup].filter((g) => g !== 'plain'));
          if (groups.size > 1) continue;
          const tol = Math.max(0.01, Math.min(Math.abs(a.measured.normalizedValue), Math.abs(b.measured.normalizedValue)) * 0.002);
          if (Math.abs(a.measured.normalizedValue - b.measured.normalizedValue) > tol) {
            valuesDiffer = true;
            diffSummary = `${a.rawValue} vs ${b.rawValue}`;
          }
        } else if (a.valueKind === 'date' && a.dateIso && b.dateIso) {
          // D-CROSS-05: Event date vs Disclosure date -> NOT a conflict!
          if (
            (a.dateRole === 'event' && b.dateRole === 'disclosure') ||
            (a.dateRole === 'disclosure' && b.dateRole === 'event')
          ) {
            continue;
          }
          if (a.dateIso !== b.dateIso) {
            valuesDiffer = true;
            diffSummary = `${a.rawValue}（${a.dateIso}）vs ${b.rawValue}（${b.dateIso}）`;
          }
        } else if (a.valueKind === 'status' && a.statusPolarity && b.statusPolarity) {
          if (a.statusPolarity !== b.statusPolarity) {
            valuesDiffer = true;
            diffSummary = `「${a.rawValue}」vs「${b.rawValue}」`;
          }
        }

        if (!valuesDiffer) continue;

        // --- §6.2 Equivalence Pre-Checks BEFORE Asserting Conflict ---

        // 1. D-CROSS-02 & R03: Different period (e.g. Annual vs Quarterly, 2025 vs 2026) -> NOT a conflict!
        if (a.period && b.period && a.period !== b.period) {
          continue;
        }

        // 2. D-CROSS-09: Same metric name, explicit different definition (e.g. DAU vs MAU) -> MUST NOT force-merge or judge as conflict!
        if (a.definitionTag && b.definitionTag && a.definitionTag !== b.definitionTag) {
          emittedPairs.add(pairKey);
          const targetDoc = docByPath.get(b.filePath)!;
          annotations.push({
            id: makeCrossId(rule.id, b.filePath, b.line, `xdef-${a.canonicalMetric}-${a.definitionTag}-${b.definitionTag}`),
            ruleId: rule.id,
            title: `跨文件同名指标定义不同（未强行合并）：「${a.metricLabel}」（${a.definitionTag} vs ${b.definitionTag}）`,
            marginNote: `ℹ️ 同名不同定义（不判冲突）：${a.filePath} 为 ${a.definitionTag}，此处为 ${b.definitionTag}`,
            status: 'inference',
            severity: 'info',
            category: 'consistency',
            origin: 'deterministic',
            verificationLayer: 'L1_deterministic',
            anchor: makeAnchor(targetDoc, b.line, b.excerpt),
            explanation: formatEightFieldCrossDocEvidence({
              fileA: a.filePath,
              lineA: a.line,
              fileB: b.filePath,
              lineB: b.line,
              entity: a.rawEntity,
              metric: `${a.rawMetric} / ${b.rawMetric}`,
              scopeAndPeriod: `期间：${a.period ?? b.period ?? '未注明'}；定义：${a.definitionTag} vs ${b.definitionTag}`,
              diff: diffSummary,
              basis: '两处指标虽名称相同，但显式定义了不同统计口径/含义，按规则不得强行合并为数值冲突',
              sufficiency: '定义不等价，不构成实质数值冲突（仅供参考）',
            }),
            evidenceRefs: [{ label: `对照文件：${a.filePath} #L${a.line}`, kind: 'baseline_doc', target: a.filePath, line: a.line, excerpt: a.excerpt }],
            suggestedQueries: [],
            rewriteOptions: [],
            createdAt: now,
          });
          continue;
        }

        // 3. D-CROSS-03: Tax / Consolidation / Accounting caliber difference (e.g. 含税 vs 不含税) -> Caliber Notice, NOT hard conflict!
        const calCheck = calibersCompatible(a.caliber, b.caliber);
        if (!calCheck.ok) {
          emittedPairs.add(pairKey);
          const targetDoc = docByPath.get(b.filePath)!;
          annotations.push({
            id: makeCrossId(rule.id, b.filePath, b.line, `xcal-${a.canonicalMetric}-${calCheck.reason}`),
            ruleId: rule.id,
            title: `跨文件统计口径差异提示：「${a.metricLabel}」（${calCheck.reason}）`,
            marginNote: `ℹ️ 口径差异（${calCheck.reason}）：${a.rawValue} vs ${b.rawValue}，建议核对换算关系`,
            status: 'inference',
            severity: 'medium',
            category: 'consistency',
            origin: 'deterministic',
            verificationLayer: 'L1_deterministic',
            anchor: makeAnchor(targetDoc, b.line, b.excerpt),
            explanation: formatEightFieldCrossDocEvidence({
              fileA: a.filePath,
              lineA: a.line,
              fileB: b.filePath,
              lineB: b.line,
              entity: a.rawEntity,
              metric: `${a.rawMetric} / ${b.rawMetric}`,
              scopeAndPeriod: `${calCheck.reason}；期间：${a.period ?? b.period ?? '同期/未注明'}`,
              diff: diffSummary,
              basis: `识别到明确口径限定差异（${calCheck.reason}），故不直接判定为实质算术矛盾`,
              sufficiency: '口径不同，建议核实税率/合并抵销换算是否一致',
            }),
            evidenceRefs: [{ label: `对照文件：${a.filePath} #L${a.line}`, kind: 'baseline_doc', target: a.filePath, line: a.line, excerpt: a.excerpt }],
            suggestedQueries: [],
            rewriteOptions: [],
            createdAt: now,
          });
          continue;
        }

        // 4. D-CROSS-04: Explicit Version difference (old version v1/初稿 vs new version v2/终稿) -> Version Diff Notice!
        if (a.versionTag && b.versionTag && a.versionTag !== b.versionTag) {
          emittedPairs.add(pairKey);
          const targetDoc = docByPath.get(b.filePath)!;
          annotations.push({
            id: makeCrossId(rule.id, b.filePath, b.line, `xver-${a.canonicalMetric}-${a.versionTag}-${b.versionTag}`),
            ruleId: rule.id,
            title: `跨文件版本演进差异：「${a.metricLabel}」（${a.versionTag} ${a.rawValue} → ${b.versionTag} ${b.rawValue}）`,
            marginNote: `ℹ️ 版本差异（${a.versionTag} vs ${b.versionTag}）：请确认最新生效版本`,
            status: 'inference',
            severity: 'medium',
            category: 'consistency',
            origin: 'deterministic',
            verificationLayer: 'L1_deterministic',
            anchor: makeAnchor(targetDoc, b.line, b.excerpt),
            explanation: formatEightFieldCrossDocEvidence({
              fileA: a.filePath,
              lineA: a.line,
              fileB: b.filePath,
              lineB: b.line,
              entity: a.rawEntity,
              metric: `${a.rawMetric} / ${b.rawMetric}`,
              scopeAndPeriod: `版本：${a.versionTag} vs ${b.versionTag}；期间：${a.period ?? b.period ?? '未注明'}`,
              diff: diffSummary,
              basis: '两份文件带有不同版本标记，数值变化可能属于正常修订更新，而非同版自相矛盾',
              sufficiency: '识别为版本差异，建议明确下游引用以哪个版本为准',
            }),
            evidenceRefs: [{ label: `旧/对照版本：${a.filePath} #L${a.line} (${a.versionTag})`, kind: 'baseline_doc', target: a.filePath, line: a.line, excerpt: a.excerpt }],
            suggestedQueries: [],
            rewriteOptions: [],
            createdAt: now,
          });
          continue;
        }

        // 5. Substantive Conflict (D-CROSS-01, D-CROSS-06, D-CROSS-07, D-CROSS-08, M01-M04)!
        emittedPairs.add(pairKey);
        const isExplicitQuoteMismatch =
          Boolean(b.citedFileHint && (a.filePath.includes(b.citedFileHint) || b.citedFileHint.includes(a.filePath.replace(/\.[^.]+$/, '')))) ||
          Boolean(a.citedFileHint && (b.filePath.includes(a.citedFileHint) || a.citedFileHint.includes(b.filePath.replace(/\.[^.]+$/, ''))));
        const quotingFact =
          b.citedFileHint && (a.filePath.includes(b.citedFileHint) || b.citedFileHint.includes(a.filePath.replace(/\.[^.]+$/, '')))
            ? b
            : a.citedFileHint && (b.filePath.includes(a.citedFileHint) || a.citedFileHint.includes(b.filePath.replace(/\.[^.]+$/, '')))
              ? a
              : b;
        const sourceFact = quotingFact === b ? a : b;
        const targetDoc = docByPath.get(quotingFact.filePath)!;

        const isStatusConflict = a.valueKind === 'status';
        const isAliasLink = a.rawMetric !== b.rawMetric && !isStatusConflict;
        const annId = makeCrossId(rule.id, quotingFact.filePath, quotingFact.line, `xconflict-${a.entity}-${a.canonicalMetric}`);

        const isBothTables = sourceFact.sourceKind === 'table' && quotingFact.sourceKind === 'table';
        const title = isExplicitQuoteMismatch
          ? `跨文件引用数据错配：「${quotingFact.filePath}」引用「${sourceFact.filePath}」的「${a.metricLabel}」数值不一致（引写 ${quotingFact.rawValue} ≠ 源文件 ${sourceFact.rawValue}）`
          : isStatusConflict
            ? `跨文件对象状态矛盾：「${a.rawEntity}」（${sourceFact.filePath} 记为「${sourceFact.rawValue}」vs ${quotingFact.filePath} 记为「${quotingFact.rawValue}」）`
            : `${isBothTables ? '跨文件表格口径不一致' : '跨文件口径冲突'}：「${a.rawEntity === '整体/主体' ? a.metricLabel : `${a.rawEntity} · ${a.metricLabel}`}」${isAliasLink ? `（${sourceFact.rawMetric}↔${quotingFact.rawMetric}）` : ''}（${sourceFact.rawValue} vs ${quotingFact.rawValue}）`;

        const marginNote = isExplicitQuoteMismatch
          ? `⚡ 跨文件引错：源文件 ${sourceFact.filePath} 写 ${sourceFact.rawValue}，此处引写 ${quotingFact.rawValue}`
          : isStatusConflict
            ? `⚡ 跨文件状态冲突：「${a.rawEntity}」在 ${sourceFact.filePath} 为「${sourceFact.rawValue}」，此处为「${quotingFact.rawValue}」`
            : `⚡ 跨文件数值冲突：${sourceFact.filePath} 写 ${sourceFact.rawValue}，此处写 ${quotingFact.rawValue}`;

        const basis = isExplicitQuoteMismatch
          ? `文件「${quotingFact.filePath}」显式引用了「${sourceFact.filePath}」，但引用数值（${quotingFact.rawValue}）与被引用文件原始记录（${sourceFact.rawValue}）不一致`
          : isStatusConflict
            ? `同一对象「${a.rawEntity}」在两份文件中分别处于对立状态（${sourceFact.rawValue} vs ${quotingFact.rawValue}）`
            : `两份文件对同一对象「${a.rawEntity}」的同一指标「${a.metricLabel}」${isAliasLink ? `（同义指标名「${sourceFact.rawMetric}」与「${quotingFact.rawMetric}」已对齐）` : ''}在相同期间与兼容口径下给出矛盾值`;

        annotations.push({
          id: annId,
          ruleId: rule.id,
          title,
          marginNote,
          status: 'conflict',
          severity: isExplicitQuoteMismatch ? 'blocker' : 'high',
          category: 'consistency',
          origin: 'deterministic',
          verificationLayer: 'L1_deterministic',
          anchor: makeAnchor(targetDoc, quotingFact.line, quotingFact.excerpt),
          explanation: formatEightFieldCrossDocEvidence({
            fileA: sourceFact.filePath,
            lineA: sourceFact.line,
            fileB: quotingFact.filePath,
            lineB: quotingFact.line,
            entity: a.rawEntity,
            metric: isAliasLink ? `${sourceFact.rawMetric} ↔ ${quotingFact.rawMetric}（规范指标：${a.metricLabel}）` : a.metricLabel,
            scopeAndPeriod: `期间：${a.period ?? b.period ?? '未显式差异（按同期比对）'}；口径：兼容`,
            diff: `${sourceFact.rawValue} vs ${quotingFact.rawValue}`,
            basis,
            sufficiency: '证据充分（关键比较条件：对象、指标、单位量纲、期间、口径与版本均一致或等价）',
          }),
          evidenceRefs: [
            {
              label: `对照文件：${sourceFact.filePath} #L${sourceFact.line}（${sourceFact.rawMetric}: ${sourceFact.rawValue}）`,
              kind: 'baseline_doc',
              target: sourceFact.filePath,
              line: sourceFact.line,
              excerpt: sourceFact.excerpt,
            },
          ],
          suggestedQueries: [],
          rewriteOptions: buildDeterministicRewrites(
            quotingFact.excerpt,
            'baseline_conflict',
            `与 ${sourceFact.filePath} #L${sourceFact.line}（${sourceFact.rawValue}）核对并统一「${a.metricLabel}」口径`
          ),
          createdAt: now,
        });

        const matchingCmp = existingComparisons.find(
          (cm) => cm.topic.includes(a.rawEntity) && !cm.targetAnnotationId
        );
        if (matchingCmp) {
          matchingCmp.status = 'diverged';
          matchingCmp.targetAnnotationId = annId;
        } else {
          extraComparisons.push({
            id: `cmp_xd_${extraComparisons.length + 1}`,
            kind: 'cross_doc_metric',
            topic: `跨文件「${a.rawEntity === '整体/主体' ? a.metricLabel : `${a.rawEntity} · ${a.metricLabel}`}」`,
            status: 'diverged',
            summary: `${sourceFact.filePath}（L${sourceFact.line}: ${sourceFact.rawValue}）与 ${quotingFact.filePath}（L${quotingFact.line}: ${quotingFact.rawValue}）存在实质分歧。`,
            targetAnnotationId: annId,
            entries: [
              {
                filePath: sourceFact.filePath,
                tier: sourceFact.docTier,
                line: sourceFact.line,
                value: sourceFact.rawValue,
                excerpt: sourceFact.excerpt,
              },
              {
                filePath: quotingFact.filePath,
                tier: quotingFact.docTier,
                line: quotingFact.line,
                value: quotingFact.rawValue,
                excerpt: quotingFact.excerpt,
              },
            ],
          });
        }
      }
    }
  }

  return { annotations, extraComparisons };
}
