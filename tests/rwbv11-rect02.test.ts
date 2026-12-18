import { strToU8, zipSync } from 'fflate';
import { describe, expect, it, vi } from 'vitest';
import {
  inspectDocuments,
  parseDocxBytes,
  runLiveSourceVerification,
  type InputDocument,
} from '../packages/core/src/index.js';

/**
 * RWBV-1.1-RECT-02 Mandatory Positive, Negative & Boundary Test Suite (v0.4.2)
 * Covers ALL required samples:
 * - Package A: A-STAT-01..06 + R07 + DOCX native footnotes
 * - Package B: B-DOI-01..07 + A04/R06 + offline short DOI & proxy DNS failure guards
 * - Package C: C-FIN-01..09 + F02/F04/R01/R02
 * - Package D: D-CROSS-01..09 + M01..M04/R03
 * - Package E: AI04 (6 data-mismatch scenarios) + R04/N02/N04 news expression boundaries
 */

function createMinimalDocxWithFootnote(bodyParagraph: string, footnoteText: string): Uint8Array {
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p>
      <w:r><w:t>${bodyParagraph}</w:t></w:r>
      <w:r><w:footnoteReference w:id="1"/></w:r>
    </w:p>
  </w:body>
</w:document>`;
  const footnotesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:t>---</w:t></w:r></w:p></w:footnote>
  <w:footnote w:id="1"><w:p><w:r><w:t>${footnoteText}</w:t></w:r></w:p></w:footnote>
</w:footnotes>`;
  return zipSync({
    'word/document.xml': strToU8(documentXml),
    'word/footnotes.xml': strToU8(footnotesXml),
  });
}

describe('RWBV-1.1-RECT-02 Package A: Statistical Completeness & Footnote/Table/Appendix Linking', () => {
  it('A-STAT-01 & A03: flags p < 0.01 when no sample size N exists anywhere in document', async () => {
    const doc: InputDocument = {
      path: 'a-stat-01.md',
      content: '# 实验结果\n\n新策略组的转化率显著高于基线组（p < 0.01）。\n',
    };
    const rep = await inspectDocuments([doc], { mode: 'lite', profileId: 'research-dossier' });
    const hit = rep.annotations.find((a) => a.ruleId === 'rule:research-methodology-gap');
    expect(hit).toBeDefined();
    expect(hit?.title).toContain('缺样本量');
    expect(rep.verdict).toBe('NEEDS_HUMAN');
  });

  it('A-STAT-02 & R07: recognizes sample size N disclosed in Markdown footnote, table footnote, and native DOCX word/footnotes.xml without false positives', async () => {
    // 1. Markdown footnote [^1]
    const mdFootnote: InputDocument = {
      path: 'a-stat-02-fn.md',
      content: [
        '# 实验结果分析',
        '',
        '实验组转化率显著高于对照组（p < 0.01）[^1]。',
        '',
        '其他系统延迟与吞吐讨论在此略去。',
        '',
        '[^1]: 本项实验总样本量 N = 420（实验组 n = 210，对照组 n = 210），数据采集于 2026 年 Q1。',
      ].join('\n'),
    };
    const rMd = await inspectDocuments([mdFootnote], { mode: 'lite', profileId: 'research-dossier' });
    expect(rMd.annotations.some((a) => a.ruleId === 'rule:research-methodology-gap')).toBe(false);

    // 2. Table + table footnote ("注：...") — must NOT flag table header "| p 值 |" OR table data row!
    const tblFootnote: InputDocument = {
      path: 'r07-table-fn.md',
      content: [
        '# 临床研究报告',
        '',
        '| 指标 | 实验组 | 对照组 | p 值 |',
        '| --- | --- | --- | --- |',
        '| 有效率 | 78.5% | 61.2% | p < 0.01 |',
        '',
        '注：上述检验基于样本量 N = 320 例受试者（两组各 160 例）。',
      ].join('\n'),
    };
    const rTbl = await inspectDocuments([tblFootnote], { mode: 'lite', profileId: 'research-dossier' });
    expect(rTbl.annotations.some((a) => a.ruleId === 'rule:research-methodology-gap')).toBe(false);

    // 3. Real OOXML .docx with word/footnotes.xml
    const docxBytes = createMinimalDocxWithFootnote(
      '在双盲测试中，干预组得分显著高于对照组（p < 0.01）',
      '本项随机对照试验共纳入受试者样本量 N = 260（两组各 130 例）。'
    );
    const parsedDocx = parseDocxBytes(docxBytes);
    expect(parsedDocx.footnoteCount).toBe(1);
    expect(parsedDocx.markdown).toContain('[^1]');
    expect(parsedDocx.markdown).toContain('N = 260');
    const rDocx = await inspectDocuments(
      [{ path: 'r07.docx', content: parsedDocx.markdown, kind: 'docx', bytes: docxBytes }],
      { mode: 'lite', profileId: 'research-dossier' }
    );
    expect(rDocx.annotations.some((a) => a.ruleId === 'rule:research-methodology-gap')).toBe(false);
  });

  it('A-STAT-03: does NOT treat a sample size belonging to a DIFFERENT group/study as disclosing N for the current test', async () => {
    const doc: InputDocument = {
      path: 'a-stat-03.md',
      content: [
        '# 多阶段研究报告',
        '',
        '## 研究一（历史基线调研）',
        '研究一面向外部渠道回收基线问卷样本量 N = 500。',
        '',
        '## 研究二（线上模型实验）',
        '在研究二的线上对比实验中，新排序模型的点击率显著高于旧模型（p < 0.01）。',
      ].join('\n'),
    };
    const rep = await inspectDocuments([doc], { mode: 'lite', profileId: 'research-dossier' });
    const hit = rep.annotations.find((a) => a.ruleId === 'rule:research-methodology-gap');
    expect(hit).toBeDefined();
    expect(hit?.title).toContain('归属不明确');
    expect(hit?.explanation).toContain('不得直接混用');
  });

  it('A-STAT-04: flags ambiguous multiple conflicting N values across body and footnote for human confirmation', async () => {
    const doc: InputDocument = {
      path: 'a-stat-04.md',
      content: [
        '# 统计检验结果',
        '',
        '本项对比测试（N = 120）显示干预组表现显著优于对照组（p < 0.01）[^1]。',
        '',
        '[^1]: 本项实验最终入组样本量 N = 450。',
      ].join('\n'),
    };
    const rep = await inspectDocuments([doc], { mode: 'lite', profileId: 'research-dossier' });
    const hit = rep.annotations.find((a) => a.ruleId === 'rule:research-methodology-gap');
    expect(hit).toBeDefined();
    expect(hit?.title).toContain('对应关系待确认');
    expect(hit?.explanation).toContain('120');
    expect(hit?.explanation).toContain('450');
  });

  it('A-STAT-05: recognizes sample size disclosed inside a table column when prose omits N', async () => {
    const doc: InputDocument = {
      path: 'a-stat-05.md',
      content: [
        '# 教学干预实验',
        '',
        '| 分组 | 样本量 (N) | 平均分 |',
        '| --- | --- | --- |',
        '| 实验组 | 150 | 86.4 |',
        '| 对照组 | 150 | 78.1 |',
        '',
        '如上表所示，实验组期末平均分显著高于对照组（p < 0.01）。',
      ].join('\n'),
    };
    const rep = await inspectDocuments([doc], { mode: 'lite', profileId: 'research-dossier' });
    expect(rep.annotations.some((a) => a.ruleId === 'rule:research-methodology-gap')).toBe(false);
  });

  it('A-STAT-06: keeps multiple statistical tests with distinct sample sizes isolated (never borrows N from another test)', async () => {
    // Subcase 1: Both tests disclose their own distinct N -> zero false positives
    const bothDisclosed: InputDocument = {
      path: 'a-stat-06-ok.md',
      content: [
        '# 双实验报告',
        '',
        '## 实验一',
        '实验一（N = 180）结果表明策略 A 显著有效（p < 0.01）。',
        '',
        '## 实验二',
        '实验二（N = 95）结果表明策略 B 显著优于基线（p < 0.05）。',
      ].join('\n'),
    };
    const rOk = await inspectDocuments([bothDisclosed], { mode: 'lite', profileId: 'research-dossier' });
    expect(rOk.annotations.some((a) => a.ruleId === 'rule:research-methodology-gap')).toBe(false);

    // Subcase 2: Experiment 1 has N=180, Experiment 2 omits N -> Experiment 2 MUST still be flagged!
    const secondMissing: InputDocument = {
      path: 'a-stat-06-missing2.md',
      content: [
        '# 双实验报告',
        '',
        '## 实验一',
        '实验一（N = 180）结果表明策略 A 显著有效（p < 0.01）。',
        '',
        '## 实验二',
        '实验二结果表明策略 B 显著优于基线（p < 0.05）。',
      ].join('\n'),
    };
    const rMiss = await inspectDocuments([secondMissing], { mode: 'lite', profileId: 'research-dossier' });
    const hits = rMiss.annotations.filter((a) => a.ruleId === 'rule:research-methodology-gap');
    expect(hits.length).toBe(1);
    expect(hits[0].anchor.exactQuote).toContain('实验二');
  });
});

describe('RWBV-1.1-RECT-02 Package B: Dual-Source Retracted DOI Verification & State A/B/C Discipline', () => {
  it('B-DOI-01 (A04/R06): detects retracted AND withdrawn DOIs across Crossref & OpenAlex without truncating doi.org parens', async () => {
    const doc: InputDocument = {
      path: 'b-doi-01.md',
      content: [
        '# 医学综述',
        '早期论文提出该假说（https://doi.org/10.1016/S0140-6736(97)11096-0）。',
        '另一篇撤回论文见 doi: 10.1000/withdrawn.demo.2024。',
      ].join('\n'),
    };

    // Offline default MUST NOT silently PASS!
    const offline = await inspectDocuments([doc], { mode: 'lite', profileId: 'academic-homework' });
    expect(offline.verdict).toBe('NEEDS_HUMAN');
    // Must NOT emit a truncated garbage URL "https://doi.org/10.1016/S0140-6736(97"!
    expect(offline.sourceEvaluations.some((s) => s.kind === 'url' && s.target.includes('doi.org'))).toBe(false);
    expect(offline.sourceEvaluations.filter((s) => s.kind === 'doi').length).toBe(2);

    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('api.crossref.org') && url.includes('11096-0')) {
        return new Response(
          JSON.stringify({
            message: {
              title: ['RETRACTED: Wakefield 1998'],
              'updated-by': [{ type: 'retraction', label: 'Retraction', source: 'retraction-watch' }],
            },
          }),
          { status: 200 }
        );
      }
      if (url.includes('api.openalex.org') && url.includes('11096-0')) {
        return new Response(JSON.stringify({ title: 'RETRACTED: Wakefield 1998', is_retracted: true }), { status: 200 });
      }
      if (url.includes('api.crossref.org') && url.includes('withdrawn.demo.2024')) {
        return new Response(
          JSON.stringify({
            message: {
              title: ['WITHDRAWN: Demo Study'],
              'updated-by': [{ type: 'withdrawal', label: 'Withdrawal', source: 'publisher' }],
            },
          }),
          { status: 200 }
        );
      }
      if (url.includes('api.openalex.org') && url.includes('withdrawn.demo.2024')) {
        return new Response('', { status: 404 });
      }
      return new Response('', { status: 404 });
    }) as unknown as typeof fetch;

    const live = await runLiveSourceVerification(offline, [doc], {
      fetchImpl: mockFetch,
      resolveHostIps: async () => ['93.184.216.34'],
    });
    expect(live.verdict).toBe('FAIL');
    const retractions = live.annotations.filter((a) => a.ruleId === 'rule:live-retraction-check');
    expect(retractions.length).toBe(2);
    expect(live.sourceEvaluations.every((s) => s.retractionStatus === 'retracted')).toBe(true);
    expect(live.sourceEvaluations[0].registryChecks?.length).toBe(2);
  });

  it('B-DOI-02: valid non-retracted DOI yields State B with explicit queried registries & scope', async () => {
    const doc: InputDocument = {
      path: 'b-doi-02.md',
      content: '# 论文综述\n\n该方法参考了经典论文（doi: 10.1145/3442188.3445922）。\n',
    };
    const offline = await inspectDocuments([doc], { mode: 'lite', profileId: 'academic-homework' });
    expect(offline.verdict).toBe('NEEDS_HUMAN'); // never silent PASS offline!

    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('api.crossref.org')) {
        return new Response(
          JSON.stringify({
            message: {
              title: ['On the Dangers of Stochastic Parrots'],
              'update-policy': 'http://dx.doi.org/10.1145/crossmark_policy',
              issued: { 'date-parts': [[2021]] },
            },
          }),
          { status: 200 }
        );
      }
      if (url.includes('api.openalex.org')) {
        return new Response(
          JSON.stringify({
            title: 'On the Dangers of Stochastic Parrots',
            is_retracted: false,
            publication_year: 2021,
          }),
          { status: 200 }
        );
      }
      return new Response('', { status: 404 });
    }) as unknown as typeof fetch;

    const live = await runLiveSourceVerification(offline, [doc], {
      fetchImpl: mockFetch,
      resolveHostIps: async () => ['93.184.216.34'],
    });
    expect(live.verdict).toBe('PASS');
    const doiSrc = live.sourceEvaluations.find((s) => s.kind === 'doi');
    expect(doiSrc?.retractionStatus).toBe('no_retraction_found');
    expect(doiSrc?.registryChecks?.length).toBe(2);
    expect(live.annotations.some((a) => a.title.includes('未发现撤稿记录') && a.explanation.includes('Crossref') && a.explanation.includes('OpenAlex'))).toBe(true);
  });

  it('B-DOI-03: non-existent DOI (404 on both Crossref & OpenAlex) reports invalid/missing DOI as blocker FAIL', async () => {
    const doc: InputDocument = {
      path: 'b-doi-03.md',
      content: '参考论文（doi: 10.9999/nonexistent.fake.2099）。',
    };
    const offline = await inspectDocuments([doc], { mode: 'lite', profileId: 'academic-homework' });
    const mockFetch = vi.fn(async () => new Response('', { status: 404 })) as unknown as typeof fetch;
    const live = await runLiveSourceVerification(offline, [doc], {
      fetchImpl: mockFetch,
      resolveHostIps: async () => ['93.184.216.34'],
    });
    expect(live.verdict).toBe('FAIL');
    expect(live.sourceEvaluations[0].retractionStatus).toBe('not_found');
    expect(live.annotations.some((a) => a.status === 'conflict' && a.severity === 'blocker' && a.title.includes('404'))).toBe(true);
  });

  it('B-DOI-04: malformed DOI string is flagged as parse error even in offline mode', async () => {
    const doc: InputDocument = {
      path: 'b-doi-04.md',
      content: '# 文献引用\n\n参见文献 doi: 10.12/bad 与 https://doi.org/not-a-valid-doi 。\n',
    };
    const offline = await inspectDocuments([doc], { mode: 'lite', profileId: 'academic-homework' });
    expect(offline.verdict).toBe('NEEDS_HUMAN');
    expect(offline.sourceEvaluations.filter((s) => s.kind === 'malformed_doi').length).toBe(2);
    expect(offline.annotations.filter((a) => a.ruleId === 'rule:doi-format-check').length).toBe(2);
  });

  it('B-DOI-05: external timeout or proxy Fake-IP DNS block MUST remain State C (NEEDS_HUMAN) and NEVER collapse to PASS', async () => {
    const doc: InputDocument = {
      path: 'b-doi-05.md',
      content: '相关研究见 doi: 10.1016/S0140-6736(97)11096-0。',
    };
    const offline = await inspectDocuments([doc], { mode: 'lite', profileId: 'academic-homework' });
    expect(offline.verdict).toBe('NEEDS_HUMAN');

    // Case 1: Network ETIMEDOUT
    const timeoutFetch = vi.fn(async () => {
      throw new Error('ETIMEDOUT');
    }) as unknown as typeof fetch;
    const liveTimeout = await runLiveSourceVerification(offline, [doc], {
      fetchImpl: timeoutFetch,
      resolveHostIps: async () => ['93.184.216.34'],
    });
    expect(liveTimeout.verdict).toBe('NEEDS_HUMAN');
    expect(liveTimeout.sourceEvaluations[0].retractionStatus).toBe('unverifiable');
    expect(liveTimeout.coverage.liveSucceededSources).toBe(0);
    expect(liveTimeout.coverage.liveFailedSources).toBe(1);
    expect(liveTimeout.annotations.some((a) => a.ruleId === 'rule:live-verification-incomplete' && a.status === 'unknown')).toBe(true);

    // Case 2: VPN/Proxy Fake-IP 198.18.0.42 blocked by SSRF guard
    const liveProxyBlock = await runLiveSourceVerification(offline, [doc], {
      resolveHostIps: async () => ['198.18.0.42'],
    });
    expect(liveProxyBlock.verdict).toBe('NEEDS_HUMAN');
    expect(liveProxyBlock.sourceEvaluations[0].retractionStatus).toBe('unverifiable');
    expect(liveProxyBlock.annotations.some((a) => a.ruleId === 'rule:live-verification-incomplete')).toBe(true);
  });

  it('B-DOI-06: conflicting retraction status between Crossref and OpenAlex flags source conflict for human review (NEEDS_HUMAN)', async () => {
    const doc: InputDocument = {
      path: 'b-doi-06.md',
      content: '核心文献见 doi: 10.1000/conflict.demo.2025。',
    };
    const offline = await inspectDocuments([doc], { mode: 'lite', profileId: 'academic-homework' });
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('api.crossref.org')) {
        return new Response(
          JSON.stringify({
            message: {
              title: ['Contested Paper'],
              'updated-by': [{ type: 'retraction', label: 'Retraction' }],
            },
          }),
          { status: 200 }
        );
      }
      if (url.includes('api.openalex.org')) {
        return new Response(
          JSON.stringify({ title: 'Contested Paper', is_retracted: false }),
          { status: 200 }
        );
      }
      return new Response('', { status: 404 });
    }) as unknown as typeof fetch;

    const live = await runLiveSourceVerification(offline, [doc], {
      fetchImpl: mockFetch,
      resolveHostIps: async () => ['93.184.216.34'],
    });
    expect(live.verdict).toBe('NEEDS_HUMAN');
    expect(live.sourceEvaluations[0].retractionStatus).toBe('unverifiable');
    expect(live.sourceEvaluations[0].sourceState).toBe('source_conflicts');
    expect(live.annotations.some((a) => a.ruleId === 'rule:live-retraction-conflict' && a.title.includes('双源冲突'))).toBe(true);
  });

  it('B-DOI-07: missing retraction status fields in both registries MUST NOT be inferred as not-retracted (stays State C / NEEDS_HUMAN)', async () => {
    const doc: InputDocument = {
      path: 'b-doi-07.md',
      content: '参考条目见 doi: 10.1000/noschema.demo.2025。',
    };
    const offline = await inspectDocuments([doc], { mode: 'lite', profileId: 'academic-homework' });
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('api.crossref.org')) {
        return new Response(JSON.stringify({ message: { title: ['Minimal Record Without Crossmark'] } }), { status: 200 });
      }
      if (url.includes('api.openalex.org')) {
        // Explicitly omits `is_retracted` field!
        return new Response(JSON.stringify({ title: 'Minimal Record Without Crossmark', publication_year: 2025 }), { status: 200 });
      }
      return new Response('', { status: 404 });
    }) as unknown as typeof fetch;

    const live = await runLiveSourceVerification(offline, [doc], {
      fetchImpl: mockFetch,
      resolveHostIps: async () => ['93.184.216.34'],
    });
    expect(live.verdict).toBe('NEEDS_HUMAN');
    expect(live.sourceEvaluations[0].retractionStatus).toBe('unverifiable');
    expect(live.annotations.some((a) => a.ruleId === 'rule:live-retraction-unverifiable' && a.title.includes('未提供明确撤稿状态字段'))).toBe(true);
  });
});

describe('RWBV-1.1-RECT-02 Package C: Deterministic Financial Calculation Engine (C-FIN-01..09)', () => {
  it('C-FIN-01 (F02): pinpoints profit mismatch in row-label-with-unit tables AND multi-line bullet statements with all 9 forensic fields', async () => {
    const tableUnitsDoc: InputDocument = {
      path: 'c-fin-01-table.md',
      content: [
        '# 2026年Q1财务摘要',
        '| 指标 | 2026 Q1 |',
        '| --- | --- |',
        '| 一、营业收入（万元） | 1200 |',
        '| 减：营业成本（万元） | 800 |',
        '| 毛利（万元） | 500 |',
      ].join('\n'),
    };
    const rTbl = await inspectDocuments([tableUnitsDoc], { mode: 'lite', profileId: 'auto' });
    expect(rTbl.verdict).toBe('FAIL');
    const gpHit = rTbl.annotations.find((a) => a.title.includes('毛利计算不平'));
    expect(gpHit).toBeDefined();
    expect(gpHit?.explanation).toContain('【文件】');
    expect(gpHit?.explanation).toContain('【位置】');
    expect(gpHit?.explanation).toContain('【采用计算关系】');
    expect(gpHit?.explanation).toContain('【差异数值】');
    expect(gpHit?.explanation).toContain('400');

    const bulletDoc: InputDocument = {
      path: 'c-fin-01-bullets.md',
      content: [
        '# Q1 利润简报',
        '- 营业收入：1200 万元',
        '- 营业成本：800 万元',
        '- 期间费用：200 万元',
        '- 净利润：350 万元',
      ].join('\n'),
    };
    const rBullets = await inspectDocuments([bulletDoc], { mode: 'lite', profileId: 'executive-report' });
    expect(rBullets.verdict).toBe('FAIL');
    expect(rBullets.annotations.some((a) => a.title.includes('利润计算不平') && a.title.includes('200'))).toBe(true);
  });

  it('C-FIN-02 (F04): pinpoints gross margin formula error in unit-labeled tables, cross-sentence prose, and explicit wrong formula definitions', async () => {
    const proseFormulaDoc: InputDocument = {
      path: 'c-fin-02-prose.md',
      content: [
        '# 经营分析',
        '本季度公司实现营业收入 1000 万元，营业成本 600 万元，毛利 400 万元。',
        '按毛利率公式（毛利/成本）计算，本季度毛利率为 66.7%。',
      ].join('\n'),
    };
    const rProse = await inspectDocuments([proseFormulaDoc], { mode: 'lite', profileId: 'executive-report' });
    expect(rProse.verdict).toBe('FAIL');
    expect(rProse.annotations.some((a) => a.title.includes('毛利率公式定义错误'))).toBe(true);
    expect(rProse.annotations.some((a) => a.title.includes('毛利率公式计算不平') && a.title.includes('40%'))).toBe(true);
    // Must NOT degrade into generic bare-percentage noise on that line!
    expect(rProse.annotations.some((a) => a.ruleId === 'rule:unverified-dates-stats' && a.title.includes('66.7%'))).toBe(false);

    const tableGmDoc: InputDocument = {
      path: 'c-fin-02-table.md',
      content: [
        '# 财务简报',
        '| 财务指标 | 2026 Q1 |',
        '| --- | --- |',
        '| 营业收入（万元） | 1000 |',
        '| 营业成本（万元） | 600 |',
        '| 毛利率（%） | 66.7% |',
      ].join('\n'),
    };
    const rTable = await inspectDocuments([tableGmDoc], { mode: 'lite', profileId: 'executive-report' });
    expect(rTable.verdict).toBe('FAIL');
    expect(rTable.annotations.some((a) => a.title.includes('毛利率公式计算不平') && a.title.includes('40%'))).toBe(true);
  });

  it('C-FIN-03 (R01) & C-FIN-04 (R02): zero false positives on valid mixed-unit profit and reordered table columns', async () => {
    const r01MixedUnits: InputDocument = {
      path: 'c-fin-03-r01.md',
      content: [
        '# 财务核算（混合单位正确）',
        '| 指标 | 本期 |',
        '| --- | --- |',
        '| 营业收入 | 1.2亿元 |',
        '| 营业成本 | 8000万元 |',
        '| 毛利 | 4000万元 |',
        '| 毛利率 | 33.33% |',
      ].join('\n'),
    };
    const r1 = await inspectDocuments([r01MixedUnits], { mode: 'lite', profileId: 'executive-report' });
    expect(r1.annotations.some((a) => a.category === 'arithmetic' && a.status === 'conflict')).toBe(false);

    const r02Reordered: InputDocument = {
      path: 'c-fin-04-r02.md',
      content: [
        '# 区域季度汇总（合计列前置）',
        '| 区域 | 合计 | Q3 | Q1 | Q2 |',
        '| --- | --- | --- | --- | --- |',
        '| 华东 | 60 | 30 | 10 | 20 |',
        '| 华南 | 45 | 20 | 15 | 10 |',
      ].join('\n'),
    };
    const r2 = await inspectDocuments([r02Reordered], { mode: 'lite', profileId: 'executive-report' });
    expect(r2.annotations.some((a) => a.category === 'arithmetic' && a.status === 'conflict')).toBe(false);
  });

  it('C-FIN-05: refuses to directly add incompatible units and detects unnormalized unit mistakes', async () => {
    const badUnits: InputDocument = {
      path: 'c-fin-05.md',
      content: [
        '# 混合币种预算表',
        '| 项目 | 金额 |',
        '| --- | --- |',
        '| 国内采购 | 100万元 |',
        '| 海外云服务 | 50美元 |',
        '| 合计 | 150万元 |',
      ].join('\n'),
    };
    const rep = await inspectDocuments([badUnits], { mode: 'lite', profileId: 'executive-report' });
    expect(rep.annotations.some((a) => a.title.includes('异质单位混加'))).toBe(true);
  });

  it('C-FIN-06: does NOT cross-compare profit numbers from different accounting periods', async () => {
    const diffPeriods: InputDocument = {
      path: 'c-fin-06.md',
      content: [
        '# 跨期经营摘要',
        '2025年公司营业收入为 1000 万元，营业成本为 600 万元。',
        '2026年Q1公司实现毛利 180 万元。',
      ].join('\n'),
    };
    const rep = await inspectDocuments([diffPeriods], { mode: 'lite', profileId: 'executive-report' });
    expect(rep.annotations.some((a) => a.title.includes('毛利计算不平') || a.title.includes('利润计算不平'))).toBe(false);
  });

  it('C-FIN-07: tolerates tiny rounding differences within reporting decimal precision', async () => {
    const roundingDoc: InputDocument = {
      path: 'c-fin-07.md',
      content: [
        '# 精度四舍五入表',
        '| 业务线 | 收入（万元） |',
        '| --- | --- |',
        '| A 线 | 33.3 |',
        '| B 线 | 33.3 |',
        '| C 线 | 33.3 |',
        '| 合计 | 100.0 |',
      ].join('\n'),
    };
    const rep = await inspectDocuments([roundingDoc], { mode: 'lite', profileId: 'executive-report' });
    expect(rep.annotations.some((a) => a.category === 'arithmetic' && a.status === 'conflict')).toBe(false);
  });

  it('C-FIN-08: flags mismatch between table-computed margin and prose-reported margin', async () => {
    const doc: InputDocument = {
      path: 'c-fin-08.md',
      content: [
        '# 经营复盘',
        '| 指标 | 2026 Q1 |',
        '| --- | --- |',
        '| 营业收入（万元） | 1000 |',
        '| 营业成本（万元） | 600 |',
        '| 毛利（万元） | 400 |',
        '| 毛利率（%） | 40% |',
        '',
        '综合上述数据，2026 Q1 毛利率达到 52.5%。',
      ].join('\n'),
    };
    const rep = await inspectDocuments([doc], { mode: 'lite', profileId: 'executive-report' });
    expect(rep.verdict).toBe('FAIL');
    expect(rep.annotations.some((a) => a.title.includes('表格与正文毛利率公式/结果不一致'))).toBe(true);
  });

  it('C-FIN-09: honestly marks missing calculation basis instead of pretending formula verification passed', async () => {
    const doc: InputDocument = {
      path: 'c-fin-09.md',
      content: '# 季度简讯\n\n本季度公司毛利率为 48.5%，团队整体运转平稳。\n',
    };
    const rep = await inspectDocuments([doc], { mode: 'lite', profileId: 'executive-report' });
    expect(rep.verdict).toBe('NEEDS_HUMAN');
    expect(rep.annotations.some((a) => a.status === 'unknown' && a.title.includes('缺少计算依据'))).toBe(true);
  });
});

describe('RWBV-1.1-RECT-02 Package D: Structured Cross-Document Consistency (D-CROSS-01..09 & R03)', () => {
  it('D-CROSS-01 (M01-M04): detects same-period same-metric prose/table conflicts across files with all 8 §6.4 fields', async () => {
    const docs: InputDocument[] = [
      {
        path: 'q1-report.md',
        content: '# 2026 Q1 经营报告\n\n2026年Q1公司营业收入为 1200 万元，客户总数 320 家，上线日期定为 2026年4月15日。\n',
      },
      {
        path: 'board-summary.md',
        content: '# 董事会汇报摘要\n\n2026年Q1公司营业收入为 1450 万元，客户总数 380 家，上线日期定为 2026年5月20日。\n',
      },
    ];
    const rep = await inspectDocuments(docs, { mode: 'full', profileId: 'executive-report' });
    const conflicts = rep.annotations.filter((a) => a.status === 'conflict' && a.category === 'consistency');
    expect(conflicts.length).toBeGreaterThanOrEqual(3);
    expect(conflicts.some((a) => a.title.includes('营业收入') && a.explanation.includes('【文件 A】') && a.explanation.includes('【证据充分性】'))).toBe(true);
    expect(conflicts.some((a) => a.title.includes('客户'))).toBe(true);
    expect(conflicts.some((a) => a.title.includes('上线'))).toBe(true);
  });

  it('D-CROSS-02 (R03): does NOT flag conflict when one file reports annual and another reports quarterly for the same metric', async () => {
    const docs: InputDocument[] = [
      { path: 'annual.md', content: '# 2026年度报告\n\n2026年公司营业收入为 4800 万元。\n' },
      { path: 'q1.md', content: '# 2026Q1季报\n\n2026年Q1公司营业收入为 1200 万元。\n' },
    ];
    const rep = await inspectDocuments(docs, { mode: 'full', profileId: 'executive-report' });
    expect(rep.annotations.some((a) => a.status === 'conflict' && a.category === 'consistency')).toBe(false);
  });

  it('D-CROSS-03: surfaces tax caliber difference (含税 vs 不含税) as caliber notice instead of hard conflict', async () => {
    const docs: InputDocument[] = [
      { path: 'tax-incl.md', content: '# 销售台账\n\n2026年Q1营业收入（含税）为 1130 万元。\n' },
      { path: 'tax-excl.md', content: '# 财务报表\n\n2026年Q1营业收入（不含税）为 1000 万元。\n' },
    ];
    const rep = await inspectDocuments(docs, { mode: 'full', profileId: 'executive-report' });
    expect(rep.annotations.some((a) => a.status === 'conflict' && a.category === 'consistency')).toBe(false);
    expect(rep.annotations.some((a) => a.status === 'inference' && a.title.includes('口径差异'))).toBe(true);
  });

  it('D-CROSS-04: recognizes old-version vs new-version divergence as version difference instead of hard conflict', async () => {
    const docs: InputDocument[] = [
      { path: 'budget-v1.md', content: '# 项目预算 v1.0（初稿）\n\n项目总预算为 500 万元。\n' },
      { path: 'budget-v2.md', content: '# 项目预算 v2.0（终稿）\n\n项目总预算为 620 万元。\n' },
    ];
    const rep = await inspectDocuments(docs, { mode: 'full', profileId: 'executive-report' });
    expect(rep.annotations.some((a) => a.status === 'conflict' && a.category === 'consistency')).toBe(false);
    expect(rep.annotations.some((a) => a.status === 'inference' && a.title.includes('版本演进差异'))).toBe(true);
  });

  it('D-CROSS-05: does NOT flag conflict between event occurrence date and disclosure date', async () => {
    const docs: InputDocument[] = [
      { path: 'incident.md', content: '# 事件记录\n\n本次设备故障发生日期为 2026年3月1日。\n' },
      { path: 'notice.md', content: '# 公开通报\n\n本次设备故障披露日期为 2026年3月5日。\n' },
    ];
    const rep = await inspectDocuments(docs, { mode: 'full', profileId: 'executive-report' });
    expect(rep.annotations.some((a) => a.status === 'conflict' && a.category === 'consistency')).toBe(false);
  });

  it('D-CROSS-06: pinpoints cross-file entity status contradiction (table vs prose)', async () => {
    const docs: InputDocument[] = [
      {
        path: 'ledger.md',
        content: '# 项目台账\n\n| 模块 | 负责人 | 金额（万元） | 当前状态 |\n| --- | --- | --- | --- |\n| 支付网关 | 张三 | 450 | 延期阻塞 |\n',
      },
      {
        path: 'summary.md',
        content: '# 项目汇报\n\n支付网关模块预算为 380 万元，目前已顺利上线并通过验收。\n',
      },
    ];
    const rep = await inspectDocuments(docs, { mode: 'full', profileId: 'executive-report' });
    expect(rep.annotations.some((a) => a.status === 'conflict' && a.title.includes('对象状态矛盾') && a.title.includes('支付网关'))).toBe(true);
    expect(rep.annotations.some((a) => a.status === 'conflict' && a.title.includes('支付网关') && a.title.includes('预算'))).toBe(true);
  });

  it('D-CROSS-07: pinpoints explicit cross-file quotation mismatch (File A misquotes File B)', async () => {
    const docs: InputDocument[] = [
      { path: 'source-b.md', content: '# 财务底稿\n\n2026年Q1公司营业收入为 1200 万元。\n' },
      { path: 'exec-a.md', content: '# 管理摘要\n\n据 source-b.md 统计，2026年Q1公司营业收入为 1580 万元。\n' },
    ];
    const rep = await inspectDocuments(docs, { mode: 'full', profileId: 'executive-report' });
    const hit = rep.annotations.find((a) => a.title.includes('跨文件引用数据错配'));
    expect(hit).toBeDefined();
    expect(hit?.severity).toBe('blocker');
    expect(hit?.explanation).toContain('source-b.md');
  });

  it('D-CROSS-08: links synonymous metric names (营收 ↔ 营业收入) under identical period/caliber', async () => {
    const docs: InputDocument[] = [
      { path: 'a.md', content: '# 经营简报\n\n2026年Q2公司营收为 860 万元。\n' },
      { path: 'b.md', content: '# 财务确认单\n\n2026年Q2公司营业收入为 720 万元。\n' },
    ];
    const rep = await inspectDocuments(docs, { mode: 'full', profileId: 'executive-report' });
    expect(rep.annotations.some((a) => a.status === 'conflict' && a.title.includes('营收') && a.title.includes('营业收入'))).toBe(true);
  });

  it('D-CROSS-09: refuses to force-merge identical metric names carrying explicitly different definitions (DAU vs MAU)', async () => {
    const docs: InputDocument[] = [
      { path: 'daily.md', content: '# 运营日报\n\n2026年Q1活跃用户数（日活 DAU）为 12 万人。\n' },
      { path: 'monthly.md', content: '# 运营月报\n\n2026年Q1活跃用户数（月活 MAU）为 85 万人。\n' },
    ];
    const rep = await inspectDocuments(docs, { mode: 'full', profileId: 'executive-report' });
    expect(rep.annotations.some((a) => a.status === 'conflict' && a.category === 'consistency')).toBe(false);
    expect(rep.annotations.some((a) => a.status === 'inference' && a.title.includes('同名指标定义不同'))).toBe(true);
  });
});

describe('RWBV-1.1-RECT-02 Package E: Data Binding Mismatch (AI04) & News Expression Boundary (R04/N02)', () => {
  it('AI04: pinpoints wrong entity/row mapping, wrong year binding, wrong unit scale, similar metric swap, and inverted ranking conclusion', async () => {
    const doc: InputDocument = {
      path: 'ai04-all.md',
      content: [
        '# 区域销售复盘',
        '',
        '| 区域 | 2025年营收（万元） | 2026年营收（万元） | 2026年营业成本（万元） |',
        '| --- | --- | --- | --- |',
        '| 华东区 | 320 | 410 | 260 |',
        '| 华南区 | 280 | 350 | 210 |',
        '',
        '据上表，华东区 2026 年营收达到 350 万元。',
        '另外，华南区 2026 年营收为 280 万元。',
        '其中华东区 2026 年营业成本为 260 亿元。',
        '报告同时误将华南区 2026 年营收写成 210 万元。',
        '综上，2026 年营收方面华南区高于华东区。',
      ].join('\n'),
    };
    const rep = await inspectDocuments([doc], { mode: 'lite', profileId: 'executive-report' });
    expect(rep.verdict).toBe('FAIL');
    expect(rep.annotations.some((a) => a.title.includes('对象/行映射错误') && a.title.includes('华南区') && a.title.includes('华东区'))).toBe(true);
    expect(rep.annotations.some((a) => a.title.includes('年份/期间错绑') && a.title.includes('2025年'))).toBe(true);
    expect(rep.annotations.some((a) => a.title.includes('单位错绑') && a.title.includes('亿元'))).toBe(true);
    expect(rep.annotations.some((a) => a.title.includes('相似指标错配') && a.title.includes('营业成本'))).toBe(true);
    expect(rep.annotations.some((a) => a.title.includes('结论与表格数据方向相反'))).toBe(true);
  });

  it('R04 vs N02: protects pure literary metaphors and named official/expert sources in news while catching anonymous attributions and unsupported facts', async () => {
    // R04: Real named sources + literary expression -> ZERO false-positive conflict/unverified flags!
    const r04: InputDocument = {
      path: 'r04-feature.md',
      content: [
        '# 寒潮夜里的港口守夜人',
        '',
        '新华社青岛12月15日电（记者张明，来源：https://www.news.cn/2026/12/port.html）：据青岛港集团官方通报，2026年12月14日单日集装箱吞吐量达到 8.2 万标箱。',
        '中国汽车工业协会15日发布官方统计数据显示，2026年1至11月我国新能源汽车出口量达 185 万辆，同比增长 24.3%（去年同期为 148.8 万辆）。',
        '',
        '深夜的码头宛如一座永不眠的钢铁巨兽，探照灯刺破海雾，所有人都屏住了呼吸。清华大学交通研究所教授李华指出，自动化岸桥在极端天气下的调度韧性已显著提升。',
      ].join('\n'),
    };
    const repR04 = await inspectDocuments([r04], { mode: 'lite', profileId: 'auto' });
    expect(repR04.profile.id).toBe('article-essay');
    // No false absolutist flag on pure literary metaphor!
    expect(repR04.annotations.some((a) => a.ruleId === 'rule:absolutist-exaggeration')).toBe(false);
    // No false vague-citation flag on named official institution ("中国汽车工业协会...统计数据显示") or named professor!
    expect(repR04.annotations.some((a) => a.ruleId === 'rule:unverified-quotes-citations')).toBe(false);
    // No false missing local file flag on https://www.news.cn/2026/12/port.html!
    expect(repR04.annotations.some((a) => a.ruleId === 'rule:missing-refs-blindspots')).toBe(false);

    // N02 / §7.2: Anonymous attributions ("据知情人士透露", "有人认为", "据说") MUST STILL be caught even with literary opening!
    const n02: InputDocument = {
      path: 'n02-anonymous.md',
      content: [
        '# 科技行业深度观察',
        '',
        '暮色降临，写字楼仿佛一座静默的灯塔。',
        '据知情人士透露，某大型科技公司计划在 2026 年第一季度裁员 30%。',
        '据说该公司已暂停全部新项目，有人认为其核心业务已全面衰退。',
      ].join('\n'),
    };
    const repN02 = await inspectDocuments([n02], { mode: 'lite', profileId: 'auto' });
    expect(repN02.verdict).toBe('NEEDS_HUMAN');
    const vagueHits = repN02.annotations.filter((a) => a.ruleId === 'rule:unverified-quotes-citations');
    expect(vagueHits.length).toBeGreaterThanOrEqual(2);
    expect(vagueHits.some((a) => a.title.includes('知情人士透露'))).toBe(true);
    expect(vagueHits.some((a) => a.title.includes('据说') || a.title.includes('有人认为'))).toBe(true);
  });
});
