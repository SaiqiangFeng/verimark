import './styles.css';
import {
  buildDeterministicRewrites,
  buildResearchQueries,
  computeCountsAndVerdict,
  createPatchFromAnnotation,
  detectProjectProfile,
  enrichReportWithByok,
  getProfile,
  inferAuthorityTier,
  inferDocumentKind,
  inspectDocumentsStream,
  listProfiles,
  renderAuditReportMarkdown,
  renderEffectiveOverridesMarkdown,
  renderHumanSignoffMarkdown,
  renderStandaloneReportHtml,
  runDeepVerifyWithByok,
  runSafeRewriteWithByok,
  type AnnotationItem,
  type AuditMode,
  type ByokConfig,
  type ByokProvider,
  type ClaimStatus,
  type ExoskeletonPatch,
  type InputDocument,
  type InspectionReport,
  type PatchType,
  type ProfileId,
  type RewriteOption,
} from '@verimark/core';

type AnnotationVisualStyle = 'underline' | 'badge' | 'margin';
type FullPerspective = 'remediation' | 'executive' | 'downstream';
type ActiveActionTab = 'none' | 'verify' | 'rewrite' | 'patch';

interface StudioSample {
  id: string;
  name: string;
  description: string;
  mode: AuditMode;
  profileId: ProfileId;
  documents: InputDocument[];
  workspaceFiles?: string[];
  knownCommands?: string[];
}

const STATUS_META: Record<ClaimStatus, { label: string; short: string; color: string }> = {
  conflict: { label: '冲突高危', short: '冲突', color: '#b42318' },
  unverified: { label: '缺出处待核', short: '待核', color: '#9c5700' },
  inference: { label: '推断与观点', short: '推断', color: '#473996' },
  unknown: { label: '来源未明 / 盲区', short: '未明', color: '#4b5563' },
  verified: { label: '已实证', short: '实证', color: '#1b6b46' },
};

const PATCH_META: Record<PatchType, string> = {
  note: '说明补丁',
  evidence: '证据补丁',
  risk: '风险补丁',
  fix: '修复建议补丁',
};

const FALLBACK_LITE_SAMPLE: StudioSample = {
  id: 'builtin-report',
  name: '工作汇报 / 文章实时体检（默认示例）',
  description: '包含已绑定出处、缺出处年代数据、绝对化夸大、读心揣测及文内数值冲突',
  mode: 'lite',
  profileId: 'auto',
  documents: [
    {
      path: 'q4-project-report.md',
      kind: 'markdown',
      tier: 'tier3_summary',
      content: `# 2026 年度文化数字化项目阶段汇报

## 一、项目推进概况
根据国家统计局公开数据（https://www.stats.gov.cn/），数字文化内容消费在近年保持稳健增长。
本项目组共规划 12 个核心示范单元，截至 2026 年 11 月已全部完成上线验收，实现 100% 覆盖且零误差。

## 二、典型案例与历史考据进展
研究表明，超过 83.6% 的年轻读者更偏好结合互动标注的古典名篇重读体验。
据史料记载，北魏太和十八年朝廷曾颁布《边塞军户考校令》以规范边防征发制度。
项目组前期调研显示，团队人员一共 12 项核心指标已完成初审，但后文附表统计当前项目组仅完成了 8 项核心指标。
他在撰写初稿时心里清楚，读者其实并不在乎史料卷次，只在乎情绪是否足够饱满。

## 三、下一步安排
我后来才明白，技术工具真正的价值不在于替代作者思考，而在于替人守住判断边界。
具体验收细则见 [docs/acceptance-checklist.md](docs/acceptance-checklist.md)。`,
    },
  ],
};

// Application State
const state: {
  mode: AuditMode;
  profileId: ProfileId | 'auto';
  recommendedProfileId: ProfileId;
  detectionReasons: string[];
  disabledRuleIds: Set<string>;
  customRedlinesText: string;
  customLlmInstruction: string;
  documents: InputDocument[];
  activeDocPath: string;
  workspaceFiles?: string[];
  knownCommands?: string[];
  urlInput: string;
  report: InspectionReport | null;
  liveAnnotations: AnnotationItem[];
  isRunning: boolean;
  stageMessage: string;
  visualStyle: AnnotationVisualStyle;
  statusFilter: ClaimStatus | 'all';
  selectedAnnId: string | null;
  actionTab: ActiveActionTab;
  deepVerifyCache: Record<string, { loading?: boolean; mode?: string; text?: string; queries?: ReturnType<typeof buildResearchQueries>; result?: Record<string, unknown> }>;
  rewriteCache: Record<string, { loading?: boolean; option?: RewriteOption }>;
  fullPerspective: FullPerspective;
  showByokModal: boolean;
  showRulesPanel: boolean;
  byok: ByokConfig;
  samples: StudioSample[];
  serverOnline: boolean;
  toast: string | null;
  pendingImagePin: { filePath: string; x: number; y: number } | null;
} = {
  mode: 'lite',
  profileId: 'auto',
  recommendedProfileId: 'executive-report',
  detectionReasons: [],
  disabledRuleIds: new Set<string>(),
  customRedlinesText: '',
  customLlmInstruction: '',
  documents: [...FALLBACK_LITE_SAMPLE.documents],
  activeDocPath: FALLBACK_LITE_SAMPLE.documents[0].path,
  urlInput: '',
  report: null,
  liveAnnotations: [],
  isRunning: false,
  stageMessage: '就绪',
  visualStyle: 'underline',
  statusFilter: 'all',
  selectedAnnId: null,
  actionTab: 'none',
  deepVerifyCache: {},
  rewriteCache: {},
  fullPerspective: 'remediation',
  showByokModal: false,
  showRulesPanel: false,
  byok: loadSessionByok(),
  samples: [FALLBACK_LITE_SAMPLE],
  serverOnline: false,
  toast: null,
  pendingImagePin: null,
};

function loadSessionByok(): ByokConfig {
  try {
    const raw = sessionStorage.getItem('verimark_byok');
    if (raw) return JSON.parse(raw) as ByokConfig;
  } catch {
    // ignore
  }
  return {
    provider: 'openai-compatible',
    apiKey: '',
    model: 'gpt-4o-mini',
    baseUrl: '',
    enableWebGrounding: false,
  };
}

function saveSessionByok(cfg: ByokConfig): void {
  try {
    sessionStorage.setItem('verimark_byok', JSON.stringify(cfg));
  } catch {
    // ignore
  }
}

function showToast(msg: string): void {
  state.toast = msg;
  render();
  window.setTimeout(() => {
    if (state.toast === msg) {
      state.toast = null;
      render();
    }
  }, 3200);
}

function esc(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getEffectiveProfileId(): ProfileId {
  return state.profileId === 'auto' ? state.recommendedProfileId : state.profileId;
}

function refreshAutoProfile(): void {
  const det = detectProjectProfile(state.documents);
  state.recommendedProfileId = det.recommendedProfileId;
  state.detectionReasons = det.reasons;
}

function downloadTextFile(filename: string, content: string, mime = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

async function runInspection(): Promise<void> {
  if (state.documents.length === 0) {
    showToast('请先输入或上传至少一份文档或图片');
    return;
  }

  state.isRunning = true;
  state.liveAnnotations = [];
  state.selectedAnnId = null;
  state.actionTab = 'none';
  state.stageMessage = '正在分析文档结构与自适应模板...';
  refreshAutoProfile();
  render();

  const customRedlines = state.customRedlinesText
    .split(/[,，\n]/)
    .map((s) => s.trim())
    .filter(Boolean);

  const existingPatches = state.report?.patches ?? [];

  try {
    const gen = inspectDocumentsStream(state.documents, {
      mode: state.mode,
      profileId: state.profileId,
      disabledRuleIds: [...state.disabledRuleIds],
      customRedlines,
      customLlmInstruction: state.customLlmInstruction || undefined,
      existingPatches,
      byok: state.byok.apiKey ? state.byok : undefined,
      workspaceFiles: state.workspaceFiles,
      knownCommands: state.knownCommands,
    });

    let step = await gen.next();
    while (!step.done) {
      const ev = step.value;
      if (ev.type === 'stage_started') {
        const names: Record<string, string> = {
          image_forensics: '正在解析图片二进制元数据（PNG / EXIF / C2PA）...',
          deterministic: '正在流式执行离线确定性断言与自洽检查...',
          baseline_cross_check: '正在执行跨文档基准红线与表格一致性核对...',
        };
        state.stageMessage = names[ev.stage ?? ''] ?? '正在分析...';
      } else if (ev.type === 'annotation') {
        state.liveAnnotations.push(ev.payload as AnnotationItem);
      }
      step = await gen.next();
    }

    let finalReport = step.value;

    // Optional BYOK Semantic Enrichment (via local server proxy when available, or direct fetch)
    if (state.byok.apiKey && state.byok.model) {
      state.stageMessage = `正在调用 BYOK (${state.byok.provider}/${state.byok.model}) 进行语义审查...`;
      render();
      try {
        finalReport = await enrichReportWithByok(
          finalReport,
          state.documents,
          state.byok,
          state.customLlmInstruction || undefined
        );
      } catch (err) {
        showToast(`BYOK 语义审查未完成，已保留确定性标注：${err instanceof Error ? err.message : String(err)}`);
      }
    }

    state.report = finalReport;
    state.liveAnnotations = finalReport.annotations;
    if (finalReport.primaryDocument?.path && state.documents.some((d) => d.path === finalReport.primaryDocument!.path)) {
      state.activeDocPath = finalReport.primaryDocument.path;
    } else if (!state.documents.some((d) => d.path === state.activeDocPath)) {
      state.activeDocPath = state.documents[0].path;
    }
    state.selectedAnnId = finalReport.annotations[0]?.id ?? null;
    state.stageMessage = `审查完成 · ${finalReport.annotations.length} 条标注`;
  } catch (err) {
    state.stageMessage = '审查出现异常';
    showToast(`审查失败：${err instanceof Error ? err.message : String(err)}`);
  } finally {
    state.isRunning = false;
    render();
  }
}

async function handleDeepVerify(ann: AnnotationItem): Promise<void> {
  state.actionTab = 'verify';
  const queries =
    ann.suggestedQueries.length > 0
      ? ann.suggestedQueries
      : buildResearchQueries(ann.anchor.exactQuote, ann.category);

  if (!state.byok.apiKey) {
    state.deepVerifyCache[ann.id] = {
      mode: 'offline',
      queries,
      text: '当前处于零 API 离线模式，已自动生成结构化考据检索包。你可以直接点击下方权威库核验，或在右上角配置 BYOK API 执行一键专项深度考据。',
    };
    render();
    return;
  }

  state.deepVerifyCache[ann.id] = { loading: true, queries };
  render();
  try {
    const doc = state.documents.find((d) => d.path === ann.anchor.filePath);
    const ctx = doc?.content.slice(Math.max(0, ann.anchor.charStart - 400), ann.anchor.charEnd + 400) ?? ann.anchor.exactQuote;
    const res = await runDeepVerifyWithByok(ann, ctx, state.byok);
    state.deepVerifyCache[ann.id] = {
      mode: 'byok',
      queries,
      result: res as unknown as Record<string, unknown>,
    };
  } catch (err) {
    state.deepVerifyCache[ann.id] = {
      mode: 'offline',
      queries,
      text: `BYOK 考据调用失败（${err instanceof Error ? err.message : String(err)}），已保留离线检索包。`,
    };
  }
  render();
}

async function handleSafeRewrite(ann: AnnotationItem, strategy: RewriteOption['strategy']): Promise<void> {
  state.actionTab = 'rewrite';
  if (!state.byok.apiKey) {
    const fallbackKind =
      ann.status === 'inference'
        ? 'mind_reading'
        : ann.status === 'conflict'
          ? 'absolutist'
          : 'unverified';
    const opts =
      ann.rewriteOptions.length > 0
        ? ann.rewriteOptions
        : buildDeterministicRewrites(ann.anchor.exactQuote, fallbackKind, ann.evidenceRefs[0]?.excerpt);
    const chosen = opts.find((o) => o.strategy === strategy) ?? opts[0];
    state.rewriteCache[`${ann.id}:${strategy}`] = { option: chosen };
    render();
    return;
  }

  state.rewriteCache[`${ann.id}:${strategy}`] = { loading: true };
  render();
  try {
    const doc = state.documents.find((d) => d.path === ann.anchor.filePath);
    const ctx = doc?.content.slice(Math.max(0, ann.anchor.charStart - 300), ann.anchor.charEnd + 300) ?? ann.anchor.exactQuote;
    const opt = await runSafeRewriteWithByok(ann, strategy, ctx, state.byok);
    state.rewriteCache[`${ann.id}:${strategy}`] = { option: opt };
  } catch (err) {
    showToast(`BYOK 改写失败，已回退离线模板：${err instanceof Error ? err.message : String(err)}`);
    const opts = buildDeterministicRewrites(ann.anchor.exactQuote, 'unverified');
    state.rewriteCache[`${ann.id}:${strategy}`] = { option: opts[0] };
  }
  render();
}

function mountPatchForAnnotation(ann: AnnotationItem, type: PatchType, content: string, replacementText?: string): void {
  if (!state.report) return;
  const patch = createPatchFromAnnotation(ann, type, content.trim() || ann.explanation, {
    replacementText,
    confirmedByHuman: true,
  });
  ann.patchId = patch.id;
  state.report.patches = [...state.report.patches.filter((p) => p.targetAnnotationId !== ann.id), patch];
  showToast(`已挂载非破坏性${PATCH_META[type]}（原稿未修改）`);
  render();
}

function mountImageRegionPatch(filePath: string, x: number, y: number, type: PatchType, note: string): void {
  if (!state.report) return;
  const now = new Date().toISOString();
  const patchId = `patch_img_${Date.now().toString(36)}`;
  const anchor = {
    anchorId: `anc_img_${Date.now().toString(36)}`,
    filePath,
    blockIndex: 0,
    lineStart: 1,
    lineEnd: 1,
    charStart: 0,
    charEnd: note.length,
    prefix: '',
    exactQuote: note,
    suffix: '',
    imageRegion: { x, y, w: 0.08, h: 0.08 },
  };
  const newAnn: AnnotationItem = {
    id: `ann_img_${Date.now().toString(36)}`,
    ruleId: 'rule:human-image-pin',
    title: `人工图片坐标补丁（${Math.round(x * 100)}%, ${Math.round(y * 100)}%）`,
    status: type === 'evidence' ? 'verified' : type === 'risk' ? 'conflict' : 'unknown',
    severity: type === 'risk' ? 'high' : 'info',
    category: 'provenance',
    origin: 'human_verified',
    anchor,
    explanation: note,
    evidenceRefs: [{ label: '人工坐标标注', kind: 'human_note', target: filePath, excerpt: note }],
    suggestedQueries: [],
    rewriteOptions: [],
    patchId,
    createdAt: now,
  };
  const patch: ExoskeletonPatch = {
    id: patchId,
    type,
    targetAnnotationId: newAnn.id,
    targetFile: filePath,
    anchor,
    summary: `图片局部${PATCH_META[type]}`,
    content: note,
    appliesToDownstream: true,
    confirmedByHuman: true,
    createdAt: now,
  };
  state.report.annotations.push(newAnn);
  state.report.patches.push(patch);
  const recomputed = computeCountsAndVerdict(state.report.annotations);
  state.report.counts = recomputed.counts;
  state.report.verdict = recomputed.verdict;
  state.report.verdictSummary = recomputed.verdictSummary;
  state.pendingImagePin = null;
  state.selectedAnnId = newAnn.id;
  showToast('已在图片坐标挂载外骨骼针脚补丁（原图像素未改动）');
  render();
}

function setHumanDecision(ann: AnnotationItem, action: 'verified_by_human' | 'intentional_style' | 'ignored'): void {
  if (!state.report) return;
  ann.humanDecision = { action, decidedAt: new Date().toISOString() };
  if (action === 'verified_by_human') {
    ann.status = 'verified';
    ann.origin = 'human_verified';
  }
  const recomputed = computeCountsAndVerdict(state.report.annotations);
  state.report.counts = recomputed.counts;
  state.report.verdict = recomputed.verdict;
  state.report.verdictSummary = recomputed.verdictSummary;
  showToast('已记录人工裁决并更新三态总评');
  render();
}

async function handleFileUploads(files: FileList, forceBaseline: boolean): Promise<void> {
  for (const file of Array.from(files)) {
    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    const isImage = ['png', 'jpg', 'jpeg', 'webp'].includes(ext);
    if (isImage) {
      const arrayBuf = await file.arrayBuffer();
      const bytes = new Uint8Array(arrayBuf);
      const dataUrl = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ''));
        reader.readAsDataURL(file);
      });
      const doc: InputDocument = {
        path: file.name,
        content: '',
        kind: 'image',
        tier: 'tier2_deliverable',
        bytes,
        dataUrl,
      };
      state.documents = [...state.documents.filter((d) => d.path !== doc.path), doc];
      state.activeDocPath = doc.path;
    } else {
      const content = await file.text();
      const doc: InputDocument = {
        path: file.name,
        content,
        kind: inferDocumentKind(file.name, content),
        tier: forceBaseline ? 'tier0_baseline' : inferAuthorityTier(file.name, content),
      };
      state.documents = [...state.documents.filter((d) => d.path !== doc.path), doc];
      if (!forceBaseline) state.activeDocPath = doc.path;
    }
  }
  refreshAutoProfile();
  if (state.documents.length > 1 && state.mode === 'lite') {
    showToast('已添加多份文档，可切换至「Full 满载版」体验跨文档基准对照');
  }
  await runInspection();
}

async function handleFetchUrl(): Promise<void> {
  const url = state.urlInput.trim();
  if (!url) return;
  if (!state.serverOnline) {
    showToast('直接抓取网页需启动本地 `verimark studio` 服务（或使用 Chrome 插件原型在目标网页原地开启）');
    return;
  }
  state.stageMessage = '正在抓取网页正文...';
  render();
  try {
    const res = await fetch('/api/fetch-url', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    });
    const data = (await res.json()) as { title?: string; content?: string; error?: string };
    if (!res.ok || !data.content) {
      throw new Error(data.error ?? `HTTP ${res.status}`);
    }
    const cleanName = `${(data.title ?? 'webpage').replace(/[\\/:*?"<>|]/g, '_').slice(0, 36)}.md`;
    const doc: InputDocument = {
      path: cleanName,
      content: `# ${data.title ?? url}\n> 来源 URL：${url}\n\n${data.content}`,
      kind: 'markdown',
      tier: 'tier2_deliverable',
    };
    state.documents = state.mode === 'lite' ? [doc] : [...state.documents.filter((d) => d.path !== doc.path), doc];
    state.activeDocPath = doc.path;
    refreshAutoProfile();
    await runInspection();
  } catch (err) {
    showToast(`网页抓取失败：${err instanceof Error ? err.message : String(err)}`);
    state.stageMessage = '就绪';
    render();
  }
}

function loadSample(sampleId: string): void {
  const sample = state.samples.find((s) => s.id === sampleId);
  if (!sample) return;
  state.mode = sample.mode;
  state.profileId = sample.profileId;
  state.documents = sample.documents.map((d) => ({ ...d }));
  state.workspaceFiles = sample.workspaceFiles;
  state.knownCommands = sample.knownCommands;
  const primary =
    state.documents.find((d) => d.tier === 'tier3_summary') ??
    state.documents.find((d) => d.tier === 'tier2_deliverable') ??
    state.documents[0];
  state.activeDocPath = primary?.path ?? '';
  refreshAutoProfile();
  void runInspection();
}

function buildDonutSvg(counts: InspectionReport['counts']): string {
  const total = Math.max(1, counts.total);
  const segments: Array<{ key: ClaimStatus; val: number }> = [
    { key: 'conflict', val: counts.conflict },
    { key: 'unverified', val: counts.unverified },
    { key: 'inference', val: counts.inference },
    { key: 'unknown', val: counts.unknown },
    { key: 'verified', val: counts.verified },
  ];
  const r = 24;
  const circ = 2 * Math.PI * r;
  let offset = 0;
  const circles = segments
    .filter((s) => s.val > 0)
    .map((s) => {
      const len = (s.val / total) * circ;
      const strokeDasharray = `${len.toFixed(2)} ${(circ - len).toFixed(2)}`;
      const el = `<circle cx="32" cy="32" r="${r}" fill="none" stroke="${STATUS_META[s.key].color}" stroke-width="8" stroke-dasharray="${strokeDasharray}" stroke-dashoffset="${(-offset).toFixed(2)}" transform="rotate(-90 32 32)" />`;
      offset += len;
      return el;
    })
    .join('');

  return `<svg width="64" height="64" viewBox="0 0 64 64" aria-label="五类标注结构环图">
    <circle cx="32" cy="32" r="${r}" fill="none" stroke="#e4ded2" stroke-width="8" />
    ${circles}
    <text x="32" y="36" text-anchor="middle" font-size="13" font-weight="700" fill="#191c21" font-family="var(--font-mono)">${counts.total}</text>
  </svg>`;
}

function renderDocumentCanvas(): string {
  const doc = state.documents.find((d) => d.path === state.activeDocPath) ?? state.documents[0];
  if (!doc) {
    return `<div class="muted" style="padding:24px;">暂未加载文档。</div>`;
  }

  // Image Reading Surface with Forensics + Coordinate Pins
  if (doc.kind === 'image') {
    const forensic = state.report?.imageForensics.find((f) => f.filePath === doc.path);
    const imgAnns = (state.report?.annotations ?? []).filter((a) => a.anchor.filePath === doc.path);
    const pinsHtml = imgAnns
      .map((a, idx) => {
        const rawReg = a.anchor.imageRegion;
        const isDefaultCorner = !rawReg || (rawReg.x <= 0.16 && rawReg.y <= 0.2);
        const reg = isDefaultCorner
          ? { x: Math.min(0.86, 0.1 + idx * 0.16), y: 0.14 + (idx % 2) * 0.14, w: 0.1, h: 0.1 }
          : rawReg;
        const bg = STATUS_META[a.status].color;
        return `<button class="image-pin" data-select-ann="${a.id}" style="left:${(reg.x * 100).toFixed(1)}%;top:${(reg.y * 100).toFixed(1)}%;background:${bg}" title="${esc(a.title)}">${idx + 1}</button>`;
      })
      .join('');

    const pendingPinForm =
      state.pendingImagePin && state.pendingImagePin.filePath === doc.path
        ? `<div class="sub-panel fade-in" style="margin-top:12px;">
            <strong>在坐标 (${Math.round(state.pendingImagePin.x * 100)}%, ${Math.round(state.pendingImagePin.y * 100)}%) 挂载图片外骨骼补丁</strong>
            <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap;">
              <select id="pinPatchType">
                <option value="risk">风险补丁（画错/违规标注）</option>
                <option value="evidence">证据补丁（补充真实来源）</option>
                <option value="note">说明补丁</option>
              </select>
              <input id="pinPatchNote" class="text-input" style="flex:1;min-width:200px;" placeholder="例如：此处服饰形制不符时代设定，终版需重绘" />
              <button class="btn btn-primary btn-sm" id="btnSaveImagePin">保存针脚</button>
              <button class="btn btn-sm" id="btnCancelImagePin">取消</button>
            </div>
          </div>`
        : '';

    return `
      <div>
        <div class="muted" style="font-size:12px;margin-bottom:10px;">
          提示：点击图片任意位置即可非破坏性挂载「坐标针脚补丁」，绝不改动原图像素。
        </div>
        ${
          doc.dataUrl
            ? `<div class="image-stage" id="imageStage" data-img-path="${esc(doc.path)}">
                <img src="${doc.dataUrl}" alt="${esc(doc.path)}" />
                ${pinsHtml}
              </div>`
            : `<div class="sub-panel">（大图片预览已省略，但已完成二进制头元数据取证）</div>`
        }
        ${pendingPinForm}
        ${
          forensic
            ? `<div class="meta-kv-grid">
                <div class="meta-kv"><div class="meta-kv-label">实证状态</div><div class="meta-kv-val">${esc(forensic.provenanceStatus)}</div></div>
                <div class="meta-kv"><div class="meta-kv-label">格式与分辨率</div><div class="meta-kv-val">${esc(forensic.format.toUpperCase())} ${forensic.width ?? '?'}×${forensic.height ?? '?'}</div></div>
                <div class="meta-kv"><div class="meta-kv-label">生成工具 / 相机</div><div class="meta-kv-val">${esc(forensic.generator ?? ([forensic.cameraMake, forensic.cameraModel].filter(Boolean).join(' ') || forensic.software || '未检出'))}</div></div>
                <div class="meta-kv"><div class="meta-kv-label">模型 / 时间</div><div class="meta-kv-val">${esc(forensic.model ?? forensic.dateTime ?? '—')}</div></div>
              </div>
              ${
                forensic.prompt
                  ? `<div class="sub-panel" style="margin-top:10px;"><strong>检出的生成 Prompt：</strong><div class="mono" style="margin-top:4px;white-space:pre-wrap;">${esc(forensic.prompt)}</div></div>`
                  : ''
              }
              <div class="sub-panel" style="margin-top:10px;">${forensic.notes.map(esc).join('<br/>')}</div>`
            : ''
        }
      </div>
    `;
  }

  // Text / Markdown / CSV Annotated Surface
  const anns = (state.report?.annotations ?? state.liveAnnotations).filter(
    (a) => a.anchor.filePath === doc.path
  );
  const byLine = new Map<number, AnnotationItem[]>();
  for (const a of anns) {
    const arr = byLine.get(a.anchor.lineStart) ?? [];
    arr.push(a);
    byLine.set(a.anchor.lineStart, arr);
  }

  const lines = doc.content.split('\n');
  const totalLines = Math.max(1, lines.length);

  const linesHtml = lines
    .map((lineText, idx) => {
      const lno = idx + 1;
      const lineAnns = byLine.get(lno) ?? [];
      const topAnn =
        lineAnns.find((a) => a.status === 'conflict') ??
        lineAnns.find((a) => a.status === 'unverified') ??
        lineAnns[0];
      const isSelected = lineAnns.some((a) => a.id === state.selectedAnnId);

      let inner = esc(lineText);
      if (topAnn && lineText.trim().length > 0) {
        const badge = `<span class="badge-tag st-${topAnn.status}">${STATUS_META[topAnn.status].short}</span>`;
        inner = `<span class="inline-mark mark-${topAnn.status}" data-select-ann="${topAnn.id}" title="${esc(topAnn.title)}">${inner}${badge}</span>`;
      }

      const marginDot = topAnn
        ? `<span class="margin-dot" data-select-ann="${topAnn.id}" style="background:${STATUS_META[topAnn.status].color}" title="${esc(topAnn.title)}"></span>`
        : '';

      return `<div class="doc-line ${isSelected ? 'active-line' : ''}" id="doc-line-${lno}">
        <span class="line-num">${lno}</span>
        <span class="line-text">${inner || '&nbsp;'}</span>
        <span class="margin-dot-slot">${marginDot}</span>
      </div>`;
    })
    .join('');

  const minimapTicks = anns
    .map((a) => {
      const pct = Math.min(97, Math.max(1, ((a.anchor.lineStart - 1) / totalLines) * 100));
      return `<div class="minimap-tick" data-select-ann="${a.id}" style="top:${pct.toFixed(1)}%;background:${STATUS_META[a.status].color}" title="#L${a.anchor.lineStart} ${esc(a.title)}"></div>`;
    })
    .join('');

  return `
    <div class="reader-shell">
      <div class="reader-canvas style-${state.visualStyle}" id="readerCanvas">${linesHtml}</div>
      <div class="minimap" title="文档风险热力导航（点击跳转）">${minimapTicks}</div>
    </div>
  `;
}

function renderAnnotationActionArea(ann: AnnotationItem): string {
  const verifyData = state.deepVerifyCache[ann.id];
  const rewriteOpt =
    state.rewriteCache[`${ann.id}:downgrade_tone`]?.option ??
    state.rewriteCache[`${ann.id}:add_caveat`]?.option ??
    state.rewriteCache[`${ann.id}:align_baseline`]?.option ??
    ann.rewriteOptions[0];
  const rewriteLoading =
    state.rewriteCache[`${ann.id}:downgrade_tone`]?.loading ||
    state.rewriteCache[`${ann.id}:add_caveat`]?.loading ||
    state.rewriteCache[`${ann.id}:align_baseline`]?.loading;

  let expandedHtml = '';
  if (state.actionTab === 'verify' && verifyData) {
    if (verifyData.loading) {
      expandedHtml = `<div class="sub-panel">正在调用 BYOK 模型开展专项考据核验...</div>`;
    } else if (verifyData.mode === 'byok' && verifyData.result) {
      const r = verifyData.result as {
        verdict?: string;
        summary?: string;
        evidenceNotes?: string[];
        sources?: Array<{ title: string; url?: string }>;
        providerModel?: string;
      };
      expandedHtml = `<div class="sub-panel fade-in">
        <div><strong>BYOK 专项考据结果（${esc(r.verdict ?? 'inconclusive')}）</strong> <span class="mono muted">${esc(r.providerModel ?? '')} · AI推断待人工确认</span></div>
        <p style="margin:6px 0;">${esc(r.summary ?? '')}</p>
        ${(r.evidenceNotes ?? []).length ? `<ul style="margin:6px 0;padding-left:18px;">${(r.evidenceNotes ?? []).map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}
        ${(r.sources ?? []).length ? `<div><strong>线索来源：</strong>${(r.sources ?? []).map((s) => (s.url ? `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a>` : esc(s.title))).join(' · ')}</div>` : ''}
      </div>`;
    } else {
      expandedHtml = `<div class="sub-panel fade-in">
        <div class="muted" style="margin-bottom:6px;">${esc(verifyData.text ?? '')}</div>
        <div style="display:grid;gap:6px;">
          ${(verifyData.queries ?? [])
            .map(
              (q) =>
                `<div><a href="${esc(q.url)}" target="_blank" rel="noopener" style="color:var(--accent);font-weight:500;">↗ ${esc(q.label)}</a><div class="muted" style="font-size:11.5px;">检索词：${esc(q.query)} · ${esc(q.sourceHint)}</div></div>`
            )
            .join('')}
        </div>
      </div>`;
    }
  } else if (state.actionTab === 'rewrite') {
    expandedHtml = `<div class="sub-panel fade-in">
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;">
        <button class="btn btn-sm" data-rewrite-strategy="downgrade_tone">降级语态</button>
        <button class="btn btn-sm" data-rewrite-strategy="add_caveat">保留原句 + 补边界</button>
        <button class="btn btn-sm" data-rewrite-strategy="align_baseline">对齐权威基准</button>
      </div>
      ${
        rewriteLoading
          ? `<div class="muted">正在调用 BYOK 生成安全改写建议...</div>`
          : rewriteOpt
            ? `<div><strong>${esc(rewriteOpt.label)}</strong> <span class="mono muted">(${esc(rewriteOpt.origin)})</span></div>
              <div class="diff-box">
                <div class="diff-del">- ${esc(rewriteOpt.original)}</div>
                <div class="diff-add">+ ${esc(rewriteOpt.suggested)}</div>
              </div>
              <div class="muted" style="font-size:12px;margin-bottom:8px;">理由：${esc(rewriteOpt.rationale)}</div>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                <button class="btn btn-sm" id="btnCopyRewrite" data-copy-text="${esc(rewriteOpt.suggested)}">复制改写句</button>
                <button class="btn btn-sm btn-primary" id="btnRewriteToPatch" data-suggested="${esc(rewriteOpt.suggested)}">不改原稿，转为修复建议补丁</button>
              </div>`
            : ''
      }
    </div>`;
  } else if (state.actionTab === 'patch') {
    expandedHtml = `<div class="sub-panel fade-in">
      <strong>挂载非破坏性外骨骼补丁（不修改原稿）</strong>
      <div style="display:grid;gap:8px;margin-top:8px;">
        <select id="patchTypeSelect">
          <option value="note">说明补丁（补充背景/口径例外）</option>
          <option value="evidence">证据补丁（回填核实后的出处/来源）</option>
          <option value="risk">风险补丁（标记遗留隐患与使用边界）</option>
          <option value="fix">修复建议补丁（记录替换方案供二版采纳）</option>
        </select>
        <textarea id="patchContentInput" class="text-input" rows="3" placeholder="输入补丁说明、核实后的出处链接或下游防踩坑指引...">${esc(ann.explanation)}</textarea>
        <div>
          <button class="btn btn-primary btn-sm" id="btnMountPatch">保存并挂载补丁</button>
        </div>
      </div>
    </div>`;
  }

  return `
    <div class="action-bar">
      <button class="btn btn-sm" data-open-action="verify">开展下一步考据</button>
      <button class="btn btn-sm" data-open-action="rewrite">安全改写 Diff</button>
      <button class="btn btn-sm" data-open-action="patch">挂载外骨骼补丁</button>
      <button class="btn btn-sm btn-ghost" data-human-decide="verified_by_human">标记已人工核实</button>
      <button class="btn btn-sm btn-ghost" data-human-decide="ignored">忽略此条</button>
    </div>
    ${expandedHtml}
  `;
}

function renderRightDrawer(): string {
  const report = state.report;
  const anns = report?.annotations ?? state.liveAnnotations;

  // Full mode alternate perspectives
  if (state.mode === 'full' && report && state.fullPerspective === 'downstream') {
    const md = renderEffectiveOverridesMarkdown(report);
    return `
      <div class="sub-panel">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <strong>下游防踩坑与外骨骼覆写清单</strong>
          <button class="btn btn-sm" id="btnCopyOverrides">复制全文</button>
        </div>
        <pre class="mono" style="white-space:pre-wrap;max-height:58vh;overflow:auto;margin:0;">${esc(md)}</pre>
      </div>
    `;
  }

  if (state.mode === 'full' && report && state.fullPerspective === 'executive') {
    const signoff = renderHumanSignoffMarkdown(report);
    return `
      <div class="sub-panel">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <strong>审阅者 / 领导穿透与极简签核视图</strong>
          <button class="btn btn-sm" id="btnDownloadSignoff">导出签核单</button>
        </div>
        <pre class="mono" style="white-space:pre-wrap;max-height:58vh;overflow:auto;margin:0;">${esc(signoff)}</pre>
      </div>
    `;
  }

  const filtered = anns.filter((a) => state.statusFilter === 'all' || a.status === state.statusFilter);
  if (filtered.length === 0) {
    return `<div class="muted" style="padding:16px 4px;">当前筛选下暂无标注条目。</div>`;
  }

  return `<div class="ann-list">
    ${filtered
      .map((a) => {
        const isOpen = a.id === state.selectedAnnId;
        const meta = STATUS_META[a.status];
        const refsHtml =
          a.evidenceRefs.length > 0
            ? `<div style="font-size:12px;color:var(--ink-secondary);margin-top:6px;">
                <strong>关联依据：</strong>
                ${a.evidenceRefs
                  .map((e) =>
                    e.kind === 'url'
                      ? `<a href="${esc(e.target)}" target="_blank" rel="noopener">${esc(e.label)}</a>`
                      : `${esc(e.label)}${e.excerpt ? `（“${esc(e.excerpt.slice(0, 90))}”）` : ''}`
                  )
                  .join('；')}
              </div>`
            : '';

        return `<div class="ann-card ${isOpen ? 'selected' : ''}" data-select-ann="${a.id}">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
            <div>
              <span class="status-pill st-${a.status}">${meta.label}</span>
              ${a.patchId ? `<span class="status-pill" style="background:var(--accent-soft);color:var(--accent);margin-left:4px;">已挂补丁</span>` : ''}
            </div>
            <span class="mono muted">${esc(a.anchor.filePath)} #L${a.anchor.lineStart} · ${esc(a.origin)}</span>
          </div>
          <div style="font-weight:600;margin-top:6px;font-size:13.5px;">${esc(a.title)}</div>
          ${
            isOpen
              ? `<div class="fade-in">
                  <div class="quote-box">${esc(a.anchor.exactQuote)}</div>
                  <div style="font-size:13px;color:var(--ink-secondary);">${esc(a.explanation)}</div>
                  ${refsHtml}
                  ${renderAnnotationActionArea(a)}
                </div>`
              : ''
          }
        </div>`;
      })
      .join('')}
  </div>`;
}

function renderByokModal(): string {
  if (!state.showByokModal) return '';
  return `
    <div class="modal-backdrop" id="byokBackdrop">
      <div class="modal-card fade-in">
        <div class="panel-header" style="margin-bottom:0;">
          <h2 class="panel-title">BYOK 模型配置（可选增强）</h2>
          <button class="btn btn-sm btn-ghost" id="btnCloseByok">关闭</button>
        </div>
        <div class="muted" style="font-size:12.5px;">
          默认零 API Key 即可完整运行离线确定性标注、图片元数据取证与外骨骼补丁。配置自带密钥后，可解锁语义交叉审查、专项考据与智能改写。<strong>密钥仅存于当前浏览器会话内存，绝不写入项目账本或导出文件。</strong>
        </div>
        <div class="field">
          <label for="byokProvider">模型接口协议</label>
          <select id="byokProvider">
            <option value="openai-compatible" ${state.byok.provider === 'openai-compatible' ? 'selected' : ''}>OpenAI 兼容接口（OpenAI / DeepSeek / OpenRouter 等）</option>
            <option value="gemini" ${state.byok.provider === 'gemini' ? 'selected' : ''}>Google Gemini API</option>
            <option value="anthropic" ${state.byok.provider === 'anthropic' ? 'selected' : ''}>Anthropic Claude API</option>
            <option value="ollama" ${state.byok.provider === 'ollama' ? 'selected' : ''}>本地 Ollama（免 Key）</option>
          </select>
        </div>
        <div class="field">
          <label for="byokModel">模型名称</label>
          <input id="byokModel" class="text-input" value="${esc(state.byok.model)}" placeholder="如 gpt-4o-mini / gemini-2.5-flash / qwen2.5:7b" />
        </div>
        <div class="field">
          <label for="byokKey">API Key（留空即保持纯离线模式）</label>
          <input id="byokKey" type="password" class="text-input" value="${esc(state.byok.apiKey)}" placeholder="sk-... 或 AIza..." />
        </div>
        <div class="field">
          <label for="byokBaseUrl">自定义 Base URL（可选）</label>
          <input id="byokBaseUrl" class="text-input" value="${esc(state.byok.baseUrl ?? '')}" placeholder="留空使用官方默认地址" />
        </div>
        <label style="display:flex;align-items:center;gap:8px;font-size:12.5px;">
          <input type="checkbox" id="byokWebGround" ${state.byok.enableWebGrounding ? 'checked' : ''} />
          启用 Gemini Google Search 实时联网考据（仅 Gemini 接口生效）
        </label>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:6px;">
          <button class="btn" id="btnClearByok">清空密钥（纯离线）</button>
          <button class="btn btn-primary" id="btnSaveByok">保存并应用</button>
        </div>
      </div>
    </div>
  `;
}

function render(): void {
  const root = document.getElementById('app');
  if (!root) return;

  const activeProfile = getProfile(getEffectiveProfileId());
  const allProfiles = listProfiles();
  const activeDoc = state.documents.find((d) => d.path === state.activeDocPath) ?? state.documents[0];
  const report = state.report;
  const counts = report?.counts ?? {
    verified: 0,
    unverified: 0,
    conflict: 0,
    inference: 0,
    unknown: 0,
    total: 0,
    blockers: 0,
    high: 0,
    medium: 0,
    info: 0,
  };
  const totalSafe = Math.max(1, counts.total);

  root.innerHTML = `
    <header class="topbar">
      <div class="brand-group">
        <h1 class="brand-title">VeriMark</h1>
        <span class="brand-sub">实时真实性标注 · 可展开考据 · 非破坏性外骨骼</span>
      </div>
      <div class="topbar-controls">
        <div class="segmented" role="group" aria-label="版本模式切换">
          <button id="btnModeLite" class="${state.mode === 'lite' ? 'active' : ''}">Lite 轻量初始版</button>
          <button id="btnModeFull" class="${state.mode === 'full' ? 'active' : ''}">Full 满载专业版</button>
        </div>
        <select id="sampleSelect" aria-label="加载内置示例">
          <option value="">切换示例项目...</option>
          ${state.samples.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('')}
        </select>
        <button class="btn btn-sm" id="btnOpenByok">
          ${state.byok.apiKey ? `BYOK 已连 · ${esc(state.byok.model)}` : '离线确定性模式（配 BYOK）'}
        </button>
      </div>
    </header>

    <main class="shell">
      <!-- Intake & Adaptive Rule Customization -->
      <section class="panel">
        <div class="intake-grid">
          <div>
            <div class="panel-header">
              <h2 class="panel-title">1. 放入待审查对象（文档 / 网页 / 图片${state.mode === 'full' ? ' / 基准文件夹' : ''}）</h2>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                <label class="btn btn-sm" style="cursor:pointer;">
                  上传文档 / 图片
                  <input type="file" id="fileUploadInput" multiple accept=".md,.txt,.html,.htm,.csv,.json,.png,.jpg,.jpeg,.webp" style="display:none;" />
                </label>
                ${
                  state.mode === 'full'
                    ? `<label class="btn btn-sm" style="cursor:pointer;border-color:#93bac8;color:var(--accent);">
                        + 附带基准母本 (Tier 0)
                        <input type="file" id="baselineUploadInput" multiple accept=".md,.txt,.csv,.json" style="display:none;" />
                      </label>`
                    : ''
                }
              </div>
            </div>

            <div class="url-row">
              <input id="urlInput" class="text-input" value="${esc(state.urlInput)}" placeholder="输入公开网页 URL（例如文章或技术文档链接）直接抓取标注..." />
              <button class="btn btn-sm" id="btnFetchUrl">抓取网页</button>
            </div>

            ${
              activeDoc && activeDoc.kind !== 'image'
                ? `<textarea id="textEditor" class="editor-area" placeholder="直接粘贴文章、论文、作业、汇报或 Markdown 文稿...">${esc(activeDoc.content)}</textarea>`
                : `<div class="sub-panel">当前选中图片文件：<strong>${esc(activeDoc?.path ?? '')}</strong>（可在下方图片画布直接查看二进制元数据与挂载坐标针脚）</div>`
            }

            <div class="file-tray">
              ${state.documents
                .map(
                  (d) => `<span class="file-pill ${d.tier === 'tier0_baseline' ? 'tier0' : ''}">
                    <span data-switch-doc="${esc(d.path)}" style="cursor:pointer;font-weight:${d.path === state.activeDocPath ? '700' : '400'};">
                      ${d.tier === 'tier0_baseline' ? '[基准] ' : ''}${esc(d.path)}
                    </span>
                    ${
                      state.mode === 'full' && d.kind !== 'image'
                        ? `<button data-toggle-tier="${esc(d.path)}" title="切换基准/交付层级">⇅</button>`
                        : ''
                    }
                    ${
                      state.documents.length > 1
                        ? `<button data-remove-doc="${esc(d.path)}" title="移除文件">×</button>`
                        : ''
                    }
                  </span>`
                )
                .join('')}
            </div>
          </div>

          <div>
            <div class="panel-header">
              <h2 class="panel-title">2. 项目类型自适应与审查项定制</h2>
              <button class="btn btn-sm btn-ghost" id="btnToggleRules">${state.showRulesPanel ? '收起规则清单' : '展开定制规则'}</button>
            </div>

            <div class="input-tabs">
              <button class="chip ${state.profileId === 'auto' ? 'active' : ''}" data-profile="auto">
                自动适配（${esc(getProfile(state.recommendedProfileId).name)}）
              </button>
              ${allProfiles
                .map(
                  (p) =>
                    `<button class="chip ${state.profileId === p.id ? 'active' : ''}" data-profile="${p.id}">${esc(p.name)}</button>`
                )
                .join('')}
            </div>

            <div class="muted" style="font-size:12px;margin-bottom:10px;">
              ${esc(activeProfile.tagline)}${state.profileId === 'auto' && state.detectionReasons.length ? ` · 识别依据：${esc(state.detectionReasons.join('；'))}` : ''}
            </div>

            ${
              state.showRulesPanel || state.mode === 'full'
                ? `<div class="rules-box">
                    ${activeProfile.rules
                      .map((r) => {
                        const modeEligible = state.mode === 'full' || r.minMode === 'lite' || state.documents.some((d) => d.tier === 'tier0_baseline');
                        const checked = modeEligible && r.enabled && !state.disabledRuleIds.has(r.id);
                        return `<label class="rule-row">
                          <input type="checkbox" data-rule-toggle="${r.id}" ${checked ? 'checked' : ''} />
                          <div>
                            <div style="font-weight:600;">${esc(r.name)}</div>
                            <div class="muted" style="font-size:11.5px;">${esc(r.description)}</div>
                          </div>
                        </label>`;
                      })
                      .join('')}
                  </div>`
                : ''
            }

            <div style="margin-top:10px;display:grid;gap:8px;">
              <input id="customRedlinesInput" class="text-input" value="${esc(state.customRedlinesText)}" placeholder="自定义红线/禁用词（逗号分隔，如：竹简, 卖身契, 100%保证）" />
              ${
                state.mode === 'full'
                  ? `<input id="customInstructionInput" class="text-input" value="${esc(state.customLlmInstruction)}" placeholder="Full 模式下可附加自然语言定制审查指令（用于 BYOK 语义层）" />`
                  : ''
              }
              <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:2px;">
                <span class="mono muted">${esc(state.stageMessage)}</span>
                <button class="btn btn-primary" id="btnRunInspect" ${state.isRunning ? 'disabled' : ''}>
                  ${state.isRunning ? '正在实时标注...' : '开启实时真实性标注'}
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- Visual Overview Dashboard (Tri-State + Honest Breakdown Charts) -->
      ${
        report
          ? `<section class="panel fade-in">
              <div class="overview-grid">
                <div class="donut-wrap">
                  ${buildDonutSvg(counts)}
                  <div>
                    <div class="verdict-pill verdict-${report.verdict}">${report.verdict}</div>
                    <div class="mono muted" style="margin-top:6px;">三态裁决 · 绝不输出虚构百分制分</div>
                  </div>
                </div>
                <div>
                  <div style="font-weight:600;font-size:14px;">${esc(report.verdictSummary)}</div>
                  <div class="dist-track">
                    ${(['conflict', 'unverified', 'inference', 'unknown', 'verified'] as ClaimStatus[])
                      .map(
                        (k) =>
                          `<div class="dist-segment" style="width:${((counts[k] / totalSafe) * 100).toFixed(2)}%;background:${STATUS_META[k].color}" title="${STATUS_META[k].label}: ${counts[k]}"></div>`
                      )
                      .join('')}
                  </div>
                  <div class="input-tabs" style="margin-bottom:0;">
                    <button class="chip ${state.statusFilter === 'all' ? 'active' : ''}" data-filter="all">全部 (${counts.total})</button>
                    ${(['conflict', 'unverified', 'inference', 'unknown', 'verified'] as ClaimStatus[])
                      .map(
                        (k) =>
                          `<button class="chip ${state.statusFilter === k ? 'active' : ''}" data-filter="${k}">${STATUS_META[k].label} (${counts[k]})</button>`
                      )
                      .join('')}
                  </div>
                </div>
                <div style="display:grid;gap:6px;">
                  <button class="btn btn-sm" id="btnExportHtml">导出离线交互报告 (.html)</button>
                  <button class="btn btn-sm" id="btnExportJson">导出外骨骼 JSON (.verimark.json)</button>
                  ${
                    state.mode === 'full'
                      ? `<button class="btn btn-sm" id="btnExportMd">导出完整 Markdown 交付报告</button>`
                      : ''
                  }
                </div>
              </div>
            </section>`
          : ''
      }

      <!-- Main Split Workspace -->
      <section class="workspace-grid">
        <div class="panel">
          <div class="panel-header">
            <div>
              <h2 class="panel-title">原文视觉标注视图 · ${esc(activeDoc?.path ?? '')}</h2>
            </div>
            ${
              activeDoc?.kind !== 'image'
                ? `<div class="segmented" aria-label="批注显示模式">
                    <button data-visual-style="underline" class="${state.visualStyle === 'underline' ? 'active' : ''}">轻读下划线</button>
                    <button data-visual-style="badge" class="${state.visualStyle === 'badge' ? 'active' : ''}">高亮徽章</button>
                    <button data-visual-style="margin" class="${state.visualStyle === 'margin' ? 'active' : ''}">边栏静默点</button>
                  </div>`
                : `<span class="mono muted">图片坐标针脚模式</span>`
            }
          </div>
          ${renderDocumentCanvas()}
        </div>

        <div class="panel">
          <div class="panel-header">
            <h2 class="panel-title">真相索引 · 展开考据与改写</h2>
            ${
              state.mode === 'full'
                ? `<div class="segmented">
                    <button data-perspective="remediation" class="${state.fullPerspective === 'remediation' ? 'active' : ''}">逐条整改</button>
                    <button data-perspective="executive" class="${state.fullPerspective === 'executive' ? 'active' : ''}">审阅签核</button>
                    <button data-perspective="downstream" class="${state.fullPerspective === 'downstream' ? 'active' : ''}">下游防毒包</button>
                  </div>`
                : `<span class="mono muted">点击条目展开细节</span>`
            }
          </div>
          ${renderRightDrawer()}
        </div>
      </section>

      <!-- Mandatory Honest Blindspots & Coverage Declaration -->
      ${
        report
          ? `<section class="blindspot-banner">
              <strong>审查覆盖范围与能力边界声明（每次强制输出）</strong>
              <div style="margin-top:6px;"><strong>已覆盖：</strong>${report.coverage.checkedScopes.map(esc).join('；')}</div>
              <div style="margin-top:4px;"><strong>本次未覆盖 / 盲区：</strong>${report.coverage.uncheckedBlindSpots.map(esc).join('；')}</div>
              ${
                report.patches.length > 0
                  ? `<div style="margin-top:8px;color:var(--accent);"><strong>已挂载 ${report.patches.length} 条非破坏性外骨骼补丁</strong>（原稿保持零改动，点击右上角即可导出完整交付配件包）。</div>`
                  : ''
              }
            </section>`
          : ''
      }
    </main>

    ${renderByokModal()}
    ${state.toast ? `<div class="toast fade-in">${esc(state.toast)}</div>` : ''}
  `;

  bindEvents();
}

function bindEvents(): void {
  document.getElementById('btnModeLite')?.addEventListener('click', () => {
    state.mode = 'lite';
    void runInspection();
  });
  document.getElementById('btnModeFull')?.addEventListener('click', () => {
    state.mode = 'full';
    void runInspection();
  });

  document.getElementById('sampleSelect')?.addEventListener('change', (e) => {
    const val = (e.target as HTMLSelectElement).value;
    if (val) loadSample(val);
  });

  document.getElementById('btnOpenByok')?.addEventListener('click', () => {
    state.showByokModal = true;
    render();
  });
  document.getElementById('btnCloseByok')?.addEventListener('click', () => {
    state.showByokModal = false;
    render();
  });
  document.getElementById('btnSaveByok')?.addEventListener('click', () => {
    state.byok = {
      provider: (document.getElementById('byokProvider') as HTMLSelectElement).value as ByokProvider,
      model: (document.getElementById('byokModel') as HTMLInputElement).value.trim() || 'gpt-4o-mini',
      apiKey: (document.getElementById('byokKey') as HTMLInputElement).value.trim(),
      baseUrl: (document.getElementById('byokBaseUrl') as HTMLInputElement).value.trim() || undefined,
      enableWebGrounding: (document.getElementById('byokWebGround') as HTMLInputElement).checked,
    };
    saveSessionByok(state.byok);
    state.showByokModal = false;
    showToast(state.byok.apiKey ? `已保存会话级 BYOK 配置（${state.byok.provider}/${state.byok.model}）` : '已切回纯离线确定性模式');
  });
  document.getElementById('btnClearByok')?.addEventListener('click', () => {
    state.byok.apiKey = '';
    saveSessionByok(state.byok);
    state.showByokModal = false;
    showToast('已清除密钥，切回纯离线确定性模式');
  });

  document.getElementById('btnToggleRules')?.addEventListener('click', () => {
    state.showRulesPanel = !state.showRulesPanel;
    render();
  });

  document.getElementById('textEditor')?.addEventListener('input', (e) => {
    const doc = state.documents.find((d) => d.path === state.activeDocPath);
    if (doc) doc.content = (e.target as HTMLTextAreaElement).value;
  });

  document.getElementById('urlInput')?.addEventListener('input', (e) => {
    state.urlInput = (e.target as HTMLInputElement).value;
  });
  document.getElementById('btnFetchUrl')?.addEventListener('click', () => {
    void handleFetchUrl();
  });

  document.getElementById('customRedlinesInput')?.addEventListener('input', (e) => {
    state.customRedlinesText = (e.target as HTMLInputElement).value;
  });
  document.getElementById('customInstructionInput')?.addEventListener('input', (e) => {
    state.customLlmInstruction = (e.target as HTMLInputElement).value;
  });

  document.getElementById('fileUploadInput')?.addEventListener('change', (e) => {
    const files = (e.target as HTMLInputElement).files;
    if (files && files.length > 0) void handleFileUploads(files, false);
  });
  document.getElementById('baselineUploadInput')?.addEventListener('change', (e) => {
    const files = (e.target as HTMLInputElement).files;
    if (files && files.length > 0) void handleFileUploads(files, true);
  });

  document.querySelectorAll<HTMLElement>('[data-switch-doc]').forEach((el) => {
    el.onclick = () => {
      state.activeDocPath = el.dataset.switchDoc!;
      render();
    };
  });
  document.querySelectorAll<HTMLElement>('[data-toggle-tier]').forEach((el) => {
    el.onclick = () => {
      const d = state.documents.find((x) => x.path === el.dataset.toggleTier);
      if (d) {
        d.tier = d.tier === 'tier0_baseline' ? 'tier2_deliverable' : 'tier0_baseline';
        void runInspection();
      }
    };
  });
  document.querySelectorAll<HTMLElement>('[data-remove-doc]').forEach((el) => {
    el.onclick = () => {
      state.documents = state.documents.filter((x) => x.path !== el.dataset.removeDoc);
      if (state.activeDocPath === el.dataset.removeDoc) {
        state.activeDocPath = state.documents[0]?.path ?? '';
      }
      refreshAutoProfile();
      void runInspection();
    };
  });

  document.querySelectorAll<HTMLElement>('[data-profile]').forEach((el) => {
    el.onclick = () => {
      state.profileId = el.dataset.profile as ProfileId | 'auto';
      render();
    };
  });

  document.querySelectorAll<HTMLInputElement>('[data-rule-toggle]').forEach((el) => {
    el.onchange = () => {
      const id = el.dataset.ruleToggle!;
      if (el.checked) state.disabledRuleIds.delete(id);
      else state.disabledRuleIds.add(id);
    };
  });

  document.getElementById('btnRunInspect')?.addEventListener('click', () => {
    void runInspection();
  });

  document.querySelectorAll<HTMLElement>('[data-filter]').forEach((el) => {
    el.onclick = () => {
      state.statusFilter = el.dataset.filter as ClaimStatus | 'all';
      render();
    };
  });

  document.querySelectorAll<HTMLElement>('[data-visual-style]').forEach((el) => {
    el.onclick = () => {
      state.visualStyle = el.dataset.visualStyle as AnnotationVisualStyle;
      render();
    };
  });

  document.querySelectorAll<HTMLElement>('[data-perspective]').forEach((el) => {
    el.onclick = () => {
      state.fullPerspective = el.dataset.perspective as FullPerspective;
      render();
    };
  });

  document.querySelectorAll<HTMLElement>('[data-select-ann]').forEach((el) => {
    el.onclick = (ev) => {
      // Avoid collapsing when clicking buttons/inputs inside expanded card
      if ((ev.target as HTMLElement).closest('button, a, input, select, textarea')) return;
      const id = el.dataset.selectAnn!;
      if (state.selectedAnnId !== id) {
        state.selectedAnnId = id;
        state.actionTab = 'none';
        const ann = (state.report?.annotations ?? state.liveAnnotations).find((a) => a.id === id);
        if (ann && state.documents.some((d) => d.path === ann.anchor.filePath)) {
          state.activeDocPath = ann.anchor.filePath;
        }
        render();
        if (ann) {
          document.getElementById(`doc-line-${ann.anchor.lineStart}`)?.scrollIntoView({
            behavior: 'smooth',
            block: 'center',
          });
        }
      }
    };
  });

  // Action buttons inside selected annotation card
  const selectedAnn = (state.report?.annotations ?? []).find((a) => a.id === state.selectedAnnId);
  if (selectedAnn) {
    document.querySelectorAll<HTMLElement>('[data-open-action]').forEach((el) => {
      el.onclick = () => {
        const tab = el.dataset.openAction as ActiveActionTab;
        if (tab === 'verify') {
          void handleDeepVerify(selectedAnn);
        } else if (tab === 'rewrite') {
          void handleSafeRewrite(selectedAnn, 'downgrade_tone');
        } else {
          state.actionTab = 'patch';
          render();
        }
      };
    });

    document.querySelectorAll<HTMLElement>('[data-rewrite-strategy]').forEach((el) => {
      el.onclick = () => {
        void handleSafeRewrite(selectedAnn, el.dataset.rewriteStrategy as RewriteOption['strategy']);
      };
    });

    document.getElementById('btnCopyRewrite')?.addEventListener('click', (e) => {
      const txt = (e.currentTarget as HTMLElement).dataset.copyText ?? '';
      void navigator.clipboard?.writeText(txt);
      showToast('已复制安全改写建议句');
    });

    document.getElementById('btnRewriteToPatch')?.addEventListener('click', (e) => {
      const suggested = (e.currentTarget as HTMLElement).dataset.suggested ?? '';
      mountPatchForAnnotation(selectedAnn, 'fix', `建议改写为：${suggested}`, suggested);
    });

    document.getElementById('btnMountPatch')?.addEventListener('click', () => {
      const type = (document.getElementById('patchTypeSelect') as HTMLSelectElement).value as PatchType;
      const content = (document.getElementById('patchContentInput') as HTMLTextAreaElement).value;
      mountPatchForAnnotation(selectedAnn, type, content);
    });

    document.querySelectorAll<HTMLElement>('[data-human-decide]').forEach((el) => {
      el.onclick = () => {
        setHumanDecision(
          selectedAnn,
          el.dataset.humanDecide as 'verified_by_human' | 'intentional_style' | 'ignored'
        );
      };
    });
  }

  // Image click-to-pin patch
  document.getElementById('imageStage')?.addEventListener('click', (ev) => {
    if ((ev.target as HTMLElement).closest('button')) return;
    const stage = ev.currentTarget as HTMLElement;
    const rect = stage.getBoundingClientRect();
    const x = Math.min(0.96, Math.max(0.04, (ev.clientX - rect.left) / rect.width));
    const y = Math.min(0.96, Math.max(0.04, (ev.clientY - rect.top) / rect.height));
    state.pendingImagePin = { filePath: stage.dataset.imgPath!, x, y };
    render();
  });
  document.getElementById('btnSaveImagePin')?.addEventListener('click', () => {
    if (!state.pendingImagePin) return;
    const type = (document.getElementById('pinPatchType') as HTMLSelectElement).value as PatchType;
    const note = (document.getElementById('pinPatchNote') as HTMLInputElement).value.trim();
    if (!note) {
      showToast('请输入图片标注说明');
      return;
    }
    mountImageRegionPatch(state.pendingImagePin.filePath, state.pendingImagePin.x, state.pendingImagePin.y, type, note);
  });
  document.getElementById('btnCancelImagePin')?.addEventListener('click', () => {
    state.pendingImagePin = null;
    render();
  });

  // Exports
  document.getElementById('btnExportHtml')?.addEventListener('click', () => {
    if (!state.report) return;
    downloadTextFile('verimark-report.html', renderStandaloneReportHtml(state.report), 'text/html;charset=utf-8');
    showToast('已导出离线交互报告 verimark-report.html');
  });
  document.getElementById('btnExportJson')?.addEventListener('click', () => {
    if (!state.report) return;
    downloadTextFile('report.verimark.json', JSON.stringify(state.report, null, 2), 'application/json;charset=utf-8');
    showToast('已导出开放格式 report.verimark.json');
  });
  document.getElementById('btnExportMd')?.addEventListener('click', () => {
    if (!state.report) return;
    downloadTextFile('audit-report.md', renderAuditReportMarkdown(state.report), 'text/markdown;charset=utf-8');
    showToast('已导出 audit-report.md');
  });
  document.getElementById('btnCopyOverrides')?.addEventListener('click', () => {
    if (!state.report) return;
    void navigator.clipboard?.writeText(renderEffectiveOverridesMarkdown(state.report));
    showToast('已复制下游防踩坑覆写清单');
  });
  document.getElementById('btnDownloadSignoff')?.addEventListener('click', () => {
    if (!state.report) return;
    downloadTextFile('human-signoff.md', renderHumanSignoffMarkdown(state.report), 'text/markdown;charset=utf-8');
    showToast('已导出极简真人签核单 human-signoff.md');
  });
}

async function bootstrap(): Promise<void> {
  refreshAutoProfile();
  render();

  // Probe local `verimark studio` API if available; fallback gracefully to pure browser mode
  try {
    const res = await fetch('/api/samples', { signal: AbortSignal.timeout(1500) });
    if (res.ok) {
      state.serverOnline = true;
      const data = (await res.json()) as {
        samples: Array<{
          id: string;
          name: string;
          description: string;
          mode: AuditMode;
          profileId: ProfileId;
          documents: Array<Record<string, unknown>>;
          workspaceFiles?: string[];
          knownCommands?: string[];
        }>;
      };
      if (Array.isArray(data.samples) && data.samples.length > 0) {
        state.samples = data.samples
          .filter((s) => s.documents.length > 0)
          .map((s) => ({
            ...s,
            documents: s.documents.map((d) => {
              let bytes: Uint8Array | undefined;
              if (typeof d.base64 === 'string' && d.base64) {
                const bin = atob(d.base64);
                bytes = new Uint8Array(bin.length);
                for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
              }
              return {
                path: String(d.path),
                content: String(d.content ?? ''),
                kind: d.kind as InputDocument['kind'],
                tier: d.tier as InputDocument['tier'],
                dataUrl: typeof d.dataUrl === 'string' ? d.dataUrl : undefined,
                bytes,
              };
            }),
          }));
      }
    }
  } catch {
    state.serverOnline = false;
  }

  await runInspection();
}

void bootstrap();
