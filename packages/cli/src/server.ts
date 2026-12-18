import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildDeterministicRewrites,
  buildResearchQueries,
  createGeminiDecisionAdapter,
  createMinimalDocxFromMarkdown,
  createPatchFromAnnotation,
  detectProjectProfile,
  enrichReportWithByok,
  exportAnnotatedDocx,
  exportAnnotatedPdf,
  extractReadableTextFromHtml,
  inspectDocuments,
  inspectDocumentsStream,
  listProfiles,
  listReviewTasks,
  parseDocxBytes,
  renderAnnotatedMarkdown,
  renderAuditReportMarkdown,
  renderEffectiveOverridesMarkdown,
  renderHumanSignoffMarkdown,
  renderStandaloneReportHtml,
  runDecisionTriageOnReport,
  runDeepVerifyWithByok,
  runLiveSourceVerification,
  runSafeRewriteWithByok,
  safeFetchPublic,
  type AnnotationItem,
  type AuditMode,
  type ByokConfig,
  type DocumentGenre,
  type ExoskeletonPatch,
  type GeminiDecisionConfig,
  type InputDocument,
  type InspectionOptions,
  type InspectionReport,
  type PatchType,
  type ProfileId,
  type ReviewTaskId,
  type RewriteOption,
} from '@verimark/core';
import { loadTargetDocuments, walkWorkspacePaths } from './fs-loader.js';
import { nodeResolveHostIps } from './net-security.js';
import { parsePdfBytes } from './pdf-reader.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../../..');

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  });
  res.end(JSON.stringify(body));
}

async function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > 24_000_000) {
      throw new Error('Request payload exceeds 24 MB limit.');
    }
    chunks.push(buf);
  }
  const text = Buffer.concat(chunks).toString('utf-8');
  return text ? (JSON.parse(text) as Record<string, unknown>) : {};
}

function hydrateInputDocuments(rawDocs: Array<Record<string, unknown>>): InputDocument[] {
  return rawDocs.map((d) => {
    let bytes: Uint8Array | undefined;
    if (typeof d.base64 === 'string' && d.base64.length > 0) {
      const b = Buffer.from(d.base64, 'base64');
      bytes = new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
    } else if (typeof d.dataUrl === 'string' && d.dataUrl.includes('base64,')) {
      const b64 = d.dataUrl.split('base64,')[1];
      const b = Buffer.from(b64, 'base64');
      bytes = new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
    }
    return {
      path: String(d.path ?? 'untitled.md'),
      content: String(d.content ?? ''),
      kind: d.kind as InputDocument['kind'],
      tier: d.tier as InputDocument['tier'],
      bytes,
      dataUrl: typeof d.dataUrl === 'string' ? d.dataUrl : undefined,
      sourceUrl: typeof d.sourceUrl === 'string' ? d.sourceUrl : undefined,
      sourceAuthor: typeof d.sourceAuthor === 'string' ? d.sourceAuthor : undefined,
      sourcePlatform: typeof d.sourcePlatform === 'string' ? d.sourcePlatform : undefined,
      sourcePublishedAt: typeof d.sourcePublishedAt === 'string' ? d.sourcePublishedAt : undefined,
      pageStarts: Array.isArray(d.pageStarts) ? (d.pageStarts as number[]) : undefined,
    };
  });
}

async function serializeSampleDocs(dirPath: string): Promise<Array<Record<string, unknown>>> {
  if (!fs.existsSync(dirPath)) return [];
  const { documents } = await loadTargetDocuments(dirPath);
  return documents.map((d) => ({
    path: d.path,
    content: d.content,
    kind: d.kind,
    tier: d.tier,
    dataUrl: d.dataUrl,
    pageStarts: d.pageStarts,
    base64: d.bytes ? Buffer.from(d.bytes).toString('base64') : undefined,
  }));
}

function loadSelfCheckDocs(): {
  documents: Array<Record<string, unknown>>;
  workspaceFiles: string[];
  knownCommands: string[];
} {
  const candidates = [
    'README.md',
    'docs/TRACEABILITY-AND-TESTS.md',
    'docs/EVIDENCE-AND-RULES.md',
    'docs/archive/SPEC-v0.1.md',
    'docs/archive/SPEC-v0.2.md',
    'docs/archive/SPEC-v0.3.md',
    'docs/PRINCIPLES.md',
  ];
  const documents: Array<Record<string, unknown>> = [];
  for (const rel of candidates) {
    const full = path.join(REPO_ROOT, rel);
    if (!fs.existsSync(full)) continue;
    const content = fs.readFileSync(full, 'utf-8');
    documents.push({
      path: rel,
      content,
      kind: 'markdown',
      tier: rel.startsWith('docs/') ? 'tier0_baseline' : 'tier3_summary',
    });
  }
  return {
    documents,
    workspaceFiles: walkWorkspacePaths(REPO_ROOT),
    knownCommands: ['inspect', 'studio', 'patch', 'self-check'],
  };
}

function getStaticMime(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  const map: Record<string, string> = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.ico': 'image/x-icon',
  };
  return map[ext] ?? 'application/octet-stream';
}

function resolveServerDecisionAdapter(body: Record<string, unknown>) {
  const dc = (body.decisionConfig as Partial<GeminiDecisionConfig> | undefined) ?? undefined;
  const byok = body.byok as ByokConfig | undefined;
  const enabled = Boolean(body.enableDecisionTriage) || Boolean(dc);
  if (!enabled) return undefined;

  const apiKey = (
    dc?.apiKey ||
    (byok?.provider === 'gemini' ? byok.apiKey : '') ||
    process.env.VERIMARK_DECISION_API_KEY ||
    process.env.GEMINI_API_KEY ||
    ''
  ).trim();
  if (!apiKey) return undefined;

  return createGeminiDecisionAdapter({
    apiKey,
    model: dc?.model || process.env.VERIMARK_DECISION_MODEL || 'gemini-decision-2',
    baseUrl: dc?.baseUrl || process.env.VERIMARK_DECISION_BASE_URL,
    isPaidTier: Boolean(dc?.isPaidTier || process.env.VERIMARK_DECISION_PAID === '1'),
  });
}

export function startStudioServer(options: { port: number; webDistDir?: string }): http.Server {
  const webDist = options.webDistDir ?? path.join(REPO_ROOT, 'packages/web/dist');

  const server = http.createServer(async (req, res) => {
    try {
      const reqUrl = new URL(req.url ?? '/', `http://localhost:${options.port}`);

      if (req.method === 'OPTIONS') {
        res.writeHead(204, {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Headers': 'Content-Type',
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        });
        res.end();
        return;
      }

      if (req.method === 'GET' && reqUrl.pathname === '/api/health') {
        sendJson(res, 200, {
          ok: true,
          version: '0.4.2',
          decisionEnvAvailable: Boolean(
            (process.env.VERIMARK_DECISION_API_KEY || process.env.GEMINI_API_KEY || '').trim()
          ),
        });
        return;
      }

      if (req.method === 'GET' && reqUrl.pathname === '/api/profiles') {
        sendJson(res, 200, { profiles: listProfiles() });
        return;
      }

      if (req.method === 'GET' && reqUrl.pathname === '/api/tasks') {
        sendJson(res, 200, { tasks: listReviewTasks() });
        return;
      }

      if (req.method === 'GET' && reqUrl.pathname === '/api/samples') {
        const samples = [
          {
            id: 'sample-student-homework',
            name: '教授审学生作业 · 引文闭环与思考锚点',
            description: '引文实查、AI 模板套话 vs 自主思考锚点对照及口试追问清单',
            mode: 'lite',
            profileId: 'academic-homework',
            documents: await serializeSampleDocs(path.join(REPO_ROOT, 'examples/sample-student-homework')),
          },
          {
            id: 'sample-executive-deck',
            name: '高管审季度呈报 · 算术核验与口径预警',
            description: '30 秒高管决策眉批、表格加总与占比硬验算、缺基数陷阱与 Top 3 关键追问',
            mode: 'lite',
            profileId: 'executive-report',
            documents: await serializeSampleDocs(path.join(REPO_ROOT, 'examples/sample-executive-deck')),
          },
          {
            id: 'sample-research-dossier',
            name: '科研资料核验 · 信源评级与反回声室',
            description: '信源 S0–S4 溯源金字塔、二次转述回声预警与统计口径缺项检查',
            mode: 'lite',
            profileId: 'research-dossier',
            documents: await serializeSampleDocs(path.join(REPO_ROOT, 'examples/sample-research-dossier')),
          },
          {
            id: 'sample-web-article',
            name: '评论与散文 · 文学修辞豁免与硬事实核验',
            description: '保护比喻、抒情与心理描写不被误报，精准标出穿插其中的无源数据与网传回声',
            mode: 'lite',
            profileId: 'article-essay',
            documents: await serializeSampleDocs(path.join(REPO_ROOT, 'examples/sample-web-article')),
          },
          {
            id: 'sample-aigc',
            name: 'AIGC 短片全工程 · 跨文件一致性与图片取证',
            description: '基准红线母本、分镜表、跨文件资产 ID 冲突及真实 PNG/EXIF/C2PA 图片取证',
            mode: 'full',
            profileId: 'aigc-creative',
            documents: await serializeSampleDocs(path.join(REPO_ROOT, 'examples/sample-aigc')),
          },
          {
            id: 'self-check',
            name: 'VeriMark 仓库交付自检（Dogfooding）',
            description: '对照权威追踪规范与历史规格基准反向核验 README 与源码落地',
            mode: 'full',
            profileId: 'software-delivery',
            ...loadSelfCheckDocs(),
          },
        ];
        sendJson(res, 200, { samples });
        return;
      }

      if (req.method === 'POST' && reqUrl.pathname === '/api/parse-document') {
        const body = await readJsonBody(req);
        const fileName = String(body.path ?? 'document');
        const base64 = String(body.base64 ?? '');
        const b = Buffer.from(base64, 'base64');
        const bytes = new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
        const lower = fileName.toLowerCase();

        if (lower.endsWith('.docx')) {
          const parsed = parseDocxBytes(bytes);
          sendJson(res, 200, {
            path: fileName,
            kind: 'docx',
            content: parsed.markdown,
            paragraphCount: parsed.paragraphCount,
            tableCount: parsed.tableCount,
          });
          return;
        }
        if (lower.endsWith('.pdf')) {
          const parsed = await parsePdfBytes(bytes);
          sendJson(res, 200, {
            path: fileName,
            kind: 'pdf',
            content: parsed.text,
            pageCount: parsed.pageCount,
            pageStarts: parsed.pageStarts,
          });
          return;
        }
        sendJson(res, 400, { error: '仅支持解析 .docx 或 .pdf 二进制文档。' });
        return;
      }

      if (req.method === 'POST' && reqUrl.pathname === '/api/detect-profile') {
        const body = await readJsonBody(req);
        const docs = hydrateInputDocuments((body.documents as Array<Record<string, unknown>>) ?? []);
        sendJson(res, 200, detectProjectProfile(docs));
        return;
      }

      if (req.method === 'POST' && reqUrl.pathname === '/api/fetch-url') {
        const body = await readJsonBody(req);
        const rawUrl = String(body.url ?? '').trim();
        const fetched = await safeFetchPublic(rawUrl, {
          timeoutMs: 12_000,
          maxRedirects: 4,
          maxResponseBytes: 2_000_000,
          resolveHostIps: nodeResolveHostIps,
        });
        if (fetched.blockedReason) {
          sendJson(res, 400, {
            error: fetched.error ?? '仅允许抓取公开 http(s) 网页地址（已拦截内网、保留 IP 或危险跳转）。',
            blockedReason: fetched.blockedReason,
          });
          return;
        }
        if (!fetched.ok) {
          sendJson(res, 502, {
            error: fetched.error ?? `抓取失败：HTTP ${fetched.status}`,
          });
          return;
        }
        const html = fetched.text;
        const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
        const authorMatch =
          html.match(/<meta[^>]+name=["']author["'][^>]+content=["']([^"']{1,80})["']/i) ??
          html.match(/<meta[^>]+property=["']article:author["'][^>]+content=["']([^"']{1,80})["']/i);
        const siteMatch = html.match(/<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']{1,80})["']/i);
        const pubMatch = html.match(/<meta[^>]+property=["']article:published_time["'][^>]+content=["']([^"']{4,40})["']/i);
        const readable = extractReadableTextFromHtml(html);
        sendJson(res, 200, {
          url: fetched.finalUrl,
          title: titleMatch?.[1]?.trim() || fetched.finalUrl,
          author: authorMatch?.[1]?.trim(),
          platform: siteMatch?.[1]?.trim(),
          publishedAt: pubMatch?.[1]?.trim(),
          truncated: fetched.truncated ?? false,
          content: readable.slice(0, 80000),
        });
        return;
      }

      if (req.method === 'POST' && reqUrl.pathname === '/api/inspect-stream') {
        const body = await readJsonBody(req);
        const docs = hydrateInputDocuments((body.documents as Array<Record<string, unknown>>) ?? []);
        const opts: InspectionOptions = {
          mode: (body.mode as AuditMode) ?? 'lite',
          profileId: (body.profileId as ProfileId | 'auto') ?? 'auto',
          tasks: Array.isArray(body.tasks) && body.tasks.length > 0 ? (body.tasks as ReviewTaskId[]) : undefined,
          genre: (body.genre as DocumentGenre | 'auto') ?? 'auto',
          disableLiteraryExemption: Boolean(body.disableLiteraryExemption),
          verifyLive: false,
          disabledRuleIds: (body.disabledRuleIds as string[]) ?? [],
          customRedlines: (body.customRedlines as string[]) ?? [],
          customLlmInstruction: typeof body.customLlmInstruction === 'string' ? body.customLlmInstruction : undefined,
          existingPatches: (body.existingPatches as ExoskeletonPatch[]) ?? [],
          byok: body.byok as ByokConfig | undefined,
          workspaceFiles: (body.workspaceFiles as string[]) ?? undefined,
          knownCommands: (body.knownCommands as string[]) ?? undefined,
        };

        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
          'Access-Control-Allow-Origin': '*',
        });

        const sendEvent = (eventName: string, data: unknown) => {
          res.write(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`);
        };

        let finalReport: InspectionReport | undefined;
        const gen = inspectDocumentsStream(docs, opts);
        let step = await gen.next();
        while (!step.done) {
          if (step.value.type !== 'report_ready') {
            sendEvent(step.value.type, step.value);
          }
          step = await gen.next();
        }
        finalReport = step.value;

        if (Boolean(body.verifyLive)) {
          sendEvent('stage_started', { type: 'stage_started', stage: 'live_verification', payload: {} });
          finalReport = await runLiveSourceVerification(finalReport, docs, {
            resolveHostIps: nodeResolveHostIps,
          });
          sendEvent('stage_completed', {
            type: 'stage_completed',
            stage: 'live_verification',
            payload: { checked: finalReport.coverage.liveCheckedSources },
          });
        }

        const decisionAdapter = resolveServerDecisionAdapter(body);
        if (decisionAdapter) {
          sendEvent('stage_started', {
            type: 'stage_started',
            stage: 'decision_triage',
            payload: { provider: decisionAdapter.provider, modelId: decisionAdapter.modelId },
          });
          try {
            const triaged = await runDecisionTriageOnReport(finalReport, docs, decisionAdapter);
            finalReport = triaged.report;
            for (const w of triaged.warnings) {
              sendEvent('warning', { type: 'warning', stage: 'decision_triage', payload: { message: w } });
            }
            sendEvent('stage_completed', {
              type: 'stage_completed',
              stage: 'decision_triage',
              payload: {
                evaluated: finalReport.decisionTriage?.totalClaimsEvaluated ?? 0,
                escalatedToL4: finalReport.decisionTriage?.escalatedToL4ClaimIds.length ?? 0,
              },
            });
          } catch (err) {
            sendEvent('warning', {
              type: 'warning',
              stage: 'decision_triage',
              payload: { message: `概率分流调用失败（已保留离线确定性结果）：${String(err)}` },
            });
          }
        }

        if (opts.byok?.apiKey && opts.byok.model) {
          sendEvent('stage_started', { type: 'stage_started', stage: 'byok_semantic', payload: {} });
          try {
            finalReport = await enrichReportWithByok(
              finalReport,
              docs,
              opts.byok,
              opts.customLlmInstruction
            );
            sendEvent('stage_completed', {
              type: 'stage_completed',
              stage: 'byok_semantic',
              payload: { providerModel: finalReport.coverage.providerModel },
            });
          } catch (err) {
            sendEvent('warning', {
              type: 'warning',
              stage: 'byok_semantic',
              payload: { message: `AI 辅助语义审查调用失败（已保留离线确定性结果）：${String(err)}` },
            });
          }
        }

        sendEvent('report_ready', { type: 'report_ready', payload: finalReport });
        res.end();
        return;
      }

      if (req.method === 'POST' && reqUrl.pathname === '/api/inspect') {
        const body = await readJsonBody(req);
        const docs = hydrateInputDocuments((body.documents as Array<Record<string, unknown>>) ?? []);
        const opts: InspectionOptions = {
          mode: (body.mode as AuditMode) ?? 'lite',
          profileId: (body.profileId as ProfileId | 'auto') ?? 'auto',
          tasks: Array.isArray(body.tasks) && body.tasks.length > 0 ? (body.tasks as ReviewTaskId[]) : undefined,
          genre: (body.genre as DocumentGenre | 'auto') ?? 'auto',
          disableLiteraryExemption: Boolean(body.disableLiteraryExemption),
          verifyLive: false,
          disabledRuleIds: (body.disabledRuleIds as string[]) ?? [],
          customRedlines: (body.customRedlines as string[]) ?? [],
          customLlmInstruction: typeof body.customLlmInstruction === 'string' ? body.customLlmInstruction : undefined,
          existingPatches: (body.existingPatches as ExoskeletonPatch[]) ?? [],
          byok: body.byok as ByokConfig | undefined,
          workspaceFiles: (body.workspaceFiles as string[]) ?? undefined,
          knownCommands: (body.knownCommands as string[]) ?? undefined,
        };
        let report = await inspectDocuments(docs, opts);
        if (Boolean(body.verifyLive)) {
          report = await runLiveSourceVerification(report, docs, {
            resolveHostIps: nodeResolveHostIps,
          });
        }
        const decisionAdapter = resolveServerDecisionAdapter(body);
        if (decisionAdapter) {
          const triaged = await runDecisionTriageOnReport(report, docs, decisionAdapter);
          report = triaged.report;
        }
        if (opts.byok?.apiKey && opts.byok.model) {
          report = await enrichReportWithByok(report, docs, opts.byok, opts.customLlmInstruction);
        }
        sendJson(res, 200, { report });
        return;
      }

      if (req.method === 'POST' && reqUrl.pathname === '/api/decision-triage') {
        const body = await readJsonBody(req);
        const report = body.report as InspectionReport;
        const docs = hydrateInputDocuments((body.documents as Array<Record<string, unknown>>) ?? []);
        const decisionAdapter = resolveServerDecisionAdapter({
          ...body,
          enableDecisionTriage: true,
        });
        if (!decisionAdapter) {
          sendJson(res, 400, {
            error: '未配置 Gemini API Key（可在服务端环境变量 GEMINI_API_KEY 或 AI 辅助设置中配置）。',
          });
          return;
        }
        const triaged = await runDecisionTriageOnReport(report, docs, decisionAdapter);
        sendJson(res, 200, { report: triaged.report, warnings: triaged.warnings });
        return;
      }

      if (req.method === 'POST' && reqUrl.pathname === '/api/verify-live') {
        const body = await readJsonBody(req);
        const report = body.report as InspectionReport;
        const docs = hydrateInputDocuments((body.documents as Array<Record<string, unknown>>) ?? []);
        const verified = await runLiveSourceVerification(report, docs, {
          maxChecks: typeof body.maxChecks === 'number' ? body.maxChecks : 10,
          resolveHostIps: nodeResolveHostIps,
        });
        sendJson(res, 200, { report: verified });
        return;
      }

      if (req.method === 'POST' && reqUrl.pathname === '/api/export-annotated') {
        const body = await readJsonBody(req);
        const report = body.report as InspectionReport;
        const format = String(body.format ?? 'docx');
        const targetPath = typeof body.targetFilePath === 'string' ? body.targetFilePath : report.primaryDocument?.path;
        const rawBase64 = typeof body.originalBase64 === 'string' ? body.originalBase64 : '';

        if (format === 'docx') {
          const originalBytes = rawBase64
            ? new Uint8Array(Buffer.from(rawBase64, 'base64'))
            : createMinimalDocxFromMarkdown(report.primaryDocument?.content ?? '', targetPath ?? 'Document');
          const outBytes = exportAnnotatedDocx(originalBytes, report, targetPath);
          sendJson(res, 200, {
            filename: `${path.parse(targetPath ?? 'document').name}.verimark-annotated.docx`,
            mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            base64: Buffer.from(outBytes).toString('base64'),
          });
          return;
        }

        if (format === 'pdf' && rawBase64) {
          const originalBytes = new Uint8Array(Buffer.from(rawBase64, 'base64'));
          const outBytes = await exportAnnotatedPdf(originalBytes, report, targetPath);
          sendJson(res, 200, {
            filename: `${path.parse(targetPath ?? 'document').name}.verimark-annotated.pdf`,
            mime: 'application/pdf',
            base64: Buffer.from(outBytes).toString('base64'),
          });
          return;
        }

        if (format === 'md') {
          const md = renderAnnotatedMarkdown(report, targetPath);
          sendJson(res, 200, {
            filename: `${path.parse(targetPath ?? 'document').name}.verimark-annotated.md`,
            mime: 'text/markdown; charset=utf-8',
            content: md,
          });
          return;
        }

        sendJson(res, 200, {
          filename: `${path.parse(targetPath ?? 'document').name}.verimark-annotated.html`,
          mime: 'text/html; charset=utf-8',
          content: renderStandaloneReportHtml(report),
        });
        return;
      }

      if (req.method === 'POST' && reqUrl.pathname === '/api/deep-verify') {
        const body = await readJsonBody(req);
        const annotation = body.annotation as AnnotationItem;
        const context = String(body.context ?? annotation.anchor.exactQuote);
        const byok = body.byok as ByokConfig | undefined;

        if (byok?.apiKey && byok.model) {
          const result = await runDeepVerifyWithByok(annotation, context, byok);
          sendJson(res, 200, { mode: 'byok', result });
          return;
        }
        const queries =
          annotation.suggestedQueries.length > 0
            ? annotation.suggestedQueries
            : buildResearchQueries(annotation.anchor.exactQuote, annotation.category);
        sendJson(res, 200, {
          mode: 'offline_query_pack',
          queries,
          note: '当前未配置 BYOK API Key，已生成离线结构化考据检索包；点击权威来源链接查证后，可将实证结果直接挂载为「证据补丁」。',
        });
        return;
      }

      if (req.method === 'POST' && reqUrl.pathname === '/api/safe-rewrite') {
        const body = await readJsonBody(req);
        const annotation = body.annotation as AnnotationItem;
        const strategy = (body.strategy as RewriteOption['strategy']) ?? 'downgrade_tone';
        const context = String(body.context ?? annotation.anchor.exactQuote);
        const byok = body.byok as ByokConfig | undefined;

        if (byok?.apiKey && byok.model) {
          const option = await runSafeRewriteWithByok(annotation, strategy, context, byok);
          sendJson(res, 200, { mode: 'byok', option });
          return;
        }
        const fallbackKind =
          annotation.status === 'inference'
            ? 'mind_reading'
            : annotation.status === 'conflict'
              ? 'absolutist'
              : 'unverified';
        const optionsList = buildDeterministicRewrites(
          annotation.anchor.exactQuote,
          fallbackKind,
          annotation.evidenceRefs[0]?.excerpt
        );
        const picked = optionsList.find((o) => o.strategy === strategy) ?? optionsList[0];
        sendJson(res, 200, { mode: 'deterministic', option: picked });
        return;
      }

      if (req.method === 'POST' && reqUrl.pathname === '/api/create-patch') {
        const body = await readJsonBody(req);
        const annotation = body.annotation as AnnotationItem;
        const type = (body.type as PatchType) ?? 'note';
        const content = String(body.content ?? '');
        const patch = createPatchFromAnnotation(annotation, type, content, {
          summary: typeof body.summary === 'string' ? body.summary : undefined,
          replacementText: typeof body.replacementText === 'string' ? body.replacementText : undefined,
          confirmedByHuman: Boolean(body.confirmedByHuman),
        });
        sendJson(res, 200, { patch });
        return;
      }

      if (req.method === 'POST' && reqUrl.pathname === '/api/export-pack') {
        const body = await readJsonBody(req);
        const report = body.report as InspectionReport;
        sendJson(res, 200, {
          files: {
            'report.json': JSON.stringify(report, null, 2),
            'audit-report.md': renderAuditReportMarkdown(report),
            'effective-overrides.md': renderEffectiveOverridesMarkdown(report),
            'human-signoff.md': renderHumanSignoffMarkdown(report),
            'report.html': renderStandaloneReportHtml(report),
            'annotated.md': renderAnnotatedMarkdown(report),
          },
        });
        return;
      }

      // Static web studio files
      if (req.method === 'GET' && fs.existsSync(webDist)) {
        const cleanPath = reqUrl.pathname === '/' ? '/index.html' : reqUrl.pathname;
        const target = path.resolve(webDist, '.' + cleanPath);
        if (target.startsWith(webDist) && fs.existsSync(target) && fs.statSync(target).isFile()) {
          res.writeHead(200, { 'Content-Type': getStaticMime(target) });
          fs.createReadStream(target).pipe(res);
          return;
        }
        const indexHtml = path.join(webDist, 'index.html');
        if (fs.existsSync(indexHtml)) {
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          fs.createReadStream(indexHtml).pipe(res);
          return;
        }
      }

      sendJson(res, 404, { error: 'Not found' });
    } catch (err) {
      sendJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
    }
  });

  server.listen(options.port, '127.0.0.1');
  return server;
}
