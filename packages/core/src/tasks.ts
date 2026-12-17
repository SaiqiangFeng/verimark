import type { ProfileId, ReviewTaskDefinition, ReviewTaskId } from './types.js';

/**
 * Six orthogonal, user-facing review tasks (Charter §2.2):
 * Decouples "what the reviewer wants to check" from document genre and legacy flat profiles.
 */
export const REVIEW_TASKS: ReviewTaskDefinition[] = [
  {
    id: 'fact_check',
    label: '核对事实',
    shortDesc: '检查无出处年代、具体数据与可证伪陈述',
    ruleIds: ['rule:unverified-dates-stats', 'rule:unverified-quotes-citations'],
  },
  {
    id: 'data_check',
    label: '核对数据',
    shortDesc: '验算表格加总、占比之和 100%、增长率分母与统计口径',
    ruleIds: ['rule:arithmetic-denominator-check', 'rule:research-methodology-gap'],
  },
  {
    id: 'source_check',
    label: '核对来源',
    shortDesc: '检查出处绑定、参考文献闭环、匿名回声室与公开库撤稿',
    ruleIds: ['rule:verified-citations', 'rule:bibliography-integrity', 'rule:unverified-quotes-citations'],
  },
  {
    id: 'consistency_check',
    label: '检查前后一致',
    shortDesc: '比对文内数值打架与多文件编号/表格口径冲突',
    ruleIds: ['rule:internal-consistency', 'rule:asset-id-consistency'],
  },
  {
    id: 'risk_review',
    label: '发现潜在风险',
    shortDesc: '识别绝对化夸大、进度注水、主观臆断与模板空话信号',
    ruleIds: [
      'rule:absolutist-exaggeration',
      'rule:executive-plan-vs-done',
      'rule:mind-reading-inference',
      'rule:ai-template-vs-thinking',
    ],
  },
  {
    id: 'delivery_review',
    label: '检查交付完整',
    shortDesc: '基准红线回扫、缺失文件盲区、图片元数据与规格对齐',
    ruleIds: [
      'rule:baseline-blacklist-scan',
      'rule:missing-refs-blindspots',
      'rule:image-metadata-audit',
      'rule:claim-vs-code-check',
    ],
  },
];

export const ALL_REVIEW_TASK_IDS: ReviewTaskId[] = REVIEW_TASKS.map((t) => t.id);

export function listReviewTasks(): ReviewTaskDefinition[] {
  return REVIEW_TASKS.map((t) => ({ ...t, ruleIds: [...t.ruleIds] }));
}

export function getReviewTask(id: ReviewTaskId): ReviewTaskDefinition {
  return REVIEW_TASKS.find((t) => t.id === id) ?? REVIEW_TASKS[0];
}

/**
 * Maps each legacy Profile preset + document cardinality into an intuitive default combination
 * of user-facing review tasks (Charter §2.4: profiles serve as task presets, not isolated silos).
 */
export function recommendTasksForProfile(
  profileId: ProfileId,
  options: { hasMultipleDocs?: boolean; hasImages?: boolean } = {}
): ReviewTaskId[] {
  const baseMap: Record<ProfileId, ReviewTaskId[]> = {
    'article-essay': ['fact_check', 'source_check', 'data_check', 'risk_review'],
    'academic-homework': ['fact_check', 'source_check', 'data_check', 'consistency_check', 'risk_review'],
    'research-dossier': ['fact_check', 'source_check', 'data_check', 'consistency_check', 'delivery_review'],
    'executive-report': ['data_check', 'fact_check', 'consistency_check', 'risk_review', 'delivery_review'],
    'aigc-creative': ['consistency_check', 'risk_review', 'delivery_review', 'fact_check'],
    'software-delivery': ['delivery_review', 'fact_check', 'consistency_check', 'risk_review'],
    custom: ['fact_check', 'data_check', 'source_check', 'consistency_check', 'risk_review', 'delivery_review'],
  };

  const set = new Set<ReviewTaskId>(baseMap[profileId] ?? baseMap['article-essay']);
  if (options.hasMultipleDocs) {
    set.add('consistency_check');
    set.add('delivery_review');
  }
  if (options.hasImages) {
    set.add('delivery_review');
  }
  return ALL_REVIEW_TASK_IDS.filter((id) => set.has(id));
}

/**
 * Expands a chosen list of user tasks into the set of underlying rule IDs they govern.
 */
export function resolveRuleIdsForTasks(taskIds: ReviewTaskId[]): Set<string> {
  const ruleIds = new Set<string>();
  for (const tid of taskIds) {
    const def = REVIEW_TASKS.find((t) => t.id === tid);
    if (!def) continue;
    for (const rid of def.ruleIds) {
      ruleIds.add(rid);
    }
  }
  return ruleIds;
}
