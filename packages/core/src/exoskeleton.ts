import { stableHash } from './parser.js';
import type {
  AnnotationItem,
  ClaimStatus,
  ExoskeletonPatch,
  InspectionReport,
  PatchType,
} from './types.js';

const STATUS_LABELS: Record<ClaimStatus, string> = {
  verified: '已实证',
  unverified: '缺出处待核',
  conflict: '冲突高危',
  inference: '推断与观点',
  unknown: '来源未明 / 盲区',
};

const PATCH_LABELS: Record<PatchType, string> = {
  note: '说明补丁',
  evidence: '证据补丁',
  risk: '风险补丁',
  fix: '修复建议补丁',
};

export function createPatchFromAnnotation(
  annotation: AnnotationItem,
  type: PatchType,
  content: string,
  options?: { summary?: string; replacementText?: string; confirmedByHuman?: boolean }
): ExoskeletonPatch {
  const now = new Date().toISOString();
  const id = `patch_${type}_${stableHash(`${annotation.id}:${now}:${content.slice(0, 24)}`)}`;
  return {
    id,
    type,
    targetAnnotationId: annotation.id,
    targetFile: annotation.anchor.filePath,
    anchor: annotation.anchor,
    summary: options?.summary ?? `${PATCH_LABELS[type]} · ${annotation.title}`,
    content,
    replacementText: options?.replacementText,
    appliesToDownstream: type === 'risk' || type === 'note' || type === 'fix',
    confirmedByHuman: options?.confirmedByHuman ?? false,
    createdAt: now,
  };
}

export function renderAuditReportMarkdown(report: InspectionReport): string {
  const lines: string[] = [];
  lines.push(`# VeriMark 真实性审查与交付报告`);
  lines.push('');
  lines.push(`- **报告编号**：\`${report.reportId}\``);
  lines.push(`- **生成时间**：${report.generatedAt}`);
  lines.push(`- **审查模式**：\`${report.mode}\` ｜ **适配模板**：${report.profile.name}（\`${report.profile.id}\`${report.profile.autoDetected ? ' · 自动推荐' : ' · 手动指定'}）`);
  lines.push(`- **整体三态裁决**：**\`${report.verdict}\`**`);
  lines.push(`- **体裁与豁免**：${report.scholarSummary.genreLabel}${report.scholarSummary.rhetoricExemptionActive ? `（已启用文学修辞豁免 · 豁免 ${report.coverage.exemptedLiterarySentences} 句）` : '（严格事实核验）'}`);
  lines.push(`- **裁决摘要**：${report.verdictSummary}`);
  lines.push('');
  lines.push('> 注：依据 VeriMark 诚实度原则，本报告绝不输出伪精确百分制总分或伪造 AI 占比，所有发现严格区分「L1 确定性核验」「L2 公开库实查」「L3 写作信号」「图片元数据」与「L4 BYOK 模型推断」。');
  lines.push('');

  lines.push('## 零、审校总览 · 30 秒透视（Editorial X-Ray）');
  lines.push('');
  lines.push(`- **一句话结论**：${report.scholarSummary.oneLineVerdict}`);
  lines.push(
    `- **信源成色与回声室态势**：${report.scholarSummary.echoChamberNote}（S0 一手 ${report.scholarSummary.sourceTierCounts.S0_primary} ｜ S1 专业二手 ${report.scholarSummary.sourceTierCounts.S1_reputable_secondary} ｜ S2 具名专栏 ${report.scholarSummary.sourceTierCounts.S2_named_opinion} ｜ S3 匿名转述 ${report.scholarSummary.sourceTierCounts.S3_anonymous_echo} ｜ S4 失效/疑假 ${report.scholarSummary.sourceTierCounts.S4_broken_or_fabricated}）`
  );
  if (report.scholarSummary.claimGrounding) {
    const cg = report.scholarSummary.claimGrounding;
    lines.push(
      `- **原子断言落地拆解（共 ${cg.totalSentences} 句）**：可核查断言 ${cg.verifiableClaims} 条（已核实 ${cg.groundedClaims} ｜ 已附出处待核验 ${cg.citedUnverifiedClaims ?? 0} ｜ 缺出处待核 ${cg.unverifiedClaims} ｜ 冲突高危 ${cg.conflictClaims}）｜ 修辞/非事实豁免 ${cg.rhetoricExempted} 句`
    );
  }
  if (
    report.scholarSummary.originalThinkingAnchors.length > 0 ||
    report.scholarSummary.aiTemplateSignals.length > 0
  ) {
    lines.push(
      `- **思考含金量信号对照**：自主/具身思考锚点 ${report.scholarSummary.originalThinkingAnchors.length} 处 vs 高频模板套话信号 ${report.scholarSummary.aiTemplateSignals.length} 处（透明信号，非 AI 率定罪）`
    );
  }
  if (report.scholarSummary.probingQuestions.length > 0) {
    lines.push('');
    lines.push('### 建议审阅追问清单');
    report.scholarSummary.probingQuestions.forEach((q, idx) => {
      lines.push(`${idx + 1}. **${q.question}**${q.targetLine ? `（定位：\`${q.targetFile ?? ''}\` #L${q.targetLine}）` : ''}`);
      lines.push(`   - *追问逻辑*：${q.rationale}`);
    });
  }
  lines.push('');

  lines.push('## 一、五类标注结构统计');
  lines.push('');
  lines.push('| 标注分类 | 数量 | 含义说明 |');
  lines.push('|---|---:|---|');
  lines.push(`| 已实证 / 已附出处 (\`verified\`) | ${report.counts.verified} | 已绑定出处、L2 实查确认、基准映射或元数据实证 |`);
  lines.push(`| 缺出处待核 (\`unverified\`) | ${report.counts.unverified} | 硬事实断言缺少来源、缺基数或统计口径缺项 |`);
  lines.push(`| 冲突高危 (\`conflict\`) | ${report.counts.conflict} | 孤立/伪造引文、算术不平、违背基准红线或绝对化夸大 |`);
  lines.push(`| 推断与写作信号 (\`inference\`) | ${report.counts.inference} | 心理臆断、模板套话聚集信号或结构缺项 |`);
  lines.push(`| 来源未明 / 盲区 (\`unknown\`) | ${report.counts.unknown} | 图片元数据缺失或引用文件缺失 |`);
  lines.push('');

  if (report.imageForensics.length > 0) {
    lines.push('## 二、图片二进制元数据取证清单');
    lines.push('');
    lines.push('| 图片文件 | 格式与尺寸 | 实证状态 | 工具 / 相机信息 | 说明 |');
    lines.push('|---|---|---|---|---|');
    for (const img of report.imageForensics) {
      const dim = img.width && img.height ? `${img.format.toUpperCase()} ${img.width}×${img.height}` : img.format.toUpperCase();
      const tool = img.generator ?? ([img.cameraMake, img.cameraModel].filter(Boolean).join(' ') || img.software || '—');
      lines.push(`| \`${img.filePath}\` | ${dim} | \`${img.provenanceStatus}\` | ${tool} | ${img.notes.join(' ')} |`);
    }
    lines.push('');
  }

  lines.push('## 三、逐条审查发现（带精确锚点定位）');
  lines.push('');
  const prioritized = [...report.annotations].sort((a, b) => {
    const sevOrder = { blocker: 0, high: 1, medium: 2, info: 3 };
    return sevOrder[a.severity] - sevOrder[b.severity];
  });

  if (prioritized.length === 0) {
    lines.push('当前已启用规则未检出需要标注的条目。');
  } else {
    for (const item of prioritized) {
      lines.push(
        `### [${STATUS_LABELS[item.status]} · ${item.severity.toUpperCase()}] ${item.title}`
      );
      lines.push(
        `- **位置**：\`${item.anchor.filePath}\` 第 ${item.anchor.lineStart} 行（锚点 \`${item.anchor.anchorId}\`）｜ **来源**：\`${item.origin}\``
      );
      lines.push(`- **原文摘录**：> ${item.anchor.exactQuote.replace(/\n/g, ' ')}`);
      lines.push(`- **判定依据**：${item.explanation}`);
      if (item.evidenceRefs.length > 0) {
        lines.push(
          `- **关联证据**：${item.evidenceRefs
            .map((e) => `${e.label}${e.excerpt ? `（「${e.excerpt.slice(0, 80)}」）` : ''}`)
            .join('；')}`
        );
      }
      if (item.rewriteOptions.length > 0) {
        lines.push(`- **安全改写参考**：${item.rewriteOptions[0].suggested.replace(/\n/g, ' ')}`);
      }
      if (item.patchId) {
        lines.push(`- **已挂载外骨骼补丁**：\`${item.patchId}\``);
      }
      lines.push('');
    }
  }

  lines.push('## 四、审查覆盖范围与盲区自检（强制声明）');
  lines.push('');
  lines.push('### 本次已覆盖');
  for (const s of report.coverage.checkedScopes) {
    lines.push(`- ${s}`);
  }
  lines.push('');
  lines.push('### 本次未覆盖 / 能力边界');
  for (const b of report.coverage.uncheckedBlindSpots) {
    lines.push(`- ${b}`);
  }
  if (report.coverage.missingExternalRefs.length > 0) {
    lines.push('');
    lines.push('### 探测到的外部缺失引用');
    for (const ref of report.coverage.missingExternalRefs.slice(0, 20)) {
      lines.push(`- \`${ref.ref}\`（引自 \`${ref.referencedIn}\` 第 ${ref.line} 行）`);
    }
  }
  lines.push('');
  return lines.join('\n');
}

/**
 * Compiles non-destructive guardrails & patches into a clean downstream override pack
 * so the next human reviewer or AI session automatically avoids known pitfalls without
 * needing destructive rewrites of sealed original files.
 */
export function renderEffectiveOverridesMarkdown(report: InspectionReport): string {
  const lines: string[] = [];
  lines.push('# 下游防踩坑与外骨骼覆写清单（Effective Constraints & Overrides）');
  lines.push('');
  lines.push(`> 生成自 VeriMark 报告 \`${report.reportId}\`（${report.generatedAt}）。原件保持零破坏；向下游团队或下一轮 AI 投喂原稿时，请随附本文件以自动规避已知冲突与边界。`);
  lines.push('');

  const conflictItems = report.annotations.filter((a) => a.status === 'conflict');
  lines.push('## 1. 高危冲突与生效覆写约束');
  lines.push('');
  if (conflictItems.length === 0) {
    lines.push('- 当前未检测到基准红线冲突或文内硬冲突。');
  } else {
    for (const item of conflictItems) {
      const refHint = item.evidenceRefs[0]?.excerpt ?? item.explanation;
      lines.push(
        `- **[\`${item.anchor.filePath}\` #L${item.anchor.lineStart}] ${item.title}**：原稿含「${item.anchor.exactQuote.slice(0, 60)}」，下游执行请以最新基准为准 → ${refHint.slice(0, 140)}`
      );
    }
  }
  lines.push('');

  lines.push('## 2. 已挂载的人工外骨骼补丁');
  lines.push('');
  if (report.patches.length === 0) {
    lines.push('- 暂无已挂载的自定义外骨骼补丁（可在 Web 工作台或 CLI 中按需挂载）。');
  } else {
    for (const p of report.patches) {
      lines.push(
        `- **\`${p.id}\` [${PATCH_LABELS[p.type]} · ${p.confirmedByHuman ? '已人工确认' : '待确认'}]**（目标：\`${p.targetFile}\`${p.anchor ? ` #L${p.anchor.lineStart}` : ''}）：${p.summary} — ${p.content}`
      );
    }
  }
  lines.push('');

  lines.push('## 3. 未覆写但需保持警惕的审查盲区');
  lines.push('');
  for (const blind of report.coverage.uncheckedBlindSpots) {
    lines.push(`- ${blind}`);
  }
  lines.push('');
  return lines.join('\n');
}

/**
 * Generates a compact checklist of items that MUST be signed off by a real human.
 */
export function renderHumanSignoffMarkdown(report: InspectionReport): string {
  const lines: string[] = [];
  lines.push('# 极简真人终审签核单（Human Sign-Off Checklist）');
  lines.push('');
  lines.push(`- **报告编号**：\`${report.reportId}\` ｜ **当前三态裁决**：\`${report.verdict}\``);
  lines.push('');

  const needsSignoff = report.annotations.filter(
    (a) => a.severity === 'blocker' || a.severity === 'high' || a.status === 'unknown' || a.origin === 'byok_llm'
  );

  if (needsSignoff.length === 0) {
    lines.push('- [x] 当前无高危或阻断级待签核事项。');
  } else {
    for (const item of needsSignoff) {
      const act = item.humanDecision?.action;
      const checked =
        act === 'verified_by_human' ||
        act === 'accepted_risk' ||
        act === 'intentional_style' ||
        act === 'ignored'
          ? 'x'
          : ' ';
      const decisionTag =
        act === 'accepted_risk'
          ? '（已接受风险）'
          : act === 'verified_by_human'
            ? '（人工已核实）'
            : act === 'ignored'
              ? '（已忽略）'
              : '';
      lines.push(
        `- [${checked}] **[\`${item.severity.toUpperCase()}\` · ${STATUS_LABELS[item.status]}]** \`${item.anchor.filePath}\` #L${item.anchor.lineStart} — ${item.title}${decisionTag}`
      );
      lines.push(`  - 摘录：${item.anchor.exactQuote.slice(0, 90)}`);
      lines.push(`  - 原因：${item.explanation}`);
    }
  }

  lines.push('');
  lines.push('---');
  lines.push('- 复核人签字：__________________ ｜ 日期：____-__-__ ｜ 裁决：[ ] 放行  [ ] 附外骨骼补丁放行  [ ] 退回修订');
  lines.push('');
  return lines.join('\n');
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Exports a completely self-contained, offline interactive HTML report (`report.html`)
 * that anyone can double-click in a browser with zero build tools or network requests.
 */
export function renderStandaloneReportHtml(report: InspectionReport): string {
  const serialized = JSON.stringify(report).replace(/<\/script/gi, '<\\/script');
  const title = `VeriMark 审查报告 · ${report.profile.name} (${report.verdict})`;

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)}</title>
  <style>
    :root {
      --bg: #f6f3ec;
      --paper: #ffffff;
      --paper-subtle: #faf8f3;
      --border: #e4ded2;
      --ink: #1b1e23;
      --muted: #5a616d;
      --verified: #1b6b46; --verified-bg: #e9f6ef;
      --unverified: #a65f00; --unverified-bg: #fef5e5;
      --conflict: #b42318; --conflict-bg: #fdecec;
      --inference: #49389c; --inference-bg: #f0eefb;
      --unknown: #4d5764; --unknown-bg: #eff2f5;
      --serif: "Noto Serif SC", Georgia, "Songti SC", serif;
      --sans: "Inter", "Noto Sans SC", -apple-system, BlinkMacSystemFont, sans-serif;
      --mono: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace;
    }
    * { box-sizing: border-box; }
    body { margin: 0; background: var(--bg); color: var(--ink); font-family: var(--sans); line-height: 1.65; }
    header { background: var(--paper); border-bottom: 1px solid var(--border); padding: 18px 28px; display: flex; flex-wrap: wrap; gap: 16px; align-items: center; justify-content: space-between; }
    .brand { display: flex; align-items: baseline; gap: 10px; }
    .brand h1 { margin: 0; font-family: var(--serif); font-size: 20px; letter-spacing: -0.01em; }
    .meta { font-size: 12px; color: var(--muted); font-family: var(--mono); }
    .verdict { font-weight: 700; padding: 5px 12px; border-radius: 999px; font-size: 13px; letter-spacing: 0.03em; }
    .verdict-PASS { background: var(--verified-bg); color: var(--verified); }
    .verdict-NEEDS_HUMAN { background: var(--unverified-bg); color: var(--unverified); }
    .verdict-FAIL { background: var(--conflict-bg); color: var(--conflict); }
    main { max-width: 1280px; margin: 22px auto; padding: 0 22px 48px; display: grid; gap: 18px; }
    .card { background: var(--paper); border: 1px solid var(--border); border-radius: 12px; padding: 18px 20px; }
    .bar-track { display: flex; height: 10px; border-radius: 999px; overflow: hidden; background: var(--border); margin: 12px 0; }
    .pills { display: flex; flex-wrap: wrap; gap: 8px; }
    .pill { border: 1px solid var(--border); background: var(--paper-subtle); color: var(--ink); padding: 5px 11px; border-radius: 999px; font-size: 12px; cursor: pointer; }
    .pill.active { background: var(--ink); color: #fff; border-color: var(--ink); }
    .workspace { display: grid; grid-template-columns: 1.25fr 0.95fr; gap: 18px; align-items: start; }
    @media (max-width: 920px) { .workspace { grid-template-columns: 1fr; } }
    .doc-view { font-family: var(--serif); font-size: 15px; white-space: pre-wrap; word-break: break-word; max-height: 70vh; overflow: auto; padding-right: 6px; }
    .line { padding: 2px 6px; border-radius: 4px; display: flex; gap: 10px; }
    .lno { font-family: var(--mono); font-size: 11px; color: #969da8; user-select: none; min-width: 30px; text-align: right; padding-top: 3px; }
    .mark { cursor: pointer; border-radius: 3px; padding: 0 2px; transition: background 0.15s; }
    .style-underline .mark-verified { border-bottom: 2px solid var(--verified); }
    .style-underline .mark-unverified { border-bottom: 2px dashed var(--unverified); }
    .style-underline .mark-conflict { border-bottom: 2px solid var(--conflict); background: rgba(180,35,24,0.06); }
    .style-underline .mark-inference { border-bottom: 2px dotted var(--inference); }
    .style-underline .mark-unknown { border-bottom: 2px dashed var(--unknown); }
    .style-badge .mark-verified { background: var(--verified-bg); color: var(--verified); }
    .style-badge .mark-unverified { background: var(--unverified-bg); color: var(--unverified); }
    .style-badge .mark-conflict { background: var(--conflict-bg); color: var(--conflict); }
    .style-badge .mark-inference { background: var(--inference-bg); color: var(--inference); }
    .style-badge .mark-unknown { background: var(--unknown-bg); color: var(--unknown); }
    .list { display: grid; gap: 10px; max-height: 70vh; overflow: auto; }
    .item { border: 1px solid var(--border); border-radius: 10px; padding: 12px 14px; cursor: pointer; background: var(--paper-subtle); }
    .item.selected { border-color: var(--ink); background: var(--paper); box-shadow: 0 4px 16px rgba(24,26,31,0.06); }
    .tag { display: inline-block; font-size: 11px; font-weight: 600; padding: 2px 8px; border-radius: 999px; margin-right: 6px; }
    .tag-verified { background: var(--verified-bg); color: var(--verified); }
    .tag-unverified { background: var(--unverified-bg); color: var(--unverified); }
    .tag-conflict { background: var(--conflict-bg); color: var(--conflict); }
    .tag-inference { background: var(--inference-bg); color: var(--inference); }
    .tag-unknown { background: var(--unknown-bg); color: var(--unknown); }
    .quote { font-family: var(--serif); font-size: 13px; background: var(--bg); padding: 8px 10px; border-radius: 6px; margin: 8px 0; }
    .diff { font-family: var(--mono); font-size: 12px; background: #faf9f6; border: 1px solid var(--border); padding: 8px 10px; border-radius: 6px; white-space: pre-wrap; }
    .blindspots { font-size: 13px; color: var(--muted); }
    .controls { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: space-between; margin-bottom: 10px; }
    a { color: #1d4ed8; }
  </style>
</head>
<body>
  <header>
    <div class="brand">
      <h1>VeriMark</h1>
      <span class="meta" id="metaLine"></span>
    </div>
    <div id="verdictBadge" class="verdict"></div>
  </header>
  <main>
    <section class="card">
      <div class="controls">
        <strong id="summaryText"></strong>
        <div class="pills" id="stylePills">
          <button class="pill active" data-style="underline">轻读下划线</button>
          <button class="pill" data-style="badge">高亮徽章</button>
        </div>
      </div>
      <div class="bar-track" id="distBar"></div>
      <div class="pills" id="filterPills"></div>
    </section>

    <section class="workspace">
      <div class="card">
        <div class="controls">
          <strong id="docTitle">文档原文标注视图</strong>
          <span class="meta" id="docMeta"></span>
        </div>
        <div id="docView" class="doc-view style-underline"></div>
      </div>
      <div class="card">
        <div class="controls">
          <strong>真相索引与证据展开</strong>
          <span class="meta" id="listCount"></span>
        </div>
        <div id="annList" class="list"></div>
      </div>
    </section>

    <section class="card" id="patchCard">
      <strong>已挂载的外骨骼补丁（非破坏性交付配件）</strong>
      <div id="patchList" style="margin-top:10px; display:grid; gap:8px;"></div>
    </section>

    <section class="card blindspots">
      <strong style="color:var(--ink);">审查覆盖范围与盲区自检（强制声明）</strong>
      <div id="coverageBox" style="margin-top:8px;"></div>
    </section>
  </main>
  <script>
    const REPORT = ${serialized};
    const LABELS = { verified:'已实证', unverified:'缺出处待核', conflict:'冲突高危', inference:'推断观点', unknown:'来源未明/盲区' };
    const COLORS = { verified:'#1b6b46', unverified:'#a65f00', conflict:'#b42318', inference:'#49389c', unknown:'#4d5764' };
    let activeFilter = 'all';
    let selectedId = REPORT.annotations[0]?.id || null;

    document.getElementById('metaLine').textContent =
      REPORT.mode.toUpperCase() + ' · ' + REPORT.profile.name + ' · ' + REPORT.reportId;
    const vb = document.getElementById('verdictBadge');
    vb.textContent = REPORT.verdict;
    vb.className = 'verdict verdict-' + REPORT.verdict;
    document.getElementById('summaryText').textContent = REPORT.verdictSummary;

    const total = Math.max(1, REPORT.counts.total);
    document.getElementById('distBar').innerHTML = ['conflict','unverified','inference','unknown','verified']
      .map(k => '<div style="width:' + ((REPORT.counts[k]/total)*100).toFixed(2) + '%;background:' + COLORS[k] + '" title="' + LABELS[k] + ': ' + REPORT.counts[k] + '"></div>')
      .join('');

    function esc(s) {
      return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
    }

    function renderFilters() {
      const box = document.getElementById('filterPills');
      const items = [['all', '全部 (' + REPORT.counts.total + ')'], ...Object.keys(LABELS).map(k => [k, LABELS[k] + ' (' + REPORT.counts[k] + ')'])];
      box.innerHTML = items.map(([k, lbl]) => '<button class="pill ' + (activeFilter===k?'active':'') + '" data-f="' + k + '">' + lbl + '</button>').join('');
      box.querySelectorAll('button').forEach(b => b.onclick = () => { activeFilter = b.dataset.f; renderFilters(); renderList(); });
    }

    function renderDoc() {
      const doc = REPORT.primaryDocument;
      const view = document.getElementById('docView');
      if (!doc) { view.textContent = '无主文档文本预览。'; return; }
      document.getElementById('docTitle').textContent = doc.path;
      document.getElementById('docMeta').textContent = doc.kind.toUpperCase();
      const byLine = new Map();
      for (const a of REPORT.annotations) {
        if (a.anchor.filePath !== doc.path) continue;
        const arr = byLine.get(a.anchor.lineStart) || [];
        arr.push(a);
        byLine.set(a.anchor.lineStart, arr);
      }
      const lines = (doc.content || '').split('\\n');
      view.innerHTML = lines.map((txt, idx) => {
        const lno = idx + 1;
        const anns = byLine.get(lno) || [];
        let rendered = esc(txt);
        if (anns.length > 0) {
          const top = anns[0];
          rendered = '<span class="mark mark-' + top.status + '" data-aid="' + top.id + '">' + rendered + '</span>';
        }
        return '<div class="line" id="line-' + lno + '"><span class="lno">' + lno + '</span><span>' + (rendered || '&nbsp;') + '</span></div>';
      }).join('');
      view.querySelectorAll('[data-aid]').forEach(el => {
        el.onclick = () => { selectedId = el.dataset.aid; renderList(); };
      });
    }

    function renderList() {
      const box = document.getElementById('annList');
      const filtered = REPORT.annotations.filter(a => activeFilter === 'all' || a.status === activeFilter);
      document.getElementById('listCount').textContent = filtered.length + ' 条';
      if (filtered.length === 0) { box.innerHTML = '<div class="meta">当前筛选条件下无标注。</div>'; return; }
      box.innerHTML = filtered.map(a => {
        const open = a.id === selectedId;
        const detail = open ? (
          '<div class="quote">' + esc(a.anchor.exactQuote) + '</div>' +
          '<div style="font-size:13px;margin-bottom:8px;">' + esc(a.explanation) + '</div>' +
          (a.evidenceRefs.length ? '<div style="font-size:12px;color:var(--muted);margin-bottom:8px;"><strong>依据：</strong>' + a.evidenceRefs.map(e => esc(e.label + (e.excerpt ? '：' + e.excerpt : ''))).join('；') + '</div>' : '') +
          (a.rewriteOptions.length ? '<div class="diff">- ' + esc(a.rewriteOptions[0].original) + '\\n+ ' + esc(a.rewriteOptions[0].suggested) + '</div>' : '') +
          (a.suggestedQueries.length ? '<div style="margin-top:8px;font-size:12px;"><strong>下一步考据：</strong>' + a.suggestedQueries.map(q => '<a target="_blank" rel="noopener" href="' + esc(q.url) + '">' + esc(q.label) + '</a>').join(' · ') + '</div>' : '')
        ) : '';
        return '<div class="item ' + (open?'selected':'') + '" data-id="' + a.id + '">' +
          '<div><span class="tag tag-' + a.status + '">' + LABELS[a.status] + '</span><span class="meta">' + esc(a.anchor.filePath) + ' #L' + a.anchor.lineStart + ' · ' + esc(a.origin) + '</span></div>' +
          '<div style="font-weight:600;margin-top:4px;font-size:14px;">' + esc(a.title) + '</div>' + detail + '</div>';
      }).join('');
      box.querySelectorAll('.item').forEach(el => {
        el.onclick = () => {
          selectedId = el.dataset.id;
          const ann = REPORT.annotations.find(x => x.id === selectedId);
          renderList();
          if (ann) document.getElementById('line-' + ann.anchor.lineStart)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        };
      });
    }

    document.getElementById('stylePills').querySelectorAll('button').forEach(b => {
      b.onclick = () => {
        document.querySelectorAll('#stylePills button').forEach(x => x.classList.remove('active'));
        b.classList.add('active');
        document.getElementById('docView').className = 'doc-view style-' + b.dataset.style;
      };
    });

    const pBox = document.getElementById('patchList');
    if (!REPORT.patches.length) {
      pBox.innerHTML = '<div class="meta">本次导出未包含自定义外骨骼补丁。</div>';
    } else {
      pBox.innerHTML = REPORT.patches.map(p => '<div class="item"><div><span class="tag tag-inference">' + esc(p.type) + '</span><span class="meta">' + esc(p.targetFile) + ' · ' + (p.confirmedByHuman ? '已人工确认' : '待确认') + '</span></div><div style="font-weight:600;margin-top:4px;">' + esc(p.summary) + '</div><div style="font-size:13px;margin-top:4px;">' + esc(p.content) + '</div></div>').join('');
    }

    document.getElementById('coverageBox').innerHTML =
      '<div><strong>已覆盖：</strong>' + REPORT.coverage.checkedScopes.map(esc).join('；') + '</div>' +
      '<div style="margin-top:6px;"><strong>未覆盖与边界：</strong><ul>' + REPORT.coverage.uncheckedBlindSpots.map(b => '<li>' + esc(b) + '</li>').join('') + '</ul></div>';

    if (REPORT.scholarSummary) {
      const s = REPORT.scholarSummary;
      const briefEl = document.createElement('section');
      briefEl.className = 'card';
      briefEl.innerHTML =
        '<div class="controls"><strong>审校总览 · 30 秒透视</strong><span class="meta">' +
        esc(s.genreLabel + (s.rhetoricExemptionActive ? ' · 文学修辞豁免已启' : '')) + '</span></div>' +
        '<div style="font-size:14px;margin-bottom:8px;">' + esc(s.oneLineVerdict) + '</div>' +
        '<div class="meta" style="margin-bottom:8px;">信源成色：S0一手(' + s.sourceTierCounts.S0_primary + ') · S1专业(' + s.sourceTierCounts.S1_reputable_secondary + ') · S2专栏(' + s.sourceTierCounts.S2_named_opinion + ') · S3匿名转述(' + s.sourceTierCounts.S3_anonymous_echo + ') · S4失效/疑假(' + s.sourceTierCounts.S4_broken_or_fabricated + ') — ' + esc(s.echoChamberNote) + '</div>' +
        (s.probingQuestions.length ? '<div style="font-size:13px;"><strong>建议审阅追问：</strong><ol style="margin:6px 0 0 18px;padding:0;">' + s.probingQuestions.map(q => '<li style="margin-bottom:4px;">' + esc(q.question) + '</li>').join('') + '</ol></div>' : '');
      document.querySelector('main')?.prepend(briefEl);
    }

    renderFilters();
    renderDoc();
    renderList();
  </script>
</body>
</html>`;
}

/**
 * Exports a non-destructive Markdown copy of the original document interleaved with
 * inline VeriMark editorial marginalia callouts.
 */
export function renderAnnotatedMarkdown(report: InspectionReport, targetFilePath?: string): string {
  const doc = report.primaryDocument;
  const content = doc?.content ?? '';
  const pathMatch = targetFilePath ?? doc?.path;
  const lines = content.split('\n');
  const byLine = new Map<number, AnnotationItem[]>();

  for (const a of report.annotations) {
    if (a.humanDecision?.action === 'ignored') continue;
    if (pathMatch && a.anchor.filePath !== pathMatch) continue;
    const arr = byLine.get(a.anchor.lineStart) ?? [];
    arr.push(a);
    byLine.set(a.anchor.lineStart, arr);
  }

  const out: string[] = [];
  const s = report.scholarSummary;
  out.push(`> **VeriMark 审校批注副本 · ${report.verdict}**（原件零改动）`);
  out.push(`> - **体裁与模板**：${s.genreLabel} ｜ ${report.profile.name}`);
  out.push(`> - **30 秒总评**：${s.oneLineVerdict}`);
  out.push(`> - **信源态势**：${s.echoChamberNote}`);
  if (s.probingQuestions.length > 0) {
    out.push('> - **建议审阅追问**：');
    s.probingQuestions.slice(0, 3).forEach((q, idx) => {
      out.push(`>   ${idx + 1}. ${q.question}`);
    });
  }
  out.push('');
  out.push('---');
  out.push('');

  for (let i = 0; i < lines.length; i++) {
    out.push(lines[i]);
    const anns = byLine.get(i + 1);
    if (anns && anns.length > 0) {
      for (const a of anns) {
        if (a.status === 'verified' && a.citationVerified) continue;
        out.push(`> **[VeriMark 眉批 · ${STATUS_LABELS[a.status]}]** ${a.marginNote ?? a.title}`);
        out.push(`> - *依据*：${a.explanation}`);
        if (a.rewriteOptions.length > 0) {
          out.push(`> - *安全改写建议*：${a.rewriteOptions[0].suggested}`);
        }
      }
      out.push('');
    }
  }
  return out.join('\n') + '\n';
}

