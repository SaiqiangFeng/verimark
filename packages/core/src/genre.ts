import type { DocumentGenre, DocumentPurpose, ParsedDocument, ProfileId, SentenceRegister } from './types.js';

export interface GenreDetectionResult {
  genre: DocumentGenre;
  genreLabel: string;
  rhetoricExemptionActive: boolean;
  reasons: string[];
  purpose?: DocumentPurpose;
  purposeLabel?: string;
  unsupportedDomainNotice?: string;
}

export interface DocumentPurposeResult {
  purpose: DocumentPurpose;
  purposeLabel: string;
  unsupportedDomainNotice?: string;
  reasons: string[];
}

const GENRE_LABELS: Record<DocumentGenre, string> = {
  hard_fact_report: '硬事实 / 数据报表体裁',
  academic_paper: '学术论文 / 课题作业体裁',
  opinion_commentary: '观点评论 / 深度专栏体裁',
  literary_creative: '文学散文 / 艺术创作体裁',
  technical_spec: '技术规格 / 工程文档体裁',
};

const PURPOSE_LABELS: Record<DocumentPurpose, string> = {
  general: '通用文稿',
  legal_dispute: '法律争议 / 仲裁与证据文书（仅限算术与编号核对）',
  news_public: '新闻报道 / 公共资讯体裁',
  financial_report: '财务经营 / 业务汇报体裁',
  academic_research: '学术论文 / 科研资料体裁',
  creative_outline: '创意脚本 / 设定总纲体裁',
  software_spec: '技术规格 / 软件工程文档',
};

export function getGenreLabel(genre: DocumentGenre): string {
  return GENRE_LABELS[genre];
}

/**
 * Detects real-world document purpose independently of file extension so rules do not get
 * mechanically misapplied (e.g. treating a labor arbitration filing like an academic paper).
 */
export function detectDocumentPurpose(docs: ParsedDocument[]): DocumentPurposeResult {
  const combined = docs
    .filter((d) => d.kind !== 'image')
    .map((d) => `${d.path}\n${d.normalizedText.slice(0, 8000)}`)
    .join('\n');

  const legalMatches = [
    /劳动(?:人事)?争议仲裁|仲裁申请书|仲裁委员会/,
    /民事起诉状|起诉状|答辩状|代理词|判决书/,
    /(?:^|\n)\s*申请人[：:\s]|被申请人[：:\s]|原告[：:\s]|被告[：:\s]/,
    /仲裁请求|诉讼请求|经济补偿金|违法解除|双倍工资/,
    /证据目录|证据清单|证据\s*[一二三四五六七八九十\d]+/,
    /《(?:中华人民共和国)?(?:劳动合同法|劳动法|民法典|民事诉讼法|社会保险法)》/,
  ].filter((re) => re.test(combined));

  if (legalMatches.length >= 2) {
    return {
      purpose: 'legal_dispute',
      purposeLabel: PURPOSE_LABELS.legal_dispute,
      unsupportedDomainNotice:
        '识别为法律争议/仲裁类文书（以内部证据目录为核心）：VeriMark 当前仅核对显式金额加总、基数前后一致与证据编号闭环，不审查法律请求是否成立、法条适用是否正确或证据效力，亦不把当事人日期/金额机械标为“缺外部学术链接”；法律判断请交专业律师或仲裁机构。',
      reasons: [`命中 ${legalMatches.length} 项法律争议与证据目录特征`],
    };
  }

  const newsMatches = [
    /新华社|中新社|路透社|美联社|彭博社|AP\s*News|Reuters|Bloomberg|本报讯|记者|新闻稿|Press\s*Release/i,
    /知情人士(?:称|透露)|消息人士(?:称|透露)|据外媒报道|据媒体报道|官方发布会上|新闻发言人/,
    /发自|电\s*（|讯\s*（|快讯|深度报道/,
  ].filter((re) => re.test(combined));

  if (newsMatches.length >= 1) {
    return {
      purpose: 'news_public',
      purposeLabel: PURPOSE_LABELS.news_public,
      reasons: [`命中 ${newsMatches.length} 项新闻与公共报道特征（启用事实与修辞严格分离）`],
    };
  }

  if (/(?:营收|毛利|净利润|财务摘要|资产负债|现金流|季度汇报|同比|环比|预算表)/.test(combined)) {
    return {
      purpose: 'financial_report',
      purposeLabel: PURPOSE_LABELS.financial_report,
      reasons: ['命中财务与经营汇报核心指标'],
    };
  }

  if (/(?:摘要|Abstract|参考文献|References|doi:\s*10\.|arXiv:\d{4})/i.test(combined)) {
    return {
      purpose: 'academic_research',
      purposeLabel: PURPOSE_LABELS.academic_research,
      reasons: ['命中学术论文结构与文献标识'],
    };
  }

  if (/(?:SPEC-\d+|package\.json|README\.md|CLI|API|TypeScript)/i.test(combined)) {
    return {
      purpose: 'software_spec',
      purposeLabel: PURPOSE_LABELS.software_spec,
      reasons: ['命中软件工程与规格文档标识'],
    };
  }

  if (/(?:创作总纲|分集大纲|分镜|世界观母本|集数|剧本|人设)/.test(combined)) {
    return {
      purpose: 'creative_outline',
      purposeLabel: PURPOSE_LABELS.creative_outline,
      reasons: ['命中创作总纲/分集脚本结构'],
    };
  }

  return {
    purpose: 'general',
    purposeLabel: PURPOSE_LABELS.general,
    reasons: ['常规中文/英文文稿'],
  };
}

/**
 * Classifies document genre transparently so literary/artistic rhetoric is not
 * mechanically flagged as factual hallucination, while preventing news reports and
 * factual claims from hiding behind over-broad rhetoric exemptions.
 */
export function detectDocumentGenre(
  docs: ParsedDocument[],
  profileId: ProfileId,
  explicitGenre?: DocumentGenre | 'auto',
  disableLiteraryExemption = false
): GenreDetectionResult {
  const purposeInfo = detectDocumentPurpose(docs);

  if (explicitGenre && explicitGenre !== 'auto') {
    const exempt =
      !disableLiteraryExemption &&
      (explicitGenre === 'literary_creative' || explicitGenre === 'opinion_commentary');
    return {
      genre: explicitGenre,
      genreLabel: GENRE_LABELS[explicitGenre],
      rhetoricExemptionActive: exempt,
      reasons: ['由用户手动指定文体与修辞宽容度'],
      purpose: purposeInfo.purpose,
      purposeLabel: purposeInfo.purposeLabel,
      unsupportedDomainNotice: purposeInfo.unsupportedDomainNotice,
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

  if (purposeInfo.purpose === 'legal_dispute') {
    scores.hard_fact_report += 6;
    reasons.hard_fact_report.push('检测到法律争议/仲裁文书，保持事实与算术核验严谨性（已关闭学术外链误报）');
  } else if (purposeInfo.purpose === 'news_public') {
    scores.hard_fact_report += 5;
    reasons.hard_fact_report.push('检测到新闻/公共资讯体裁，禁止用文学修辞豁免覆盖事实主张');
  }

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

  if (/(同比|环比|营收|毛利|净利润|毛利率|GMV|DAU|KPI|OKR|季度汇报|财务报表|财务摘要|统计口径|样本量|置信区间)/i.test(combined)) {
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

  // Note: AIGC historical docudrama scripts or delivery master outlines still require strict checks!
  if (profileId === 'aigc-creative' && /(史载|排雷|黑名单|考据|LOCKED|终审定稿|验收通过|交付总纲|总纲)/.test(combined)) {
    scores.hard_fact_report += 5;
    reasons.hard_fact_report.push('检测到考据红线或工程交付总纲标记，维持严格事实核验');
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
    !disableLiteraryExemption &&
    purposeInfo.purpose !== 'news_public' &&
    purposeInfo.purpose !== 'legal_dispute' &&
    (best === 'literary_creative' || best === 'opinion_commentary');

  return {
    genre: best,
    genreLabel: GENRE_LABELS[best],
    rhetoricExemptionActive,
    reasons:
      reasons[best].length > 0
        ? reasons[best]
        : ['默认按观点/通用文章体裁处理，严格区隔可证伪事实与纯文学修辞'],
    purpose: purposeInfo.purpose,
    purposeLabel: purposeInfo.purposeLabel,
    unsupportedDomainNotice: purposeInfo.unsupportedDomainNotice,
  };
}

const HARD_FACT_SIGNAL =
  /(?:公元前?\s*\d{2,4}\s*年|(?:19|20)\d{2}\s*年|\d+(?:\.\d+)?%|\d{1,3}(?:,\d{3})+|\d+\s*\/\s*\d+\s*(?:集|项|条|个)|\bdoi:\s*10\.\d{4}|arXiv:\d{4}|据(?:统计|史料|财报|官方|消息人士|知情人士|最新研究|网传|报道|不完全统计|悉|说|传)|研究表明|数据显示|最新研究|知情人士称|消息人士透露|业内普遍认为|有人认为|营收|毛利|净利润|同比增长|环比|第[一二三四五六七八九十\d]+条|效率提升|价值归零|零风险|零误差|全面替代|全面采用|100%|百分之百|全绿|全量通过|零穿帮)/i;

const LITERARY_RHETORIC_SIGNAL =
  /(?:仿佛|宛如|犹如|恍若|如同.*一般|像极了|像一场|一辈子|漫天|娓娓道来|心头一震|眼眶湿润|千帆过尽|人间烟火|诗意|隐喻|象征着|戏称|调侃|开个玩笑|夸张地说|心里其实明白|月色|暮色|夜色沉沉|刺破海雾|屏住了呼吸|寒风中|守夜人|钢铁巨兽)/;

const OPINION_MARKER_SIGNAL =
  /(?:我认为|笔者认为|在我看来|或许|也许|可能意味着|某种程度上|值得警惕的是|从长远看|归根结底|本质上是一种|in my view|arguably|I believe)/i;

/**
 * Classifies an individual sentence's epistemic register so hard fact checks run
 * strictly on falsifiable factual claims and anonymous attributions, while respecting
 * pure literary/artistic metaphors (including in feature news reports) without ever
 * exempting verifiable factual assertions or quantitative hyperbole.
 */
export function classifySentenceRegister(text: string, genre: DocumentGenre): SentenceRegister {
  const trimmed = text.trim();
  if (trimmed.length < 6 || /^#{1,6}\s+|^\|[-:\s|]+\|$/.test(trimmed)) {
    return 'structural_meta';
  }

  // Hard factual assertions, quantitative hyperbole, and source attributions ALWAYS stay verifiable!
  if (HARD_FACT_SIGNAL.test(trimmed)) {
    return 'factual_claim';
  }

  // Pure metaphors / emotional imagery with ZERO hard factual claims get sentence-level artistic protection
  // (works for literary essays, commentary, AND literary passages inside feature journalism like R04!)
  if (LITERARY_RHETORIC_SIGNAL.test(trimmed)) {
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
