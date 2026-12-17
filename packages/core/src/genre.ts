import type { DocumentGenre, ParsedDocument, ProfileId, SentenceRegister } from './types.js';

export interface GenreDetectionResult {
  genre: DocumentGenre;
  genreLabel: string;
  rhetoricExemptionActive: boolean;
  reasons: string[];
}

const GENRE_LABELS: Record<DocumentGenre, string> = {
  hard_fact_report: '硬事实 / 数据报表体裁',
  academic_paper: '学术论文 / 课题作业体裁',
  opinion_commentary: '观点评论 / 深度专栏体裁',
  literary_creative: '文学散文 / 艺术创作体裁',
  technical_spec: '技术规格 / 工程文档体裁',
};

export function getGenreLabel(genre: DocumentGenre): string {
  return GENRE_LABELS[genre];
}

/**
 * Classifies document genre transparently so literary/artistic rhetoric is not
 * mechanically flagged as factual hallucination.
 */
export function detectDocumentGenre(
  docs: ParsedDocument[],
  profileId: ProfileId,
  explicitGenre?: DocumentGenre | 'auto',
  disableLiteraryExemption = false
): GenreDetectionResult {
  if (explicitGenre && explicitGenre !== 'auto') {
    const exempt =
      !disableLiteraryExemption &&
      (explicitGenre === 'literary_creative' || explicitGenre === 'opinion_commentary');
    return {
      genre: explicitGenre,
      genreLabel: GENRE_LABELS[explicitGenre],
      rhetoricExemptionActive: exempt,
      reasons: ['由用户手动指定文体与修辞宽容度'],
    };
  }

  const combined = docs
    .filter((d) => d.kind !== 'image')
    .map((d) => d.normalizedText.slice(0, 6000))
    .join('\n');

  const scores: Record<DocumentGenre, number> = {
    hard_fact_report: 0,
    academic_paper: 0,
    opinion_commentary: 1,
    literary_creative: 0,
    technical_spec: 0,
  };
  const reasons: Record<DocumentGenre, string[]> = {
    hard_fact_report: [],
    academic_paper: [],
    opinion_commentary: [],
    literary_creative: [],
    technical_spec: [],
  };

  if (profileId === 'academic-homework') {
    scores.academic_paper += 4;
    reasons.academic_paper.push('当前启用「学术论文与作业」模板');
  } else if (profileId === 'executive-report' || profileId === 'research-dossier') {
    scores.hard_fact_report += 4;
    reasons.hard_fact_report.push('当前启用数据/研报审查模板');
  } else if (profileId === 'software-delivery') {
    scores.technical_spec += 5;
    reasons.technical_spec.push('当前启用「软件与开源项目交付」模板');
  }

  if (/(摘要|Abstract|参考文献|References|关键词|Keywords|引言|方法论|实验结果|doi:\s*10\.)/i.test(combined)) {
    scores.academic_paper += 4;
    reasons.academic_paper.push('包含学术论文结构标记（摘要/参考文献/DOI）');
  }

  if (/(同比|环比|营收|毛利率|GMV|DAU|KPI|OKR|季度汇报|财务报表|统计口径|样本量|置信区间)/i.test(combined)) {
    scores.hard_fact_report += 4;
    reasons.hard_fact_report.push('包含经营指标/统计报表术语');
  }

  if (/(SPEC-\d+|CLI|API|TypeScript|package\.json|README\.md|Webhook|SDK)/i.test(combined)) {
    scores.technical_spec += 4;
    reasons.technical_spec.push('包含工程规格与代码接口标识');
  }

  // Literary / poetic / essay / fiction markers
  const literaryHits = combined.match(
    /(散文|随笔|小说|诗歌|影评|书评|第一人称|月色|暮色|微风|宛如|仿佛|恍若|像一场|岁月|记忆深处|窗外|夜雨|独白|镜头缓缓|淡入|淡出|抒情)/g
  );
  if (literaryHits && literaryHits.length >= 3) {
    scores.literary_creative += Math.min(7, literaryHits.length);
    reasons.literary_creative.push(`检测到密集文学意象与抒情/叙事笔法（${literaryHits.length} 处信号）`);
  }

  // Commentary / opinion column markers
  const opinionHits = combined.match(
    /(我认为|在我看来|笔者认为|值得反思的是|某种意义上|换句话说|或许我们应该|这背后折射出|专栏|评论)/g
  );
  if (opinionHits && opinionHits.length >= 2) {
    scores.opinion_commentary += Math.min(5, opinionHits.length + 1);
    reasons.opinion_commentary.push(`检测到明确作者视角与评论论证标记（${opinionHits.length} 处）`);
  }

  // Note: AIGC historical docudrama scripts still require strict historical baseline checks,
  // so only exempt pure creative prose when NOT governed by historical redline rules.
  if (profileId === 'aigc-creative' && /(史载|排雷|黑名单|考据|LOCKED)/.test(combined)) {
    scores.hard_fact_report += 5;
    reasons.hard_fact_report.push('检测到历史考据与设定红线约束，维持严格事实核验');
  }

  let best: DocumentGenre = 'opinion_commentary';
  let maxScore = -1;
  for (const g of Object.keys(scores) as DocumentGenre[]) {
    if (scores[g] > maxScore) {
      maxScore = scores[g];
      best = g;
    }
  }

  const rhetoricExemptionActive =
    !disableLiteraryExemption && (best === 'literary_creative' || best === 'opinion_commentary');

  return {
    genre: best,
    genreLabel: GENRE_LABELS[best],
    rhetoricExemptionActive,
    reasons:
      reasons[best].length > 0
        ? reasons[best]
        : ['默认按观点/通用文章体裁处理，区隔可证伪事实与修辞表达'],
  };
}

const HARD_FACT_SIGNAL =
  /(?:公元前?\s*\d{2,4}\s*年|(?:19|20)\d{2}\s*年|\d+(?:\.\d+)?%|\d{2,}(?:,\d{3})+|\bdoi:\s*10\.\d{4}|arXiv:\d{4}|据(?:统计|史料|财报|官方)|研究表明|数据显示|营收|同比增长|环比|第[一二三四五六七八九十\d]+条)/i;

const LITERARY_RHETORIC_SIGNAL =
  /(?:仿佛|宛如|犹如|恍若|如同.*一般|像极了|像一场|一辈子|漫天|娓娓道来|心头一震|眼眶湿润|千帆过尽|人间烟火|诗意|隐喻|象征着|戏称|调侃|开个玩笑|夸张地说)/;

const OPINION_MARKER_SIGNAL =
  /(?:我认为|笔者认为|在我看来|或许|也许|可能意味着|某种程度上|值得警惕的是|从长远看|归根结底|本质上是一种|in my view|arguably|I believe)/i;

/**
 * Classifies an individual sentence's epistemic register so hard fact checks run
 * only on falsifiable factual claims, respecting artistic expression & transparent opinion.
 */
export function classifySentenceRegister(text: string, genre: DocumentGenre): SentenceRegister {
  const trimmed = text.trim();
  if (trimmed.length < 6 || /^#{1,6}\s+|^\|[-:\s|]+\|$/.test(trimmed)) {
    return 'structural_meta';
  }

  // Hard factual assertions (numbers, dates, DOIs, explicit source attribution) ALWAYS stay verifiable!
  if (HARD_FACT_SIGNAL.test(trimmed)) {
    return 'factual_claim';
  }

  // In literary or commentary genres, clear metaphors/emotional imagery get artistic exemption
  if ((genre === 'literary_creative' || genre === 'opinion_commentary') && LITERARY_RHETORIC_SIGNAL.test(trimmed)) {
    return 'rhetoric_literary';
  }

  if (OPINION_MARKER_SIGNAL.test(trimmed)) {
    return 'opinion_argument';
  }

  if (genre === 'literary_creative') {
    return 'rhetoric_literary';
  }

  return 'factual_claim';
}
