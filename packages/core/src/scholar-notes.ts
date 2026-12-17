import type { GenreDetectionResult } from './genre.js';
import { summarizeSourceTiers } from './source-provenance.js';
import type {
  AnnotationItem,
  ParsedDocument,
  ProbingQuestion,
  ProfileId,
  ScholarSummary,
  SourceEvaluation,
} from './types.js';

const AI_TEMPLATE_PHRASES: Array<{ regex: RegExp; phrase: string; note: string }> = [
  {
    regex: /综上所述[，,]|总而言之[，,]|总的来说[，,]/,
    phrase: '综上所述 / 总而言之',
    note: '高频 AI 万能收束模板；请核查其后是否给出了真正新推导的判断，而非机械复述前文。',
  },
  {
    regex: /是一把双刃剑|既有机遇也有挑战|既是机遇也是挑战/,
    phrase: '是一把双刃剑 / 既有机遇也有挑战',
    note: '典型平衡式空话（零信息增量）；建议追问具体的边界条件与取舍权衡。',
  },
  {
    regex: /值得注意的是[，,]|不可否认的是[，,]|需要指出的是[，,]/,
    phrase: '值得注意的是 / 不可否认的是',
    note: '高频 LLM 过渡套语；连续高频出现时往往伴随“流畅但空洞”的模板生成段落。',
  },
  {
    regex: /赋能|抓手|生态闭环|全方位提升|高质量发展的新篇章|迈向新的台阶|注入强劲动力/,
    phrase: '宏观空泛拔高词',
    note: '宏大但不可证伪的升华表达，缺少可量化的落点、成本或反例。',
  },
  {
    regex: /\b(?:delve into|in conclusion|it is worth noting that|a double-edged sword|plays a pivotal role|in today's rapidly evolving)\b/i,
    phrase: 'High-frequency LLM template transition',
    note: '常见英文模型模板衔接词，建议结合该段证据密度判断是否缺乏个人思考。',
  },
];

const ORIGINAL_THINKING_PATTERNS: Array<{ regex: RegExp; reason: string }> = [
  {
    regex: /(?:我在|笔者在|本实验|在本次(?:访谈|调研|实测|复现)|实测发现|现场观察到|亲历|第一手(?:记录|数据))/,
    reason: '包含具身一线观察、实测或亲历记录（高自主参与信号）',
  },
  {
    regex: /(?:反直觉的是|与主流观点不同|但这一假设在.*失效|然而该方法存在局限|失败样本|误差来源于|负样本|反例表明|边界条件在于)/,
    reason: '主动指出反例、误差来源或方法局限（批判性自主思考锚点）',
  },
  {
    regex: /(?:如果剔除|控制.*变量后|对比两组.*差异|排除.*干扰后|敏感性分析)/,
    reason: '展示具体的反事实推演或控制变量分析思路',
  },
];

/**
 * Generates an ultra-concise 1-line editorial redline margin note tailored to each finding.
 */
export function buildScholarMarginNote(ann: AnnotationItem): string {
  if (ann.marginNote && ann.marginNote.trim().length > 0) return ann.marginNote;

  if (ann.ruleId === 'rule:arithmetic-denominator-check') {
    if (ann.title.includes('加总')) return '📐 算术核验打架：分项之和与合计不符，先核口径';
    return '📐 增长率缺分母/基数：无基数的百分比极易制造视觉错觉';
  }
  if (ann.ruleId === 'rule:bibliography-integrity') {
    return '📚 孤立/悬空引文：正文标了编号，但参考文献区查无对应条目';
  }
  if (ann.ruleId === 'rule:live-citation-check') {
    if (ann.status === 'conflict') return '🚨 公开学术库查无此文/死链：极高概率为 AI 编造幻觉引文';
    if (ann.status === 'verified') return '✅ L2 公开库实查命中：真实存在，可点开原典核对细节';
  }
  if (ann.ruleId === 'rule:research-methodology-gap') {
    return '🧪 缺统计口径：给出结论却未说明样本量、时间窗或对照组';
  }
  if (ann.ruleId === 'rule:executive-plan-vs-done') {
    return '🎯 边界模糊：警惕把“计划/试点/预期”包装成“已完成/已落地”';
  }
  if (ann.ruleId === 'rule:ai-template-vs-thinking') {
    return '💭 套话密度偏高：此处呈模板化平滑表述，建议口试追问细节';
  }
  if (ann.ruleId === 'rule:baseline-blacklist-scan') {
    return `🛑 触碰母本红线：${ann.title.replace(/^命中基准红线禁令：/, '')}`;
  }
  if (ann.ruleId === 'rule:asset-id-consistency') {
    return '🔗 跨表/编号口径分裂：下游对接极易拿错版本';
  }
  if (ann.ruleId === 'rule:unverified-quotes-citations') {
    return '❓ 悬空背书：“据研究/史料称”无具体出处，防二手回声';
  }
  if (ann.ruleId === 'rule:unverified-dates-stats') {
    return '📌 裸奔硬数据：具体数字/年代缺一手出处，点开一键溯源';
  }
  if (ann.ruleId === 'rule:absolutist-exaggeration') {
    return '⚖️ 绝对化断言：单个反例即可推翻，建议补边界限定';
  }
  if (ann.ruleId === 'rule:mind-reading-inference') {
    return '🧠 推想/心理揣测：非客观直载，宜与硬事实分层标注';
  }
  if (ann.ruleId === 'rule:internal-consistency') {
    return '⚡ 文内前后打架：同一对象出现两套数值，请核对口径';
  }
  if (ann.status === 'verified') {
    return ann.citationVerified
      ? '✅ 已实证：具备闭环出处或实查依据'
      : '📎 已附出处（待核验）：已列链接/文献，可点联网验真确认真伪';
  }
  return `📝 ${ann.title.slice(0, 42)}`;
}

/**
 * Extracts explainable AI-template filler signals vs concrete original-thinking anchors.
 * Strictly transparent — NEVER produces a fabricated 0-100% AI probability score.
 */
export function extractThinkingAndTemplateSignals(docs: ParsedDocument[]): {
  originalThinkingAnchors: ScholarSummary['originalThinkingAnchors'];
  aiTemplateSignals: ScholarSummary['aiTemplateSignals'];
} {
  const originalThinkingAnchors: ScholarSummary['originalThinkingAnchors'] = [];
  const aiTemplateSignals: ScholarSummary['aiTemplateSignals'] = [];

  for (const doc of docs) {
    if (doc.kind === 'image' || doc.kind === 'csv' || doc.kind === 'json') continue;
    for (const s of doc.sentences) {
      if (s.text.length < 12) continue;

      if (originalThinkingAnchors.length < 8) {
        for (const pat of ORIGINAL_THINKING_PATTERNS) {
          if (pat.regex.test(s.text)) {
            originalThinkingAnchors.push({
              filePath: doc.path,
              line: s.lineStart,
              quote: s.text.slice(0, 120),
              reason: pat.reason,
            });
            break;
          }
        }
      }

      if (aiTemplateSignals.length < 10) {
        for (const tp of AI_TEMPLATE_PHRASES) {
          if (tp.regex.test(s.text)) {
            aiTemplateSignals.push({
              filePath: doc.path,
              line: s.lineStart,
              phrase: tp.phrase,
              note: tp.note,
            });
            break;
          }
        }
      }
    }
  }

  return { originalThinkingAnchors, aiTemplateSignals };
}

/**
 * Synthesizes 3-5 razor-sharp, persona-specific probing questions so a Professor,
 * Executive, Researcher, or Reader can verify understanding in 60 seconds.
 */
export function buildProbingQuestions(
  profileId: ProfileId,
  annotations: AnnotationItem[],
  sources: SourceEvaluation[],
  thinking: {
    originalThinkingAnchors: ScholarSummary['originalThinkingAnchors'];
    aiTemplateSignals: ScholarSummary['aiTemplateSignals'];
  }
): ProbingQuestion[] {
  const questions: ProbingQuestion[] = [];
  const persona: ProbingQuestion['persona'] =
    profileId === 'academic-homework'
      ? 'professor'
      : profileId === 'research-dossier'
        ? 'researcher'
        : profileId === 'executive-report'
          ? 'executive'
          : profileId === 'aigc-creative'
            ? 'creator'
            : 'reader';

  // Priority 1: Broken/hallucinated citations or dangling references
  const brokenCit = annotations.find(
    (a) =>
      a.ruleId === 'rule:bibliography-integrity' ||
      (a.ruleId === 'rule:live-citation-check' && a.status === 'conflict')
  );
  if (brokenCit) {
    questions.push({
      persona,
      targetFile: brokenCit.anchor.filePath,
      targetLine: brokenCit.anchor.lineStart,
      targetAnnotationId: brokenCit.id,
      question:
        persona === 'professor'
          ? `第 ${brokenCit.anchor.lineStart} 行涉及的引文无法闭环或公开库查无此条：请现场说明你从哪个数据库/哪一页读到该文献，核心实验结论是什么？`
          : `第 ${brokenCit.anchor.lineStart} 行的引用无法核验（${brokenCit.title}）：请提供可打开的一手原文链接或替代权威出处。`,
      rationale: '验证引文是否真正阅读过，是识别 LLM 编造参考文献最可靠、零误杀的硬抓手。',
    });
  }

  // Priority 2: Arithmetic sum mismatch or missing denominator (Executive / Researcher gold!)
  const mathHit = annotations.find((a) => a.ruleId === 'rule:arithmetic-denominator-check');
  if (mathHit) {
    questions.push({
      persona,
      targetFile: mathHit.anchor.filePath,
      targetLine: mathHit.anchor.lineStart,
      targetAnnotationId: mathHit.id,
      question:
        persona === 'executive'
          ? `第 ${mathHit.anchor.lineStart} 行的数据（${mathHit.title}）：请直接给出原始分子、分母基数及统计时间窗口，解释增长率/加总口径。`
          : `第 ${mathHit.anchor.lineStart} 行指标存在口径/算术疑点：原始数据集的分母基数与剔除项是什么？`,
      rationale: '脱离基数谈高增长或加总不平，是最常见的汇报口径魔术。',
    });
  }

  // Priority 3: Unverified hard stats / vague "research shows"
  const unverifiedHard = annotations.find(
    (a) => a.ruleId === 'rule:unverified-quotes-citations' || a.ruleId === 'rule:unverified-dates-stats'
  );
  if (unverifiedHard) {
    questions.push({
      persona,
      targetFile: unverifiedHard.anchor.filePath,
      targetLine: unverifiedHard.anchor.lineStart,
      targetAnnotationId: unverifiedHard.id,
      question:
        persona === 'professor'
          ? `第 ${unverifiedHard.anchor.lineStart} 行给出具体数据/引述但未标一手来源（「${unverifiedHard.anchor.exactQuote.slice(0, 36)}…」）：这个数字的一手来源和采样前提是什么？`
          : persona === 'researcher'
            ? `第 ${unverifiedHard.anchor.lineStart} 行主张缺少一手出处：它源自哪份原始数据集或哪篇同行评审论文，还是仅来自二手转述？`
            : `第 ${unverifiedHard.anchor.lineStart} 行的核心数据缺少出处：该数字是否经原始报表核对，如果偏差 20% 会改变结论吗？`,
      rationale: '追问一手源头可迅速识破多次传播形成的 AI 幻觉回声。',
    });
  }

  // Priority 4: Professor-specific AI-template vs original thinking probe
  if (persona === 'professor' && thinking.aiTemplateSignals.length >= 2) {
    const firstAi = thinking.aiTemplateSignals[0];
    questions.push({
      persona: 'professor',
      targetFile: firstAi.filePath,
      targetLine: firstAi.line,
      question: `全文出现 ${thinking.aiTemplateSignals.length} 处高频模板化过渡/平衡表述（如第 ${firstAi.line} 行「${firstAi.phrase}」）：请脱离讲稿，举例说明你在课题过程中真正推翻过的一个初始假设或遇到的最大反例是什么？`,
      rationale: '用“推翻初始假设/具体失败过程”做口试追问，能把学生的真实自主思考与 AI 润色/代写清晰区分开。',
    });
  }

  // Priority 5: Executive-specific missing risk / plan-vs-done probe
  if (persona === 'executive') {
    const planHit = annotations.find(
      (a) => a.ruleId === 'rule:executive-plan-vs-done' || a.ruleId === 'rule:absolutist-exaggeration'
    );
    questions.push({
      persona: 'executive',
      targetFile: planHit?.anchor.filePath,
      targetLine: planHit?.anchor.lineStart,
      targetAnnotationId: planHit?.id,
      question: planHit
        ? `第 ${planHit.anchor.lineStart} 行的成果表述偏绝对/乐观：请拆开说明“已验收可交付部分”与“仍在推进/未闭环风险项”，最坏情况下的成本与延期是多少？`
        : '本汇报对正面进度着墨较多：请补充当前最大的 2 个反方风险、投入成本及如果核心假设失效的备选预案。',
      rationale: '高管决策最怕“报喜不报忧”，用反方风险与成本边界测试交付真实度。',
    });
  }

  // Priority 6: Researcher echo-chamber / methodology gap probe
  const methodGap = annotations.find((a) => a.ruleId === 'rule:research-methodology-gap');
  const s3Count = sources.filter((s) => s.tier === 'S3_anonymous_echo').length;
  if (persona === 'researcher' && (methodGap || s3Count > 0)) {
    questions.push({
      persona: 'researcher',
      targetFile: methodGap?.anchor.filePath,
      targetLine: methodGap?.anchor.lineStart,
      targetAnnotationId: methodGap?.id,
      question: `材料存在 ${s3Count} 处弱信源/转述风险${methodGap ? `及第 ${methodGap.anchor.lineStart} 行方法口径缺项` : ''}：多处引用是否其实都源自同一篇未验证博客？能否独立定位到至少 2 个互不依赖的 S0 一手数据源？`,
      rationale: '独立多源交叉验证是打破 AI 幻觉回声室的唯一严谨路径。',
    });
  }

  // Priority 7: Baseline / cross-doc conflict probe
  const conflict = annotations.find(
    (a) => a.ruleId === 'rule:baseline-blacklist-scan' || a.ruleId === 'rule:asset-id-consistency' || a.ruleId === 'rule:internal-consistency'
  );
  if (conflict && questions.length < 4) {
    questions.push({
      persona,
      targetFile: conflict.anchor.filePath,
      targetLine: conflict.anchor.lineStart,
      targetAnnotationId: conflict.id,
      question: `第 ${conflict.anchor.lineStart} 行检出硬冲突（${conflict.title}）：请确认应以哪一版基准口径为准，并决定直接修订还是挂载外骨骼覆写补丁？`,
      rationale: '先锁定权威口径，避免下游继续放大冲突。',
    });
  }

  // Ensure at least 2 concrete questions even on clean opinion essays
  if (questions.length < 2) {
    questions.push({
      persona,
      question: '如果这篇材料的核心前提有一个关键反例，它最可能出现在哪一环节？本文是否主动给出了反方证据？',
      rationale: '检视论证是否具备可证伪性与反方视角。',
    });
  }

  return questions.slice(0, 5);
}

/**
 * Builds the 30-second Executive Editorial Brief (ScholarSummary) that sits above the reading surface.
 */
export function buildScholarSummary(params: {
  profileId: ProfileId;
  docs: ParsedDocument[];
  genreResult: GenreDetectionResult;
  annotations: AnnotationItem[];
  sources: SourceEvaluation[];
  exemptedLiterarySentences?: number;
}): ScholarSummary {
  const { profileId, docs, genreResult, annotations, sources, exemptedLiterarySentences = 0 } = params;

  // Populate crisp 1-line marginNote on every annotation
  for (const ann of annotations) {
    ann.marginNote = buildScholarMarginNote(ann);
  }

  const tierSummary = summarizeSourceTiers(sources);
  const thinking = extractThinkingAndTemplateSignals(docs);
  const probingQuestions = buildProbingQuestions(profileId, annotations, sources, thinking);

  const severityRank: Record<string, number> = { blocker: 0, high: 1, medium: 2, info: 3 };
  const statusRank: Record<string, number> = { conflict: 0, unverified: 1, unknown: 2, inference: 3, verified: 4 };
  const sortedActionable = [...annotations]
    .filter((a) => a.status !== 'verified')
    .sort(
      (a, b) =>
        (severityRank[a.severity] ?? 9) - (severityRank[b.severity] ?? 9) ||
        (statusRank[a.status] ?? 9) - (statusRank[b.status] ?? 9)
    );

  const topMarginalia = sortedActionable.slice(0, 4).map((a) => ({
    annotationId: a.id,
    filePath: a.anchor.filePath,
    line: a.anchor.lineStart,
    tag:
      a.status === 'conflict'
        ? '硬冲突'
        : a.status === 'unverified'
          ? '缺出处'
          : a.status === 'unknown'
            ? '盲区/未明'
            : '推断/信号',
    marginNote: a.marginNote ?? a.title,
    status: a.status,
    severity: a.severity,
  }));

  const blockerCount = annotations.filter((a) => a.severity === 'blocker').length;
  const conflictCount = annotations.filter((a) => a.status === 'conflict').length;
  const unverifiedCount = annotations.filter((a) => a.status === 'unverified').length;
  const citedUnverifiedCount = annotations.filter(
    (a) => a.status === 'verified' && (a.sourceState === 'cited_unverified' || a.citationVerified === false)
  ).length;
  const groundedCount = annotations.filter(
    (a) => a.status === 'verified' && a.sourceState !== 'cited_unverified' && a.citationVerified !== false
  ).length;
  const totalSentences = docs.reduce((sum, d) => sum + d.sentences.length, 0);
  const verifiableClaims = Math.max(
    groundedCount + citedUnverifiedCount + unverifiedCount + conflictCount,
    Math.max(0, totalSentences - exemptedLiterarySentences)
  );
  const probeDisplayCount = Math.min(3, probingQuestions.length);

  let oneLineVerdict = '';
  if (blockerCount > 0) {
    oneLineVerdict = `存在 ${blockerCount} 处阻断级硬伤（如伪造/撤稿/悬空引文、算术不平或基准冲突），建议先按右侧红笔眉批逐条质询后再采信。`;
  } else if (conflictCount > 0 || unverifiedCount > 0) {
    oneLineVerdict = `未见一票否决硬伤，但有 ${conflictCount} 处口径/夸大疑点与 ${unverifiedCount} 处缺一手出处断言；先看下方 ${probeDisplayCount} 个关键追问即可快速把关。`;
  } else {
    oneLineVerdict = `当前已覆盖规则下整体逻辑平稳（含 ${thinking.originalThinkingAnchors.length} 处具身/自主思考锚点），如需核验外部链接真伪可一键开启 L2 联网验真。`;
  }

  return {
    genre: genreResult.genre,
    genreLabel: genreResult.genreLabel,
    rhetoricExemptionActive: genreResult.rhetoricExemptionActive,
    genreReasons: genreResult.reasons,
    sourceTierCounts: tierSummary.counts,
    echoChamberRisk: tierSummary.echoChamberRisk,
    echoChamberNote: tierSummary.echoChamberNote,
    oneLineVerdict,
    claimGrounding: {
      totalSentences,
      verifiableClaims,
      groundedClaims: groundedCount,
      citedUnverifiedClaims: citedUnverifiedCount,
      unverifiedClaims: unverifiedCount,
      conflictClaims: conflictCount,
      rhetoricExempted: exemptedLiterarySentences,
    },
    topMarginalia,
    originalThinkingAnchors: thinking.originalThinkingAnchors,
    aiTemplateSignals: thinking.aiTemplateSignals,
    probingQuestions,
  };
}
