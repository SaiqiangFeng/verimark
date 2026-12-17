import type {
  AnnotationItem,
  CrossDocumentComparisonItem,
  ParsedDocument,
} from './types.js';

/**
 * Builds structured cross-document comparison rows for Project Audit mode (Charter §6.2 ④):
 * Compares shared table keys, shared asset IDs, and baseline redline conflicts across multiple files
 * so reviewers can spot divergences across plans, ledgers, drafts, and final summaries at a glance.
 */
export function buildCrossDocumentComparisons(
  parsedDocs: ParsedDocument[],
  annotations: AnnotationItem[]
): CrossDocumentComparisonItem[] {
  const textDocs = parsedDocs.filter((d) => d.kind !== 'image');
  if (textDocs.length < 2) return [];

  const items: CrossDocumentComparisonItem[] = [];
  const seenKey = new Set<string>();

  // 1. Compare matching table primary keys across different documents
  const rowsByKey = new Map<
    string,
    Array<{ filePath: string; tier: ParsedDocument['tier']; line: number; value: string; excerpt: string }>
  >();

  for (const doc of textDocs) {
    for (const row of doc.tableRows) {
      const k = row.key?.trim();
      if (!k || k.length < 2 || /^(?:合计|总计|小计|汇总|total|sum|指标|项目|编号|id|name)$/i.test(k)) continue;
      const summaryVal = row.cells.slice(1, 4).filter(Boolean).join(' ｜ ');
      if (!summaryVal) continue;
      const list = rowsByKey.get(k) ?? [];
      list.push({
        filePath: doc.path,
        tier: doc.tier,
        line: row.line,
        value: summaryVal,
        excerpt: row.cells.join(' | ').slice(0, 140),
      });
      rowsByKey.set(k, list);
    }
  }

  for (const [key, entries] of rowsByKey.entries()) {
    const distinctFiles = new Set(entries.map((e) => e.filePath));
    if (distinctFiles.size < 2) continue;

    // Normalize whitespace/punctuation to compare substantive differences
    const normalizedVals = new Set(
      entries.map((e) => e.value.replace(/[\s,，]/g, '').toLowerCase())
    );
    const diverged = normalizedVals.size > 1;
    const dedup = `table:${key}`;
    if (seenKey.has(dedup)) continue;
    seenKey.add(dedup);

    items.push({
      id: `cmp_tbl_${items.length + 1}`,
      kind: 'table_metric',
      topic: `表格条目「${key}」`,
      status: diverged ? 'diverged' : 'aligned',
      summary: diverged
        ? `在 ${distinctFiles.size} 份文件中出现不同表述或数值，建议核对权威版本口径。`
        : `在 ${distinctFiles.size} 份文件中的记录保持一致。`,
      entries: entries.slice(0, 4),
    });
  }

  // 2. Surface cross-document asset ID / baseline redline divergence annotations cleanly
  for (const ann of annotations) {
    if (
      ann.ruleId !== 'rule:baseline-blacklist-scan' &&
      ann.ruleId !== 'rule:asset-id-consistency'
    ) {
      continue;
    }
    const baseRef = ann.evidenceRefs[0];
    const dedup = `ann:${ann.ruleId}:${ann.anchor.filePath}:${ann.anchor.lineStart}`;
    if (seenKey.has(dedup)) continue;
    seenKey.add(dedup);

    const entries: CrossDocumentComparisonItem['entries'] = [];
    if (baseRef) {
      const refDoc = textDocs.find((d) => d.path === baseRef.target);
      entries.push({
        filePath: baseRef.target,
        tier: refDoc?.tier ?? 'tier0_baseline',
        line: baseRef.line ?? 1,
        value: baseRef.label,
        excerpt: baseRef.excerpt ?? baseRef.label,
      });
    }
    const targetDoc = textDocs.find((d) => d.path === ann.anchor.filePath);
    entries.push({
      filePath: ann.anchor.filePath,
      tier: targetDoc?.tier ?? 'tier2_deliverable',
      line: ann.anchor.lineStart,
      value: ann.marginNote ?? ann.title,
      excerpt: ann.anchor.exactQuote.slice(0, 140),
    });

    items.push({
      id: `cmp_ann_${items.length + 1}`,
      kind: ann.ruleId === 'rule:baseline-blacklist-scan' ? 'baseline_redline' : 'asset_id',
      topic: ann.title,
      status: 'diverged',
      summary: ann.explanation.slice(0, 140),
      targetAnnotationId: ann.id,
      entries,
    });
  }

  // Sort diverged conflicts first so reviewers see high-value diffs immediately
  return items
    .sort((a, b) => (a.status === 'diverged' ? 0 : 1) - (b.status === 'diverged' ? 0 : 1))
    .slice(0, 20);
}
