import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  buildCrossDocumentComparisons,
  computeActionProgress,
  computeCountsAndVerdict,
  inspectDocuments,
  listProfiles,
  listReviewTasks,
  parseDocument,
  recommendTasksForProfile,
  renderHumanSignoffMarkdown,
  type AnnotationItem,
  type InputDocument,
} from '../packages/core/src/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

describe('VeriMark V0.4 Stage B — 6-Task Composition, Workflows, Cross-Doc Diff & Action Closure', () => {
  it('V04-B01: composes rules dynamically from the 6 orthogonal user tasks without breaking legacy profiles', async () => {
    const tasks = listReviewTasks();
    expect(tasks).toHaveLength(6);
    expect(tasks.map((t) => t.id)).toEqual([
      'fact_check',
      'data_check',
      'source_check',
      'consistency_check',
      'risk_review',
      'delivery_review',
    ]);

    // Every legacy profile maps cleanly to a non-empty recommended task preset
    for (const profile of listProfiles()) {
      const singleRec = recommendTasksForProfile(profile.id, { hasMultipleDocs: false });
      const multiRec = recommendTasksForProfile(profile.id, { hasMultipleDocs: true, hasImages: true });
      expect(singleRec.length).toBeGreaterThanOrEqual(3);
      expect(multiRec).toContain('consistency_check');
      expect(multiRec).toContain('delivery_review');
    }

    const doc: InputDocument = {
      path: 'mixed-brief.md',
      kind: 'markdown',
      tier: 'tier2_deliverable',
      content: `# 季度总结\n\n| 渠道 | 金额(万) | 占比 |\n|---|---|---|\n| 线上 | 50 | 45% |\n| 线下 | 30 | 45% |\n| 合计 | 99 | 100% |\n\n目前任务已经全部完成，零误差，彻底解决所有问题。`,
    };

    // Only data_check enabled: arithmetic/share errors caught, absolutist risk rules NOT active
    const dataOnly = await inspectDocuments([doc], {
      mode: 'lite',
      profileId: 'executive-report',
      tasks: ['data_check'],
    });
    expect(dataOnly.activeTasks).toEqual(['data_check']);
    expect(dataOnly.annotations.some((a) => a.ruleId === 'rule:arithmetic-denominator-check')).toBe(true);
    expect(dataOnly.annotations.some((a) => a.ruleId === 'rule:absolutist-exaggeration')).toBe(false);

    // Only risk_review enabled: absolutist exaggeration caught, arithmetic rule NOT active
    const riskOnly = await inspectDocuments([doc], {
      mode: 'lite',
      profileId: 'executive-report',
      tasks: ['risk_review'],
    });
    expect(riskOnly.activeTasks).toEqual(['risk_review']);
    expect(riskOnly.annotations.some((a) => a.ruleId === 'rule:absolutist-exaggeration')).toBe(true);
    expect(riskOnly.annotations.some((a) => a.ruleId === 'rule:arithmetic-denominator-check')).toBe(false);
  });

  it('V04-B02: maps Quick Review vs Project Audit cleanly and keeps Quick Review complete on single docs', async () => {
    const doc: InputDocument = {
      path: 'q4-exec-briefing.md',
      kind: 'markdown',
      tier: 'tier2_deliverable',
      content: fs.readFileSync(
        path.join(REPO_ROOT, 'examples/sample-executive-deck/q4-exec-briefing.md'),
        'utf-8'
      ),
    };

    const quick = await inspectDocuments([doc], { mode: 'lite', profileId: 'executive-report' });
    const full = await inspectDocuments([doc], { mode: 'full', profileId: 'executive-report' });

    expect(quick.workflow).toBe('quick_review');
    expect(full.workflow).toBe('project_audit');
    // Quick Review must NOT artificially cripple single-doc findings (arithmetic, denominator, absolutist, internal)
    expect(quick.annotations.some((a) => a.ruleId === 'rule:arithmetic-denominator-check')).toBe(true);
    expect(quick.annotations.length).toBeGreaterThanOrEqual(full.annotations.length - 1);
    // Single-doc comparison list stays cleanly empty
    expect(quick.crossDocComparisons).toEqual([]);
  });

  it('V04-B04: detects cross-document table metric divergence and baseline redline conflicts', async () => {
    const planDoc: InputDocument = {
      path: '01-baseline-charter.md',
      kind: 'markdown',
      tier: 'tier0_baseline',
      content: `# 基准立项母本（红线规范）\n\n- 严禁出现「免费永久承诺」表述。\n\n| 指标 | 数值 | 负责人 |\n|---|---|---|\n| 季度营收 | 1200 万 | 张三 |\n| 活跃用户 | 50 万 | 李四 |\n`,
    };
    const finalDoc: InputDocument = {
      path: '02-final-report.md',
      kind: 'markdown',
      tier: 'tier2_deliverable',
      content: `# 终版项目交付报告\n\n产品上线后我们将提供免费永久承诺以提升转化。\n\n| 指标 | 数值 | 负责人 |\n|---|---|---|\n| 季度营收 | 1500 万 | 张三 |\n| 活跃用户 | 50 万 | 李四 |\n`,
    };

    const report = await inspectDocuments([planDoc, finalDoc], {
      mode: 'full',
      profileId: 'executive-report',
    });

    expect(report.workflow).toBe('project_audit');
    expect(report.crossDocComparisons && report.crossDocComparisons.length).toBeGreaterThanOrEqual(2);

    const revDiff = report.crossDocComparisons?.find((c) => c.topic.includes('季度营收'));
    expect(revDiff?.status).toBe('diverged');
    expect(revDiff?.entries.length).toBe(2);

    const mauAligned = report.crossDocComparisons?.find((c) => c.topic.includes('活跃用户'));
    expect(mauAligned?.status).toBe('aligned');

    const redlineDiff = report.crossDocComparisons?.find((c) => c.kind === 'baseline_redline');
    expect(redlineDiff?.status).toBe('diverged');

    // Negative check: single document returns empty comparisons directly
    expect(buildCrossDocumentComparisons([parseDocument(finalDoc)], report.annotations)).toEqual([]);
  });

  it('V04-B03: accepted_risk decision clears unresolved blockers and updates Review Action Closure progress', async () => {
    const sampleAnnotations: AnnotationItem[] = [
      {
        id: 'ann_blocker_1',
        ruleId: 'rule:baseline-blacklist-scan',
        title: '命中基准红线禁令',
        status: 'conflict',
        severity: 'blocker',
        category: 'baseline',
        origin: 'baseline_rule',
        anchor: {
          anchorId: 'anc_1',
          filePath: 'draft.md',
          blockIndex: 0,
          lineStart: 3,
          lineEnd: 3,
          charStart: 0,
          charEnd: 10,
          prefix: '',
          exactQuote: '违规表述',
          suffix: '',
        },
        explanation: '违背母本禁令',
        evidenceRefs: [],
        suggestedQueries: [],
        rewriteOptions: [],
        createdAt: new Date().toISOString(),
      },
      {
        id: 'ann_unverified_2',
        ruleId: 'rule:unverified-dates-stats',
        title: '缺少出处的统计数据',
        status: 'unverified',
        severity: 'medium',
        category: 'citation',
        origin: 'deterministic',
        anchor: {
          anchorId: 'anc_2',
          filePath: 'draft.md',
          blockIndex: 1,
          lineStart: 5,
          lineEnd: 5,
          charStart: 12,
          charEnd: 24,
          prefix: '',
          exactQuote: '增长了 42%',
          suffix: '',
        },
        explanation: '缺少数据出处',
        evidenceRefs: [],
        suggestedQueries: [],
        rewriteOptions: [],
        createdAt: new Date().toISOString(),
      },
    ];

    // Before human decisions: FAIL with 2 pending items
    const beforeVerdict = computeCountsAndVerdict(sampleAnnotations);
    expect(beforeVerdict.verdict).toBe('FAIL');
    expect(beforeVerdict.counts.blockers).toBe(1);
    const beforeProgress = computeActionProgress(sampleAnnotations);
    expect(beforeProgress.pending).toBe(2);
    expect(beforeProgress.resolvedTotal).toBe(0);

    // Mark blocker as accepted_risk => transitions from FAIL to NEEDS_HUMAN (1 pending remains)
    sampleAnnotations[0].humanDecision = {
      action: 'accepted_risk',
      decidedAt: new Date().toISOString(),
    };
    const midVerdict = computeCountsAndVerdict(sampleAnnotations);
    expect(midVerdict.counts.blockers).toBe(0);
    expect(midVerdict.verdict).toBe('NEEDS_HUMAN');
    const midProgress = computeActionProgress(sampleAnnotations);
    expect(midProgress.acceptedRisk).toBe(1);
    expect(midProgress.pending).toBe(1);

    // Mark second item as verified_by_human => all actionable resolved => PASS with honest note
    sampleAnnotations[1].humanDecision = {
      action: 'verified_by_human',
      decidedAt: new Date().toISOString(),
    };
    const afterVerdict = computeCountsAndVerdict(sampleAnnotations);
    expect(afterVerdict.verdict).toBe('PASS');
    expect(afterVerdict.verdictSummary).toContain('不代表全文获得绝对真实性认证');

    // Signoff markdown reflects accepted_risk as checked [x]
    const dummyReport = await inspectDocuments(
      [{ path: 'draft.md', kind: 'markdown', content: '# Draft\n\n测试正文。' }],
      { mode: 'full' }
    );
    dummyReport.annotations = sampleAnnotations;
    const signoffMd = renderHumanSignoffMarkdown(dummyReport);
    expect(signoffMd).toContain('- [x]');
    expect(signoffMd).toContain('已接受风险');
  });

  it('V04-B05: enforces 0.4.0 version alignment, zero legacy meta-labels, and honest V0.5 blind-test status', () => {
    const versionFiles = [
      'package.json',
      'packages/core/package.json',
      'packages/cli/package.json',
      'packages/web/package.json',
      'packages/extension/package.json',
      'packages/extension/manifest.json',
    ];
    const rootPkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf-8')) as { version: string };
    expect(rootPkg.version).toBe('0.4.1');
    for (const rel of versionFiles) {
      const json = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, rel), 'utf-8')) as { version: string };
      expect(json.version, `${rel} should match root version ${rootPkg.version}`).toBe(rootPkg.version);
    }

    // Zero legacy meta-labels in active surfaces
    const checkedFiles = [
      'README.md',
      'packages/web/src/app.ts',
      'packages/extension/src/content.ts',
      'docs/CHARTER-AND-PRD.md',
      'docs/DESIGN-AND-VIZ.md',
    ];
    for (const rel of checkedFiles) {
      const txt = fs.readFileSync(path.join(REPO_ROOT, rel), 'utf-8');
      expect(txt).not.toMatch(/清北|学霸/);
    }

    // Traceability includes V04-B01..B05 and honestly keeps PLAN-V05 uncompleted
    const trace = fs.readFileSync(path.join(REPO_ROOT, 'docs/TRACEABILITY-AND-TESTS.md'), 'utf-8');
    expect(trace).toContain('V04-B01');
    expect(trace).toContain('V04-B05');
    expect(trace).toContain('PLAN-V05');
    expect(trace).toContain('尚未执行');
  });
});
