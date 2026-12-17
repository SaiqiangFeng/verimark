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
      name: '已绑定出处与可核验依据',
      description: '识别已附带明确链接、文献卷次、脚注或基准对应的陈述，标记为已实证（Verified）。',
      category: 'citation',
      defaultSeverity: 'info',
      enabled: true,
      minMode: 'lite',
    },
    {
      id: 'rule:unverified-dates-stats',
      name: '无出处硬断言（年代 / 精确数据 / 百分比）',
      description: '捕捉包含具体年份、精确统计数字、金额或百分比却缺少来源引用的陈述句。',
      category: 'citation',
      defaultSeverity: 'medium',
      enabled: true,
      minMode: 'lite',
      llmInstruction: '重点核查具体年份、数字指标、历史纪年是否存在来源缺失或明显事实错误。',
    },
    {
      id: 'rule:unverified-quotes-citations',
      name: '悬空引文与泛化出处（“据史料 / 研究表明”）',
      description: '捕捉直接引号引文或声称“《某书》记载/研究表明”但未给出卷次、作者年份或链接的表达。',
      category: 'citation',
      defaultSeverity: 'high',
      enabled: true,
      minMode: 'lite',
      llmInstruction: '核查所有引号引文与“某书/某研究指出”是否可能为编造、截断或张冠李戴。',
    },
    {
      id: 'rule:absolutist-exaggeration',
      name: '绝对化与过度夸大措辞',
      description: '捕捉“100%”“全部完成”“零误差”“唯一”“绝无仅有”“彻底解决”等高风险绝对断言。',
      category: 'epistemic',
      defaultSeverity: 'medium',
      enabled: true,
      minMode: 'lite',
      llmInstruction: '检查是否存在把未完成写成已完成、把局部成果夸大成整体结论、或过度乐观的陈述。',
    },
    {
      id: 'rule:mind-reading-inference',
      name: '心理臆断（读心术）与主观拔高',
      description: '区隔客观事实与心理揣测（“他心里清楚”“生怕”“其实以为”）及说教式总结腔，防止将推断当事实。',
      category: 'epistemic',
      defaultSeverity: 'medium',
      enabled: true,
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
    name: '文章与网页阅览',
    tagline: '适合公众号、博客、资讯网页、评论与非虚构写作',
    description: '聚焦事实出处缺失、绝对化标题党断言、情绪化读心揣测以及配图来源核查。',
    detectionHints: ['通用文章', '网页 HTML', '博客/评论'],
    rules: customizeRules({
      'rule:mind-reading-inference': { enabled: true, defaultSeverity: 'medium' },
      'rule:absolutist-exaggeration': { enabled: true, defaultSeverity: 'medium' },
    }),
  },
  'academic-homework': {
    id: 'academic-homework',
    name: '学术论文与作业',
    tagline: '适合课程论文、文献综述、课题研究与作业自查',
    description: '强化引文与数据出处校验、防伪造引用、严格区分研究事实与作者推论。',
    detectionHints: ['摘要/Abstract', '参考文献/References', '实验/数据/年份'],
    rules: customizeRules({
      'rule:unverified-dates-stats': { enabled: true, defaultSeverity: 'high' },
      'rule:unverified-quotes-citations': { enabled: true, defaultSeverity: 'blocker' },
      'rule:absolutist-exaggeration': { enabled: true, defaultSeverity: 'high' },
      'rule:internal-consistency': { enabled: true, defaultSeverity: 'high' },
    }),
  },
  'executive-report': {
    id: 'executive-report',
    name: '工作汇报与呈报验收',
    tagline: '适合项目周报、立项/结题汇报、管理层审阅与交付材料',
    description: '重点防“把计划写成完成”、防跨表数据打架、防结论超出证据支撑，并支持基准对照。',
    detectionHints: ['汇报/交付/验收', '里程碑/进度/KPI', '任务书/目标'],
    rules: customizeRules({
      'rule:absolutist-exaggeration': { enabled: true, defaultSeverity: 'high' },
      'rule:internal-consistency': { enabled: true, defaultSeverity: 'blocker' },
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
    'executive-report': 0,
    'aigc-creative': 0,
    'software-delivery': 0,
  };
  const reasons: Record<Exclude<ProfileId, 'custom'>, string[]> = {
    'article-essay': [],
    'academic-homework': [],
    'executive-report': [],
    'aigc-creative': [],
    'software-delivery': [],
  };

  const allPaths = documents.map((d) => d.path.toLowerCase()).join('\n');
  const sampleText = documents
    .filter((d) => d.kind !== 'image')
    .map((d) => d.content.slice(0, 6000))
    .join('\n');

  const hasImage = documents.some((d) => d.kind === 'image' || /\.(png|jpe?g|webp)$/i.test(d.path));

  // Software delivery signals
  if (/readme\.md|spec-?v?\d|package\.json|tsconfig|principles\.md/i.test(allPaths)) {
    scores['software-delivery'] += 5;
    reasons['software-delivery'].push('检测到 README / SPEC / 工程配置文件');
  }
  if (/`SPEC-\d+`|`verimark\s|\bCLI\b|npm run|TypeScript|Monorepo/i.test(sampleText)) {
    scores['software-delivery'] += 4;
    reasons['software-delivery'].push('文本包含规格编号、CLI 命令或工程交付术语');
  }

  // AIGC creative & historical continuity signals
  if (/考据|设定|母版|分镜|排雷|角色|storyboard|character-bible|prompt/i.test(allPaths)) {
    scores['aigc-creative'] += 5;
    reasons['aigc-creative'].push('文件名含设定、考据、分镜或角色母版特征');
  }
  if (/绝对黑名单|一票否决|读心术|总结腔|史载|通说|推想|X-PROP-|PROP-X|CHAR-|ComfyUI|镜头|旁白|画面/i.test(sampleText)) {
    scores['aigc-creative'] += 5;
    reasons['aigc-creative'].push('内容包含影视/AIGC 设定红线、资产编号或四级考据体系');
  }
  if (hasImage && documents.length > 1) {
    scores['aigc-creative'] += 2;
    reasons['aigc-creative'].push('包含多模态图文素材');
  }

  // Academic / homework signals
  if (/论文|作业|综述|thesis|paper|essay|homework|assignment/i.test(allPaths)) {
    scores['academic-homework'] += 5;
    reasons['academic-homework'].push('文件名匹配学术论文或课程作业特征');
  }
  if (/摘要|关键词|参考文献|引言|研究方法|实验结果|Abstract|References|Methodology|\[\d+\]/i.test(sampleText)) {
    scores['academic-homework'] += 4;
    reasons['academic-homework'].push('正文含学术结构（摘要/参考文献/编号引文）');
  }

  // Executive report / delivery acceptance signals
  if (/汇报|周报|结题|验收|呈报|方案|pitch|report|summary|proposal/i.test(allPaths)) {
    scores['executive-report'] += 4;
    reasons['executive-report'].push('文件名含汇报、验收或项目总结特征');
  }
  if (/项目目标|验收指标|里程碑|完成率|KPI|交付清单|任务书|季度汇报|风险清单|ROI|OKR/i.test(sampleText)) {
    scores['executive-report'] += 4;
    reasons['executive-report'].push('内容包含项目目标、里程碑、交付或验收语汇');
  }

  // Article / web essay signals
  if (/\.html?$/i.test(allPaths) || /article|blog|post|news/i.test(allPaths)) {
    scores['article-essay'] += 3;
    reasons['article-essay'].push('输入为网页或通用文章格式');
  }

  const ranked = (Object.entries(scores) as Array<[Exclude<ProfileId, 'custom'>, number]>).sort(
    (a, b) => b[1] - a[1]
  );

  const [bestId, bestScore] = ranked[0];
  const [, secondScore] = ranked[1];

  const finalReasons =
    reasons[bestId].length > 0
      ? reasons[bestId]
      : ['未命中特定专业领域特征，默认采用「文章与网页阅览」通用审查模板'];

  const confidence: ProfileDetectionResult['confidence'] =
    bestScore >= 6 && bestScore - secondScore >= 2
      ? 'high'
      : bestScore >= 3
        ? 'medium'
        : 'low';

  return {
    recommendedProfileId: bestId,
    confidence,
    reasons: finalReasons,
  };
}
