import { unzipSync, strFromU8 } from 'fflate';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  buildDeterministicRewrites,
  buildResearchQueries,
  createMinimalDocxFromMarkdown,
  createPatchFromAnnotation,
  detectProjectProfile,
  enrichReportWithByok,
  exportAnnotatedDocx,
  exportAnnotatedPdf,
  extractReadableTextFromHtml,
  inspectDocuments,
  inspectImageBytes,
  listProfiles,
  parseDocxBytes,
  renderAnnotatedMarkdown,
  renderAuditReportMarkdown,
  renderEffectiveOverridesMarkdown,
  renderHumanSignoffMarkdown,
  renderStandaloneReportHtml,
  runLiveSourceVerification,
  type InputDocument,
} from '../packages/core/src/index.js';
import { parsePdfBytes } from '../packages/cli/src/pdf-reader.js';

const REPO_ROOT = path.resolve(__dirname, '..');

describe('VeriMark Core — Parser, Profiles & Honest Tri-State', () => {
  it('provides 7 built-in profiles and auto-detects domain cleanly', () => {
    const profiles = listProfiles();
    expect(profiles.length).toBe(7);

    const aigcDet = detectProjectProfile([
      {
        path: 'character-bible-LOCKED.md',
        content: '# 角色装造考据\n绝对黑名单：严禁出现竹简。\n资产 `X-PROP-01`',
      },
    ]);
    expect(aigcDet.recommendedProfileId).toBe('aigc-creative');
    expect(aigcDet.reasons.length).toBeGreaterThan(0);

    const swDet = detectProjectProfile([
      {
        path: 'README.md',
        content: '# VeriMark\n支持 `verimark inspect` 与 `SPEC-01` 追踪。',
      },
      { path: 'docs/SPEC-v0.1.md', content: '# SPEC' },
    ]);
    expect(swDet.recommendedProfileId).toBe('software-delivery');

    const resDet = detectProjectProfile([
      {
        path: 'ai-echo-dossier.md',
        content: '# 调研简报\n样本量与统计口径分析，含 doi:10.1000/test 与 arXiv:2401.00001。',
      },
    ]);
    expect(resDet.recommendedProfileId).toBe('research-dossier');
  });

  it('extracts readable text cleanly from HTML webpages', () => {
    const html = `
      <html><head><title>Demo</title><style>.x{color:red}</style></head>
      <body><script>alert(1)</script>
      <h1>历史考据笔记</h1>
      <p>研究表明，超过 85% 的读者喜欢交互注释。</p>
      <p>原文见 <a href="https://example.com/source">原典链接</a>。</p>
      </body></html>
    `;
    const text = extractReadableTextFromHtml(html);
    expect(text).toContain('# 历史考据笔记');
    expect(text).toContain('[原典链接](https://example.com/source)');
    expect(text).not.toContain('alert(1)');
  });
});

describe('VeriMark Core — Deterministic Rules & Exoskeleton', () => {
  it('detects unverified stats, vague citations, absolutist claims, and internal conflicts without any API', async () => {
    const reportPath = path.join(REPO_ROOT, 'examples/sample-report/q4-report.md');
    const content = fs.readFileSync(reportPath, 'utf-8');
    const report = await inspectDocuments(
      [{ path: 'q4-report.md', content, kind: 'markdown', tier: 'tier3_summary' }],
      { mode: 'lite', profileId: 'executive-report' }
    );

    // Strictly tri-state, never 0-100 score
    expect(['PASS', 'NEEDS_HUMAN', 'FAIL']).toContain(report.verdict);
    expect(report.counts.verified).toBeGreaterThanOrEqual(1);
    expect(report.counts.unverified).toBeGreaterThanOrEqual(2);
    expect(report.counts.conflict).toBeGreaterThanOrEqual(1);
    expect(report.coverage.apiUsed).toBe(false);
    expect(report.coverage.uncheckedBlindSpots.length).toBeGreaterThan(0);

    // Scholar summary & probing questions generated
    expect(report.scholarSummary.probingQuestions.length).toBeGreaterThanOrEqual(2);
    expect(report.annotations.every((a) => Boolean(a.marginNote))).toBe(true);

    // Next-step research queries and deterministic rewrite options exist on flagged items
    const unverified = report.annotations.find((a) => a.status === 'unverified')!;
    expect(unverified.suggestedQueries.length).toBeGreaterThan(0);
    expect(unverified.rewriteOptions.length).toBeGreaterThan(0);

    // Exoskeleton patch & offline exports
    const patch = createPatchFromAnnotation(unverified, 'evidence', '已核验一手出处并补充链接', {
      confirmedByHuman: true,
    });
    report.patches.push(patch);

    const html = renderStandaloneReportHtml(report);
    expect(html).toContain('VeriMark');
    expect(html).toContain(report.reportId);

    const md = renderAuditReportMarkdown(report);
    expect(md).toContain('审查覆盖范围与盲区自检');
    expect(md).toContain('审校总览 · 30 秒透视');
    expect(renderAnnotatedMarkdown(report)).toContain('VeriMark 审校批注副本');
    expect(renderEffectiveOverridesMarkdown(report)).toContain(patch.id);
    expect(renderHumanSignoffMarkdown(report)).toContain('极简真人终审签核单');
  });

  it('catches cross-document baseline redlines, asset ID splits, missing files, and image prompt violations in Full mode', async () => {
    const baseDir = path.join(REPO_ROOT, 'examples/sample-aigc');
    const load = (rel: string, tier?: InputDocument['tier']): InputDocument => {
      const full = path.join(baseDir, rel);
      const isImg = /\.(png|jpg)$/i.test(rel);
      if (isImg) {
        const buf = fs.readFileSync(full);
        return {
          path: rel,
          content: '',
          kind: 'image',
          bytes: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength),
        };
      }
      return { path: rel, content: fs.readFileSync(full, 'utf-8'), tier };
    };

    const docs: InputDocument[] = [
      load('baseline/character-bible-LOCKED.md', 'tier0_baseline'),
      load('deliverables/script-draft.md', 'tier2_deliverable'),
      load('deliverables/storyboard.csv', 'tier1_ledger'),
      load('deliverables/frames/shot-01-ai-gen.png'),
      load('deliverables/frames/shot-02-stripped.png'),
      load('deliverables/frames/shot-03-camera.jpg'),
    ];

    const report = await inspectDocuments(docs, { mode: 'full', profileId: 'aigc-creative' });

    expect(report.verdict).toBe('FAIL');
    expect(report.annotations.some((a) => a.title.includes('金属灯笼'))).toBe(true);
    expect(report.annotations.some((a) => a.title.includes('现代塑料绳'))).toBe(true);
    expect(
      report.annotations.some(
        (a) => a.origin === 'image_metadata' && a.status === 'conflict' && a.title.includes('metal lantern')
      )
    ).toBe(true);
    expect(report.annotations.some((a) => a.title.includes('资产 ID 命名体系分裂'))).toBe(true);
    expect(report.coverage.missingExternalRefs.some((r) => r.ref.includes('shot-05-missing.png'))).toBe(true);
  });

  it('parses PNG Stable Diffusion chunks, stripped PNG metadata, and renderable JPEG EXIF honestly', () => {
    const framesDir = path.join(REPO_ROOT, 'examples/sample-aigc/deliverables/frames');

    const aiBuf = fs.readFileSync(path.join(framesDir, 'shot-01-ai-gen.png'));
    const aiRes = inspectImageBytes('shot-01-ai-gen.png', new Uint8Array(aiBuf));
    expect(aiRes.format).toBe('png');
    expect(aiRes.width).toBe(320);
    expect(aiRes.height).toBe(200);
    expect(aiRes.provenanceStatus).toBe('ai_metadata_found');
    expect(aiRes.prompt).toContain('metal lantern');
    expect(aiRes.model).toBe('sdxl_ink_v2');

    const strippedBuf = fs.readFileSync(path.join(framesDir, 'shot-02-stripped.png'));
    const strippedRes = inspectImageBytes('shot-02-stripped.png', new Uint8Array(strippedBuf));
    expect(strippedRes.provenanceStatus).toBe('metadata_absent');

    const camBuf = fs.readFileSync(path.join(framesDir, 'shot-03-camera.jpg'));
    const camRes = inspectImageBytes('shot-03-camera.jpg', new Uint8Array(camBuf));
    expect(camRes.format).toBe('jpeg');
    expect(camRes.width).toBe(320);
    expect(camRes.height).toBe(200);
    expect(camRes.provenanceStatus).toBe('camera_exif_found');
    expect(camRes.cameraMake).toBe('FUJIFILM');
    expect(camRes.cameraModel).toBe('X-T5');
  });

  it('rejects unanchored / hallucinated BYOK LLM findings via exact-substring guard', async () => {
    const doc: InputDocument = {
      path: 'note.md',
      content: '公元 1082 年苏轼写下《赤壁赋》。\n这里是一句普通正文。',
      kind: 'markdown',
      tier: 'tier2_deliverable',
    };
    const baseReport = await inspectDocuments([doc], { mode: 'lite', profileId: 'article-essay' });

    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [
          {
            message: {
              content: JSON.stringify({
                findings: [
                  {
                    exactQuote: '公元 1082 年苏轼写下《赤壁赋》。',
                    title: '真实可锚定的语义提示',
                    status: 'verified',
                    severity: 'info',
                    explanation: '元丰五年确为公元 1082 年。',
                  },
                  {
                    exactQuote: '这是一句大模型凭空编造的原文中根本不存在的句子',
                    title: '幻觉质疑',
                    status: 'conflict',
                    severity: 'blocker',
                    explanation: '编造内容必须被防幻觉校验器拦截。',
                  },
                ],
              }),
            },
          },
        ],
      }),
    });

    vi.stubGlobal('fetch', mockFetch);
    try {
      const enriched = await enrichReportWithByok(baseReport, [doc], {
        provider: 'openai-compatible',
        apiKey: 'test-key-never-saved',
        model: 'mock-model',
      });
      expect(enriched.coverage.apiUsed).toBe(true);
      expect(enriched.coverage.rejectedUnanchoredLlmFindings).toBe(1);
      expect(enriched.annotations.some((a) => a.title === '真实可锚定的语义提示')).toBe(true);
      expect(enriched.annotations.some((a) => a.title === '幻觉质疑')).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('builds offline research queries and safe deterministic rewrites cleanly', () => {
    const queries = buildResearchQueries('据史料记载，元丰五年《河渠渡口岁修令》规定渡船形制。', 'citation');
    expect(queries.length).toBeGreaterThanOrEqual(2);
    expect(queries.some((q) => q.url.includes('scholar.google.com'))).toBe(true);

    const rw = buildDeterministicRewrites('本项目 100% 完成验收且零误差。', 'absolutist');
    expect(rw[0].suggested).not.toContain('100%');
  });

  it('handles regression edge cases cleanly (authority tiers, prohibition pivots, Chinese numerals, multi-lesson CSV)', async () => {
    const docs: InputDocument[] = [
      {
        path: '06_设定考据基准.md',
        content: [
          '# S3E6 设定指导',
          '* 严禁出现"**旧城**高塔"；严禁画成"二十八岁"，必须改为"27周岁"。',
          '* 本句四十六岁与四十四岁为中文数字表述，不应误拆为实体"四十"。',
        ].join('\n'),
      },
      {
        path: 'README.md',
        content: '# 项目说明\n参照 `docs/SPEC-v0.1.md`，本文件为顶层说明，提及 27周岁 不应被误报。',
      },
      {
        path: 'deliverable-draft.md',
        content: [
          '## S3E6 场景',
          '主角二十八岁提笔写信，远处可见旧城高塔。',
          '| 编号 | 篇目 | 统编坐标 |',
          '| --- | --- | --- |',
          '| **S7E1** | 《示范》 | 《示范》选必上4×七上11 |',
          '| **S5E6** | 《错位示范》 | 《错位示范》选必中诵2 |',
        ].join('\n'),
      },
      {
        path: 'ledger.csv',
        content: [
          '编号,季,篇目,主篇,统编坐标',
          'S7E1,S7,《示范》,《示范》,七上第11课 & 选必上册第4课',
          'S5E6,S5,《错位示范》,《错位示范》,统编高中选择性必修中册·古诗词诵读第3首',
        ].join('\n'),
      },
    ];

    const report = await inspectDocuments(docs, { mode: 'full', profileId: 'aigc-creative' });
    expect(report.documents.find((d) => d.path === 'README.md')?.tier).toBe('tier3_summary');
    expect(report.documents.find((d) => d.path === '06_设定考据基准.md')?.tier).toBe('tier0_baseline');
    expect(report.annotations.some((a) => a.title.includes('二十八岁') && a.status === 'conflict')).toBe(true);
    expect(report.annotations.some((a) => a.title.includes('旧城高塔') && a.status === 'conflict')).toBe(true);
    expect(report.annotations.some((a) => a.title.includes('27周岁'))).toBe(false);
    expect(report.annotations.some((a) => a.title.includes('四十'))).toBe(false);
    expect(report.annotations.some((a) => a.title.includes('S7E1'))).toBe(false);
    expect(report.annotations.some((a) => a.title.includes('S5E6'))).toBe(true);
  });
});

describe('VeriMark V0.2 — Rigorous Four-Persona Methodology, L2 Live Verifier & DOCX/PDF Native Exports', () => {
  it('exempts literary/artistic rhetoric while still catching falsifiable factual claims (SPEC-13)', async () => {
    const content = fs.readFileSync(
      path.join(REPO_ROOT, 'examples/sample-web-article/literary-essay.md'),
      'utf-8'
    );
    const report = await inspectDocuments(
      [{ path: 'literary-essay.md', content, kind: 'markdown' }],
      { mode: 'lite', profileId: 'article-essay' }
    );

    expect(report.scholarSummary.genre).toBe('literary_creative');
    expect(report.scholarSummary.rhetoricExemptionActive).toBe(true);
    expect(report.coverage.exemptedLiterarySentences).toBeGreaterThanOrEqual(1);
    // Literary inner imagery "心里其实明白" must NOT be flagged as mind-reading!
    expect(report.annotations.some((a) => a.ruleId === 'rule:mind-reading-inference')).toBe(false);
    // Embedded factual claims ("据网传", "2024 年", "暴增 260%") MUST still be caught!
    expect(report.annotations.some((a) => a.title.includes('据网传') || a.title.includes('260%'))).toBe(true);
  });

  it('catches dangling citations, contrasts original thinking vs AI templates, and produces oral probes for Professors (SPEC-15)', async () => {
    const content = fs.readFileSync(
      path.join(REPO_ROOT, 'examples/sample-student-homework/student-essay.md'),
      'utf-8'
    );
    const report = await inspectDocuments(
      [{ path: 'student-essay.md', content, kind: 'markdown' }],
      { mode: 'lite', profileId: 'academic-homework' }
    );

    expect(report.verdict).toBe('FAIL');
    // Dangling [4] caught as blocker
    expect(report.annotations.some((a) => a.ruleId === 'rule:bibliography-integrity' && a.title.includes('[4]'))).toBe(true);
    // Original thinking anchor AND AI template signals both detected transparently
    expect(report.scholarSummary.originalThinkingAnchors.length).toBeGreaterThanOrEqual(1);
    expect(report.scholarSummary.aiTemplateSignals.length).toBeGreaterThanOrEqual(2);
    expect(report.scholarSummary.probingQuestions.some((q) => q.persona === 'professor')).toBe(true);
  });

  it('catches table arithmetic sum mismatch, missing-denominator growth trap, plan-vs-done, and missing risk disclosure for Executives (SPEC-15)', async () => {
    const content = fs.readFileSync(
      path.join(REPO_ROOT, 'examples/sample-executive-deck/q4-exec-briefing.md'),
      'utf-8'
    );
    const report = await inspectDocuments(
      [{ path: 'q4-exec-briefing.md', content, kind: 'markdown' }],
      { mode: 'lite', profileId: 'executive-report' }
    );

    expect(report.verdict).toBe('FAIL');
    // 120 + 85 + 45 = 250 != 310
    expect(
      report.annotations.some(
        (a) => a.ruleId === 'rule:arithmetic-denominator-check' && a.title.includes('250') && a.title.includes('310')
      )
    ).toBe(true);
    // +320% without denominator caught
    expect(
      report.annotations.some((a) => a.ruleId === 'rule:arithmetic-denominator-check' && a.title.includes('320%'))
    ).toBe(true);
    // Plan-vs-done inflation caught
    expect(report.annotations.some((a) => a.ruleId === 'rule:executive-plan-vs-done')).toBe(true);
    expect(report.scholarSummary.probingQuestions.some((q) => q.persona === 'executive')).toBe(true);
  });

  it('evaluates S0-S4 source tiers and warns about echo chambers & methodology gaps for Researchers (SPEC-14/15)', async () => {
    const content = fs.readFileSync(
      path.join(REPO_ROOT, 'examples/sample-research-dossier/ai-echo-dossier.md'),
      'utf-8'
    );
    const report = await inspectDocuments(
      [{ path: 'ai-echo-dossier.md', content, kind: 'markdown' }],
      { mode: 'lite', profileId: 'research-dossier' }
    );

    expect(report.scholarSummary.sourceTierCounts.S0_primary).toBeGreaterThanOrEqual(2);
    expect(report.scholarSummary.sourceTierCounts.S3_anonymous_echo).toBeGreaterThanOrEqual(2);
    expect(report.scholarSummary.echoChamberRisk).toBe('high');
    expect(report.annotations.some((a) => a.ruleId === 'rule:research-methodology-gap')).toBe(true);
  });

  it('runs L2 opt-in live verification against Crossref / arXiv / URLs cleanly (SPEC-16)', async () => {
    const doc: InputDocument = {
      path: 'student-essay.md',
      content: fs.readFileSync(path.join(REPO_ROOT, 'examples/sample-student-homework/student-essay.md'), 'utf-8'),
      kind: 'markdown',
    };
    const baseReport = await inspectDocuments([doc], { mode: 'lite', profileId: 'academic-homework' });

    const mockFetch = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes('10.1145%2F3442188.3445922')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            message: {
              title: ['On the Dangers of Stochastic Parrots'],
              author: [{ given: 'Emily M.', family: 'Bender' }],
              issued: { 'date-parts': [[2021]] },
              'container-title': ['FAccT 2021'],
            },
          }),
        };
      }
      if (url.includes('10.9999')) {
        return { ok: false, status: 404, json: async () => ({}) };
      }
      return { ok: false, status: 404, text: async () => '' };
    });

    vi.stubGlobal('fetch', mockFetch);
    try {
      const liveReport = await runLiveSourceVerification(baseReport, [doc]);
      expect(liveReport.coverage.liveVerificationUsed).toBe(true);
      expect(liveReport.coverage.liveCheckedSources).toBeGreaterThanOrEqual(2);
      expect(liveReport.annotations.some((a) => a.origin === 'live_verifier' && a.status === 'verified')).toBe(true);
      expect(
        liveReport.annotations.some(
          (a) => a.origin === 'live_verifier' && a.status === 'conflict' && a.severity === 'blocker'
        )
      ).toBe(true);
      expect(liveReport.scholarSummary.sourceTierCounts.S4_broken_or_fabricated).toBeGreaterThanOrEqual(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('roundtrips .docx parsing & non-destructive Word native comments export (SPEC-17)', async () => {
    const md = fs.readFileSync(path.join(REPO_ROOT, 'examples/sample-executive-deck/q4-exec-briefing.md'), 'utf-8');
    const originalDocx = createMinimalDocxFromMarkdown(md, 'Q4 Briefing');
    const parsed = parseDocxBytes(originalDocx);

    expect(parsed.tableCount).toBe(1);
    expect(parsed.markdown).toContain('华东区');
    expect(parsed.markdown).toContain('310');

    const report = await inspectDocuments(
      [{ path: 'q4-briefing.docx', content: parsed.markdown, kind: 'docx', bytes: originalDocx }],
      { mode: 'lite', profileId: 'executive-report' }
    );
    expect(report.annotations.some((a) => a.ruleId === 'rule:arithmetic-denominator-check')).toBe(true);

    const annotatedDocx = exportAnnotatedDocx(originalDocx, report, 'q4-briefing.docx');
    const files = unzipSync(annotatedDocx);
    expect(files['word/comments.xml']).toBeDefined();
    const commentsXml = strFromU8(files['word/comments.xml']);
    const docXml = strFromU8(files['word/document.xml']);
    const contentTypes = strFromU8(files['[Content_Types].xml']);
    const relsXml = strFromU8(files['word/_rels/document.xml.rels']);

    expect(commentsXml).toContain('VeriMark 审校批注');
    expect(commentsXml).toContain('VeriMark 审校总览');
    expect(docXml).toContain('<w:commentRangeStart');
    expect(docXml).toContain('<w:commentReference');
    expect(contentTypes).toContain('/word/comments.xml');
    expect(relsXml).toContain('relationships/comments');
    // Original text still preserved cleanly when re-parsed
    expect(parseDocxBytes(annotatedDocx).markdown).toContain('华东区');
  });

  it('roundtrips .pdf parsing & non-destructive native PDF sticky-note annotation export (SPEC-17)', async () => {
    const pdf = await PDFDocument.create();
    const p1 = pdf.addPage([595, 842]);
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    p1.drawText('Q4 Executive Report: conversion grew 320% with 100% accurate zero errors.', {
      x: 48,
      y: 760,
      size: 13,
      font,
    });
    const originalPdf = await pdf.save();

    const parsed = await parsePdfBytes(originalPdf);
    expect(parsed.pageCount).toBe(1);
    expect(parsed.text).toContain('320%');

    const report = await inspectDocuments(
      [{ path: 'brief.pdf', content: parsed.text, kind: 'pdf', bytes: originalPdf, pageStarts: parsed.pageStarts }],
      { mode: 'lite', profileId: 'executive-report' }
    );
    expect(report.annotations.length).toBeGreaterThanOrEqual(1);

    const annotatedPdfBytes = await exportAnnotatedPdf(originalPdf, report, 'brief.pdf');
    const reloaded = await PDFDocument.load(annotatedPdfBytes);
    expect(reloaded.getPageCount()).toBe(1);
    const annots = reloaded.getPage(0).node.Annots();
    expect(annots?.size()).toBeGreaterThanOrEqual(2); // Overview note + finding note
  });

  it('ships reusable GitHub Action and CI audit workflow files (SPEC-19)', () => {
    expect(fs.existsSync(path.join(REPO_ROOT, 'action.yml'))).toBe(true);
    expect(fs.existsSync(path.join(REPO_ROOT, '.github/workflows/verimark-audit.yml'))).toBe(true);
  });
});

describe('VeriMark V0.3 SOTA Standards (SPEC-20 ~ SPEC-23)', () => {
  it('flags retracted DOIs via Crossref update-to / OpenAlex is_retracted as S4 blocker conflict (SPEC-20)', async () => {
    const doc: InputDocument = {
      path: 'retracted-ref.md',
      content: `# 综述摘录

该临床试验号称疗效达到 95% [1]。

## 参考文献
[1] Smith, J. (2020). Miracle Cure Trial. doi:10.1000/retracted.demo.2020
[2] Doe, A. (2021). Secondary Retracted Study. Journal of Medicine, 12(3), 10-20.
`,
    };
    const base = await inspectDocuments([doc], { mode: 'lite', profileId: 'academic-homework' });

    const mockFetch = vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url.includes('api.crossref.org/works/10.1000%2Fretracted.demo.2020')) {
        return new Response(
          JSON.stringify({
            message: {
              title: ['Miracle Cure Trial'],
              'update-to': [{ type: 'retraction', label: 'Retraction' }],
            },
          }),
          { status: 200 }
        );
      }
      if (url.includes('api.openalex.org/works')) {
        return new Response(
          JSON.stringify({
            results: [
              {
                display_name: 'Secondary Retracted Study',
                publication_year: 2021,
                is_retracted: true,
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response('', { status: 404 });
    });

    vi.stubGlobal('fetch', mockFetch);
    try {
      const liveReport = await runLiveSourceVerification(base, [doc], { maxChecks: 6 });
      const retractedAnns = liveReport.annotations.filter((a) => a.ruleId === 'rule:live-retraction-check');
      expect(retractedAnns.length).toBeGreaterThanOrEqual(1);
      expect(retractedAnns.every((a) => a.status === 'conflict' && a.severity === 'blocker')).toBe(true);
      expect(liveReport.sourceEvaluations.some((s) => s.retracted === true && s.tier === 'S4_broken_or_fabricated')).toBe(
        true
      );
      expect(liveReport.verdict).toBe('FAIL');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('catches forensic percentage-share table sum != 100% and computes claimGrounding breakdown (SPEC-21)', async () => {
    const doc: InputDocument = {
      path: 'market-share.md',
      content: `# 市场份额呈报

| 区域 | 市场占比 | 同比 |
|---|---:|---:|
| 华东区 | 45% | +12% |
| 华南区 | 38% | +9% |
| 华北区 | 29% | +5% |
`,
    };
    const report = await inspectDocuments([doc], { mode: 'lite', profileId: 'executive-report' });
    expect(
      report.annotations.some(
        (a) => a.ruleId === 'rule:arithmetic-denominator-check' && a.status === 'conflict' && a.title.includes('100%')
      )
    ).toBe(true);
    expect(report.scholarSummary.claimGrounding.totalSentences).toBeGreaterThan(0);
    expect(report.scholarSummary.claimGrounding.conflictClaims).toBeGreaterThanOrEqual(1);
  });

  it('extracts IPTC DigitalSourceType and C2PA JUMBF claim_generator from PNG chunks (SPEC-22)', () => {
    const makeChunk = (type: string, data: Uint8Array): Uint8Array => {
      const out = new Uint8Array(12 + data.length);
      const dv = new DataView(out.buffer);
      dv.setUint32(0, data.length, false);
      for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
      out.set(data, 8);
      return out;
    };
    const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const ihdr = new Uint8Array(13);
    new DataView(ihdr.buffer).setUint32(0, 640, false);
    new DataView(ihdr.buffer).setUint32(4, 480, false);

    const xmpPayload =
      'XML:com.adobe.xmp\0\0\0\0\0<x:xmpmeta><rdf:Description iptcExt:DigitalSourceType="http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia"/></x:xmpmeta>';
    const itxtData = new TextEncoder().encode(xmpPayload);
    const cabxData = new TextEncoder().encode('jumbc2pa\0claim_generator="Adobe Firefly 3.0"');

    const parts = [sig, makeChunk('IHDR', ihdr), makeChunk('iTXt', itxtData), makeChunk('caBX', cabxData), makeChunk('IEND', new Uint8Array(0))];
    const totalLen = parts.reduce((acc, p) => acc + p.length, 0);
    const png = new Uint8Array(totalLen);
    let off = 0;
    for (const p of parts) {
      png.set(p, off);
      off += p.length;
    }

    const forensic = inspectImageBytes('synthetic-c2pa.png', png);
    expect(forensic.format).toBe('png');
    expect(forensic.width).toBe(640);
    expect(forensic.height).toBe(480);
    expect(forensic.digitalSourceType).toBe('trainedAlgorithmicMedia');
    expect(forensic.c2paClaimGenerator).toContain('Adobe Firefly');
    expect(forensic.provenanceStatus).toBe('c2pa_found');
  });

  it('emits W3C Web Annotation TextQuoteSelector and SIFT verification steps (SPEC-23)', async () => {
    const doc: InputDocument = {
      path: 'sift-w3c.md',
      content: `# 行业观察

最新调研宣称全行业 78% 的企业已完成全面自动化部署，但未附来源。
`,
    };
    const report = await inspectDocuments([doc], { mode: 'lite', profileId: 'article-essay' });
    expect(report.annotations.length).toBeGreaterThan(0);

    const first = report.annotations[0];
    expect(first.anchor.w3cSelector).toBeDefined();
    expect(first.anchor.w3cSelector?.type).toBe('TextQuoteSelector');
    expect(first.anchor.w3cSelector?.exact).toBe(first.anchor.exactQuote);

    const queries = buildResearchQueries(first.anchor.exactQuote, 'fact');
    expect(queries.some((q) => q.siftStep === 'trace_original')).toBe(true);
    expect(queries.some((q) => q.siftStep === 'find_coverage')).toBe(true);
    expect(queries.some((q) => q.siftStep === 'investigate_source')).toBe(true);
  });
});



