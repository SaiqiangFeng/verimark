import './styles.css';
import {
  buildDeterministicRewrites,
  buildResearchQueries,
  computeActionProgress,
  computeCountsAndVerdict,
  createGeminiDecisionAdapter,
  createMinimalDocxFromMarkdown,
  createPatchFromAnnotation,
  detectProjectProfile,
  enrichReportWithByok,
  exportAnnotatedDocx,
  exportAnnotatedPdf,
  getProfile,
  inferAuthorityTier,
  inferDocumentKind,
  inspectDocumentsStream,
  isHumanResolved,
  listProfiles,
  listReviewTasks,
  parseDocxBytes,
  recommendTasksForProfile,
  renderAnnotatedMarkdown,
  renderAuditReportMarkdown,
  renderEffectiveOverridesMarkdown,
  renderHumanSignoffMarkdown,
  renderStandaloneReportHtml,
  runDecisionTriageOnReport,
  runDeepVerifyWithByok,
  runSafeRewriteWithByok,
  type AnnotationItem,
  type AuditMode,
  type AuthorityTier,
  type ByokConfig,
  type ByokProvider,
  type ClaimStatus,
  type DocumentGenre,
  type ExoskeletonPatch,
  type HumanDecision,
  type InputDocument,
  type InspectionReport,
  type PatchType,
  type ProfileId,
  type ReviewTaskId,
  type RewriteOption,
  type SourceVerificationState,
} from '@verimark/core';

type AnnotationVisualStyle = 'scholar' | 'underline' | 'badge' | 'margin';
type FullPerspective = 'remediation' | 'compare' | 'executive' | 'downstream';
type ActiveActionTab = 'none' | 'verify' | 'rewrite' | 'patch';
type ActionFilter = 'all' | 'pending' | 'resolved';

interface StudioSample {
  id: string;
  name: string;
  description: string;
  mode: AuditMode;
  profileId: ProfileId | 'auto';
  documents: InputDocument[];
  workspaceFiles?: string[];
  knownCommands?: string[];
}

const STATUS_META: Record<ClaimStatus, { label: string; short: string; color: string }> = {
  conflict: { label: '存在冲突', short: '冲突', color: '#b83227' },
  unverified: { label: '待核实', short: '待核', color: '#9a5808' },
  inference: { label: '写作提示', short: '提示', color: '#4b3f8c' },
  unknown: { label: '无法判断', short: '未明', color: '#4f5966' },
  verified: { label: '已核实', short: '已核', color: '#1c6b4a' },
};

const SOURCE_STATE_META: Record<SourceVerificationState, { label: string; cls: string }> = {
  cited_unverified: { label: '仅附出处·尚未联网核验', cls: 'ss-pending' },
  source_exists: { label: '来源已核实存在·请核对内容是否支持原文', cls: 'ss-warn' },
  source_supports: { label: '已核实支持', cls: 'ss-ok' },
  source_partially_supports: { label: '部分支持·请注意上下文边界', cls: 'ss-warn' },
  source_conflicts: { label: '与核查来源或基准存在冲突', cls: 'ss-danger' },
  source_retracted_or_invalid: { label: '来源已撤稿、无效或查无此条', cls: 'ss-danger' },
  unreachable: { label: '暂时无法获取该来源', cls: 'ss-warn' },
};

const TIER_LABEL: Record<AuthorityTier, string> = {
  tier0_baseline: '基准母本',
  tier1_ledger: '总控台账',
  tier2_deliverable: '交付正文',
  tier3_summary: '汇报摘要',
};

const DECISION_LABEL: Record<HumanDecision['action'], string> = {
  verified_by_human: '人工已核实',
  accepted_risk: '已接受风险',
  intentional_style: '有意修辞',
  ignored: '已忽略',
  confirmed_issue: '已确认问题',
};

const PATCH_META: Record<PatchType, string> = {
  note: '说明补丁',
  evidence: '证据补丁',
  risk: '风险补丁',
  fix: '修复建议补丁',
};

const VERIFY_STEP_LABEL: Record<string, string> = {
  investigate_source: '1. 查来源背景',
  find_coverage: '2. 找独立报道',
  trace_original: '3. 追原始出处',
};

const STAMP_HEAD: Record<InspectionReport['verdict'], string> = {
  PASS: '通过',
  NEEDS_HUMAN: '建议复核',
  FAIL: '严重问题',
};

const STAMP_SUB: Record<InspectionReport['verdict'], string> = {
  PASS: 'PASS · 已查范围无硬伤',
  NEEDS_HUMAN: 'NEEDS_HUMAN · 需人工核对',
  FAIL: 'FAIL · 发现硬冲突',
};

const QUICK_SCENARIO_LABELS: Record<string, string> = {
  'sample-student-homework': '学生作业',
  'sample-executive-deck': '高管呈报',
  'sample-research-dossier': '科研资料',
  'sample-web-article': '文学评论',
};

const BRAND_LOGO_SVG = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
  <path d="M5 4.5H9.5M5 4.5V19.5H9.5" stroke="#16425b" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M10.5 13.5L13.5 16.5L19.5 7.5" stroke="#b83227" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="19" cy="17.5" r="1.6" fill="#16425b"/>
</svg>`;

const FALLBACK_LITE_SAMPLE: StudioSample = {
  id: 'sample-student-homework',
  name: '教授审学生作业 · 引文闭环与思考锚点',
  description: '包含真实 DOI、疑似 AI 编造假 DOI、悬空引文 [4]、模板套话与学生自主实测反例',
  mode: 'lite',
  profileId: 'academic-homework',
  documents: [
    {
      path: 'student-essay.md',
      kind: 'markdown',
      tier: 'tier2_deliverable',
      content: `# 课题作业：生成式人工智能对高校本科生信息检索行为的影响初探

**课程名称**：数字媒介与研究方法 ｜ **提交日期**：2026 年 11 月

## 摘要
近年来，大语言模型迅速普及。综上所述，生成式人工智能在高等教育中是一把双刃剑，既有机遇也有挑战。值得注意的是，已有研究表明超过 82% 的本科生每天使用大模型辅助写作业，且学习效率显著提升 [4]。

## 一、文献综述与实证观察
Bender 等人在 2021 年指出了大语言模型规模扩张带来的风险与“随机鹦鹉”现象 [1]。另一项研究声称大模型已在 2025 年全面替代了传统图书馆数据库检索，但该说法缺乏一手数据 [2]。

然而，在本次实测中，我对本院 38 名大二学生进行了为期 3 周的检索任务追踪；控制学科变量后，反直觉的是：高分作业组并不是用 AI 生成正文最多的组，而是把 AI 当成反方质疑器并手动回查一手论文的组。失败样本表明，盲目采信模型给出的参考文献会导致 40% 以上的引用失真。

## 二、小结
不可否认的是，我们需要以辩证的眼光看待技术进步，为教育高质量发展注入强劲动力。

## 参考文献
[1] Bender, E. M., Gebru, T., McMillan-Major, A., & Shmitchell, S. (2021). On the Dangers of Stochastic Parrots: Can Language Models Be Too Big? Proceedings of FAccT 2021. doi:10.1145/3442188.3445922
[2] Zhang, L., & Phantom, X. (2025). Complete Replacement of Academic Libraries by Generative AI. Journal of Imaginary Studies, 19(4), 101-120. doi:10.9999/verimark.nonexistent.2025.0042`,
    },
  ],
};

function getStatusDisplay(ann: AnnotationItem): {
  label: string;
  short: string;
  pillClass: string;
  color: string;
} {
  if (ann.status === 'verified' && (ann.sourceState === 'cited_unverified' || ann.citationVerified === false)) {
    return {
      label: '仅附出处·待核验',
      short: '附源',
      pillClass: 'st-cited-pending',
      color: '#16425b',
    };
  }
  const base = STATUS_META[ann.status];
  return {
    label: base.label,
    short: base.short,
    pillClass: `st-${ann.status}`,
    color: base.color,
  };
}

// Application State
const state: {
  mode: AuditMode;
  profileId: ProfileId | 'auto';
  selectedTasks: ReviewTaskId[];
  tasksCustomized: boolean;
  genre: DocumentGenre | 'auto';
  recommendedProfileId: ProfileId;
  detectionReasons: string[];
  disabledRuleIds: Set<string>;
  customRedlinesText: string;
  customLlmInstruction: string;
  documents: InputDocument[];
  activeDocPath: string;
  activeSampleId: string;
  workspaceFiles?: string[];
  knownCommands?: string[];
  urlInput: string;
  report: InspectionReport | null;
  liveAnnotations: AnnotationItem[];
  isRunning: boolean;
  isLiveVerifying: boolean;
  stageMessage: string;
  visualStyle: AnnotationVisualStyle;
  statusFilter: ClaimStatus | 'all';
  actionFilter: ActionFilter;
  selectedAnnId: string | null;
  actionTab: ActiveActionTab;
  deepVerifyCache: Record<
    string,
    {
      loading?: boolean;
      mode?: string;
      text?: string;
      queries?: ReturnType<typeof buildResearchQueries>;
      result?: Record<string, unknown>;
    }
  >;
  rewriteCache: Record<string, { loading?: boolean; option?: RewriteOption }>;
  fullPerspective: FullPerspective;
  showByokModal: boolean;
  showIntakeDrawer: boolean;
  showRulesPanel: boolean;
  showExportMenu: boolean;
  byok: ByokConfig;
  enableDecisionTriage: boolean;
  decisionModel: string;
  decisionPaidTier: boolean;
  decisionEnvAvailable: boolean;
  samples: StudioSample[];
  serverOnline: boolean;
  toast: string | null;
  pendingImagePin: { filePath: string; x: number; y: number } | null;
} = {
  mode: 'lite',
  profileId: 'auto',
  selectedTasks: recommendTasksForProfile('academic-homework'),
  tasksCustomized: false,
  genre: 'auto',
  recommendedProfileId: 'academic-homework',
  detectionReasons: [],
  disabledRuleIds: new Set<string>(),
  customRedlinesText: '',
  customLlmInstruction: '',
  documents: [...FALLBACK_LITE_SAMPLE.documents],
  activeDocPath: FALLBACK_LITE_SAMPLE.documents[0].path,
  activeSampleId: FALLBACK_LITE_SAMPLE.id,
  urlInput: '',
  report: null,
  liveAnnotations: [],
  isRunning: false,
  isLiveVerifying: false,
  stageMessage: '就绪',
  visualStyle: 'scholar',
  statusFilter: 'all',
  actionFilter: 'all',
  selectedAnnId: null,
  actionTab: 'none',
  deepVerifyCache: {},
  rewriteCache: {},
  fullPerspective: 'remediation',
  showByokModal: false,
  showIntakeDrawer: false,
  showRulesPanel: false,
  showExportMenu: false,
  byok: loadSessionByok(),
  ...loadSessionDecisionPrefs(),
  decisionEnvAvailable: false,
  samples: [FALLBACK_LITE_SAMPLE],
  serverOnline: false,
  toast: null,
  pendingImagePin: null,
};

function loadSessionDecisionPrefs(): {
  enableDecisionTriage: boolean;
  decisionModel: string;
  decisionPaidTier: boolean;
} {
  try {
    const raw = sessionStorage.getItem('verimark_decision_prefs');
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<{
        enableDecisionTriage: boolean;
        decisionModel: string;
        decisionPaidTier: boolean;
      }>;
      return {
        enableDecisionTriage: Boolean(parsed.enableDecisionTriage),
        decisionModel: parsed.decisionModel || 'gemini-decision-2',
        decisionPaidTier: Boolean(parsed.decisionPaidTier),
      };
    }
  } catch {
    // ignore
  }
  return {
    enableDecisionTriage: false,
    decisionModel: 'gemini-decision-2',
    decisionPaidTier: false,
  };
}

function saveSessionDecisionPrefs(): void {
  try {
    sessionStorage.setItem(
      'verimark_decision_prefs',
      JSON.stringify({
        enableDecisionTriage: state.enableDecisionTriage,
        decisionModel: state.decisionModel,
        decisionPaidTier: state.decisionPaidTier,
      })
    );
  } catch {
    // ignore
  }
}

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
  if (!state.tasksCustomized) {
    state.selectedTasks = recommendTasksForProfile(getEffectiveProfileId(), {
      hasMultipleDocs: state.documents.length > 1,
      hasImages: state.documents.some((d) => d.kind === 'image'),
    });
  }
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

function downloadBinaryFile(filename: string, bytes: Uint8Array, mime: string): void {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function uint8ToBase64(bytes: Uint8Array): string {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function matchesActiveFilters(a: AnnotationItem): boolean {
  if (state.statusFilter !== 'all' && a.status !== state.statusFilter) return false;
  if (state.actionFilter === 'pending') {
    return a.status !== 'verified' && !isHumanResolved(a) && !a.patchId;
  }
  if (state.actionFilter === 'resolved') {
    return isHumanResolved(a) || Boolean(a.patchId);
  }
  return true;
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
  state.stageMessage = '正在分析文体、来源线索与审校规则...';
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
      tasks: state.tasksCustomized ? state.selectedTasks : undefined,
      genre: state.genre,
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
          image_forensics: '正在检查图片元数据线索（PNG / EXIF / C2PA 声明）...',
          deterministic: '正在逐句核对事实、表格算术、引文与风险措辞...',
          baseline_cross_check: '正在对照基准母本与多文件口径一致性...',
        };
        state.stageMessage = names[ev.stage ?? ''] ?? '正在分析...';
      } else if (ev.type === 'annotation') {
        state.liveAnnotations.push(ev.payload as AnnotationItem);
      }
      step = await gen.next();
    }

    let finalReport = step.value;

    const canRunDecisionTriage =
      state.enableDecisionTriage &&
      ((state.byok.provider === 'gemini' && Boolean(state.byok.apiKey)) ||
        (state.serverOnline && state.decisionEnvAvailable));

    if (canRunDecisionTriage) {
      state.stageMessage = `正在执行概率分流加速（${state.decisionModel}，零输出 Token）...`;
      render();
      try {
        if (state.serverOnline) {
          const payloadDocs = state.documents.map((d) => ({
            path: d.path,
            content: d.content,
            kind: d.kind,
            tier: d.tier,
            pageStarts: d.pageStarts,
            base64: d.kind === 'pdf' && d.bytes ? uint8ToBase64(d.bytes) : undefined,
          }));
          const res = await fetch('/api/decision-triage', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              report: finalReport,
              documents: payloadDocs,
              enableDecisionTriage: true,
              decisionConfig: {
                apiKey: state.byok.provider === 'gemini' && state.byok.apiKey ? state.byok.apiKey : undefined,
                model: state.decisionModel,
                baseUrl: state.byok.provider === 'gemini' ? state.byok.baseUrl : undefined,
                isPaidTier: state.decisionPaidTier,
              },
            }),
          });
          const data = (await res.json()) as { report?: InspectionReport; warnings?: string[]; error?: string };
          if (!res.ok || !data.report) throw new Error(data.error ?? `HTTP ${res.status}`);
          finalReport = data.report;
          if (data.warnings && data.warnings.length > 0) {
            showToast(data.warnings[0]);
          }
        } else if (state.byok.provider === 'gemini' && state.byok.apiKey) {
          const adapter = createGeminiDecisionAdapter({
            apiKey: state.byok.apiKey,
            model: state.decisionModel,
            baseUrl: state.byok.baseUrl,
            isPaidTier: state.decisionPaidTier,
          });
          const triaged = await runDecisionTriageOnReport(finalReport, state.documents, adapter);
          finalReport = triaged.report;
          if (triaged.warnings.length > 0) {
            showToast(triaged.warnings[0]);
          }
        }
      } catch (err) {
        showToast(`智能分流未完成，已保留本地核验结果：${err instanceof Error ? err.message : String(err)}`);
      }
    }

    if (state.byok.apiKey && state.byok.model) {
      state.stageMessage = `正在调用 AI 辅助模型（${state.byok.model}）执行语义交叉复核...`;
      render();
      try {
        finalReport = await enrichReportWithByok(
          finalReport,
          state.documents,
          state.byok,
          state.customLlmInstruction || undefined
        );
      } catch (err) {
        showToast(`AI 辅助审校未完成，已保留本地核验结果：${err instanceof Error ? err.message : String(err)}`);
      }
    }

    state.report = finalReport;
    state.liveAnnotations = finalReport.annotations;
    if (!state.tasksCustomized && finalReport.activeTasks && finalReport.activeTasks.length > 0) {
      state.selectedTasks = [...finalReport.activeTasks];
    }
    if (finalReport.primaryDocument?.path && state.documents.some((d) => d.path === finalReport.primaryDocument!.path)) {
      state.activeDocPath = finalReport.primaryDocument.path;
    } else if (!state.documents.some((d) => d.path === state.activeDocPath)) {
      state.activeDocPath = state.documents[0].path;
    }
    const firstAttention =
      finalReport.annotations.find((a) => a.status === 'conflict') ??
      finalReport.annotations.find((a) => a.status === 'unverified') ??
      finalReport.annotations[0];
    state.selectedAnnId = firstAttention?.id ?? null;
    state.stageMessage = `审校完成 · 共 ${finalReport.annotations.length} 条批注`;
  } catch (err) {
    state.stageMessage = '审校出现异常';
    showToast(`审校失败：${err instanceof Error ? err.message : String(err)}`);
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
      text: '已生成「三步查证线索」（免配置即可用）。依次核查来源背景、独立报道与原始出处；如需大模型辅助深度查证，可在右上角打开「AI 辅助设置」。',
    };
    render();
    return;
  }

  state.deepVerifyCache[ann.id] = { loading: true, queries };
  render();
  try {
    const doc = state.documents.find((d) => d.path === ann.anchor.filePath);
    const ctx =
      doc?.content.slice(Math.max(0, ann.anchor.charStart - 400), ann.anchor.charEnd + 400) ??
      ann.anchor.exactQuote;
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
      text: `AI 辅助查证失败（${err instanceof Error ? err.message : String(err)}），已保留三步查证线索。`,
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
    const ctx =
      doc?.content.slice(Math.max(0, ann.anchor.charStart - 300), ann.anchor.charEnd + 300) ??
      ann.anchor.exactQuote;
    const opt = await runSafeRewriteWithByok(ann, strategy, ctx, state.byok);
    state.rewriteCache[`${ann.id}:${strategy}`] = { option: opt };
  } catch (err) {
    showToast(`AI 改写失败，已回退离线模板：${err instanceof Error ? err.message : String(err)}`);
    const opts = buildDeterministicRewrites(ann.anchor.exactQuote, 'unverified');
    state.rewriteCache[`${ann.id}:${strategy}`] = { option: opts[0] };
  }
  render();
}

function mountPatchForAnnotation(
  ann: AnnotationItem,
  type: PatchType,
  content: string,
  replacementText?: string
): void {
  if (!state.report) return;
  const patch = createPatchFromAnnotation(ann, type, content.trim() || ann.explanation, {
    replacementText,
    confirmedByHuman: true,
  });
  ann.patchId = patch.id;
  state.report.patches = [...state.report.patches.filter((p) => p.targetAnnotationId !== ann.id), patch];
  showToast(`已挂载非破坏性${PATCH_META[type]}（原稿零改动）`);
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

function setHumanDecision(
  ann: AnnotationItem,
  action: 'verified_by_human' | 'accepted_risk' | 'intentional_style' | 'ignored'
): void {
  if (!state.report) return;
  ann.humanDecision = { action, decidedAt: new Date().toISOString() };
  if (action === 'verified_by_human') {
    ann.status = 'verified';
    ann.sourceState = 'source_supports';
    ann.citationVerified = true;
    ann.origin = 'human_verified';
  }
  const recomputed = computeCountsAndVerdict(state.report.annotations);
  state.report.counts = recomputed.counts;
  state.report.verdict = recomputed.verdict;
  state.report.verdictSummary = recomputed.verdictSummary;
  showToast(`已标记为「${DECISION_LABEL[action]}」并更新审校进度与结论`);
  render();
}

async function handleFileUploads(files: FileList, forceBaseline: boolean): Promise<void> {
  state.activeSampleId = '';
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
    } else if (ext === 'docx') {
      const arrayBuf = await file.arrayBuffer();
      const bytes = new Uint8Array(arrayBuf);
      try {
        const parsed = parseDocxBytes(bytes);
        const doc: InputDocument = {
          path: file.name,
          content: parsed.markdown,
          kind: 'docx',
          tier: forceBaseline ? 'tier0_baseline' : inferAuthorityTier(file.name, parsed.markdown),
          bytes,
        };
        state.documents = [...state.documents.filter((d) => d.path !== doc.path), doc];
        if (!forceBaseline) state.activeDocPath = doc.path;
        showToast(`已解析 Word 文档（${parsed.paragraphCount} 段 / ${parsed.tableCount} 表），支持另存原生批注版 .docx`);
      } catch (err) {
        showToast(`Word 解析失败：${err instanceof Error ? err.message : String(err)}`);
      }
    } else if (ext === 'pdf') {
      const arrayBuf = await file.arrayBuffer();
      const bytes = new Uint8Array(arrayBuf);
      if (!state.serverOnline) {
        showToast('解析 PDF 需启动本地 `verimark studio` 服务（或使用 CLI `verimark inspect file.pdf --export-annotated`）');
        continue;
      }
      try {
        const res = await fetch('/api/parse-document', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ path: file.name, base64: uint8ToBase64(bytes) }),
        });
        const data = (await res.json()) as {
          content?: string;
          pageCount?: number;
          pageStarts?: number[];
          error?: string;
        };
        if (!res.ok || !data.content) throw new Error(data.error ?? `HTTP ${res.status}`);
        const doc: InputDocument = {
          path: file.name,
          content: data.content,
          kind: 'pdf',
          tier: forceBaseline ? 'tier0_baseline' : inferAuthorityTier(file.name, data.content),
          bytes,
          pageStarts: data.pageStarts,
        };
        state.documents = [...state.documents.filter((d) => d.path !== doc.path), doc];
        if (!forceBaseline) state.activeDocPath = doc.path;
        showToast(`已解析 PDF（共 ${data.pageCount ?? '?'} 页），支持另存原生批注版 .pdf`);
      } catch (err) {
        showToast(`PDF 解析失败：${err instanceof Error ? err.message : String(err)}`);
      }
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
  state.profileId = 'auto';
  state.tasksCustomized = false;
  refreshAutoProfile();
  if (state.documents.length > 1 && state.mode === 'lite') {
    showToast('已导入多份材料，可点击顶部提示切换到「项目审计」开启多文件对照');
  }
  await runInspection();
}

async function handleFetchUrl(): Promise<void> {
  const url = state.urlInput.trim();
  if (!url) return;
  if (!state.serverOnline) {
    showToast('直接抓取网页需启动本地 `verimark studio` 服务（或使用 Chrome 扩展在目标网页原地开启）');
    return;
  }
  state.stageMessage = '正在抓取网页正文与来源信息...';
  render();
  try {
    const res = await fetch('/api/fetch-url', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    });
    const data = (await res.json()) as {
      title?: string;
      author?: string;
      platform?: string;
      publishedAt?: string;
      content?: string;
      error?: string;
    };
    if (!res.ok || !data.content) {
      throw new Error(data.error ?? `HTTP ${res.status}`);
    }
    const cleanName = `${(data.title ?? 'webpage').replace(/[\\/:*?"<>|]/g, '_').slice(0, 36)}.md`;
    const doc: InputDocument = {
      path: cleanName,
      content: `# ${data.title ?? url}\n> 来源 URL：${url}${data.author ? ` ｜ 作者：${data.author}` : ''}${data.platform ? ` ｜ 平台：${data.platform}` : ''}\n\n${data.content}`,
      kind: 'markdown',
      tier: 'tier2_deliverable',
      sourceUrl: url,
      sourceAuthor: data.author,
      sourcePlatform: data.platform,
      sourcePublishedAt: data.publishedAt,
    };
    state.activeSampleId = '';
    state.documents = state.mode === 'lite' ? [doc] : [...state.documents.filter((d) => d.path !== doc.path), doc];
    state.activeDocPath = doc.path;
    state.profileId = 'auto';
    state.tasksCustomized = false;
    state.showIntakeDrawer = false;
    refreshAutoProfile();
    await runInspection();
  } catch (err) {
    showToast(`网页抓取失败：${err instanceof Error ? err.message : String(err)}`);
    state.stageMessage = '就绪';
    render();
  }
}

async function handleLiveVerification(): Promise<void> {
  if (!state.report) return;
  if (!state.serverOnline) {
    showToast('联网查证来源需连接本地 `verimark studio` 服务（用于安全调用公开文献库与链接检测）');
    return;
  }
  state.isLiveVerifying = true;
  state.stageMessage = '正在联网查证文内文献（含撤稿检测）与网页链接存活（免费免配置）...';
  render();
  try {
    const payloadDocs = state.documents.map((d) => ({
      path: d.path,
      content: d.content,
      kind: d.kind,
      tier: d.tier,
      sourceUrl: d.sourceUrl,
      sourceAuthor: d.sourceAuthor,
      sourcePlatform: d.sourcePlatform,
    }));
    const res = await fetch('/api/verify-live', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ report: state.report, documents: payloadDocs, maxChecks: 10 }),
    });
    const data = (await res.json()) as { report?: InspectionReport; error?: string };
    if (!res.ok || !data.report) throw new Error(data.error ?? `HTTP ${res.status}`);
    state.report = data.report;
    state.liveAnnotations = data.report.annotations;
    state.stageMessage = `联网查证完成 · 已核查 ${data.report.coverage.liveCheckedSources} 条来源`;
    showToast(`已完成来源联网查证（共核查 ${data.report.coverage.liveCheckedSources} 条文献/链接）`);
  } catch (err) {
    showToast(`联网查证失败：${err instanceof Error ? err.message : String(err)}`);
  } finally {
    state.isLiveVerifying = false;
    render();
  }
}

async function handleExportAnnotatedCopy(format: 'docx' | 'pdf' | 'md'): Promise<void> {
  if (!state.report) return;
  state.showExportMenu = false;
  const activeDoc = state.documents.find((d) => d.path === state.activeDocPath) ?? state.documents[0];
  const stem = (activeDoc?.path ?? 'document').replace(/\.[^.]+$/, '');

  try {
    if (format === 'docx') {
      const originalBytes =
        activeDoc?.kind === 'docx' && activeDoc.bytes
          ? activeDoc.bytes
          : createMinimalDocxFromMarkdown(activeDoc?.content ?? state.report.primaryDocument?.content ?? '', stem);
      const outBytes = exportAnnotatedDocx(originalBytes, state.report, activeDoc?.path);
      downloadBinaryFile(
        `${stem}.verimark-annotated.docx`,
        outBytes,
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      );
      showToast(`已另存带 Word 原生批注的副本：${stem}.verimark-annotated.docx（原件零改动）`);
      return;
    }

    if (format === 'pdf') {
      if (!activeDoc || activeDoc.kind !== 'pdf' || !activeDoc.bytes) {
        showToast('请先上传原始 PDF 文件再导出原生批注版 .pdf');
        return;
      }
      const outBytes = await exportAnnotatedPdf(activeDoc.bytes, state.report, activeDoc.path);
      downloadBinaryFile(`${stem}.verimark-annotated.pdf`, outBytes, 'application/pdf');
      showToast(`已另存带 PDF 原生批注便签的副本：${stem}.verimark-annotated.pdf（原排版零改动）`);
      return;
    }

    const md = renderAnnotatedMarkdown(state.report, activeDoc?.path);
    downloadTextFile(`${stem}.verimark-annotated.md`, md, 'text/markdown;charset=utf-8');
    showToast(`已另存红笔眉批副本 Markdown：${stem}.verimark-annotated.md`);
  } catch (err) {
    showToast(`另存批注版失败：${err instanceof Error ? err.message : String(err)}`);
  }
}

function loadSample(sampleId: string): void {
  const sample = state.samples.find((s) => s.id === sampleId);
  if (!sample) return;
  state.activeSampleId = sample.id;
  state.mode = sample.mode;
  state.profileId = sample.profileId;
  state.tasksCustomized = false;
  state.genre = 'auto';
  state.statusFilter = 'all';
  state.actionFilter = 'all';
  state.fullPerspective = 'remediation';
  state.showExportMenu = false;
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

/* =========================================================================
   V0.3 Preliminary Information Visualizations (Honest SVG X-Ray Diagrams)
   ========================================================================= */

/**
 * 1. Document Pulse / Risk & Evidence Horizon Strip (Interactive 3-Track SVG)
 * Plots conflict/unverified hotspots vs original-thinking/evidence anchors across 0-100% of the active doc.
 */
function buildHorizonStripSvg(report: InspectionReport, activeDoc?: InputDocument): string {
  const docLines = Math.max(1, (activeDoc?.content ?? '').split('\n').length);
  const anns = report.annotations.filter((a) => !activeDoc || a.anchor.filePath === activeDoc.path);
  const anchors = report.scholarSummary.originalThinkingAnchors.filter(
    (x) => !activeDoc || x.filePath === activeDoc.path
  );

  const left = 58;
  const right = 368;
  const span = right - left;
  const toX = (line: number) => left + Math.min(1, Math.max(0, (line - 1) / Math.max(1, docLines - 1))) * span;

  const riskItems = anns.filter((a) => a.status === 'conflict' || a.status === 'unverified');
  const riskLineTotals = new Map<number, number>();
  for (const a of riskItems) riskLineTotals.set(a.anchor.lineStart, (riskLineTotals.get(a.anchor.lineStart) ?? 0) + 1);
  const riskLineSeen = new Map<number, number>();

  const riskDots = riskItems
    .map((a) => {
      const totalOnLine = riskLineTotals.get(a.anchor.lineStart) ?? 1;
      const rank = riskLineSeen.get(a.anchor.lineStart) ?? 0;
      riskLineSeen.set(a.anchor.lineStart, rank + 1);
      const jitterX = totalOnLine > 1 ? (rank - (totalOnLine - 1) / 2) * 7.5 : 0;
      const cx = Math.min(right, Math.max(left, toX(a.anchor.lineStart) + jitterX)).toFixed(1);
      const cy = totalOnLine > 1 ? (18 + (rank % 2 === 0 ? -2.2 : 2.2)).toFixed(1) : '18';
      const col = STATUS_META[a.status].color;
      const r = a.status === 'conflict' ? 5 : 4.2;
      const isSel = a.id === state.selectedAnnId;
      return `<circle class="horizon-dot" data-select-ann="${a.id}" cx="${cx}" cy="${cy}" r="${r}" fill="${col}" stroke="${isSel ? '#1a1d21' : '#fcfbf7'}" stroke-width="${isSel ? 2 : 1.2}"><title>第 ${a.anchor.lineStart} 行 ${esc(a.marginNote ?? a.title)}</title></circle>`;
    })
    .join('');

  const evidenceDots = anns
    .filter((a) => a.status === 'verified')
    .map((a) => {
      const cx = toX(a.anchor.lineStart).toFixed(1);
      const col = getStatusDisplay(a).color;
      return `<circle class="horizon-dot" data-select-ann="${a.id}" cx="${cx}" cy="44" r="3.8" fill="${col}" stroke="#fcfbf7" stroke-width="1"><title>第 ${a.anchor.lineStart} 行 ${esc(a.marginNote ?? a.title)}</title></circle>`;
    })
    .join('');

  const thinkingDiamonds = anchors
    .map((t) => {
      const x = toX(t.line);
      const pts = `${x.toFixed(1)},38.5 ${(x + 5).toFixed(1)},44 ${x.toFixed(1)},49.5 ${(x - 5).toFixed(1)},44`;
      return `<polygon class="horizon-dot" data-jump-line="${t.line}" points="${pts}" fill="#16425b" stroke="#fcfbf7" stroke-width="1"><title>自主思考锚点 第 ${t.line} 行：${esc(t.reason)}</title></polygon>`;
    })
    .join('');

  const signalDots = anns
    .filter((a) => a.status === 'inference' || a.status === 'unknown')
    .map((a) => {
      const cx = toX(a.anchor.lineStart).toFixed(1);
      const col = STATUS_META[a.status].color;
      return `<rect class="horizon-dot" data-select-ann="${a.id}" x="${(Number(cx) - 3.5).toFixed(1)}" y="66.5" width="7" height="7" rx="1.5" fill="${col}" stroke="#fcfbf7" stroke-width="1"><title>第 ${a.anchor.lineStart} 行 ${esc(a.marginNote ?? a.title)}</title></rect>`;
    })
    .join('');

  return `<svg class="horizon-svg" viewBox="0 0 380 88" role="img" aria-label="文档风险地图">
    <text x="2" y="21" font-size="9.5" font-weight="600" fill="#8b2c24">问题/待核</text>
    <line x1="${left}" y1="18" x2="${right}" y2="18" stroke="#e4dbd0" stroke-width="3" stroke-linecap="round" />
    ${riskDots}

    <text x="2" y="47" font-size="9.5" font-weight="600" fill="#1c6b4a">依据/思考</text>
    <line x1="${left}" y1="44" x2="${right}" y2="44" stroke="#e4dbd0" stroke-width="3" stroke-linecap="round" />
    ${evidenceDots}
    ${thinkingDiamonds}

    <text x="2" y="73" font-size="9.5" font-weight="600" fill="#4b3f8c">提示/盲区</text>
    <line x1="${left}" y1="70" x2="${right}" y2="70" stroke="#e4dbd0" stroke-width="3" stroke-linecap="round" />
    ${signalDots}

    <text x="${left}" y="86" font-size="8.5" fill="#8b857a" font-family="var(--font-mono)">篇首</text>
    <text x="${((left + right) / 2).toFixed(0)}" y="86" text-anchor="middle" font-size="8.5" fill="#8b857a" font-family="var(--font-mono)">点击节点直接跳转原文</text>
    <text x="${right}" y="86" text-anchor="end" font-size="8.5" fill="#8b857a" font-family="var(--font-mono)">第 ${docLines} 行</text>
  </svg>`;
}

/**
 * 2. Plain-Language Sentence Grounding Strip (strictly separates grounded vs cited-unverified!)
 */
function buildGroundingBarSvg(report: InspectionReport): string {
  const cg = report.scholarSummary.claimGrounding;
  const citedPending = cg.citedUnverifiedClaims ?? 0;
  const denom = Math.max(
    1,
    cg.groundedClaims + citedPending + cg.unverifiedClaims + cg.conflictClaims + cg.rhetoricExempted
  );
  const segs = [
    { label: '已核实', val: cg.groundedClaims, color: '#1c6b4a' },
    { label: '仅附出处待核验', val: citedPending, color: '#4a809c' },
    { label: '缺出处/待核', val: cg.unverifiedClaims, color: '#d48c20' },
    { label: '存在冲突', val: cg.conflictClaims, color: '#b83227' },
    { label: '修辞豁免', val: cg.rhetoricExempted, color: '#8da9be' },
  ];
  let x = 0;
  const rects = segs
    .filter((s) => s.val > 0)
    .map((s) => {
      const w = (s.val / denom) * 320;
      const r = `<rect x="${x.toFixed(1)}" y="0" width="${Math.max(4, w).toFixed(1)}" height="9" fill="${s.color}"><title>${s.label}: ${s.val}</title></rect>`;
      x += w;
      return r;
    })
    .join('');

  return `
    <div>
      <div style="display:flex;justify-content:space-between;align-items:baseline;gap:6px;flex-wrap:wrap;margin-bottom:4px;">
        <span style="font-size:11px;font-weight:600;color:var(--ink-secondary);">逐句核对概况（共 ${cg.totalSentences} 句）</span>
        <span class="mono muted" style="font-size:10.5px;">已核实 ${cg.groundedClaims}${citedPending ? ` · 仅附出处待核 ${citedPending}` : ''} · 待核 ${cg.unverifiedClaims} · 冲突 ${cg.conflictClaims}${cg.rhetoricExempted ? ` · 修辞豁免 ${cg.rhetoricExempted}` : ''}</span>
      </div>
      <svg viewBox="0 0 320 9" style="width:100%;height:9px;border-radius:999px;overflow:hidden;display:block;background:#ebe4d7;">
        ${rects}
      </svg>
    </div>
  `;
}

/**
 * 3. Plain-Language Source Reliability Distribution (no S0-S4 raw codes on default labels)
 */
function buildSourcePyramidSvg(report: InspectionReport): string {
  const st = report.scholarSummary.sourceTierCounts;
  const rows = [
    { code: 'S0', name: '一手原典', val: st.S0_primary, color: '#1c6b4a', bg: '#e8f5ee' },
    { code: 'S1', name: '专业媒体', val: st.S1_reputable_secondary, color: '#16425b', bg: '#e7f0f4' },
    { code: 'S2', name: '个人专栏', val: st.S2_named_opinion, color: '#5c7c89', bg: '#eff3f5' },
    { code: 'S3', name: '匿名转述', val: st.S3_anonymous_echo, color: '#b8700b', bg: '#fdf3e1' },
    { code: 'S4', name: '失效或撤稿', val: st.S4_broken_or_fabricated, color: '#b83227', bg: '#fcedeb' },
  ];
  const maxVal = Math.max(1, ...rows.map((r) => r.val));
  const barMaxW = 172;

  const svgRows = rows
    .map((r, i) => {
      const y = 6 + i * 20;
      const w = r.val > 0 ? Math.max(10, (r.val / maxVal) * barMaxW) : 3;
      const opacity = r.val > 0 ? '1' : '0.35';
      return `
        <g opacity="${opacity}">
          <title>${r.name}（内部评级 ${r.code}）：${r.val} 条</title>
          <text x="0" y="${y + 10}" font-size="10" font-weight="600" fill="${r.val > 0 ? r.color : '#68707c'}">${r.name}</text>
          <rect x="64" y="${y + 1}" width="${barMaxW}" height="11" rx="3" fill="${r.bg}" />
          <rect x="64" y="${y + 1}" width="${w.toFixed(1)}" height="11" rx="3" fill="${r.color}" />
          <text x="${64 + barMaxW + 8}" y="${y + 10}" font-size="10" font-weight="700" fill="${r.val > 0 ? r.color : '#8b857a'}" font-family="var(--font-mono)">${r.val}</text>
        </g>
      `;
    })
    .join('');

  return `<svg viewBox="0 0 264 108" style="width:100%;height:auto;display:block;" role="img" aria-label="来源可靠度分布">
    ${svgRows}
  </svg>`;
}

function renderEditorialXRay(report: InspectionReport, activeDoc?: InputDocument): string {
  const s = report.scholarSummary;
  const counts = report.counts;
  const progress = computeActionProgress(report.annotations);
  const progressPct =
    progress.actionableTotal > 0
      ? Math.round((progress.resolvedTotal / progress.actionableTotal) * 100)
      : 100;

  const thinkingSummary =
    s.originalThinkingAnchors.length > 0
      ? `<div class="viz-caption" style="margin-top:2px;padding:6px 8px;background:#f4faf6;border-left:2px solid var(--verdigris);border-radius:4px;color:#1b4d37;">
          <strong>自主思考锚点（${s.originalThinkingAnchors.length} 处 · 套话信号 ${s.aiTemplateSignals.length} 处）：</strong>
          第 ${s.originalThinkingAnchors[0].line} 行「${esc(s.originalThinkingAnchors[0].quote.slice(0, 56))}…」
        </div>`
      : s.aiTemplateSignals.length > 0
        ? `<div class="viz-caption" style="margin-top:2px;">检测到模板套话信号 ${s.aiTemplateSignals.length} 处（仅作阅读提示，绝不伪造 AI 百分比）</div>`
        : '';

  return `
    <section class="xray-deck fade-in">
      <div class="xray-hero">
        <div class="proof-stamp stamp-${report.verdict}" title="三态诚实结论：通过 / 建议复核 / 严重问题（绝不给出虚构的 0–100 综合分）">
          <span class="proof-stamp-label">审校结论</span>
          <span class="proof-stamp-value">${STAMP_HEAD[report.verdict]}</span>
          <span class="proof-stamp-sub">${STAMP_SUB[report.verdict]}</span>
        </div>

        <div class="xray-verdict-block">
          <div class="xray-tags">
            <span class="tag-pill genre">${esc(s.genreLabel)}</span>
            <span class="tag-pill">${esc(report.profile.name)}${report.profile.autoDetected ? ' · 自动推荐' : ''}</span>
            ${
              s.rhetoricExemptionActive
                ? `<span class="tag-pill exempt">修辞已保护 · 豁免 ${report.coverage.exemptedLiterarySentences} 句</span>`
                : `<span class="tag-pill">严格事实核对</span>`
            }
            ${
              report.coverage.liveVerificationUsed
                ? `<span class="tag-pill live">已联网查证 ${report.coverage.liveCheckedSources} 条来源</span>`
                : ''
            }
            ${
              report.decisionTriage
                ? `<span class="tag-pill" title="${esc(report.decisionTriage.privacyNotice)}">智能分流 · 评估 ${report.decisionTriage.totalClaimsEvaluated} 条 · 升级复核 ${report.decisionTriage.escalatedToL4ClaimIds.length} 条${report.decisionTriage.deterministicOverrides > 0 ? ` · 红线接管 ${report.decisionTriage.deterministicOverrides}` : ''}</span>`
                : ''
            }
          </div>
          <div class="xray-headline">${esc(s.oneLineVerdict)}</div>
        </div>

        <div class="xray-controls">
          <select id="genreSelect" aria-label="切换文档类型与修辞保护">
            <option value="auto" ${state.genre === 'auto' ? 'selected' : ''}>文体：自动识别</option>
            <option value="hard_fact_report" ${state.genre === 'hard_fact_report' ? 'selected' : ''}>硬事实与报表（严查）</option>
            <option value="academic_paper" ${state.genre === 'academic_paper' ? 'selected' : ''}>学术论文与作业</option>
            <option value="opinion_commentary" ${state.genre === 'opinion_commentary' ? 'selected' : ''}>观点评论（保护修辞）</option>
            <option value="literary_creative" ${state.genre === 'literary_creative' ? 'selected' : ''}>文学散文（保护修辞）</option>
            <option value="technical_spec" ${state.genre === 'technical_spec' ? 'selected' : ''}>技术规格与工程</option>
          </select>
          <button class="btn btn-sm btn-primary" id="btnLiveVerify" ${state.isLiveVerifying ? 'disabled' : ''} title="免费免配置：自动核查文内 DOI/学术文献（含撤稿检测）与网页链接存活">
            ${state.isLiveVerifying ? '正在联网查证...' : '联网查证来源'}
          </button>
        </div>
      </div>

      <div class="xray-viz-grid">
        <!-- Viz 1: Document Risk Map + Plain Grounding Breakdown -->
        <div class="viz-card">
          <div class="viz-head">
            <span class="viz-title">文档风险地图</span>
            <span class="hand-note">click to jump</span>
          </div>
          ${buildHorizonStripSvg(report, activeDoc)}
          ${buildGroundingBarSvg(report)}
        </div>

        <!-- Viz 2: Plain-Language Source Reliability Distribution -->
        <div class="viz-card">
          <div class="viz-head">
            <span class="viz-title">来源可靠度分布</span>
            <span class="mono muted">${s.echoChamberRisk === 'high' ? '二手回声预警' : s.echoChamberRisk === 'elevated' ? '建议补一手来源' : '来源结构正常'}</span>
          </div>
          ${buildSourcePyramidSvg(report)}
          <div class="viz-caption">${esc(s.echoChamberNote)}</div>
          ${thinkingSummary}
        </div>

        <!-- Viz 3: Actionable Probing Questions -->
        <div class="viz-card">
          <div class="viz-head">
            <span class="viz-title">审阅关键追问清单</span>
            <button class="btn btn-sm btn-ghost" id="btnCopyProbes">复制提纲</button>
          </div>
          <ol class="probing-list">
            ${
              s.probingQuestions.length > 0
                ? s.probingQuestions
                    .slice(0, 3)
                    .map(
                      (q, idx) => `<li class="probing-item" ${q.targetAnnotationId ? `data-select-ann="${q.targetAnnotationId}"` : q.targetLine ? `data-jump-line="${q.targetLine}"` : ''}>
                        <div><span class="probe-num">Q${idx + 1}.</span>${esc(q.question)}</div>
                        <div class="muted" style="font-size:11px;margin-top:2px;">${esc(q.rationale)}${q.targetLine ? ` · 第 ${q.targetLine} 行` : ''}</div>
                      </li>`
                    )
                    .join('')
                : `<li class="viz-caption">当前材料未检出必须追问的高风险缺口。</li>`
            }
          </ol>
        </div>
      </div>

      <!-- Review Action Closure Board (Charter §4.3) -->
      <div class="action-board">
        <div class="action-progress-wrap">
          <strong style="font-size:12px;">审阅行动清单</strong>
          <span class="action-meter" title="已处置 ${progress.resolvedTotal} / 共 ${progress.actionableTotal} 项待审条目">
            <span class="action-meter-fill" style="width:${progressPct}%"></span>
          </span>
          <span class="mono muted">已处置 ${progress.resolvedTotal}/${progress.actionableTotal}</span>
          <div class="action-stat-pills">
            <span class="action-stat-badge">待处理 ${progress.pending}</span>
            <span class="action-stat-badge">人工已核实 ${progress.verifiedByHuman}</span>
            <span class="action-stat-badge">已挂补丁 ${progress.patched}</span>
            <span class="action-stat-badge">已接受风险 ${progress.acceptedRisk}</span>
          </div>
        </div>
        <div class="segmented" role="group" aria-label="按处理进度筛选">
          <button data-action-filter="all" class="${state.actionFilter === 'all' ? 'active' : ''}">全部</button>
          <button data-action-filter="pending" class="${state.actionFilter === 'pending' ? 'active' : ''}">仅看待处理 (${progress.pending})</button>
          <button data-action-filter="resolved" class="${state.actionFilter === 'resolved' ? 'active' : ''}">已处置 (${progress.resolvedTotal})</button>
        </div>
      </div>

      <div class="filter-strip">
        <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">
          <button class="status-chip ${state.statusFilter === 'all' ? 'active' : ''}" data-filter="all">全部批注 (${counts.total})</button>
          ${(['conflict', 'unverified', 'inference', 'unknown', 'verified'] as ClaimStatus[])
            .map((k) => {
              const citedPending = counts.citedUnverified ?? 0;
              const chipText =
                k === 'verified' && citedPending > 0
                  ? `${STATUS_META[k].label} (${Math.max(0, counts.verified - citedPending)} · 仅附出处待核 ${citedPending})`
                  : `${STATUS_META[k].label} (${counts[k]})`;
              return `<button class="status-chip ${state.statusFilter === k ? 'active' : ''}" data-filter="${k}"><span class="dot" style="background:${STATUS_META[k].color}"></span>${chipText}</button>`;
            })
            .join('')}
        </div>
        <span class="mono muted">${esc(state.stageMessage)} · 绝不输出虚构综合分或伪 AI 占比</span>
      </div>
    </section>
  `;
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
        const bg = getStatusDisplay(a).color;
        return `<button class="image-pin" data-select-ann="${a.id}" style="left:${(reg.x * 100).toFixed(1)}%;top:${(reg.y * 100).toFixed(1)}%;background:${bg}" title="${esc(a.title)}">${idx + 1}</button>`;
      })
      .join('');

    const pendingPinForm =
      state.pendingImagePin && state.pendingImagePin.filePath === doc.path
        ? `<div class="sub-panel fade-in" style="margin-top:12px;">
            <strong>在坐标 (${Math.round(state.pendingImagePin.x * 100)}%, ${Math.round(state.pendingImagePin.y * 100)}%) 挂载图片批注补丁</strong>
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

    const provenanceLabel = forensic
      ? forensic.provenanceStatus === 'ai_metadata_found'
        ? '检出 AI 生图元数据声明'
        : forensic.provenanceStatus === 'c2pa_found'
          ? '检出 C2PA 容器（未做密码学验签）'
          : forensic.provenanceStatus === 'camera_exif_found'
            ? '检出相机 EXIF 线索'
            : '元数据缺失（来源未明）'
      : '';

    return `
      <div>
        <div class="muted" style="font-size:12px;margin-bottom:10px;">
          点击图片任意位置即可非破坏性挂载「坐标针脚补丁」，绝不改动原图像素。
        </div>
        ${
          doc.dataUrl
            ? `<div class="image-stage" id="imageStage" data-img-path="${esc(doc.path)}">
                <img src="${doc.dataUrl}" alt="${esc(doc.path)}" />
                ${pinsHtml}
              </div>`
            : `<div class="sub-panel">（大图片预览已省略，但已完成二进制头元数据检查）</div>`
        }
        ${pendingPinForm}
        ${
          forensic
            ? `<div class="meta-kv-grid">
                <div class="meta-kv"><div class="meta-kv-label">元数据线索</div><div class="meta-kv-val">${esc(provenanceLabel)}</div></div>
                <div class="meta-kv"><div class="meta-kv-label">格式与分辨率</div><div class="meta-kv-val">${esc(forensic.format.toUpperCase())} ${forensic.width ?? '?'}×${forensic.height ?? '?'}</div></div>
                <div class="meta-kv"><div class="meta-kv-label">工具 / 相机</div><div class="meta-kv-val">${esc(forensic.generator ?? ([forensic.cameraMake, forensic.cameraModel].filter(Boolean).join(' ') || forensic.software || '未检出'))}</div></div>
                <div class="meta-kv"><div class="meta-kv-label">溯源声明字段</div><div class="meta-kv-val">${esc([forensic.digitalSourceType, forensic.c2paClaimGenerator].filter(Boolean).join(' · ') || '未检出')}</div></div>
              </div>
              ${
                forensic.prompt
                  ? `<div class="sub-panel" style="margin-top:10px;"><strong>检出的生成提示词（Prompt）：</strong><div class="mono" style="margin-top:4px;white-space:pre-wrap;">${esc(forensic.prompt)}</div></div>`
                  : ''
              }
              <div class="sub-panel" style="margin-top:10px;">${forensic.notes.map(esc).join('<br/>')}</div>`
            : ''
        }
      </div>
    `;
  }

  // Text / Markdown / DOCX / PDF Master Proof-Sheet Reading Surface
  const allDocAnns = (state.report?.annotations ?? state.liveAnnotations).filter(
    (a) => a.anchor.filePath === doc.path
  );
  const visibleDocAnns = allDocAnns.filter((a) => matchesActiveFilters(a));

  // Assign stable proofreader index numbers (1, 2, 3...) to annotations on this document
  const indexMap = new Map<string, number>();
  allDocAnns.forEach((a, i) => indexMap.set(a.id, i + 1));

  const byLine = new Map<number, AnnotationItem[]>();
  for (const a of visibleDocAnns) {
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
      const isHeading = /^#{1,4}\s+/.test(lineText.trim());

      let inner = esc(lineText);
      if (topAnn && lineText.trim().length > 0) {
        const idxNum = indexMap.get(topAnn.id) ?? 1;
        const stDisp = getStatusDisplay(topAnn);
        const pin = `<span class="proof-index pi-${topAnn.status}" data-select-ann="${topAnn.id}" title="${esc(topAnn.title)}">${idxNum}</span>`;
        const badge = `<span class="badge-tag ${stDisp.pillClass}">${stDisp.short}</span>`;
        inner = `<span class="inline-mark mark-${topAnn.status}" data-select-ann="${topAnn.id}" title="${esc(topAnn.title)}">${inner}${pin}${badge}</span>`;
      }

      const marginDot = topAnn
        ? `<span class="margin-dot" data-select-ann="${topAnn.id}" style="background:${getStatusDisplay(topAnn).color}" title="${esc(topAnn.title)}"></span>`
        : '';

      const cornellNote = lineAnns
        .slice(0, 2)
        .map((a) => {
          const idxNum = indexMap.get(a.id) ?? 1;
          const isNoteSel = a.id === state.selectedAnnId;
          return `<div class="cornell-note cn-${a.status} ${isNoteSel ? 'selected-note' : ''}" data-select-ann="${a.id}" title="点击右侧查看依据与处理建议"><span class="note-idx">#${idxNum}</span>${esc(a.marginNote ?? a.title)}</div>`;
        })
        .join('');

      return `<div class="doc-line ${isSelected ? 'active-line' : ''}" id="doc-line-${lno}">
        <span class="line-num">${lno}</span>
        <span class="line-text ${isHeading ? 'line-heading' : ''}">${inner || '&nbsp;'}</span>
        <span class="cornell-slot">${cornellNote}</span>
        <span class="margin-dot-slot">${marginDot}</span>
      </div>`;
    })
    .join('');

  const minimapTicks = visibleDocAnns
    .map((a) => {
      const pct = Math.min(97, Math.max(1, ((a.anchor.lineStart - 1) / totalLines) * 100));
      return `<div class="minimap-tick" data-select-ann="${a.id}" style="top:${pct.toFixed(1)}%;background:${getStatusDisplay(a).color}" title="第 ${a.anchor.lineStart} 行 ${esc(a.title)}"></div>`;
    })
    .join('');

  return `
    <div class="reader-shell">
      <div class="reader-canvas style-${state.visualStyle}" id="readerCanvas">${linesHtml}</div>
      <div class="minimap" title="文档问题热力导航（点击跳转）">${minimapTicks}</div>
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
      expandedHtml = `<div class="sub-panel">正在调用 AI 辅助模型开展专项查证...</div>`;
    } else if (verifyData.mode === 'byok' && verifyData.result) {
      const r = verifyData.result as {
        verdict?: string;
        summary?: string;
        evidenceNotes?: string[];
        sources?: Array<{ title: string; url?: string }>;
        providerModel?: string;
      };
      expandedHtml = `<div class="sub-panel fade-in">
        <div><strong>AI 辅助查证结论（${esc(r.verdict ?? 'inconclusive')}）</strong> <span class="mono muted">${esc(r.providerModel ?? '')} · AI 推断需人工复核</span></div>
        <p style="margin:6px 0;">${esc(r.summary ?? '')}</p>
        ${(r.evidenceNotes ?? []).length ? `<ul style="margin:6px 0;padding-left:18px;">${(r.evidenceNotes ?? []).map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}
        ${(r.sources ?? []).length ? `<div><strong>线索来源：</strong>${(r.sources ?? []).map((s) => (s.url ? `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a>` : esc(s.title))).join(' · ')}</div>` : ''}
      </div>`;
    } else {
      expandedHtml = `<div class="sub-panel fade-in">
        <div class="muted" style="margin-bottom:7px;font-size:12px;">${esc(verifyData.text ?? '')}</div>
        <div style="display:grid;gap:7px;">
          ${(verifyData.queries ?? [])
            .map(
              (q) =>
                `<div>
                  ${q.siftStep && VERIFY_STEP_LABEL[q.siftStep] ? `<span class="sift-badge">${VERIFY_STEP_LABEL[q.siftStep]}</span>` : ''}
                  <a href="${esc(q.url)}" target="_blank" rel="noopener" style="color:var(--prussian);font-weight:600;">↗ ${esc(q.label)}</a>
                  <div class="muted" style="font-size:11.5px;margin-top:2px;">建议检索：${esc(q.query)} · ${esc(q.sourceHint)}</div>
                </div>`
            )
            .join('')}
        </div>
      </div>`;
    }
  } else if (state.actionTab === 'rewrite') {
    expandedHtml = `<div class="sub-panel fade-in">
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;">
        <button class="btn btn-sm" data-rewrite-strategy="downgrade_tone">降级措辞</button>
        <button class="btn btn-sm" data-rewrite-strategy="add_caveat">保留原句 + 补边界</button>
        <button class="btn btn-sm" data-rewrite-strategy="align_baseline">对齐权威基准</button>
      </div>
      ${
        rewriteLoading
          ? `<div class="muted">正在调用 AI 辅助生成安全改写建议...</div>`
          : rewriteOpt
            ? `<div><strong>${esc(rewriteOpt.label)}</strong> <span class="mono muted">(${rewriteOpt.origin === 'byok_llm' ? 'AI 辅助建议' : '本地规则模板'})</span></div>
              <div class="diff-box">
                <div class="diff-del">- ${esc(rewriteOpt.original)}</div>
                <div class="diff-add">+ ${esc(rewriteOpt.suggested)}</div>
              </div>
              <div class="muted" style="font-size:12px;margin-bottom:8px;">理由：${esc(rewriteOpt.rationale)}</div>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                <button class="btn btn-sm" id="btnCopyRewrite" data-copy-text="${esc(rewriteOpt.suggested)}">复制改写句</button>
                <button class="btn btn-sm btn-primary" id="btnRewriteToPatch" data-suggested="${esc(rewriteOpt.suggested)}">不改原稿，转为修复补丁</button>
              </div>`
            : ''
      }
    </div>`;
  } else if (state.actionTab === 'patch') {
    expandedHtml = `<div class="sub-panel fade-in">
      <strong>挂载非破坏性外骨骼补丁（原稿零改动）</strong>
      <div style="display:grid;gap:8px;margin-top:8px;">
        <select id="patchTypeSelect">
          <option value="note">说明补丁（补充背景/口径例外）</option>
          <option value="evidence">证据补丁（回填核实后的出处/来源）</option>
          <option value="risk">风险补丁（标记遗留隐患与使用边界）</option>
          <option value="fix">修复建议补丁（记录替换方案供下版采纳）</option>
        </select>
        <textarea id="patchContentInput" class="text-input" rows="3" placeholder="输入补丁说明、核实后的出处链接或下游注意事项...">${esc(ann.explanation)}</textarea>
        <div>
          <button class="btn btn-primary btn-sm" id="btnMountPatch">保存并挂载补丁</button>
        </div>
      </div>
    </div>`;
  }

  return `
    <div class="card-section-label">建议怎么处理</div>
    <div class="action-bar" style="margin-top:4px;padding-top:8px;">
      <button class="btn btn-sm" data-open-action="verify">三步查证线索</button>
      <button class="btn btn-sm" data-open-action="rewrite">安全改写建议</button>
      <button class="btn btn-sm" data-open-action="patch">挂载补丁</button>
      <button class="btn btn-sm btn-ghost" data-human-decide="verified_by_human">核实通过</button>
      <button class="btn btn-sm btn-ghost" data-human-decide="accepted_risk">接受风险</button>
      <button class="btn btn-sm btn-ghost" data-human-decide="ignored">忽略</button>
    </div>
    ${expandedHtml}
  `;
}

function renderTechDetails(ann: AnnotationItem): string {
  const vr = ann.verificationRecord;
  const dt = state.report?.decisionTriage;
  const claimRec = dt?.records.find(
    (r) => r.filePath === ann.anchor.filePath && r.lineStart === ann.anchor.lineStart
  );
  return `
    <details class="tech-details">
      <summary>查看技术核验明细</summary>
      <div class="tech-kv-list">
        <div>规则编号：${esc(ann.ruleId)} ｜ 严重度：${esc(ann.severity)}</div>
        <div>核验层级：${esc(ann.verificationLayer ?? ann.origin)}</div>
        ${ann.sourceTier ? `<div>内部信源评级：${esc(ann.sourceTier)}</div>` : ''}
        ${ann.sourceState ? `<div>来源状态码：${esc(ann.sourceState)}</div>` : ''}
        ${
          claimRec
            ? `<div>智能分流路由：action=${esc(claimRec.action)} · risk=${esc(claimRec.riskClass)}${typeof claimRec.riskProbability === 'number' ? ` (${claimRec.riskProbability.toFixed(2)})` : ''}${typeof claimRec.confidence === 'number' ? ` · conf=${claimRec.confidence.toFixed(2)}` : ''} · reason=${esc(claimRec.reasonCode)}${claimRec.overriddenByDeterministic ? ' · 确定性红线接管' : ''}${dt && !dt.calibrated ? '（未校准默认阈值）' : ''}</div>`
            : ''
        }
        ${
          vr
            ? `<div>核验审计记录：method=${esc(vr.method)} · actor=${esc(vr.actor)} · at=${esc(vr.checkedAt)}${vr.note ? ` · ${esc(vr.note)}` : ''}</div>`
            : ''
        }
        ${
          ann.anchor.w3cSelector
            ? `<div>W3C 锚点：TextQuoteSelector (L${ann.anchor.lineStart}, chars ${ann.anchor.charStart}-${ann.anchor.charEnd})</div>`
            : ''
        }
      </div>
    </details>
  `;
}

function renderComparisonView(report: InspectionReport): string {
  const comparisons = report.crossDocComparisons ?? [];
  if (comparisons.length === 0) {
    return `<div class="sub-panel">
      <strong>多文件口径与基准对照</strong>
      <p class="muted" style="margin:6px 0 0;">当前材料包中暂未检出跨文件共享表格指标、编号分裂或基准红线冲突。导入两份及以上关联文件（如基准母本 + 交付稿 + 汇报摘要）后，这里会自动列出跨文件差异对比表。</p>
    </div>`;
  }

  return `<div class="compare-list">
    ${comparisons
      .map(
        (c) => `<div class="compare-card ${c.status}">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
            <strong style="font-size:13px;">${esc(c.topic)}</strong>
            <span class="status-pill ${c.status === 'diverged' ? 'st-conflict' : 'st-verified'}">
              ${c.status === 'diverged' ? '存在差异' : '口径一致'}
            </span>
          </div>
          <div class="muted" style="font-size:12px;margin-top:4px;">${esc(c.summary)}</div>
          <table class="compare-table">
            <thead>
              <tr>
                <th>文件与层级</th>
                <th>行号</th>
                <th>记录内容</th>
              </tr>
            </thead>
            <tbody>
              ${c.entries
                .map(
                  (e) => `<tr class="cmp-row" ${c.targetAnnotationId ? `data-select-ann="${esc(c.targetAnnotationId)}"` : `data-jump-file="${esc(e.filePath)}" data-jump-file-line="${e.line}"`}>
                    <td>
                      <div style="font-weight:600;">${esc(e.filePath)}</div>
                      <div class="muted" style="font-size:10.5px;">${TIER_LABEL[e.tier] ?? e.tier}</div>
                    </td>
                    <td class="mono">#L${e.line}</td>
                    <td>${esc(e.value.slice(0, 100))}</td>
                  </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>`
      )
      .join('')}
  </div>`;
}

function renderRightDrawer(): string {
  const report = state.report;
  const anns = report?.annotations ?? state.liveAnnotations;

  if (state.mode === 'full' && report && state.fullPerspective === 'compare') {
    return renderComparisonView(report);
  }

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
          <strong>真人终审签核单</strong>
          <button class="btn btn-sm" id="btnDownloadSignoff">导出签核单</button>
        </div>
        <pre class="mono" style="white-space:pre-wrap;max-height:58vh;overflow:auto;margin:0;">${esc(signoff)}</pre>
      </div>
    `;
  }

  const filtered = anns.filter((a) => matchesActiveFilters(a));
  if (filtered.length === 0) {
    return `<div class="muted" style="padding:16px 4px;">当前筛选条件下暂无批注条目。</div>`;
  }

  // Build stable per-doc index so right drawer matches left manuscript circled numbers
  const perDocCount = new Map<string, number>();
  const annIndex = new Map<string, number>();
  for (const a of anns) {
    const n = (perDocCount.get(a.anchor.filePath) ?? 0) + 1;
    perDocCount.set(a.anchor.filePath, n);
    annIndex.set(a.id, n);
  }

  return `<div class="ann-list">
    ${filtered
      .map((a) => {
        const isOpen = a.id === state.selectedAnnId;
        const stDisp = getStatusDisplay(a);
        const idxNum = annIndex.get(a.id) ?? 1;
        const decisionBadge = a.humanDecision
          ? `<span class="status-pill ${a.humanDecision.action === 'accepted_risk' ? 'st-accepted-risk' : 'st-verified'}">${DECISION_LABEL[a.humanDecision.action]}</span>`
          : '';
        const sourceStateBadge = a.sourceState
          ? `<span class="source-state-pill ${SOURCE_STATE_META[a.sourceState].cls}">${SOURCE_STATE_META[a.sourceState].label}</span>`
          : '';
        const refsHtml =
          a.evidenceRefs.length > 0
            ? `<div style="font-size:12px;color:var(--ink-secondary);margin-top:5px;">
                ${a.evidenceRefs
                  .map((e) =>
                    e.kind === 'url'
                      ? `<a href="${esc(e.target)}" target="_blank" rel="noopener" style="color:var(--prussian);">${esc(e.label)}</a>`
                      : `${esc(e.label)}${e.excerpt ? `（“${esc(e.excerpt.slice(0, 90))}”）` : ''}`
                  )
                  .join('；')}
              </div>`
            : '';

        return `<div class="ann-card ${isOpen ? 'selected' : ''}" data-select-ann="${a.id}">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
            <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
              <span class="proof-index pi-${a.status}" style="margin:0;vertical-align:middle;">${idxNum}</span>
              <span class="status-pill ${stDisp.pillClass}">${stDisp.label}</span>
              ${decisionBadge}
              ${a.patchId ? `<span class="status-pill" style="background:var(--prussian-soft);color:var(--prussian);">已挂补丁</span>` : ''}
            </div>
            <span class="mono muted">${esc(a.anchor.filePath)} 第 ${a.anchor.lineStart} 行</span>
          </div>
          <div style="font-weight:600;margin-top:6px;font-size:13px;line-height:1.45;">${esc(a.title)}</div>
          ${
            isOpen
              ? `<div class="fade-in">
                  <div class="card-section-label">哪里有问题</div>
                  <div class="quote-box" style="margin-top:3px;">${esc(a.anchor.exactQuote)}</div>

                  <div class="card-section-label">为什么值得注意</div>
                  <div style="font-size:12.5px;color:var(--ink-secondary);line-height:1.58;">${esc(a.explanation)}</div>

                  <div class="card-section-label">依据与来源状态</div>
                  ${
                    sourceStateBadge || refsHtml
                      ? `${sourceStateBadge ? `<div>${sourceStateBadge}</div>` : ''}${refsHtml}`
                      : `<div><span class="source-state-pill">本文该处未附可核查的外部来源依据</span></div>`
                  }

                  ${renderAnnotationActionArea(a)}
                  ${renderTechDetails(a)}
                </div>`
              : ''
          }
        </div>`;
      })
      .join('')}
  </div>`;
}

function renderIntakeDrawer(activeDoc?: InputDocument): string {
  if (!state.showIntakeDrawer) return '';
  const activeProfile = getProfile(getEffectiveProfileId());
  const allProfiles = listProfiles();

  return `
    <section class="intake-drawer fade-in">
      <div class="intake-grid">
        <div>
          <div class="panel-header">
            <h2 class="panel-title">粘贴原稿 / 抓取网页 / 管理材料</h2>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              ${
                state.mode === 'full'
                  ? `<label class="btn btn-sm" style="cursor:pointer;border-color:#93bac8;color:var(--prussian);">
                      + 附带权威基准文件
                      <input type="file" id="baselineUploadInput" multiple accept=".docx,.pdf,.md,.txt,.csv,.json" style="display:none;" />
                    </label>`
                  : ''
              }
              <button class="btn btn-sm btn-ghost" id="btnCloseIntake">收起</button>
            </div>
          </div>

          <div class="url-row">
            <input id="urlInput" class="text-input" value="${esc(state.urlInput)}" placeholder="输入公开网页 URL，直接抓取正文与来源信息..." />
            <button class="btn btn-sm" id="btnFetchUrl">抓取网页</button>
          </div>

          ${
            activeDoc && activeDoc.kind !== 'image'
              ? `<textarea id="textEditor" class="editor-area" placeholder="直接粘贴文章、作业、论文、汇报或 Markdown 文本（也支持直接拖入 .docx / .pdf / 图片）...">${esc(activeDoc.content)}</textarea>`
              : `<div class="sub-panel">当前选中图片文件：<strong>${esc(activeDoc?.path ?? '')}</strong>（可在下方图片画布查看元数据线索与挂载坐标针脚）</div>`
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
            <h2 class="panel-title">快捷场景预设与精细规则</h2>
            <button class="btn btn-sm btn-ghost" id="btnToggleRules">${state.showRulesPanel ? '收起规则明细' : '展开规则开关'}</button>
          </div>

          <div class="muted" style="font-size:11.5px;margin-bottom:8px;">
            场景预设会自动帮你勾选推荐的审校任务组合，你随时可在上方「本次查什么」任务栏自由增减。
          </div>

          <div class="input-tabs">
            <button class="chip ${state.profileId === 'auto' ? 'active' : ''}" data-profile="auto">
              自动推荐（${esc(getProfile(state.recommendedProfileId).name)}）
            </button>
            ${allProfiles
              .map(
                (p) =>
                  `<button class="chip ${state.profileId === p.id ? 'active' : ''}" data-profile="${p.id}">${esc(p.name)}</button>`
              )
              .join('')}
          </div>

          <div class="muted" style="font-size:12px;margin-bottom:8px;">
            ${esc(activeProfile.tagline)}${state.profileId === 'auto' && state.detectionReasons.length ? ` · 识别依据：${esc(state.detectionReasons.join('；'))}` : ''}
          </div>

          ${
            state.showRulesPanel || state.mode === 'full'
              ? `<div class="rules-box">
                  ${activeProfile.rules
                    .map((r) => {
                      const activeRuleState = state.report?.activeRules.find((ar) => ar.id === r.id);
                      const checked = activeRuleState
                        ? activeRuleState.enabled
                        : r.enabled && !state.disabledRuleIds.has(r.id);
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

          <div style="margin-top:8px;display:grid;gap:8px;">
            <input id="customRedlinesInput" class="text-input" value="${esc(state.customRedlinesText)}" placeholder="自定义红线/禁用词（逗号分隔，如：绝对安全, 100%保证）" />
            ${
              state.mode === 'full'
                ? `<input id="customInstructionInput" class="text-input" value="${esc(state.customLlmInstruction)}" placeholder="项目审计补充说明（连接 AI 辅助时生效，例如：重点检查预算与上线日期冲突）" />`
                : ''
            }
            <div style="display:flex;align-items:center;justify-content:flex-end;gap:8px;">
              <button class="btn btn-primary" id="btnRunInspect" ${state.isRunning ? 'disabled' : ''}>
                ${state.isRunning ? '正在审校...' : '应用更改并重新标注'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  `;
}

function renderByokModal(): string {
  if (!state.showByokModal) return '';
  return `
    <div class="modal-backdrop" id="byokBackdrop">
      <div class="modal-card fade-in">
        <div class="panel-header" style="margin-bottom:0;">
          <h2 class="panel-title">AI 辅助设置（可选增强）</h2>
          <button class="btn btn-sm btn-ghost" id="btnCloseByok">关闭</button>
        </div>
        <div class="muted" style="font-size:12.5px;">
          不填任何密钥即可完整使用离线事实核对、表格验算、免费公开库联网查证、图片元数据检查与批注导出。仅在需要更深层语义交叉审查或定制改写时，才需连接自带大模型。<strong>密钥仅存于当前浏览器会话内存，绝不写入项目账本或导出文件。</strong>
        </div>
        <div class="field">
          <label for="byokProvider">模型服务接口</label>
          <select id="byokProvider">
            <option value="openai-compatible" ${state.byok.provider === 'openai-compatible' ? 'selected' : ''}>OpenAI 兼容接口（OpenAI / DeepSeek / OpenRouter 等）</option>
            <option value="gemini" ${state.byok.provider === 'gemini' ? 'selected' : ''}>Google Gemini API</option>
            <option value="anthropic" ${state.byok.provider === 'anthropic' ? 'selected' : ''}>Anthropic Claude API</option>
            <option value="ollama" ${state.byok.provider === 'ollama' ? 'selected' : ''}>本地 Ollama（免密钥）</option>
          </select>
        </div>
        <div class="field">
          <label for="byokModel">模型名称</label>
          <input id="byokModel" class="text-input" value="${esc(state.byok.model)}" placeholder="如 gpt-4o-mini / gemini-2.5-flash / qwen2.5:7b" />
        </div>
        <div class="field">
          <label for="byokKey">API Key（留空即保持纯离线免费模式）</label>
          <input id="byokKey" type="password" class="text-input" value="${esc(state.byok.apiKey)}" placeholder="sk-... 或 AIza..." />
        </div>
        <div class="field">
          <label for="byokBaseUrl">自定义接口地址 Base URL（可选，须为 https）</label>
          <input id="byokBaseUrl" class="text-input" value="${esc(state.byok.baseUrl ?? '')}" placeholder="留空使用官方默认地址" />
        </div>
        <label style="display:flex;align-items:center;gap:8px;font-size:12.5px;">
          <input type="checkbox" id="byokWebGround" ${state.byok.enableWebGrounding ? 'checked' : ''} />
          启用 Gemini 联网查证增强（仅 Gemini 接口生效）
        </label>
        <div class="sub-panel" style="margin-top:4px;padding:10px 12px;display:grid;gap:6px;">
          <label style="display:flex;align-items:center;gap:8px;font-size:12.5px;font-weight:600;">
            <input type="checkbox" id="decisionTriageToggle" ${state.enableDecisionTriage ? 'checked' : ''} />
            启用智能分流加速（Gemini Decision 2 · 零输出 Token）
          </label>
          <div class="muted" style="font-size:11.5px;line-height:1.5;">
            先用极低成本分类模型筛选高风险与低置信度断言，仅把真正需要深度核查的片段送往大模型；确定性红线与缺失证据始终由本地代码兜底，绝不由模型单方面放行。
            ${
              state.serverOnline && state.decisionEnvAvailable
                ? '<strong>已检测到本地服务端环境变量 GEMINI_API_KEY，勾选即可直接使用。</strong>'
                : '需将上方接口设为 Google Gemini API 并填写 API Key（或配置服务端环境变量 GEMINI_API_KEY）。'
            }
          </div>
          <label style="display:flex;align-items:center;gap:8px;font-size:12px;">
            <input type="checkbox" id="decisionPaidToggle" ${state.decisionPaidTier ? 'checked' : ''} />
            当前使用付费 API 层级（免费试用层提交内容可能用于改进模型，机密材料请勿使用免费层）
          </label>
        </div>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:6px;">
          <button class="btn" id="btnClearByok">清空密钥（仅用本地离线）</button>
          <button class="btn btn-primary" id="btnSaveByok">保存并应用</button>
        </div>
      </div>
    </div>
  `;
}

function render(): void {
  const root = document.getElementById('app');
  if (!root) return;

  const activeDoc = state.documents.find((d) => d.path === state.activeDocPath) ?? state.documents[0];
  const report = state.report;
  const allTasks = listReviewTasks();
  const compareCount = report?.crossDocComparisons?.length ?? 0;

  const quickSamples = state.samples.filter((s) => Boolean(QUICK_SCENARIO_LABELS[s.id]));
  const extraSamples = state.samples.filter((s) => !QUICK_SCENARIO_LABELS[s.id]);

  root.innerHTML = `
    <header class="topbar">
      <div class="brand-group">
        <span class="brand-mark">${BRAND_LOGO_SVG}</span>
        <div class="brand-text">
          <h1 class="brand-title">VeriMark</h1>
          <span class="brand-edition">Proof-Sheet</span>
          <span class="brand-sub">让每一份重要材料，都经得起认真审阅</span>
        </div>
      </div>
      <div class="topbar-controls">
        <div class="segmented" role="group" aria-label="审校模式切换">
          <button id="btnModeLite" class="${state.mode === 'lite' ? 'active' : ''}" aria-pressed="${state.mode === 'lite'}" title="单篇材料快速审校：贴文、传文件、看批注、导出副本">单篇速审</button>
          <button id="btnModeFull" class="${state.mode === 'full' ? 'active' : ''}" aria-pressed="${state.mode === 'full'}" title="多文件项目级审计：跨文件口径对照、基准红线回扫、签核与外骨骼补丁">项目审计</button>
        </div>
        <button class="btn btn-sm" id="btnOpenByok">
          ${state.byok.apiKey ? `AI 辅助 · ${esc(state.byok.model)}` : state.enableDecisionTriage ? 'AI 辅助 · 智能分流' : 'AI 辅助设置（可选）'}
        </button>
      </div>
    </header>

    <main class="shell">
      <!-- Compact Workbench Stack: Scenarios/Files + 6-Task Interactive Bar -->
      <section class="workbench-stack">
        <div class="workbench-ribbon">
          <div class="ribbon-left">
            <div class="scenario-pills" role="group" aria-label="快捷示例场景">
              ${quickSamples
                .map(
                  (s) =>
                    `<button class="scenario-pill ${state.activeSampleId === s.id ? 'active' : ''}" data-load-sample="${esc(s.id)}">${QUICK_SCENARIO_LABELS[s.id]}</button>`
                )
                .join('')}
            </div>
            ${
              extraSamples.length > 0
                ? `<select id="sampleSelect" aria-label="多文件项目示例" style="padding:4px 8px;font-size:12px;">
                    <option value="">更多项目审计示例...</option>
                    ${extraSamples.map((s) => `<option value="${esc(s.id)}" ${state.activeSampleId === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
                  </select>`
                : ''
            }
            ${state.documents
              .slice(0, 4)
              .map(
                (d) =>
                  `<button class="doc-badge ${d.tier === 'tier0_baseline' ? 'tier0' : ''}" data-switch-doc="${esc(d.path)}" style="cursor:pointer;${d.path === state.activeDocPath ? 'border-color:var(--prussian);font-weight:700;' : ''}">${d.tier === 'tier0_baseline' ? '基准·' : ''}${esc(d.path)}</button>`
              )
              .join('')}
          </div>

          <div class="ribbon-right">
            <label class="btn btn-sm" style="cursor:pointer;" title="支持 Word (.docx)、PDF、Markdown、网页与图片，也可直接拖拽进页面">
              + 导入 .docx / .pdf / 图片
              <input type="file" id="fileUploadInput" multiple accept=".docx,.pdf,.md,.txt,.html,.htm,.csv,.json,.png,.jpg,.jpeg,.webp" style="display:none;" />
            </label>
            <button class="btn btn-sm ${state.showIntakeDrawer ? 'btn-primary' : ''}" id="btnToggleIntake">
              ${state.showIntakeDrawer ? '收起原稿与设置' : '粘贴文本 / 网页 / 设置'}
            </button>
            ${
              report
                ? `<div class="export-group">
                    <button class="btn btn-sm btn-redline" id="btnToggleExport">另存批注版 ▾</button>
                    ${
                      state.showExportMenu
                        ? `<div class="export-menu fade-in" id="exportMenu">
                            <button class="export-menu-item" id="btnExportDocx">
                              <strong>Word 原生批注副本 (.docx)</strong>
                              <span>写入右侧原生批注气泡，原件零改动</span>
                            </button>
                            ${
                              activeDoc?.kind === 'pdf' && activeDoc.bytes
                                ? `<button class="export-menu-item" id="btnExportPdf">
                                    <strong>PDF 原生便签副本 (.pdf)</strong>
                                    <span>叠加 PDF 审校便签，原排版零改动</span>
                                  </button>`
                                : ''
                            }
                            <button class="export-menu-item" id="btnExportAnnotatedMd">
                              <strong>红笔眉批副本 (.md)</strong>
                              <span>逐段嵌入审校批注与改写建议</span>
                            </button>
                            <button class="export-menu-item" id="btnExportHtml">
                              <strong>离线交互报告 (.html)</strong>
                              <span>单文件可分享，打开即查核验依据</span>
                            </button>
                            <button class="export-menu-item" id="btnExportJson">
                              <strong>审校补丁账本 (.verimark.json)</strong>
                              <span>含原文定位锚点与全部人工处置记录</span>
                            </button>
                          </div>`
                        : ''
                    }
                  </div>`
                : ''
            }
          </div>
        </div>

        <!-- 6-Task Interactive Composition Bar (Charter §2.2) -->
        <div class="task-bar" role="group" aria-label="选择本次审查任务">
          <div class="task-bar-group">
            <span class="task-bar-label">本次查什么：</span>
            ${allTasks
              .map((t) => {
                const active = state.selectedTasks.includes(t.id);
                return `<button class="task-pill ${active ? 'active' : ''}" data-toggle-task="${t.id}" aria-pressed="${active}" title="${esc(t.shortDesc)}">
                  <span class="task-check">${active ? '✓' : '+'}</span>${esc(t.label)}
                </button>`;
              })
              .join('')}
          </div>
          ${
            state.tasksCustomized
              ? `<button class="btn btn-sm btn-ghost" id="btnResetTasks">恢复推荐组合</button>`
              : `<span class="muted" style="font-size:11.5px;">已按材料类型自动勾选 · 点击可自由增减</span>`
          }
        </div>
      </section>

      <!-- Gentle Upgrade Prompt when Multiple Files Loaded in Quick Review (Charter §6.3) -->
      ${
        state.mode === 'lite' && state.documents.length > 1
          ? `<section class="upgrade-banner fade-in">
              <span>你导入了 <strong>${state.documents.length} 份关联材料</strong>，切换到「项目审计」即可开启多文件指标对照、基准红线回扫与终审签核单（现有内容与处置记录全部保留）。</span>
              <button class="btn btn-sm btn-primary" id="btnUpgradeProjectAudit">切换为项目审计</button>
            </section>`
          : ''
      }

      <!-- Collapsible Intake & Custom Rules Drawer -->
      ${renderIntakeDrawer(activeDoc)}

      <!-- V0.4 Editorial X-Ray Visual Dashboard + Action Closure Board -->
      ${report ? renderEditorialXRay(report, activeDoc) : ''}

      <!-- Main Split Workspace: Master Proof-Sheet + Plain-Language Evidence Inspector -->
      <section class="workspace-grid">
        <div class="manuscript-panel">
          <div class="panel-header">
            <h2 class="panel-title">
              <span>红笔审校手稿</span>
              <span class="mono muted" style="font-weight:400;">${esc(activeDoc?.path ?? '')}</span>
            </h2>
            ${
              activeDoc?.kind !== 'image'
                ? `<div class="segmented" aria-label="批注显示样式">
                    <button data-visual-style="scholar" class="${state.visualStyle === 'scholar' ? 'active' : ''}" aria-pressed="${state.visualStyle === 'scholar'}">红笔眉批</button>
                    <button data-visual-style="underline" class="${state.visualStyle === 'underline' ? 'active' : ''}" aria-pressed="${state.visualStyle === 'underline'}">轻读标线</button>
                    <button data-visual-style="badge" class="${state.visualStyle === 'badge' ? 'active' : ''}" aria-pressed="${state.visualStyle === 'badge'}">高亮徽章</button>
                    <button data-visual-style="margin" class="${state.visualStyle === 'margin' ? 'active' : ''}" aria-pressed="${state.visualStyle === 'margin'}">静默边点</button>
                  </div>`
                : `<span class="mono muted">图片坐标针脚模式</span>`
            }
          </div>
          ${renderDocumentCanvas()}
        </div>

        <div class="inspector-panel">
          <div class="panel-header">
            <h2 class="panel-title">审校依据与处理建议</h2>
            ${
              state.mode === 'full'
                ? `<div class="segmented">
                    <button data-perspective="remediation" class="${state.fullPerspective === 'remediation' ? 'active' : ''}">逐条处理</button>
                    <button data-perspective="compare" class="${state.fullPerspective === 'compare' ? 'active' : ''}">多文件对照${compareCount ? ` (${compareCount})` : ''}</button>
                    <button data-perspective="executive" class="${state.fullPerspective === 'executive' ? 'active' : ''}">签核单</button>
                    <button data-perspective="downstream" class="${state.fullPerspective === 'downstream' ? 'active' : ''}">下游防踩坑</button>
                  </div>`
                : `<span class="hand-note" style="font-size:14px;">select a redline</span>`
            }
          </div>
          ${renderRightDrawer()}
        </div>
      </section>

      <!-- Mandatory Honest Blindspots & Coverage Declaration -->
      ${
        report
          ? `<section class="blindspot-banner">
              <strong>本次检查范围与未覆盖说明（如实声明）</strong>
              <div style="margin-top:4px;"><strong>已覆盖检查：</strong>${report.coverage.checkedScopes.map(esc).join('；')}</div>
              <div style="margin-top:3px;"><strong>未覆盖与盲区：</strong>${report.coverage.uncheckedBlindSpots.map(esc).join('；')}</div>
              ${
                report.patches.length > 0
                  ? `<div style="margin-top:6px;color:var(--prussian);"><strong>已挂载 ${report.patches.length} 条非破坏性外骨骼补丁</strong>（原稿零改动，可通过右上角「另存批注版」导出完整交付包）。</div>`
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

function selectAnnotationAndScroll(id: string): void {
  state.selectedAnnId = id;
  state.actionTab = 'none';
  if (state.fullPerspective === 'compare') {
    state.fullPerspective = 'remediation';
  }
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

function bindEvents(): void {
  document.getElementById('btnModeLite')?.addEventListener('click', () => {
    state.mode = 'lite';
    state.fullPerspective = 'remediation';
    void runInspection();
  });
  document.getElementById('btnModeFull')?.addEventListener('click', () => {
    state.mode = 'full';
    void runInspection();
  });
  document.getElementById('btnUpgradeProjectAudit')?.addEventListener('click', () => {
    state.mode = 'full';
    state.fullPerspective = 'compare';
    void runInspection();
  });

  document.querySelectorAll<HTMLElement>('[data-toggle-task]').forEach((el) => {
    el.onclick = () => {
      const tid = el.dataset.toggleTask as ReviewTaskId;
      const exists = state.selectedTasks.includes(tid);
      if (exists && state.selectedTasks.length <= 1) {
        showToast('请至少保留一项审校任务');
        return;
      }
      state.tasksCustomized = true;
      state.selectedTasks = exists
        ? state.selectedTasks.filter((t) => t !== tid)
        : [...state.selectedTasks, tid];
      void runInspection();
    };
  });

  document.getElementById('btnResetTasks')?.addEventListener('click', () => {
    state.tasksCustomized = false;
    refreshAutoProfile();
    void runInspection();
  });

  document.querySelectorAll<HTMLElement>('[data-action-filter]').forEach((el) => {
    el.onclick = () => {
      state.actionFilter = el.dataset.actionFilter as ActionFilter;
      render();
    };
  });

  document.querySelectorAll<HTMLElement>('[data-load-sample]').forEach((el) => {
    el.onclick = () => {
      loadSample(el.dataset.loadSample!);
    };
  });

  document.getElementById('sampleSelect')?.addEventListener('change', (e) => {
    const val = (e.target as HTMLSelectElement).value;
    if (val) loadSample(val);
  });

  document.getElementById('btnToggleIntake')?.addEventListener('click', () => {
    state.showIntakeDrawer = !state.showIntakeDrawer;
    state.showExportMenu = false;
    render();
  });
  document.getElementById('btnCloseIntake')?.addEventListener('click', () => {
    state.showIntakeDrawer = false;
    render();
  });

  document.getElementById('btnToggleExport')?.addEventListener('click', (e) => {
    e.stopPropagation();
    state.showExportMenu = !state.showExportMenu;
    render();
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
    state.enableDecisionTriage = Boolean(
      (document.getElementById('decisionTriageToggle') as HTMLInputElement | null)?.checked
    );
    state.decisionPaidTier = Boolean(
      (document.getElementById('decisionPaidToggle') as HTMLInputElement | null)?.checked
    );
    saveSessionByok(state.byok);
    saveSessionDecisionPrefs();
    state.showByokModal = false;
    showToast(
      state.byok.apiKey || state.enableDecisionTriage
        ? `已保存 AI 辅助设置${state.enableDecisionTriage ? '（含智能分流加速）' : ''}（仅存当前会话）`
        : '已切回纯离线免费模式'
    );
  });
  document.getElementById('btnClearByok')?.addEventListener('click', () => {
    state.byok.apiKey = '';
    state.enableDecisionTriage = false;
    saveSessionByok(state.byok);
    saveSessionDecisionPrefs();
    state.showByokModal = false;
    showToast('已清除密钥并关闭智能分流，切回纯离线免费模式');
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
      state.tasksCustomized = false;
      refreshAutoProfile();
      void runInspection();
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
    state.showIntakeDrawer = false;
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

  document.querySelectorAll<Element>('[data-select-ann]').forEach((el) => {
    el.addEventListener('click', (ev) => {
      if (
        (ev.target as HTMLElement).closest?.('button, a, input, select, textarea, details, summary') &&
        !el.classList.contains('image-pin')
      ) {
        return;
      }
      const id = el.getAttribute('data-select-ann');
      if (id && state.selectedAnnId !== id) {
        selectAnnotationAndScroll(id);
      }
    });
  });

  document.querySelectorAll<Element>('[data-jump-line]').forEach((el) => {
    el.addEventListener('click', () => {
      const lno = el.getAttribute('data-jump-line');
      if (lno) {
        document.getElementById(`doc-line-${lno}`)?.scrollIntoView({
          behavior: 'smooth',
          block: 'center',
        });
      }
    });
  });

  document.querySelectorAll<HTMLElement>('[data-jump-file]').forEach((el) => {
    el.addEventListener('click', () => {
      const targetFile = el.dataset.jumpFile;
      const targetLine = el.dataset.jumpFileLine;
      if (targetFile && state.documents.some((d) => d.path === targetFile)) {
        state.activeDocPath = targetFile;
        render();
        if (targetLine) {
          document.getElementById(`doc-line-${targetLine}`)?.scrollIntoView({
            behavior: 'smooth',
            block: 'center',
          });
        }
      }
    });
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
          el.dataset.humanDecide as 'verified_by_human' | 'accepted_risk' | 'intentional_style' | 'ignored'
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

  // X-Ray & Export handlers
  document.getElementById('genreSelect')?.addEventListener('change', (e) => {
    state.genre = (e.target as HTMLSelectElement).value as DocumentGenre | 'auto';
    void runInspection();
  });
  document.getElementById('btnLiveVerify')?.addEventListener('click', () => {
    void handleLiveVerification();
  });
  document.getElementById('btnCopyProbes')?.addEventListener('click', () => {
    if (!state.report) return;
    const text = state.report.scholarSummary.probingQuestions
      .map((q, i) => `${i + 1}. ${q.question}\n   （依据：${q.rationale}）`)
      .join('\n');
    void navigator.clipboard?.writeText(text);
    showToast('已复制审阅追问提纲');
  });

  document.getElementById('btnExportDocx')?.addEventListener('click', () => {
    void handleExportAnnotatedCopy('docx');
  });
  document.getElementById('btnExportPdf')?.addEventListener('click', () => {
    void handleExportAnnotatedCopy('pdf');
  });
  document.getElementById('btnExportAnnotatedMd')?.addEventListener('click', () => {
    void handleExportAnnotatedCopy('md');
  });
  document.getElementById('btnExportHtml')?.addEventListener('click', () => {
    if (!state.report) return;
    state.showExportMenu = false;
    downloadTextFile('verimark-report.html', renderStandaloneReportHtml(state.report), 'text/html;charset=utf-8');
    showToast('已导出离线交互报告 verimark-report.html');
  });
  document.getElementById('btnExportJson')?.addEventListener('click', () => {
    if (!state.report) return;
    state.showExportMenu = false;
    downloadTextFile('report.verimark.json', JSON.stringify(state.report, null, 2), 'application/json;charset=utf-8');
    showToast('已导出审校补丁账本 report.verimark.json');
  });
  document.getElementById('btnCopyOverrides')?.addEventListener('click', () => {
    if (!state.report) return;
    void navigator.clipboard?.writeText(renderEffectiveOverridesMarkdown(state.report));
    showToast('已复制下游防踩坑覆写清单');
  });
  document.getElementById('btnDownloadSignoff')?.addEventListener('click', () => {
    if (!state.report) return;
    downloadTextFile('human-signoff.md', renderHumanSignoffMarkdown(state.report), 'text/markdown;charset=utf-8');
    showToast('已导出真人终审签核单 human-signoff.md');
  });
}

function setupGlobalListeners(): void {
  // Close export popover when clicking outside
  document.addEventListener('click', (e) => {
    if (state.showExportMenu && !(e.target as HTMLElement).closest('.export-group')) {
      state.showExportMenu = false;
      render();
    }
  });

  // Global drag-and-drop for effortless document intake
  window.addEventListener('dragover', (e) => {
    e.preventDefault();
    document.body.classList.add('drop-active');
  });
  window.addEventListener('dragleave', (e) => {
    if (e.relatedTarget === null) {
      document.body.classList.remove('drop-active');
    }
  });
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    document.body.classList.remove('drop-active');
    const files = e.dataTransfer?.files;
    if (files && files.length > 0) {
      void handleFileUploads(files, false);
    }
  });
}

async function bootstrap(): Promise<void> {
  setupGlobalListeners();
  refreshAutoProfile();
  render();

  try {
    const [res, healthRes] = await Promise.all([
      fetch('/api/samples', { signal: AbortSignal.timeout(1500) }),
      fetch('/api/health', { signal: AbortSignal.timeout(1500) }).catch(() => null),
    ]);
    if (healthRes && healthRes.ok) {
      const health = (await healthRes.json()) as { decisionEnvAvailable?: boolean };
      state.decisionEnvAvailable = Boolean(health.decisionEnvAvailable);
    }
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
        // Hydrate initial scenario from server sample list cleanly
        const first = state.samples[0];
        if (first) {
          state.activeSampleId = first.id;
          state.profileId = first.profileId;
          state.documents = first.documents.map((d) => ({ ...d }));
          state.activeDocPath = first.documents[0]?.path ?? '';
          refreshAutoProfile();
        }
      }
    }
  } catch {
    state.serverOnline = false;
  }

  await runInspection();
}

void bootstrap();
