#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {
  createGeminiDecisionAdapter,
  createPatchFromAnnotation,
  enrichReportWithByok,
  inspectDocuments,
  runDecisionTriageOnReport,
  runLiveSourceVerification,
  type AuditMode,
  type ByokConfig,
  type ByokProvider,
  type DocumentGenre,
  type InspectionReport,
  type PatchType,
  type ProfileId,
  type ReviewTaskId,
} from '@verimark/core';
import {
  loadExistingPatches,
  loadTargetDocuments,
  walkWorkspacePaths,
  writeAnnotatedCopy,
  writeExoskeletonPackage,
} from './fs-loader.js';
import { nodeResolveHostIps } from './net-security.js';
import { startStudioServer } from './server.js';

const KNOWN_COMMANDS = ['inspect', 'studio', 'patch', 'self-check'];

function printHelp(): void {
  console.log(`
VeriMark v0.4.2 — 让每一份重要材料，都经得起认真审阅（非破坏性审校与外骨骼交付工具）

用法:
  verimark inspect <文件或目录> [选项]    审校文档/网页/Word(.docx)/PDF/图片/项目包并导出 .verimark/
  verimark studio [--port 4173]           启动本地交互式审校工作台（单篇速审 / 项目审计）
  verimark patch <list|add> [选项]        查看或向 .verimark/ 挂载非破坏性外骨骼补丁
  verimark self-check [--out .verimark]   以本仓库权威追踪规范与历史规格基准执行自身交付自检

inspect 常用选项:
  --mode <lite|full>          工作流模式（lite=单篇速审，full=项目审计；默认单文件 lite，目录/带基准 full）
  --tasks <t1,t2,...>         按审查任务自由组合规则（fact_check,data_check,source_check,consistency_check,risk_review,delivery_review）
  --profile <auto|id>         快捷场景预设（auto / article-essay / academic-homework / research-dossier /
                              executive-report / aigc-creative / software-delivery / custom）
  --genre <auto|id>           指定文体（hard_fact_report / academic_paper / opinion_commentary /
                              literary_creative / technical_spec），控制文学修辞豁免
  --verify-live               开启免费公开库联网查证（Crossref/OpenAlex/arXiv 含撤稿检测 + URL 存活）
  --export-annotated          另存带原生批注副本（.verimark-annotated.docx / .pdf / .md），绝不改原件
  --baseline <路径>           附加高权威基准文件或目录（可多次指定）
  --redline <禁用词>          附加自定义红线禁用词（可多次指定）
  --disable <ruleId>          关闭指定检查规则（可多次指定）
  --out <目录>                外骨骼配件包输出目录（默认 .verimark）
  --decision                  启用概率分流决策引擎（默认 gemini-decision-2，读 GEMINI_API_KEY，零输出 Token）
  --decision-model <id>       指定概率分流模型 ID（默认 gemini-decision-2）
  --decision-paid             标记当前为付费 API 层级（用于隐私声明与账单标注）
  --byok                      启用自带大模型辅助深度审查（从环境变量读取 API Key，绝不写入账本）
`);
}

function resolveEnvByok(): ByokConfig | undefined {
  const provider = (process.env.VERIMARK_PROVIDER as ByokProvider | undefined) ??
    (process.env.GEMINI_API_KEY
      ? 'gemini'
      : process.env.ANTHROPIC_API_KEY
        ? 'anthropic'
        : 'openai-compatible');

  const apiKey =
    process.env.VERIMARK_API_KEY ??
    (provider === 'gemini'
      ? process.env.GEMINI_API_KEY
      : provider === 'anthropic'
        ? process.env.ANTHROPIC_API_KEY
        : process.env.OPENAI_API_KEY) ??
    (provider === 'ollama' ? 'ollama-local' : '');

  if (!apiKey) return undefined;
  const defaultModel =
    provider === 'gemini'
      ? 'gemini-2.5-flash'
      : provider === 'anthropic'
        ? 'claude-3-5-sonnet-latest'
        : provider === 'ollama'
          ? 'qwen2.5:7b'
          : 'gpt-4o-mini';

  return {
    provider,
    apiKey,
    model: process.env.VERIMARK_MODEL ?? defaultModel,
    baseUrl: process.env.VERIMARK_BASE_URL,
    enableWebGrounding: process.env.VERIMARK_WEB_GROUNDING === '1',
  };
}

function resolveEnvDecisionAdapter(single: Record<string, string>, bools: Set<string>) {
  const apiKey = (process.env.VERIMARK_DECISION_API_KEY ?? process.env.GEMINI_API_KEY ?? '').trim();
  if (!apiKey) return undefined;
  const model = single['decision-model'] ?? process.env.VERIMARK_DECISION_MODEL ?? 'gemini-decision-2';
  const isPaidTier = bools.has('decision-paid') || process.env.VERIMARK_DECISION_PAID === '1';
  const baseUrl = process.env.VERIMARK_DECISION_BASE_URL;
  return createGeminiDecisionAdapter({
    apiKey,
    model,
    baseUrl,
    isPaidTier,
  });
}

function parseFlags(args: string[]): {
  positional: string[];
  single: Record<string, string>;
  multi: Record<string, string[]>;
  bools: Set<string>;
} {
  const positional: string[] = [];
  const single: Record<string, string> = {};
  const multi: Record<string, string[]> = {};
  const bools = new Set<string>();
  const multiFlags = new Set(['baseline', 'redline', 'disable']);
  const boolFlags = new Set([
    'byok',
    'decision',
    'decision-paid',
    'verify-live',
    'export-annotated',
    'help',
    'h',
    'confirm',
  ]);

  for (let i = 0; i < args.length; i++) {
    const token = args[i];
    if (!token.startsWith('-')) {
      positional.push(token);
      continue;
    }
    const key = token.replace(/^--?/, '');
    if (boolFlags.has(key)) {
      bools.add(key);
      continue;
    }
    const next = args[i + 1];
    if (next && !next.startsWith('-')) {
      if (multiFlags.has(key)) {
        multi[key] = [...(multi[key] ?? []), next];
      } else {
        single[key] = next;
      }
      i++;
    } else {
      bools.add(key);
    }
  }
  return { positional, single, multi, bools };
}

function printSummary(report: InspectionReport, outDir: string, annotatedCopies: string[] = []): void {
  const badge =
    report.verdict === 'PASS'
      ? '✅ PASS'
      : report.verdict === 'FAIL'
        ? '🛑 FAIL'
        : '⚠️  NEEDS_HUMAN';

  console.log('');
  console.log(`VeriMark v0.4.2 审校完成 · ${badge}`);
  console.log(
    `模式: ${report.mode.toUpperCase()} | 模板: ${report.profile.name} (${report.profile.id}) | 体裁: ${report.scholarSummary.genreLabel}${report.scholarSummary.rhetoricExemptionActive ? ' (文学修辞已豁免)' : ''}`
  );
  console.log(`30秒总评: ${report.scholarSummary.oneLineVerdict}`);
  console.log(`信源态势: ${report.scholarSummary.echoChamberNote}`);
  const citedPending = report.counts.citedUnverified ?? 0;
  console.log(
    `五类统计: 已核实 ${Math.max(0, report.counts.verified - citedPending)} | 已附出处待核验 ${citedPending} | 缺出处 ${report.counts.unverified} | 冲突高危 ${report.counts.conflict} | 推断/信号 ${report.counts.inference} | 未明/盲区 ${report.counts.unknown}`
  );
  if (report.decisionTriage) {
    const dt = report.decisionTriage;
    console.log(
      `概率分流 (${dt.provider}/${dt.modelId}): 评估 ${dt.totalClaimsEvaluated} 条 | 自动放行 ${dt.counts.auto_pass} | 抽检 ${dt.counts.spot_check} | 升级L4 ${dt.counts.escalate_l4} | 人工复核 ${dt.counts.needs_human} | 硬阻断 ${dt.counts.hard_block} | 红线接管 ${dt.deterministicOverrides}`
    );
    if (dt.usage) {
      console.log(
        `分流消耗: 输入 ${dt.usage.totalInputTokens} tokens | 输出 ${dt.usage.totalOutputTokens} tokens | 延迟 ${dt.usage.latencyMs}ms | 预估成本 $${dt.usage.estimatedCostUsd.toFixed(6)}${dt.usage.pdfStrategy ? ` | PDF策略: ${dt.usage.pdfStrategy.mode}` : ''}`
      );
    }
  }
  if (report.imageForensics.length > 0) {
    console.log(`图片取证: 共检查 ${report.imageForensics.length} 张图片`);
    for (const img of report.imageForensics) {
      console.log(`  - ${img.filePath}: ${img.provenanceStatus}${img.generator ? ` (${img.generator})` : ''}`);
    }
  }

  const topFindings = report.annotations
    .filter((a) => a.status !== 'verified')
    .slice(0, 8);
  if (topFindings.length > 0) {
    console.log('');
    console.log('重点红笔眉批（前 8 条）:');
    for (const a of topFindings) {
      console.log(
        `  [${a.status.toUpperCase()} · ${a.severity}] ${a.anchor.filePath}#L${a.anchor.lineStart} — ${a.marginNote ?? a.title}`
      );
    }
  }

  if (report.scholarSummary.probingQuestions.length > 0) {
    console.log('');
    console.log('建议审阅追问:');
    report.scholarSummary.probingQuestions.slice(0, 3).forEach((q, idx) => {
      console.log(`  ${idx + 1}. ${q.question}`);
    });
  }

  console.log('');
  console.log('审查盲区声明:');
  for (const b of report.coverage.uncheckedBlindSpots) {
    console.log(`  • ${b}`);
  }
  console.log('');
  console.log(`已生成非破坏性外骨骼交付包: ${outDir}/`);
  console.log(`  - ${path.join(outDir, 'audit-report.md')}`);
  console.log(`  - ${path.join(outDir, 'report.html')}  (离线双击可交互查看)`);
  console.log(`  - ${path.join(outDir, 'effective-overrides.md')}`);
  console.log(`  - ${path.join(outDir, 'human-signoff.md')}`);
  if (annotatedCopies.length > 0) {
    console.log('');
    console.log('已另存非破坏性原生批注版副本（原件未改动）:');
    for (const p of annotatedCopies) {
      console.log(`  - ${p}`);
    }
  }
  console.log('');
}

async function cmdInspect(args: string[]): Promise<void> {
  const { positional, single, multi, bools } = parseFlags(args);
  const target = positional[0];
  if (!target || bools.has('help') || bools.has('h')) {
    printHelp();
    return;
  }

  const baselines = multi.baseline ?? [];
  const { documents, baseDir, loadWarnings } = await loadTargetDocuments(target, baselines);
  for (const w of loadWarnings) {
    console.error(`  [文件加载告警] ${w}`);
  }
  const isDir = fs.statSync(path.resolve(target)).isDirectory();
  const mode: AuditMode =
    (single.mode as AuditMode | undefined) ?? (isDir || baselines.length > 0 ? 'full' : 'lite');
  const outDir = path.resolve(single.out ?? path.join(baseDir, '.verimark'));
  const existingPatches = loadExistingPatches(outDir);

  const tasks: ReviewTaskId[] | undefined = single.tasks
    ? (single.tasks
        .split(/[,，\s]+/)
        .map((s) => s.trim())
        .filter(Boolean) as ReviewTaskId[])
    : undefined;

  let report = await inspectDocuments(documents, {
    mode,
    profileId: (single.profile as ProfileId | 'auto' | undefined) ?? 'auto',
    tasks,
    genre: (single.genre as DocumentGenre | 'auto' | undefined) ?? 'auto',
    verifyLive: false,
    disabledRuleIds: multi.disable ?? [],
    customRedlines: multi.redline ?? [],
    existingPatches,
    workspaceFiles: isDir ? walkWorkspacePaths(path.resolve(target)) : undefined,
    loadWarnings,
  });

  if (bools.has('verify-live')) {
    report = await runLiveSourceVerification(report, documents, {
      resolveHostIps: nodeResolveHostIps,
    });
  }

  if (bools.has('decision')) {
    const adapter = resolveEnvDecisionAdapter(single, bools);
    if (!adapter) {
      console.error('提示：已指定 --decision，但未检测到 GEMINI_API_KEY / VERIMARK_DECISION_API_KEY，已跳过概率分流并保留离线确定性结果。');
    } else {
      console.log(`正在调用概率分流引擎 (${adapter.provider}/${adapter.modelId}，零输出 Token)...`);
      try {
        const triaged = await runDecisionTriageOnReport(report, documents, adapter);
        report = triaged.report;
        for (const w of triaged.warnings) {
          console.error(`  [分流提示] ${w}`);
        }
      } catch (err) {
        console.error(`概率分流调用失败（已保留离线确定性结果）：${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  if (bools.has('byok')) {
    const byok = resolveEnvByok();
    if (!byok) {
      console.error('提示：已指定 --byok，但未检测到 VERIMARK_API_KEY / OPENAI_API_KEY / GEMINI_API_KEY，已降级为纯离线确定性模式。');
    } else {
      console.log(`正在调用 BYOK 模型 (${byok.provider}/${byok.model}) 执行 L4 语义交叉审查...`);
      report = await enrichReportWithByok(report, documents, byok);
    }
  }

  writeExoskeletonPackage(outDir, report);
  const annotatedCopies: string[] = [];
  if (bools.has('export-annotated')) {
    for (const doc of documents) {
      if (doc.tier === 'tier0_baseline' && documents.length > 1) continue;
      if (doc.kind === 'image') continue;
      const written = await writeAnnotatedCopy(doc, report, outDir);
      annotatedCopies.push(...written);
    }
  }
  printSummary(report, outDir, annotatedCopies);
}

async function cmdSelfCheck(args: string[]): Promise<void> {
  const { single, bools } = parseFlags(args);
  const cwd = path.resolve(single.dir ?? process.cwd());
  const outDir = path.resolve(single.out ?? path.join(cwd, '.verimark'));

  const readmePath = path.join(cwd, 'README.md');
  const baselineCandidates = [
    path.join(cwd, 'docs/TRACEABILITY-AND-TESTS.md'),
    path.join(cwd, 'docs/EVIDENCE-AND-RULES.md'),
    path.join(cwd, 'docs/archive/SPEC-v0.1.md'),
    path.join(cwd, 'docs/archive/SPEC-v0.2.md'),
    path.join(cwd, 'docs/archive/SPEC-v0.3.md'),
    path.join(cwd, 'docs/SPEC-v0.1.md'),
    path.join(cwd, 'docs/SPEC-v0.2.md'),
    path.join(cwd, 'docs/SPEC-v0.3.md'),
    path.join(cwd, 'docs/PRINCIPLES.md'),
  ];

  const baselines = baselineCandidates.filter((p) => fs.existsSync(p));
  if (!fs.existsSync(readmePath)) {
    console.error(`错误：在 ${cwd} 中未找到 README.md，无法执行自身交付检查。`);
    process.exit(1);
  }

  const { documents } = await loadTargetDocuments(readmePath, baselines);
  const existingPatches = loadExistingPatches(outDir);

  let report = await inspectDocuments(documents, {
    mode: 'full',
    profileId: 'software-delivery',
    verifyLive: false,
    existingPatches,
    workspaceFiles: walkWorkspacePaths(cwd),
    knownCommands: KNOWN_COMMANDS,
  });

  if (bools.has('verify-live')) {
    report = await runLiveSourceVerification(report, documents, {
      resolveHostIps: nodeResolveHostIps,
    });
  }

  if (bools.has('byok')) {
    const byok = resolveEnvByok();
    if (byok) {
      report = await enrichReportWithByok(report, documents, byok);
    }
  }

  writeExoskeletonPackage(outDir, report);
  printSummary(report, outDir);
}

async function cmdPatch(args: string[]): Promise<void> {
  const sub = args[0] ?? 'list';
  const { single, bools } = parseFlags(args.slice(1));
  const outDir = path.resolve(single.dir ?? '.verimark');
  const reportPath = path.join(outDir, 'report.json');

  if (sub === 'list') {
    const patches = loadExistingPatches(outDir);
    if (patches.length === 0) {
      console.log(`在 ${outDir}/patches 中暂无外骨骼补丁。`);
      return;
    }
    for (const p of patches) {
      console.log(`- ${p.id} [${p.type}] (${p.confirmedByHuman ? '已确认' : '待确认'}) ${p.targetFile}: ${p.summary}`);
    }
    return;
  }

  if (sub === 'add') {
    if (!fs.existsSync(reportPath)) {
      console.error(`未找到 ${reportPath}，请先运行 verimark inspect 或 verimark self-check。`);
      process.exit(1);
    }
    const report = JSON.parse(fs.readFileSync(reportPath, 'utf-8')) as InspectionReport;
    const type = (single.type as PatchType) ?? 'note';
    const content = single.content ?? '';
    const summary = single.summary ?? `人工挂载${type}补丁`;
    const targetFile = single.file ?? report.primaryDocument?.path ?? 'project';
    const targetAnn = single.annotation
      ? report.annotations.find((a) => a.id === single.annotation)
      : undefined;

    const patch = targetAnn
      ? createPatchFromAnnotation(targetAnn, type, content, {
          summary,
          confirmedByHuman: bools.has('confirm'),
        })
      : {
          id: `patch_${type}_${Date.now().toString(36)}`,
          type,
          targetFile,
          summary,
          content,
          appliesToDownstream: true,
          confirmedByHuman: bools.has('confirm'),
          createdAt: new Date().toISOString(),
        };

    if (targetAnn) targetAnn.patchId = patch.id;
    report.patches.push(patch);
    writeExoskeletonPackage(outDir, report);
    console.log(`已挂载非破坏性外骨骼补丁: ${patch.id}`);
    return;
  }

  printHelp();
}

async function cmdStudio(args: string[]): Promise<void> {
  const { single } = parseFlags(args);
  const port = Number(single.port ?? 4173);
  startStudioServer({ port });
  console.log(`VeriMark Studio 已启动：http://127.0.0.1:${port}`);
  console.log('支持 Lite（轻量即用）/ Full（满载工程）双模式切换、实时标注、图片二进制取证与外骨骼补丁导出。');
}

async function main(): Promise<void> {
  const [cmd, ...rest] = process.argv.slice(2);
  if (!cmd || cmd === '--help' || cmd === '-h') {
    printHelp();
    return;
  }
  if (cmd === 'inspect') {
    await cmdInspect(rest);
  } else if (cmd === 'self-check') {
    await cmdSelfCheck(rest);
  } else if (cmd === 'patch') {
    await cmdPatch(rest);
  } else if (cmd === 'studio') {
    await cmdStudio(rest);
  } else {
    console.error(`未知命令: ${cmd}`);
    printHelp();
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
