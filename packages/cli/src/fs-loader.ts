import fs from 'node:fs';
import path from 'node:path';
import {
  inferAuthorityTier,
  inferDocumentKind,
  renderAuditReportMarkdown,
  renderEffectiveOverridesMarkdown,
  renderHumanSignoffMarkdown,
  renderStandaloneReportHtml,
  type AuthorityTier,
  type ExoskeletonPatch,
  type InputDocument,
  type InspectionReport,
} from '@verimark/core';

const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  '.verimark',
  '.inspector',
  'coverage',
  '.next',
]);

const SUPPORTED_EXTS = new Set([
  '.md',
  '.markdown',
  '.txt',
  '.html',
  '.htm',
  '.csv',
  '.json',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
]);

function mimeForImage(ext: string): string {
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  return 'image/jpeg';
}

export function loadSingleFile(
  absPath: string,
  baseDir: string,
  explicitTier?: AuthorityTier
): InputDocument {
  const relPath = path.relative(baseDir, absPath).replace(/\\/g, '/') || path.basename(absPath);
  const ext = path.extname(absPath).toLowerCase();
  const isImage = ext === '.png' || ext === '.jpg' || ext === '.jpeg' || ext === '.webp';

  if (isImage) {
    const rawBuf = fs.readFileSync(absPath);
    const bytes = new Uint8Array(rawBuf.buffer, rawBuf.byteOffset, rawBuf.byteLength);
    const dataUrl =
      rawBuf.byteLength <= 2_500_000
        ? `data:${mimeForImage(ext)};base64,${rawBuf.toString('base64')}`
        : undefined;
    return {
      path: relPath,
      content: '',
      kind: 'image',
      tier: explicitTier ?? 'tier2_deliverable',
      bytes,
      dataUrl,
    };
  }

  const content = fs.readFileSync(absPath, 'utf-8');
  return {
    path: relPath,
    content,
    kind: inferDocumentKind(relPath, content),
    tier: explicitTier ?? inferAuthorityTier(relPath, content),
  };
}

export function walkWorkspacePaths(rootDir: string, maxFiles = 600): string[] {
  const found: string[] = [];
  function visit(dir: string) {
    if (found.length >= maxFiles) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (found.length >= maxFiles) return;
      if (IGNORED_DIRS.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        visit(full);
      } else {
        found.push(path.relative(rootDir, full).replace(/\\/g, '/'));
      }
    }
  }
  visit(rootDir);
  return found.sort();
}

export function loadTargetDocuments(
  targetPath: string,
  baselinePaths: string[] = []
): { documents: InputDocument[]; baseDir: string } {
  const resolvedTarget = path.resolve(targetPath);
  const stat = fs.statSync(resolvedTarget);
  const baseDir = stat.isDirectory() ? resolvedTarget : path.dirname(resolvedTarget);
  const docs: InputDocument[] = [];
  const seen = new Set<string>();

  // Load explicit baseline files first as tier0_baseline
  for (const bp of baselinePaths) {
    const absB = path.resolve(bp);
    if (!fs.existsSync(absB)) continue;
    const bStat = fs.statSync(absB);
    if (bStat.isDirectory()) {
      for (const rel of walkWorkspacePaths(absB)) {
        const ext = path.extname(rel).toLowerCase();
        if (!SUPPORTED_EXTS.has(ext)) continue;
        const full = path.join(absB, rel);
        if (seen.has(full)) continue;
        seen.add(full);
        docs.push(loadSingleFile(full, baseDir, 'tier0_baseline'));
      }
    } else {
      seen.add(absB);
      docs.push(loadSingleFile(absB, baseDir, 'tier0_baseline'));
    }
  }

  // Load target file or directory
  if (stat.isDirectory()) {
    for (const rel of walkWorkspacePaths(resolvedTarget)) {
      const ext = path.extname(rel).toLowerCase();
      if (!SUPPORTED_EXTS.has(ext)) continue;
      const full = path.join(resolvedTarget, rel);
      if (seen.has(full)) continue;
      seen.add(full);
      docs.push(loadSingleFile(full, baseDir));
    }
  } else {
    if (!seen.has(resolvedTarget)) {
      docs.push(loadSingleFile(resolvedTarget, baseDir));
    }
  }

  return { documents: docs, baseDir };
}

export function loadExistingPatches(outDir: string): ExoskeletonPatch[] {
  const patchDir = path.join(outDir, 'patches');
  if (!fs.existsSync(patchDir)) return [];
  const patches: ExoskeletonPatch[] = [];
  for (const file of fs.readdirSync(patchDir)) {
    if (!file.endsWith('.json')) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(patchDir, file), 'utf-8')) as ExoskeletonPatch;
      if (parsed && parsed.id && parsed.type) patches.push(parsed);
    } catch {
      // Ignore malformed patch files
    }
  }
  return patches;
}

/**
 * Writes the complete non-destructive `.verimark/` exoskeleton package.
 * Never modifies any original project file.
 */
export function writeExoskeletonPackage(outDir: string, report: InspectionReport): string[] {
  fs.mkdirSync(outDir, { recursive: true });
  const patchesDir = path.join(outDir, 'patches');
  fs.mkdirSync(patchesDir, { recursive: true });

  const written: string[] = [];

  const reportJsonPath = path.join(outDir, 'report.json');
  fs.writeFileSync(reportJsonPath, JSON.stringify(report, null, 2) + '\n', 'utf-8');
  written.push(reportJsonPath);

  const reportMdPath = path.join(outDir, 'audit-report.md');
  fs.writeFileSync(reportMdPath, renderAuditReportMarkdown(report), 'utf-8');
  written.push(reportMdPath);

  const overridesPath = path.join(outDir, 'effective-overrides.md');
  fs.writeFileSync(overridesPath, renderEffectiveOverridesMarkdown(report), 'utf-8');
  written.push(overridesPath);

  const signoffPath = path.join(outDir, 'human-signoff.md');
  fs.writeFileSync(signoffPath, renderHumanSignoffMarkdown(report), 'utf-8');
  written.push(signoffPath);

  const htmlPath = path.join(outDir, 'report.html');
  fs.writeFileSync(htmlPath, renderStandaloneReportHtml(report), 'utf-8');
  written.push(htmlPath);

  const patchIndexLines = [
    '# Exoskeleton Patches Index',
    '',
    `共挂载 ${report.patches.length} 条非破坏性补丁（不改动任何原文件）。`,
    '',
  ];
  for (const patch of report.patches) {
    const pFile = path.join(patchesDir, `${patch.id}.json`);
    fs.writeFileSync(pFile, JSON.stringify(patch, null, 2) + '\n', 'utf-8');
    written.push(pFile);
    patchIndexLines.push(
      `- \`${patch.id}\` [${patch.type}] (${patch.targetFile}${patch.anchor ? ` #L${patch.anchor.lineStart}` : ''}) — ${patch.summary}`
    );
  }
  const patchIndexPath = path.join(patchesDir, 'INDEX.md');
  fs.writeFileSync(patchIndexPath, patchIndexLines.join('\n') + '\n', 'utf-8');
  written.push(patchIndexPath);

  return written;
}
