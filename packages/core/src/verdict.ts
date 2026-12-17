import type { AnnotationItem, OverallVerdict, ReportCounts, ReviewActionSummary } from './types.js';

/**
 * Returns true when a human reviewer has explicitly closed this finding
 * (verified, accepted risk, intentional style, or ignored).
 */
export function isHumanResolved(a: AnnotationItem): boolean {
  const act = a.humanDecision?.action;
  return (
    act === 'ignored' ||
    act === 'verified_by_human' ||
    act === 'accepted_risk' ||
    act === 'intentional_style'
  );
}

/**
 * Computes progress counts for the Review Action Closure Board (Charter §4.3).
 */
export function computeActionProgress(annotations: AnnotationItem[]): ReviewActionSummary {
  const actionable = annotations.filter((a) => a.status !== 'verified');
  let pending = 0;
  let verifiedByHuman = 0;
  let patched = 0;
  let acceptedRisk = 0;
  let ignored = 0;
  let resolvedTotal = 0;

  for (const a of actionable) {
    const act = a.humanDecision?.action;
    const hasPatch = Boolean(a.patchId);
    if (act === 'verified_by_human') verifiedByHuman++;
    if (act === 'accepted_risk' || act === 'intentional_style') acceptedRisk++;
    if (act === 'ignored') ignored++;
    if (hasPatch) patched++;

    if (isHumanResolved(a) || hasPatch) {
      resolvedTotal++;
    } else {
      pending++;
    }
  }

  return {
    actionableTotal: actionable.length,
    pending,
    verifiedByHuman,
    patched,
    acceptedRisk,
    ignored,
    resolvedTotal,
  };
}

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

  let unresolvedConflict = 0;
  let unresolvedUnverified = 0;
  let unresolvedUnknown = 0;
  let resolvedByHumanCount = 0;

  for (const a of annotations) {
    counts[a.status]++;
    if (a.status === 'verified' && (a.sourceState === 'cited_unverified' || a.citationVerified === false)) {
      counts.citedUnverified = (counts.citedUnverified ?? 0) + 1;
    }
    if (isHumanResolved(a)) {
      resolvedByHumanCount++;
      continue;
    }
    if (a.status === 'conflict') unresolvedConflict++;
    else if (a.status === 'unverified') unresolvedUnverified++;
    else if (a.status === 'unknown') unresolvedUnknown++;

    if (a.severity === 'blocker') counts.blockers++;
    else if (a.severity === 'high') counts.high++;
    else if (a.severity === 'medium') counts.medium++;
    else counts.info++;
  }

  let verdict: OverallVerdict = 'PASS';
  let verdictSummary =
    resolvedByHumanCount > 0
      ? `人工已处置/接受风险 ${resolvedByHumanCount} 项，当前已覆盖范围内无未处理阻断项或待核高危项（注意：PASS 仅代表已查范围无未决硬伤，不代表全文获得绝对真实性认证）。`
      : '在本次已覆盖检查范围内未发现阻断性冲突或未核高危项（注意：PASS 仅代表当前覆盖范围无阻断，不代表全文获得绝对真实性认证）。';

  if (counts.blockers > 0) {
    verdict = 'FAIL';
    verdictSummary = `检出 ${counts.blockers} 项阻断级严重问题（待处理冲突 ${unresolvedConflict} 处、缺出处 ${unresolvedUnverified} 处）。建议修复、接受风险说明或挂载外骨骼补丁后再交付。`;
  } else if (unresolvedConflict > 0 || unresolvedUnverified > 0 || unresolvedUnknown > 0 || counts.high > 0) {
    verdict = 'NEEDS_HUMAN';
    verdictSummary = `未触发阻断级硬伤，但仍有 ${unresolvedUnverified} 处缺出处待核、${unresolvedConflict} 处冲突/夸大、${counts.inference} 处写作提示及 ${unresolvedUnknown} 处无法判断/盲区，建议人工复核。`;
  }

  return { counts, verdict, verdictSummary };
}
