import type { AnnotationItem, ResearchQueryItem, RewriteOption } from './types.js';

/**
 * Extracts crisp search keywords from a claim so users can immediately launch
 * next-step verification even completely offline / without a paid search API.
 */
export function buildResearchQueries(quote: string, category: string): ResearchQueryItem[] {
  const cleaned = quote
    .replace(/[#*`>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  // Extract concrete entities: book titles, years, numbers, quoted phrases
  const entities: string[] = [];
  const bookMatches = cleaned.match(/《[^》]{1,24}》/g) ?? [];
  const yearMatches = cleaned.match(/(?:公元前?\s*\d{2,4}\s*年|(?:19|20)\d{2}\s*年?)/g) ?? [];
  const quoteMatches = cleaned.match(/[“"「]([^”"」]{2,20})[”"」]/g) ?? [];

  entities.push(...bookMatches, ...yearMatches, ...quoteMatches);
  const coreQuery =
    entities.length > 0
      ? `${entities.slice(0, 3).join(' ')} ${cleaned.slice(0, 28)}`.trim()
      : cleaned.slice(0, 48);

  const enc = encodeURIComponent(coreQuery);
  const items: ResearchQueryItem[] = [
    {
      label: 'T · 回溯一手原典（Google Scholar / DOI）',
      query: coreQuery,
      url: `https://scholar.google.com/scholar?q=${enc}`,
      sourceHint: 'SIFT · Trace：直查论文、学术专著或原始统计公报',
      siftStep: 'trace_original',
    },
    {
      label: 'F · 寻找独立交叉报道（OpenAlex / 跨源检索）',
      query: coreQuery,
      url: `https://openalex.org/works?page=1&filter=default.search:${enc}`,
      sourceHint: 'SIFT · Find Better Coverage：检查是否存在多个独立信源交叉印证，破除单一回声室',
      siftStep: 'find_coverage',
    },
  ];

  if (bookMatches.length > 0 || category === 'citation' || /史|朝|宋|唐|汉|清|元|明/.test(cleaned)) {
    const primaryBook = bookMatches[0]?.replace(/[《》]/g, '') ?? coreQuery;
    items.push({
      label: 'T · 古籍原典逐字核对（ctext）',
      query: primaryBook,
      url: `https://ctext.org/searchbooks.pl?if=gb&searchu=${encodeURIComponent(primaryBook)}`,
      sourceHint: 'SIFT · Trace：对照传世原典卷次字句，识别转引篡改',
      siftStep: 'trace_original',
    });
  } else {
    items.push({
      label: 'I · 核查信源背景与多方报道',
      query: coreQuery,
      url: `https://www.google.com/search?q=${enc}`,
      sourceHint: 'SIFT · Investigate：核实原始发布机构、利益披露与权威媒体跟进',
      siftStep: 'investigate_source',
    });
  }

  return items;
}

/**
 * Generates deterministic, non-destructive rewrite previews so users can safely
 * calibrate tone, add caveats, or align with baseline constraints even without BYOK API.
 */
export function buildDeterministicRewrites(
  quote: string,
  kind: 'unverified' | 'absolutist' | 'mind_reading' | 'baseline_conflict' | 'internal_conflict',
  baselineNote?: string
): RewriteOption[] {
  const original = quote.trim();
  const options: RewriteOption[] = [];

  if (kind === 'absolutist') {
    const softened = original
      .replace(/100%|百分之百/g, '绝大多数（待补具体口径）')
      .replace(/全部完成|已经全部/g, '已完成核心部分（尚余待确认项）')
      .replace(/零误差|完全没有|绝对没有/g, '在当前检查范围内未发现明显')
      .replace(/唯一一处|绝无仅有/g, '极具代表性的一处')
      .replace(/所有人都/g, '不少观察者/参与者')
      .replace(/\b(100%|always|never|guaranteed)\b/gi, (m) =>
        m.toLowerCase() === 'never' ? 'rarely (in tested cases)' : 'typically (within tested scope)'
      );
    options.push({
      strategy: 'downgrade_tone',
      label: '降级绝对化措辞（去夸张）',
      original,
      suggested: softened !== original ? softened : `${original}（注：仅限当前已核查样本范围）`,
      rationale: '将无边界的绝对断言收敛到可被现有材料支撑的范围，避免审阅时被反例一票推翻。',
      origin: 'deterministic',
    });
  }

  if (kind === 'mind_reading') {
    const softened = original
      .replace(/他?比谁都清楚[，,]?/g, '从现有记述来看，')
      .replace(/心里(?:其实|隐约|一直)?(?:清楚|明白|以为|想着|生怕)/g, '据现有材料推测可能倾向于')
      .replace(/(?:真|真心)?以为/g, '或许一度认为')
      .replace(/我?(?:后来|现在)(?:重读)?才(?:懂|明白|知道)[，,：:]?/g, '从今日视角重读可见，');
    options.push({
      strategy: 'downgrade_tone',
      label: '去读心术 / 显式标明推想语态',
      original,
      suggested: softened !== original ? softened : `据现有背景推测：${original}`,
      rationale: '将全知心理直断或说教总结改为可辨识的推断语态，严格区隔“事实”与“解读”。',
      origin: 'deterministic',
    });
  }

  if (kind === 'unverified') {
    const hedged = /^(?:据|一般认为|后世流传|待核)/.test(original)
      ? `${original} [待补一手出处]`
      : `据现有二手资料/通说，${original} [待补一手出处]`;
    options.push({
      strategy: 'add_caveat',
      label: '保留原句并加注「待补出处」边界',
      original,
      suggested: `${original}（注：具体年份/数据/引文尚待补充一手出处）`,
      rationale: '在暂不返工大改的前提下，明确向读者披露该硬断言尚未绑定原始依据。',
      origin: 'deterministic',
    });
    options.push({
      strategy: 'downgrade_tone',
      label: '降级为通说/转述语态',
      original,
      suggested: hedged,
      rationale: '在无法立即核实一手卷页或原始数据时，改用审慎转述语态降低事实风险。',
      origin: 'deterministic',
    });
  }

  if (kind === 'baseline_conflict' || kind === 'internal_conflict') {
    options.push({
      strategy: 'align_baseline',
      label: '按权威基准 / 自洽口径修订（建议稿）',
      original,
      suggested: baselineNote
        ? `【需对照基准修订】${original}\n→ 建议对齐：${baselineNote}`
        : `【需核对统一】${original}（与文内其他位置数值/设定存在不一致，建议统一口径）`,
      rationale: '标记出与权威基准或前文相冲突的具体内容；若暂不改动原稿，可一键转为非破坏性外骨骼补丁。',
      origin: 'deterministic',
    });
  }

  if (options.length === 0) {
    options.push({
      strategy: 'add_caveat',
      label: '添加限定说明',
      original,
      suggested: `${original}（待补充验证依据）`,
      rationale: '为该陈述附加清晰的适用范围或待核说明。',
      origin: 'deterministic',
    });
  }

  return options;
}

/**
 * Computes a simple word/character inline diff summary between original and suggested text.
 */
export function buildLineDiffPreview(original: string, suggested: string): string {
  return `- ${original}\n+ ${suggested}`;
}

/**
 * Helper to summarize an annotation's recommended next action label for UI cards.
 */
export function recommendNextStep(annotation: AnnotationItem): 'verify' | 'rewrite' | 'patch' {
  if (annotation.status === 'conflict') return 'patch';
  if (annotation.status === 'inference') return 'rewrite';
  if (annotation.status === 'unverified') return 'verify';
  return 'patch';
}
