import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  buildDeterministicRewrites,
  buildResearchQueries,
  createPatchFromAnnotation,
  detectProjectProfile,
  enrichReportWithByok,
  extractReadableTextFromHtml,
  inspectDocuments,
  inspectImageBytes,
  listProfiles,
  renderAuditReportMarkdown,
  renderEffectiveOverridesMarkdown,
  renderHumanSignoffMarkdown,
  renderStandaloneReportHtml,
  type InputDocument,
} from '../packages/core/src/index.js';

const REPO_ROOT = path.resolve(__dirname, '..');

describe('VeriMark Core — Parser, Profiles & Honest Tri-State', () => {
  it('provides 6 built-in profiles and auto-detects domain cleanly', () => {
    const profiles = listProfiles();
    expect(profiles.length).toBe(6);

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
  it('detects unverified stats, vague citations, absolutist claims, mind-reading, and internal conflicts without any API', async () => {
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
    // Baseline redlines caught in script AND inside PNG binary prompt metadata!
    expect(report.annotations.some((a) => a.title.includes('金属灯笼'))).toBe(true);
    expect(report.annotations.some((a) => a.title.includes('现代塑料绳'))).toBe(true);
    expect(
      report.annotations.some(
        (a) => a.origin === 'image_metadata' && a.status === 'conflict' && a.title.includes('metal lantern')
      )
    ).toBe(true);

    // Asset ID split caught (PROP-X01 vs X-PROP-01)
    expect(report.annotations.some((a) => a.title.includes('资产 ID 命名体系分裂'))).toBe(true);

    // Missing frame file caught
    expect(report.coverage.missingExternalRefs.some((r) => r.ref.includes('shot-05-missing.png'))).toBe(true);
  });

  it('parses PNG Stable Diffusion chunks, stripped PNG metadata, and JPEG EXIF honestly', () => {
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

    // README stays tier3_summary, 06_设定考据基准 is tier0_baseline
    expect(report.documents.find((d) => d.path === 'README.md')?.tier).toBe('tier3_summary');
    expect(report.documents.find((d) => d.path === '06_设定考据基准.md')?.tier).toBe('tier0_baseline');

    // Genuine redlines caught cleanly (without ** leakage)
    expect(report.annotations.some((a) => a.title.includes('二十八岁') && a.status === 'conflict')).toBe(true);
    expect(report.annotations.some((a) => a.title.includes('旧城高塔') && a.status === 'conflict')).toBe(true);

    // Replacement term after "必须改为" must NOT be flagged as banned
    expect(report.annotations.some((a) => a.title.includes('27周岁'))).toBe(false);

    // Chinese numeral "四十六岁" / "四十四岁" must NOT false-trigger internal conflict on "四十"
    expect(report.annotations.some((a) => a.title.includes('四十'))).toBe(false);

    // Multi-lesson CSV S7E1 (4 and 11 both valid) must NOT false-trigger, while S5E6 (3 vs 2) MUST trigger
    expect(report.annotations.some((a) => a.title.includes('S7E1'))).toBe(false);
    expect(report.annotations.some((a) => a.title.includes('S5E6'))).toBe(true);
  });
});

