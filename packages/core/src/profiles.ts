import type {
  InputDocument,
  InspectionProfile,
  ProfileDetectionResult,
  ProfileId,
  RuleDefinition,
} from './types.js';

function createBaseRules(): RuleDefinition[] {
  return [
    {
      id: 'rule:verified-citations',
      name: '出处绑定与信源层级标注（S0–S4）',
      description: '识别已附带链接、DOI、文献卷次或脚注的陈述并评定信源层级；未联网核验时诚实标为“已附出处·待核验”，绝不冒充已实证。',
      category: 'citation',
      defaultSeverity: 'info',
      enabled: true,
      minMode: 'lite',
    },
    {
      id: 'rule:bibliography-integrity',
      name: '参考文献闭环校验（防孤立/悬空引文）',
      description: '比对正文 [1]/[2] 引文编号与文末参考文献清单，精准揪出正文引用但文末查无此条的悬空或疑似 AI 编造编号。',
      category: 'citation',
      defaultSeverity: 'blocker',
      enabled: true,
      minMode: 'lite',
      llmInstruction: '核查所有正文引文与文末参考文献是否一一对应、是否存在张冠李戴或编造期刊/年份。',
    },
    {
      id: 'rule:unverified-dates-stats',
      name: '无出处硬断言（年代 / 精确数据 / 百分比）',
      description: '捕捉包含具体年份、精确统计数字、金额或百分比却缺少来源引用的可证伪陈述句（自动豁免文学修辞）。',
      category: 'citation',
      defaultSeverity: 'medium',
      enabled: true,
      minMode: 'lite',
      llmInstruction: '重点核查具体年份、数字指标、历史纪年是否存在来源缺失或明显事实错误。',
    },
    {
      id: 'rule:unverified-quotes-citations',
      name: '悬空引文与匿名转述回声（“据史料 / 研究表明 / 网传”）',
      description: '捕捉声称“《某书》记载/研究表明/据网传”但未给出卷次、作者年份或一手链接的表达，防范 AI 幻觉二次传播回声。',
      category: 'citation',
      defaultSeverity: 'high',
      enabled: true,
      minMode: 'lite',
      llmInstruction: '核查所有引号引文与“某书/某研究指出”是否可能为编造、截断、二手回声或张冠李戴。',
    },
    {
      id: 'rule:arithmetic-denominator-check',
      name: '报表算术自洽与缺分母增长率审计',
      description: '程序验算表格分项加总与合计行是否一致，并捕捉只报高增长率（如 +280%）却隐瞒基数/分母的口径陷阱。',
      category: 'arithmetic',
      defaultSeverity: 'high',
      enabled: true,
      minMode: 'lite',
      llmInstruction: '重点核查增长率基数、分子分母口径是否偷换，以及分项合计是否自洽。',
    },
    {
      id: 'rule:research-methodology-gap',
      name: '科研统计口径与回声室风险检查',
      description: '检测定量调研/实验结论是否缺少样本量、统计时间窗或对照组披露，并预警缺乏一手源（S0）的二手回声链。',
      category: 'provenance',
      defaultSeverity: 'high',
      enabled: false,
      minMode: 'lite',
      llmInstruction: '核查研究结论是否交代了样本规模、时间窗口、统计口径与方法局限。',
    },
    {
      id: 'rule:executive-plan-vs-done',
      name: '汇报进度夸大与风险成本缺项检查',
      description: '识别把“计划/试点/预期”包装为“已完成/已落地”的模糊口径，以及高管汇报中完全回避风险与成本项的报喜不报忧结构。',
      category: 'epistemic',
      defaultSeverity: 'high',
      enabled: false,
      minMode: 'lite',
      llmInstruction: '识别进度注水、未区分试点与全量上线、以及缺失成本与风险预案的汇报段落。',
    },
    {
      id: 'rule:ai-template-vs-thinking',
      name: 'AI 模板套话密度与自主思考锚点对照（透明信号，非伪造百分率）',
      description: '识别高频模板过渡/平衡空话聚集段，并与文内具身观察/反例质疑等自主思考锚点对照展示，辅助教授/审阅者生成口试追问。',
      category: 'thinking',
      defaultSeverity: 'medium',
      enabled: false,
      minMode: 'lite',
      llmInstruction: '指出空洞流畅但缺乏具体案例/实证支撑的模板化段落，并提出可验证作者真实理解的追问问题。',
    },
    {
      id: 'rule:absolutist-exaggeration',
      name: '绝对化与过度夸大措辞',
      description: '捕捉“100%”“全部完成”“零误差”“唯一”“彻底解决”等高风险绝对断言（文学/评论修辞自动豁免）。',
      category: 'epistemic',
      defaultSeverity: 'medium',
      enabled: true,
      minMode: 'lite',
      llmInstruction: '检查是否存在把未完成写成已完成、把局部成果夸大成整体结论、或过度乐观的陈述。',
    },
    {
      id: 'rule:mind-reading-inference',
      name: '心理臆断（读心术）与主观拔高',
      description: '在非虚构/史实/汇报体裁中区隔客观事实与心理揣测（“他心里清楚”“生怕”），防止将推断伪装成史实；文学体裁自动豁免。',
      category: 'epistemic',
      defaultSeverity: 'medium',
      enabled: false,
      minMode: 'lite',
      llmInstruction: '区分客观事实陈述与心理推断/观点评价，指出把推断伪装成事实的句子。',
    },
    {
      id: 'rule:internal-consistency',
      name: '文内自洽校验（前后年龄 / 年份 / 数值冲突）',
      description: '比对同一文档不同位置对同一实体/指标给出的数字、年龄或时间，揪出前后打架。',
      category: 'consistency',
      defaultSeverity: 'high',
      enabled: true,
      minMode: 'lite',
    },
    {
      id: 'rule:image-metadata-audit',
      name: '图片二进制元数据取证（PNG / EXIF / XMP / C2PA）',
      description: '解析图片真实二进制头与文本块，识别 SD/ComfyUI 生成参数、相机 EXIF 或 C2PA 凭证，无元数据时诚实标记未明。',
      category: 'provenance',
      defaultSeverity: 'info',
      enabled: true,
      minMode: 'lite',
    },
    {
      id: 'rule:baseline-blacklist-scan',
      name: '基准红线与禁令反向回扫',
      description: '从附带的基准文档/红线规范中抽取“严禁/禁用/MUST NOT”约束，反向扫描交付物正文与图片 Prompt 元数据。',
      category: 'baseline',
      defaultSeverity: 'blocker',
      enabled: true,
      minMode: 'full',
      llmInstruction: '严格对照基准文档中的设定、范围与禁令，找出交付物中所有违背母本或遗留旧设定的细节。',
    },
    {
      id: 'rule:asset-id-consistency',
      name: '跨文档资产 ID 与表格坐标一致性',
      description: '校验跨文件资产编号（如 PROP/CHAR/REQ）是否分裂或交叉，以及 CSV 与 Markdown 表格同一主键的字段是否矛盾。',
      category: 'consistency',
      defaultSeverity: 'high',
      enabled: true,
      minMode: 'full',
    },
    {
      id: 'rule:missing-refs-blindspots',
      name: '悬空文件引用与审查盲区探测',
      description: '探测文中提及但当前审查包中缺失的附件、图片或参考文档，自动写入盲区声明与缺口列表。',
      category: 'delivery',
      defaultSeverity: 'medium',
      enabled: true,
      minMode: 'full',
    },
    {
      id: 'rule:claim-vs-code-check',
      name: '规格要求与交付宣称对齐检查（汇报/README 反向审查）',
      description: '对照基准规格条目、实际代码文件与测试清单，核查对外汇报或 README 是否存在未实现的过度宣称。',
      category: 'delivery',
      defaultSeverity: 'high',
      enabled: false,
      minMode: 'full',
      llmInstruction: '以严苛审阅者视角核对 README/汇报稿的每项能力宣称是否都有真实材料或代码支撑。',
    },
  ];
}

function customizeRules(
  overrides: Record<string, Partial<Pick<RuleDefinition, 'enabled' | 'defaultSeverity' | 'minMode'>>>
): RuleDefinition[] {
  return createBaseRules().map((r) => ({
    ...r,
    ...(overrides[r.id] ?? {}),
  }));
}

export const BUILTIN_PROFILES: Record<ProfileId, InspectionProfile> = {
  'article-essay': {
    id: 'article-essay',
    name: '网页文章与深度阅读',
    tagline: '适合公众号、资讯网页、深度专栏与非虚构写作（自动豁免文学修辞）',
    description: '评定信源层级（S0–S4）、剥离事实宣称与观点/修辞、拦截匿名转述与标题党绝对化断言，保护正常文学表达不被误伤。',
    detectionHints: ['通用文章', '网页 HTML', '博客/专栏/散文'],
    rules: customizeRules({
      'rule:mind-reading-inference': { enabled: false },
      'rule:ai-template-vs-thinking': { enabled: true, defaultSeverity: 'info' },
      'rule:absolutist-exaggeration': { enabled: true, defaultSeverity: 'medium' },
      'rule:arithmetic-denominator-check': { enabled: true, defaultSeverity: 'medium' },
    }),
  },
  'academic-homework': {
    id: 'academic-homework',
    name: '教授审学生作业 / 学术论文',
    tagline: '适合课程论文、课题作业初审与答辩口试准备',
    description: '核查引文编号闭环与公开库文献真伪（防 AI 编造假文献）、对照“AI 模板注水段”与“自主思考锚点”，并生成精准口试追问问题。',
    detectionHints: ['摘要/Abstract', '参考文献/References', '课题作业/课程论文/DOI'],
    rules: customizeRules({
      'rule:bibliography-integrity': { enabled: true, defaultSeverity: 'blocker' },
      'rule:unverified-dates-stats': { enabled: true, defaultSeverity: 'high' },
      'rule:unverified-quotes-citations': { enabled: true, defaultSeverity: 'high' },
      'rule:ai-template-vs-thinking': { enabled: true, defaultSeverity: 'medium' },
      'rule:research-methodology-gap': { enabled: true, defaultSeverity: 'medium' },
      'rule:absolutist-exaggeration': { enabled: true, defaultSeverity: 'high' },
      'rule:internal-consistency': { enabled: true, defaultSeverity: 'high' },
    }),
  },
  'research-dossier': {
    id: 'research-dossier',
    name: '科研资料与反回声室核验',
    tagline: '适合科研文献综述、行业调研资料与数据报告溯源',
    description: '严查信源层级（S0 一手原典 vs S3 匿名转述回声）、样本量/对照组/统计时间窗缺失、表格算术自洽及 DOI/arXiv 真实性。',
    detectionHints: ['调研/研报/样本量', '回声室/一手数据', 'DOI / arXiv / 统计口径'],
    rules: customizeRules({
      'rule:bibliography-integrity': { enabled: true, defaultSeverity: 'blocker' },
      'rule:research-methodology-gap': { enabled: true, defaultSeverity: 'high' },
      'rule:arithmetic-denominator-check': { enabled: true, defaultSeverity: 'high' },
      'rule:unverified-dates-stats': { enabled: true, defaultSeverity: 'high' },
      'rule:unverified-quotes-citations': { enabled: true, defaultSeverity: 'high' },
      'rule:internal-consistency': { enabled: true, defaultSeverity: 'high' },
      'rule:missing-refs-blindspots': { enabled: true, minMode: 'lite', defaultSeverity: 'high' },
    }),
  },
  'executive-report': {
    id: 'executive-report',
    name: '高管审呈送报表与汇报',
    tagline: '适合周报、季度经营汇报、立项/结题呈报与管理层把关',
    description: '直击高管注意力痛点：算术加总与缺分母增长率陷阱、防“计划冒充完成”、预警无风险/成本披露的报喜稿，并输出 Top 3 会上灵魂拷问。',
    detectionHints: ['汇报/交付/验收', '营收/同比/KPI/OKR', '进度/增长率/季度报表'],
    rules: customizeRules({
      'rule:arithmetic-denominator-check': { enabled: true, defaultSeverity: 'blocker' },
      'rule:executive-plan-vs-done': { enabled: true, defaultSeverity: 'high' },
      'rule:absolutist-exaggeration': { enabled: true, defaultSeverity: 'high' },
      'rule:internal-consistency': { enabled: true, defaultSeverity: 'blocker' },
      'rule:ai-template-vs-thinking': { enabled: true, defaultSeverity: 'medium' },
      'rule:baseline-blacklist-scan': { enabled: true, minMode: 'lite', defaultSeverity: 'high' },
      'rule:missing-refs-blindspots': { enabled: true, minMode: 'lite', defaultSeverity: 'high' },
      'rule:mind-reading-inference': { enabled: false },
    }),
  },
  'aigc-creative': {
    id: 'aigc-creative',
    name: 'AIGC 创作与设定考据',
    tagline: '适合动画/短片剧本、分镜表、世界观母本、史实考据与生图资产',
    description: '聚焦设定红线反向回扫、读心术与总结腔清零、跨集资产 ID 一致性及图片生成参数取证。',
    detectionHints: ['角色设定/黑名单/排雷', '分镜/Prompt/母本', '史载/通说/推想', 'LOCKED'],
    rules: customizeRules({
      'rule:unverified-quotes-citations': { enabled: true, defaultSeverity: 'high' },
      'rule:mind-reading-inference': { enabled: true, defaultSeverity: 'high' },
      'rule:baseline-blacklist-scan': { enabled: true, minMode: 'lite', defaultSeverity: 'blocker' },
      'rule:asset-id-consistency': { enabled: true, minMode: 'lite', defaultSeverity: 'high' },
      'rule:image-metadata-audit': { enabled: true, defaultSeverity: 'medium' },
      'rule:missing-refs-blindspots': { enabled: true, minMode: 'lite', defaultSeverity: 'medium' },
      'rule:arithmetic-denominator-check': { enabled: false },
    }),
  },
  'software-delivery': {
    id: 'software-delivery',
    name: '软件与开源项目交付自检',
    tagline: '适合开源仓库 README 反向审查、规格追踪与上线前诚实度检查',
    description: '将 README / 交付说明对照 SPEC 规格书、原则红线、代码目录与测试结果，揪出过度宣称与缺口。',
    detectionHints: ['README.md', 'SPEC', 'package.json', 'CLI / API'],
    rules: customizeRules({
      'rule:absolutist-exaggeration': { enabled: true, defaultSeverity: 'high' },
      'rule:baseline-blacklist-scan': { enabled: true, minMode: 'lite', defaultSeverity: 'blocker' },
      'rule:asset-id-consistency': { enabled: true, minMode: 'lite', defaultSeverity: 'high' },
      'rule:missing-refs-blindspots': { enabled: true, minMode: 'lite', defaultSeverity: 'high' },
      'rule:claim-vs-code-check': { enabled: true, minMode: 'lite', defaultSeverity: 'high' },
      'rule:mind-reading-inference': { enabled: false },
      'rule:arithmetic-denominator-check': { enabled: false },
    }),
  },
  custom: {
    id: 'custom',
    name: '自由定制模式',
    tagline: '完全由你自主勾选规则、编写红线词与自然语言审查指令',
    description: '启用核心基础校验作为起点，所有规则开关与严苛度均由用户按需自由搭配。',
    detectionHints: ['手动指定'],
    rules: createBaseRules(),
  },
};

export function getProfile(id: ProfileId): InspectionProfile {
  const base = BUILTIN_PROFILES[id] ?? BUILTIN_PROFILES['article-essay'];
  return {
    ...base,
    rules: base.rules.map((r) => ({ ...r, customTerms: r.customTerms ? [...r.customTerms] : undefined })),
  };
}

export function listProfiles(): InspectionProfile[] {
  return Object.values(BUILTIN_PROFILES).map((p) => getProfile(p.id));
}

/**
 * Heuristically recommends the best inspection profile based on file paths,
 * structure, and domain keywords. Transparently explains every detection reason.
 */
export function detectProjectProfile(documents: InputDocument[]): ProfileDetectionResult {
  const scores: Record<Exclude<ProfileId, 'custom'>, number> = {
    'article-essay': 1,
    'academic-homework': 0,
    'research-dossier': 0,
    'executive-report': 0,
    'aigc-creative': 0,
    'software-delivery': 0,
  };
  const reasons: Record<Exclude<ProfileId, 'custom'>, string[]> = {
    'article-essay': [],
    'academic-homework': [],
    'research-dossier': [],
    'executive-report': [],
    'aigc-creative': [],
    'software-delivery': [],
  };

  const allPaths = documents.map((d) => d.path.toLowerCase()).join('\n');
  const sampleText = documents
    .filter((d) => d.kind !== 'image')
    .map((d) => d.content.slice(0, 6000))
    .join('\n');
  const hasImages = documents.some((d) => d.kind === 'image' || /\.(png|jpe?g|webp)$/i.test(d.path));

  // Software delivery cues
  if (/readme\.md|spec-?v?\d|principles\.md|package\.json|changelog/i.test(allPaths)) {
    scores['software-delivery'] += 6;
    reasons['software-delivery'].push('检测到 README / SPEC / 工程规格文档结构');
  }
  if (/(SPEC-\d+|CLI 命令|npm run|TypeScript|vitest|API 接口)/i.test(sampleText)) {
    scores['software-delivery'] += 3;
    reasons['software-delivery'].push('正文包含软件交付、规格编号与 CLI/API 宣称');
  }

  // AIGC creative cues
  if (/角色|装造|分镜|排雷|母版|考据|剧本|storyboard|character-bible|locked/i.test(allPaths)) {
    scores['aigc-creative'] += 6;
    reasons['aigc-creative'].push('文件名命中角色设定/分镜/母版/排雷特征');
  }
  if (/(绝对黑名单|X-PROP-|PROP-X|CHAR-|读心术|总结腔|\[史载|\[通说|镜头\d+|旁白|Prompt)/i.test(sampleText)) {
    scores['aigc-creative'] += 5;
    reasons['aigc-creative'].push('正文包含设定黑名单、资产编号或分镜考据标记');
  }
  if (hasImages && documents.length > 1) {
    scores['aigc-creative'] += 2;
    reasons['aigc-creative'].push('项目包同时包含设定文本与图片资产');
  }

  // Academic homework / thesis cues
  if (/作业|论文|课题|thesis|essay|homework|assignment|coursework/i.test(allPaths)) {
    scores['academic-homework'] += 6;
    reasons['academic-homework'].push('文件名命中课题作业/课程论文特征');
  }
  if (/(学号|指导教师|课程论文|课题作业|摘要|Abstract|参考文献|References|关键词|Keywords)/i.test(sampleText)) {
    scores['academic-homework'] += 4;
    reasons['academic-homework'].push('检测到摘要、参考文献或学生课题作业结构');
  }

  // Research dossier / anti-echo-chamber cues
  if (/研报|调研|dossier|whitepaper|literature|survey|dataset/i.test(allPaths)) {
    scores['research-dossier'] += 5;
    reasons['research-dossier'].push('文件名命中调研资料/研究档案特征');
  }
  if (/(样本量|对照组|置信区间|原始数据集|统计口径|doi:\s*10\.|arXiv:|研究简报|行业研报|信源溯源)/i.test(sampleText)) {
    scores['research-dossier'] += 5;
    reasons['research-dossier'].push('正文包含科研统计口径、样本量或 DOI/arXiv 文献索引');
  }

  // Executive report cues
  if (/汇报|周报|月报|季报|报表|复盘|交付|呈报|财务|利润表|损益表|exec|q[1-4]|briefing|report|pitch|proposal|deck/i.test(allPaths)) {
    scores['executive-report'] += 6;
    reasons['executive-report'].push('文件名命中工作汇报/经营报表/季度呈报特征');
  }
  if (/(KPI|OKR|里程碑|验收|营业收入|营业成本|营收|毛利|净利润|毛利率|同比|环比|复盘|ROI|合计|总计|季度汇报|财务摘要|呈报|签约额)/i.test(sampleText)) {
    scores['executive-report'] += 5;
    reasons['executive-report'].push('正文包含经营指标、财务利润口径、同比环比、KPI 或验收口径');
  }

  // News / public journalism cues keep news articles on article-essay unless explicitly formatted as corporate briefing
  if (/(?:新华社|中新社|本报(?:北京|上海|青岛|广州)?(?:\d{1,2}月\d{1,2}日)?电|记者[\u4e00-\u9fa5]{2,4}|深度报道|特稿|发自[\u4e00-\u9fa5]{2,4}电|路透社|美联社|彭博社|财新网|Press\s*Release)/i.test(sampleText)) {
    scores['article-essay'] += 6;
    reasons['article-essay'].push('检测到新闻/公共报道电头与记者署名，启用新闻事实与修辞分离策略');
  }

  // Pick highest score
  let best: Exclude<ProfileId, 'custom'> = 'article-essay';
  let bestScore = scores['article-essay'];
  for (const key of Object.keys(scores) as Array<Exclude<ProfileId, 'custom'>>) {
    if (scores[key] > bestScore) {
      best = key;
      bestScore = scores[key];
    }
  }

  if (reasons[best].length === 0) {
    reasons[best].push('通用文章/网页文本结构，默认启用文体自适配与信源层级核查');
  }

  const confidence: ProfileDetectionResult['confidence'] =
    bestScore >= 7 ? 'high' : bestScore >= 4 ? 'medium' : 'low';

  return {
    recommendedProfileId: best,
    confidence,
    reasons: reasons[best],
  };
}
