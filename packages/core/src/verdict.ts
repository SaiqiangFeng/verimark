import type { AnnotationItem, OverallVerdict, ReportCounts } from './types.js';

/**
 * Single canonical verdict & count aggregation engine shared across L1 deterministic checks,
 * L2 live source verification, L4 BYOK semantic enrichment, and interactive human sign-off.
 *
 * Honesty contract:
 * - Strictly tri-state overall verdict (PASS | NEEDS_HUMAN | FAIL); never a fake 0-100 score.
 * - Explicitly tracks `citedUnverified` separately so unchecked citations are never misrepresented as proven facts.
 * - PASS explicitly states it only covers checked scopes and is NOT a universal truthfulness certification.
 */
export function computeCountsAndVerdict(annotations: AnnotationItem[]): {
  counts: ReportCounts;
  verdict: OverallVerdict;
  verdictSummary: string;
} {
  const counts: ReportCounts = {
    verified: 0,
    citedUnverified: 0,
    unverified: 0,
    conflict: 0,
    inference: 0,
    unknown: 0,
    total: annotations.length,
    blockers: 0,
    high: 0,
    medium: 0,
    info: 0,
  };

  for (const a of annotations) {
    counts[a.status]++;
    if (a.status === 'verified' && (a.sourceState === 'cited_unverified' || a.citationVerified === false)) {
      counts.citedUnverified = (counts.citedUnverified ?? 0) + 1;
    }
    if (a.humanDecision?.action === 'ignored' || a.humanDecision?.action === 'verified_by_human') {
      continue;
    }
    if (a.severity === 'blocker') counts.blockers++;
    else if (a.severity === 'high') counts.high++;
    else if (a.severity === 'medium') counts.medium++;
    else counts.info++;
  }

  let verdict: OverallVerdict = 'PASS';
  let verdictSummary =
    '在本次已覆盖检查范围内未发现阻断性冲突或未核高危项（注意：PASS 仅代表当前覆盖范围无阻断，不代表全文获得绝对真实性认证）。';

  if (counts.blockers > 0) {
    verdict = 'FAIL';
    verdictSummary = `检出 ${counts.blockers} 项阻断级冲突/硬伤（共 ${counts.conflict} 处冲突、${counts.unverified} 处缺出处）。建议修复或挂载非破坏性外骨骼补丁后再交付。`;
  } else if (counts.conflict > 0 || counts.unverified > 0 || counts.unknown > 0 || counts.high > 0) {
    verdict = 'NEEDS_HUMAN';
    verdictSummary = `未触发硬阻断，但存在 ${counts.unverified} 处缺出处待核、${counts.conflict} 处冲突/夸大、${counts.inference} 处推断语态及 ${counts.unknown} 处来源未明/盲区，需人工复核或挂载说明补丁。`;
  }

  return { counts, verdict, verdictSummary };
}
