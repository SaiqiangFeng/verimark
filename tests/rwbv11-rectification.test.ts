import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { describe, expect, it, vi } from 'vitest';
import {
  computeCountsAndVerdict,
  inspectDocuments,
  runLiveSourceVerification,
  type InputDocument,
} from '../packages/core/src/index.js';
import { loadTargetDocuments } from '../packages/cli/src/fs-loader.js';
import { ensureNode20PdfPolyfills, parsePdfBytes } from '../packages/cli/src/pdf-reader.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

describe('RWBV-1.1 Rectification Acceptance Criteria (AC-01 through AC-09)', () => {
  it('AC-01: parses PDFs even when Promise.withResolvers is absent (Node 20) and isolates corrupted PDFs in multi-file scans', async () => {
    // 1. Simulate Node 20 environment where Promise.withResolvers is undefined
    const promiseObj = Promise as unknown as { withResolvers?: unknown };
    const origWithResolvers = promiseObj.withResolvers;
    try {
      delete promiseObj.withResolvers;
      expect(typeof promiseObj.withResolvers).toBe('undefined');
      ensureNode20PdfPolyfills();
      expect(typeof promiseObj.withResolvers).toBe('function');

      const pdfDoc = await PDFDocument.create();
      const page = pdfDoc.addPage([400, 300]);
      const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
      page.drawText('Node 20 PDF Polyfill Verification Text 2026', { x: 24, y: 240, size: 12, font });
      const pdfBytes = await pdfDoc.save();

      const parsed = await parsePdfBytes(pdfBytes);
      expect(parsed.pageCount).toBe(1);
      expect(parsed.text).toContain('Node 20 PDF Polyfill Verification Text');
    } finally {
      promiseObj.withResolvers = origWithResolvers;
    }

    // 2. Corrupted PDF in a multi-file folder must NOT abort the whole directory scan
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'verimark-ac01-'));
    try {
      fs.writeFileSync(path.join(tmpDir, 'valid-note.md'), '# 正常文档\n本季度依据 [ledger.csv](./ledger.csv) 达成目标。', 'utf-8');
      fs.writeFileSync(path.join(tmpDir, 'corrupted.pdf'), Buffer.from('NOT_A_VALID_PDF_BINARY_HEADER'));

      const loaded = await loadTargetDocuments(tmpDir);
      expect(loaded.documents.some((d) => d.path === 'valid-note.md')).toBe(true);
      expect(loaded.loadWarnings.length).toBe(1);
      expect(loaded.loadWarnings[0]).toContain('corrupted.pdf');

      const report = await inspectDocuments(loaded.documents, {
        mode: 'full',
        loadWarnings: loaded.loadWarnings,
      });
      expect(report.coverage.uncheckedBlindSpots.some((b) => b.includes('corrupted.pdf'))).toBe(true);
      expect(report.annotations.some((a) => a.ruleId === 'rule:file-load-warning')).toBe(true);
      expect(report.verdict).not.toBe('PASS');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('AC-02 & AC-03: clears stale live-verification blindspot text and catches retractions via Crossref updated-by AND OpenAlex fallback', async () => {
    const doc: InputDocument = {
      path: 'paper-a04.md',
      kind: 'markdown',
      content: [
        '# 学术论文综述',
        '该临床结论引自过往研究 [1] 与 [2]。',
        '## 参考文献',
        '[1] Updated-By Retracted Paper. doi:10.1000/retracted.updatedby.01',
        '[2] OpenAlex-Only Retracted Paper. doi:10.1000/retracted.openalex.02',
      ].join('\n'),
    };

    const baseReport = await inspectDocuments([doc], { mode: 'lite', profileId: 'academic-homework' });
    expect(
      baseReport.coverage.uncheckedBlindSpots.some((b) => b.includes('尚未执行免费公开库联网查证'))
    ).toBe(true);

    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('retracted.updatedby.01')) {
        // Crossref returns 200 with retraction ONLY in updated-by (not update-to!)
        return new Response(
          JSON.stringify({
            message: {
              title: ['Original Clinical Study'],
              'updated-by': [{ type: 'retraction', label: 'Retraction' }],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('api.crossref.org') && url.includes('retracted.openalex.02')) {
        // Crossref has NO retraction metadata at all
        return new Response(
          JSON.stringify({
            message: {
              title: ['Second Clinical Study'],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('api.openalex.org') && url.includes('retracted.openalex.02')) {
        // OpenAlex cross-check catches is_retracted: true!
        return new Response(
          JSON.stringify({
            title: 'Second Clinical Study',
            is_retracted: true,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('{}', { status: 404 });
    }) as unknown as typeof fetch;

    const liveReport = await runLiveSourceVerification(baseReport, [doc], {
      fetchImpl: mockFetch,
      resolveHostIps: async () => ['93.184.216.34'],
    });

    // AC-02: stale offline blindspot message must be gone after --verify-live
    expect(
      liveReport.coverage.uncheckedBlindSpots.some((b) => b.includes('尚未执行免费公开库联网查证'))
    ).toBe(false);
    expect(
      liveReport.coverage.uncheckedBlindSpots.some((b) => b.includes('仅核验学术条目真实存在与网页可达性'))
    ).toBe(true);

    // AC-03: BOTH retracted DOIs must be caught as blockers -> FAIL
    const retractionAnns = liveReport.annotations.filter((a) => a.ruleId === 'rule:live-retraction-check');
    expect(retractionAnns.length).toBe(2);
    expect(retractionAnns.every((a) => a.sourceState === 'source_retracted_or_invalid')).toBe(true);
    expect(liveReport.verdict).toBe('FAIL');
  });

  it('AC-04: catches p < 0.01 without sample size (adversarial) and does NOT false-positive when N is disclosed (positive)', async () => {
    const missingN: InputDocument = {
      path: 'a03-missing-n.md',
      kind: 'markdown',
      content: '# 实验结果\n在对比测试中，实验组显著优于对照组（p < 0.01）。',
    };
    const rMissing = await inspectDocuments([missingN], { mode: 'lite', profileId: 'research-dossier' });
    expect(
      rMissing.annotations.some(
        (a) => a.ruleId === 'rule:research-methodology-gap' && a.title.includes('样本量')
      )
    ).toBe(true);
    expect(rMissing.verdict).toBe('NEEDS_HUMAN');

    const withN: InputDocument = {
      path: 'a03-with-n.md',
      kind: 'markdown',
      content: '# 实验结果\n在对比测试中，实验组（N=120，对照组 N=120）显著优于对照组（p < 0.01）。',
    };
    const rWithN = await inspectDocuments([withN], { mode: 'lite', profileId: 'research-dossier' });
    expect(rWithN.annotations.some((a) => a.ruleId === 'rule:research-methodology-gap')).toBe(false);
  });

  it('AC-05: prevents silent comforting PASS on zero-verified or offline-unverified-citation substantive documents while preserving pure verdict contract', async () => {
    // Pure verdict function backward compatibility
    expect(computeCountsAndVerdict([]).verdict).toBe('PASS');

    // Substantive document with zero verifiable sources and no triggered conflict must NOT silently PASS
    const opaqueOutline: InputDocument = {
      path: 'opaque-summary.md',
      kind: 'markdown',
      content: [
        '# 项目推进纪要与阶段总结',
        '本阶段团队围绕整体架构梳理了主要交付节点，并在内部评审会上同步了核心设计思路与后续协作分工。',
        '各业务小组已经完成阶段性文档归档，后续将继续跟进上下游联调与上线前的常规准备工作，确保整体节奏平稳推进。',
      ].join('\n'),
    };
    const rOpaque = await inspectDocuments([opaqueOutline], { mode: 'lite', profileId: 'executive-report' });
    expect(rOpaque.verdict).toBe('NEEDS_HUMAN');
    expect(rOpaque.annotations.some((a) => a.ruleId === 'rule:coverage-insufficiency-guard')).toBe(true);

    // Offline document with only unverified external citation must NOT silently PASS before live verification
    const unverifiedDoiDoc: InputDocument = {
      path: 'unverified-cite.md',
      kind: 'markdown',
      content: [
        '# 论文摘录',
        '前人工作讨论了大语言模型规模扩展的风险与局限，提出需要审慎评估语料治理与计算成本的长期影响 [1]。',
        '本文进一步梳理了相关模型评估方法在教育场景下的应用边界与实践观察，供课程研讨使用 [1]。',
        '## 参考文献',
        '[1] Bender et al. (2021). On the Dangers of Stochastic Parrots. doi:10.1145/3442188.3445922',
      ].join('\n'),
    };
    const rOffline = await inspectDocuments([unverifiedDoiDoc], { mode: 'lite', profileId: 'academic-homework' });
    expect(rOffline.verdict).toBe('NEEDS_HUMAN');
    expect(rOffline.annotations.some((a) => a.ruleId === 'rule:coverage-insufficiency-guard')).toBe(true);

    // Document with locally grounded verifiable link and zero issues legitimately earns PASS
    const locallyGrounded: InputDocument = {
      path: 'grounded.md',
      kind: 'markdown',
      content: [
        '# 归档核对说明',
        '本节配置清单与历史记录已完整核对，详见本地台账（[ledger.csv](./ledger.csv)）。',
        '所有对外说明均严格限定在本期已验收范围之内，详细条目见本地记录（[spec.md](./spec.md)）。',
      ].join('\n'),
    };
    const rGrounded = await inspectDocuments([locallyGrounded], { mode: 'lite', profileId: 'article-essay' });
    expect(rGrounded.verdict).toBe('PASS');
  });

  it('AC-06: catches horizontal row sum, profit subtraction, margin ratio formula, and bullet-list total mismatches without false-positiving clean math', async () => {
    // 1. Horizontal row sum mismatch
    const hSumBad: InputDocument = {
      path: 'hsum-bad.md',
      kind: 'markdown',
      content: [
        '| 区域 | Q1 | Q2 | Q3 | 合计 |',
        '|---|---|---|---|---|',
        '| 华东 | 10 | 20 | 30 | 80 |',
      ].join('\n'),
    };
    const rHSum = await inspectDocuments([hSumBad], { mode: 'lite', profileId: 'executive-report' });
    expect(rHSum.verdict).toBe('FAIL');
    expect(rHSum.annotations.some((a) => a.title.includes('横向行加总不平') && a.title.includes('60'))).toBe(true);

    // 2. Profit subtraction mismatch (F02) + margin ratio mismatch (F04)
    const profitAndRatioBad: InputDocument = {
      path: 'f02-f04.md',
      kind: 'markdown',
      content: [
        '# 财务摘要',
        '| 项目 | 金额（万元） |',
        '|---|---|',
        '| 营业收入 | 500 |',
        '| 营业成本 | 320 |',
        '| 毛利 | 210 |',
        '| 毛利率 | 35% |',
      ].join('\n'),
    };
    const rProfit = await inspectDocuments([profitAndRatioBad], { mode: 'lite', profileId: 'executive-report' });
    expect(rProfit.verdict).toBe('FAIL');
    expect(rProfit.annotations.some((a) => a.title.includes('毛利计算不平') && a.title.includes('180'))).toBe(true);
    expect(rProfit.annotations.some((a) => a.title.includes('毛利率公式计算不平') && a.title.includes('42%'))).toBe(true);

    // 3. Bullet-list total mismatch (weekly report / wage list)
    const listBad: InputDocument = {
      path: 'weekly-list.md',
      kind: 'markdown',
      content: [
        '# 产品部周报',
        '- 华东区签约：120 万元',
        '- 华南区签约：85 万元',
        '- 华北区签约：60 万元',
        '- 合计：310 万元',
      ].join('\n'),
    };
    const rList = await inspectDocuments([listBad], { mode: 'lite', profileId: 'executive-report' });
    expect(rList.verdict).toBe('FAIL');
    expect(rList.annotations.some((a) => a.title.includes('列表明细加总不平') && a.title.includes('265'))).toBe(true);

    // 4. Positive clean math control: zero arithmetic conflict annotations!
    const cleanMath: InputDocument = {
      path: 'clean-finance.md',
      kind: 'markdown',
      content: [
        '| 项目 | 金额（万元） |',
        '|---|---|',
        '| 营业收入 | 500 |',
        '| 营业成本 | 300 |',
        '| 毛利 | 200 |',
        '| 毛利率 | 40% |',
        '',
        '- 1月工资：5000 元',
        '- 2月工资：5000 元',
        '- 合计：10000 元',
      ].join('\n'),
    };
    const rClean = await inspectDocuments([cleanMath], { mode: 'lite', profileId: 'executive-report' });
    expect(rClean.annotations.some((a) => a.category === 'arithmetic' && a.status === 'conflict')).toBe(false);
  });

  it('AC-07: preserves literary metaphor exemption, blocks news/clickbait factual evasion, and calibrates vague academic citations to NEEDS_HUMAN', async () => {
    // 1. News press release with anonymous source + extreme claim MUST NOT hide behind rhetoric exemption
    const newsBad: InputDocument = {
      path: 'news-n02.md',
      kind: 'markdown',
      content: [
        '# 本报讯：生成式工具引发内容行业震动',
        '记者获悉，知情人士透露，某行业效率提升 500%，新方案将零风险全面替代传统人工编辑，相关岗位价值归零。',
      ].join('\n'),
    };
    const rNews = await inspectDocuments([newsBad], { mode: 'lite', profileId: 'article-essay' });
    expect(rNews.scholarSummary.rhetoricExemptionActive).toBe(false);
    expect(rNews.verdict).not.toBe('PASS');
    expect(rNews.annotations.some((a) => a.title.includes('知情人士透露'))).toBe(true);
    expect(rNews.annotations.some((a) => a.ruleId === 'rule:absolutist-exaggeration')).toBe(true);

    // 2. Academic doc with only vague "研究表明" (no fake DOI / no dangling ref) => NEEDS_HUMAN, NOT FAIL (A02)
    const academicVague: InputDocument = {
      path: 'a02-vague.md',
      kind: 'markdown',
      content: [
        '# 课程作业初稿',
        '研究表明大模型在辅助阅读任务中能够提高信息初筛速度。',
      ].join('\n'),
    };
    const rAcad = await inspectDocuments([academicVague], { mode: 'lite', profileId: 'academic-homework' });
    expect(rAcad.verdict).toBe('NEEDS_HUMAN');
    expect(rAcad.annotations.some((a) => a.ruleId === 'rule:unverified-quotes-citations' && a.severity === 'high')).toBe(true);
  });

  it('AC-08: detects legal arbitration filings, suppresses academic date/amount false positives, and still catches wage-sum, base-mismatch, and exhibit errors', async () => {
    const legalDoc: InputDocument = {
      path: 'arbitration-synthetic.md',
      kind: 'markdown',
      content: [
        '# 劳动争议仲裁申请书（脱敏测试夹具）',
        '申请人：张某（1994年11月21日出生）',
        '被申请人：某示例文化旅游有限公司',
        '## 仲裁请求',
        '一、请求支付拖欠工资合计 18,000 元，月工资标准 6,500 元：',
        '- 2025年1月工资：5,000 元',
        '- 2025年2月工资：5,000 元',
        '- 2025年3月工资：5,000 元',
        '- 合计：18,000 元',
        '二、依据《劳动合同法》第38条、第46条主张经济补偿金，按补偿基数 8,000 元计算（详见证据 5）。',
        '## 证据目录',
        '| 序号 | 证据名称 | 页码 |',
        '|---|---|---|',
        '| 证据 1 | 录用通知书 | 共 5 页（第 1-8 页） |',
        '| 证据 2 | 工资明细表 | 共 2 页（第 9-10 页） |',
      ].join('\n'),
    };

    const report = await inspectDocuments([legalDoc], { mode: 'lite', profileId: 'research-dossier' });
    // 1. Explicit unsupported-domain guard & blindspot disclaimer
    expect(report.annotations.some((a) => a.ruleId === 'rule:unsupported-domain-guard')).toBe(true);
    expect(report.coverage.uncheckedBlindSpots.some((b) => b.includes('不审查法律请求是否成立'))).toBe(true);
    // 2. Zero academic "bare date/amount/statute" false positives!
    expect(report.annotations.some((a) => a.ruleId === 'rule:unverified-dates-stats')).toBe(false);
    // 3. Real internal arithmetic & consistency bugs ARE caught:
    //    - Wage sum: 5000+5000+5000 = 15000 != 18000 (L01)
    expect(report.annotations.some((a) => a.title.includes('列表明细加总不平') && a.title.includes('15000'))).toBe(true);
    //    - Salary base conflict: 6,500元 vs 8,000元 (L04)
    expect(report.annotations.some((a) => a.title.includes('月工资/薪酬基数'))).toBe(true);
    //    - Dangling exhibit 5 + page count mismatch (5 pages vs pages 1-8 = 8 pages) (L03)
    expect(report.annotations.some((a) => a.title.includes('证据 5'))).toBe(true);
    expect(report.annotations.some((a) => a.title.includes('页数与页码范围不一致'))).toBe(true);
  });

  it('AC-09: detects generic cross-document table divergences, named metric conflicts, and completion-status tension (M01-M04)', async () => {
    const docsConflict: InputDocument[] = [
      {
        path: 'master-plan.md',
        tier: 'tier0_baseline',
        content: [
          '# 项目总纲',
          '本项目总纲规划全剧共 54 集，总预算 120 万元。',
          '| 模块 | 预算（万元） | 状态 |',
          '|---|---|---|',
          '| 动画渲染 | 60 | 进行中 |',
          '| 音频后期 | 40 | 已完成 |',
        ].join('\n'),
      },
      {
        path: 'progress-ledger.md',
        tier: 'tier1_ledger',
        content: [
          '# 制作进度表',
          '分集目录共计 53 集，当前制作进度已完成 52/54，仍有 2 项未闭环。',
          '| 模块 | 负责人 | 预算（万元） | 状态 |',
          '|---|---|---|---|',
          '| 动画渲染 | 李四 | 80 | 进行中 |',
          '| 音频后期 | 王五 | 40 | 已完成 |',
        ].join('\n'),
      },
      {
        path: 'final-acceptance.md',
        tier: 'tier3_summary',
        content: [
          '# 终审验收报告',
          '截至今日，本项目验收全部通过，所有任务已全部完成。',
        ].join('\n'),
      },
    ];

    const report = await inspectDocuments(docsConflict, { mode: 'full', profileId: 'aigc-creative' });
    // Shared table key divergence across different column positions (预算 60 vs 80)
    expect(
      report.annotations.some((a) => a.title.includes('跨文件表格口径不一致') && a.title.includes('动画渲染'))
    ).toBe(true);
    // Named episode-count conflict (54集 vs 53集)
    expect(
      report.annotations.some((a) => a.title.includes('跨文件关键指标冲突') && a.title.includes('54集') && a.title.includes('53集'))
    ).toBe(true);
    // Completion-status tension (进度 52/54 vs 验收全部通过)
    expect(
      report.annotations.some((a) => a.title.includes('跨文件完工状态矛盾'))
    ).toBe(true);
    expect((report.crossDocComparisons ?? []).some((c) => c.status === 'diverged')).toBe(true);

    // Positive aligned multi-file control: zero cross-doc conflict annotations!
    const docsAligned: InputDocument[] = [
      {
        path: 'plan-ok.md',
        content: '本项目总纲规划全剧共 54 集，总预算 120 万元。\n| 模块 | 预算（万元） |\n|---|---|\n| 动画渲染 | 60 |',
      },
      {
        path: 'ledger-ok.md',
        content: '分集目录共计 54 集，总预算 120 万元。\n| 模块 | 预算（万元） |\n|---|---|\n| 动画渲染 | 60 |',
      },
    ];
    const rAligned = await inspectDocuments(docsAligned, { mode: 'full', profileId: 'aigc-creative' });
    expect(rAligned.annotations.some((a) => a.title.includes('跨文件'))).toBe(false);
  });

  it('verifies bundled open .docx and .pdf sample fixtures parse and inspect cleanly out of the box', async () => {
    const officeDir = path.join(REPO_ROOT, 'examples/sample-office-formats');
    const loaded = await loadTargetDocuments(officeDir);
    expect(loaded.loadWarnings).toHaveLength(0);
    expect(loaded.documents.some((d) => d.path.endsWith('.docx'))).toBe(true);
    expect(loaded.documents.some((d) => d.path.endsWith('.pdf'))).toBe(true);

    const docxDoc = loaded.documents.find((d) => d.path.endsWith('.docx'))!;
    const docxReport = await inspectDocuments([docxDoc], { mode: 'lite', profileId: 'executive-report' });
    expect(docxReport.verdict).toBe('FAIL');
    expect(docxReport.annotations.some((a) => a.category === 'arithmetic' && a.status === 'conflict')).toBe(true);
  });
});
