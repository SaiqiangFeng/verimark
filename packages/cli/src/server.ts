import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildDeterministicRewrites,
  buildResearchQueries,
  createPatchFromAnnotation,
  detectProjectProfile,
  enrichReportWithByok,
  extractReadableTextFromHtml,
  inspectDocuments,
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
  type ExoskeletonPatch,
  type InputDocument,
  type InspectionOptions,
  type InspectionReport,
  type PatchType,
  type ProfileId,
  type RewriteOption,
} from '@verimark/core';
import { loadTargetDocuments, walkWorkspacePaths } from './fs-loader.js';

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
    if (total > 18_000_000) {
      throw new Error('Request payload exceeds 18 MB limit.');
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
    };
  });
}

function isSafePublicUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function serializeSampleDocs(dirPath: string): Array<Record<string, unknown>> {
  if (!fs.existsSync(dirPath)) return [];
  const { documents } = loadTargetDocuments(dirPath);
  return documents.map((d) => ({
    path: d.path,
    content: d.content,
    kind: d.kind,
    tier: d.tier,
    dataUrl: d.dataUrl,
    base64: d.bytes ? Buffer.from(d.bytes).toString('base64') : undefined,
  }));
}

function loadSelfCheckDocs(): {
  documents: Array<Record<string, unknown>>;
  workspaceFiles: string[];
  knownCommands: string[];
} {
  const candidates = ['README.md', 'docs/SPEC-v0.1.md', 'docs/PRINCIPLES.md'];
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
    '.ico': 'image/x-icon',
  };
  return map[ext] ?? 'application/octet-stream';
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
        sendJson(res, 200, { ok: true, version: '0.1.0' });
        return;
      }

      if (req.method === 'GET' && reqUrl.pathname === '/api/profiles') {
        sendJson(res, 200, { profiles: listProfiles() });
        return;
      }

      if (req.method === 'GET' && reqUrl.pathname === '/api/samples') {
        const samples = [
          {
            id: 'sample-report',
            name: '工作汇报 / 文章真实性体检（Lite 示例）',
            description: '含无出处数据、绝对化夸大词、读心推断及文内数值冲突',
            mode: 'lite',
            profileId: 'executive-report',
            documents: serializeSampleDocs(path.join(REPO_ROOT, 'examples/sample-report')),
          },
          {
            id: 'sample-aigc',
            name: 'AIGC 短片设定一致性 + 图片元数据取证（Full 示例）',
            description: '含基准黑名单母本、分镜表、跨文件资产 ID 冲突及真实 PNG/EXIF 测试图',
            mode: 'full',
            profileId: 'aigc-creative',
            documents: serializeSampleDocs(path.join(REPO_ROOT, 'examples/sample-aigc')),
          },
          {
            id: 'self-check',
            name: 'VeriMark 仓库自身交付自检（Dogfooding）',
            description: '对照 docs/SPEC-v0.1.md 与 docs/PRINCIPLES.md 反向审查 README.md 与源码',
            mode: 'full',
            profileId: 'software-delivery',
            ...loadSelfCheckDocs(),
          },
        ];
        sendJson(res, 200, { samples });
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
        if (!isSafePublicUrl(rawUrl)) {
          sendJson(res, 400, { error: '仅允许抓取公开 http(s) 网页地址（已拦截内网与本地地址）。' });
          return;
        }
        const fetched = await fetch(rawUrl, {
          headers: { 'User-Agent': 'VeriMark/0.1 (+https://github.com/SaiqiangFeng/verimark)' },
          signal: AbortSignal.timeout(12000),
        });
        if (!fetched.ok) {
          sendJson(res, 502, { error: `抓取失败：HTTP ${fetched.status}` });
          return;
        }
        const html = await fetched.text();
        const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
        const readable = extractReadableTextFromHtml(html);
        sendJson(res, 200, {
          url: rawUrl,
          title: titleMatch?.[1]?.trim() || rawUrl,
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
              payload: { message: `BYOK 语义审查调用失败（已保留离线确定性结果）：${String(err)}` },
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
          disabledRuleIds: (body.disabledRuleIds as string[]) ?? [],
          customRedlines: (body.customRedlines as string[]) ?? [],
          customLlmInstruction: typeof body.customLlmInstruction === 'string' ? body.customLlmInstruction : undefined,
          existingPatches: (body.existingPatches as ExoskeletonPatch[]) ?? [],
          byok: body.byok as ByokConfig | undefined,
          workspaceFiles: (body.workspaceFiles as string[]) ?? undefined,
          knownCommands: (body.knownCommands as string[]) ?? undefined,
        };
        let report = await inspectDocuments(docs, opts);
        if (opts.byok?.apiKey && opts.byok.model) {
          report = await enrichReportWithByok(report, docs, opts.byok, opts.customLlmInstruction);
        }
        sendJson(res, 200, { report });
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
