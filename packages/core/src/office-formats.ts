import { strFromU8, strToU8, zipSync } from 'fflate';
import { PDFDocument, PDFHexString, PDFName, PDFString } from 'pdf-lib';
import { safeUnzipDocx } from './security.js';
import type { AnnotationItem, ClaimStatus, InspectionReport } from './types.js';

function decodeXmlEntities(xml: string): string {
  return xml
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_m, dec: string) => String.fromCodePoint(parseInt(dec, 10)));
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function extractParagraphPlainText(pXml: string): string {
  const parts: string[] = [];
  const tokenRegex =
    /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\s*\/>|<w:br\s*\/>|<w:footnoteReference\b[^>]*w:id=["'](\d+)["'][^>]*\/>|<w:endnoteReference\b[^>]*w:id=["'](\d+)["'][^>]*\/>/g;
  let m: RegExpExecArray | null;
  while ((m = tokenRegex.exec(pXml)) !== null) {
    if (m[0].startsWith('<w:tab')) parts.push('\t');
    else if (m[0].startsWith('<w:br')) parts.push(' ');
    else if (m[2] !== undefined) {
      const idNum = Number(m[2]);
      if (idNum > 0) parts.push(`[^${idNum}]`);
    } else if (m[3] !== undefined) {
      const idNum = Number(m[3]);
      if (idNum > 0) parts.push(`[^end-${idNum}]`);
    } else {
      parts.push(decodeXmlEntities(m[1]));
    }
  }
  return parts.join('').replace(/\s+/g, ' ').trim();
}

function extractOoxmlNotes(
  noteXmlBytes: Uint8Array | undefined,
  tagName: 'footnote' | 'endnote',
  markerPrefix = ''
): Array<{ marker: string; text: string }> {
  if (!noteXmlBytes) return [];
  const xml = strFromU8(noteXmlBytes);
  const out: Array<{ marker: string; text: string }> = [];
  const noteRe = new RegExp(`<w:${tagName}\\b([^>]*)>([\\s\\S]*?)<\\/w:${tagName}>`, 'g');
  let m: RegExpExecArray | null;
  while ((m = noteRe.exec(xml)) !== null) {
    const attrs = m[1];
    const body = m[2];
    const typeMatch = attrs.match(/w:type=["']([^"']+)["']/i);
    if (typeMatch && /(?:separator|continuation)/i.test(typeMatch[1])) continue;
    const idMatch = attrs.match(/w:id=["'](-?\d+)["']/i);
    const idNum = idMatch ? Number(idMatch[1]) : 0;
    if (!Number.isFinite(idNum) || idNum <= 0) continue;
    const paras: string[] = [];
    const pRe = /<w:p(?:\s[^>]*)?>([\s\S]*?)<\/w:p>/g;
    let pm: RegExpExecArray | null;
    while ((pm = pRe.exec(body)) !== null) {
      const txt = extractParagraphPlainText(pm[0]);
      if (txt) paras.push(txt);
    }
    const text = paras.join(' ').trim();
    if (text) {
      out.push({ marker: `${markerPrefix}${idNum}`, text });
    }
  }
  return out;
}

export interface ParsedDocxResult {
  markdown: string;
  paragraphCount: number;
  tableCount: number;
  footnoteCount?: number;
}

/**
 * Pure TypeScript OOXML (.docx) text, table, footnote & endnote extractor (works in both Node.js and browsers!).
 * Preserves heading hierarchy, Word footnotes/endnotes, and renders Word tables as Markdown tables so VeriMark's
 * arithmetic sum validator, statistical sample-size linker, and cross-table checks operate natively on .docx files.
 */
export function parseDocxBytes(bytes: Uint8Array): ParsedDocxResult {
  const archive = safeUnzipDocx(bytes);
  const docEntry = archive['word/document.xml'];
  if (!docEntry) {
    throw new Error('无效的 .docx 文件：缺少 word/document.xml。');
  }
  const xml = strFromU8(docEntry);
  const bodyMatch = xml.match(/<w:body\b[^>]*>([\s\S]*?)<\/w:body>/);
  const body = bodyMatch ? bodyMatch[1] : xml;

  const lines: string[] = [];
  let paragraphCount = 0;
  let tableCount = 0;

  // Walk top-level <w:tbl> and <w:p> sequentially so reading order matches the original document
  let pos = 0;
  while (pos < body.length) {
    const nextP = body.indexOf('<w:p', pos);
    const nextTbl = body.indexOf('<w:tbl', pos);
    const hasP = nextP !== -1 && (body[nextP + 4] === '>' || body[nextP + 4] === ' ');
    const hasTbl = nextTbl !== -1 && (body[nextTbl + 6] === '>' || body[nextTbl + 6] === ' ');

    if (!hasP && !hasTbl) break;

    if (hasTbl && (!hasP || nextTbl < nextP)) {
      const tblEnd = body.indexOf('</w:tbl>', nextTbl);
      if (tblEnd === -1) break;
      const tblXml = body.slice(nextTbl, tblEnd + 8);
      tableCount++;

      const rowRegex = /<w:tr\b[^>]*>([\s\S]*?)<\/w:tr>/g;
      let rm: RegExpExecArray | null;
      let rowIdx = 0;
      while ((rm = rowRegex.exec(tblXml)) !== null) {
        const cellRegex = /<w:tc\b[^>]*>([\s\S]*?)<\/w:tc>/g;
        const cells: string[] = [];
        let cm: RegExpExecArray | null;
        while ((cm = cellRegex.exec(rm[1])) !== null) {
          const cellParas: string[] = [];
          const pInCell = /<w:p(?:\s[^>]*)?>([\s\S]*?)<\/w:p>/g;
          let pm: RegExpExecArray | null;
          while ((pm = pInCell.exec(cm[1])) !== null) {
            const txt = extractParagraphPlainText(pm[0]);
            if (txt) cellParas.push(txt);
          }
          cells.push(cellParas.join(' ').replace(/\|/g, '\\|'));
        }
        if (cells.length > 0) {
          lines.push(`| ${cells.join(' | ')} |`);
          if (rowIdx === 0) {
            lines.push(`| ${cells.map(() => '---').join(' | ')} |`);
          }
          rowIdx++;
        }
      }
      lines.push('');
      pos = tblEnd + 8;
    } else if (hasP) {
      const pEnd = body.indexOf('</w:p>', nextP);
      if (pEnd === -1) break;
      const pXml = body.slice(nextP, pEnd + 6);
      paragraphCount++;
      const text = extractParagraphPlainText(pXml);
      if (text) {
        const styleMatch = pXml.match(/<w:pStyle\b[^>]*w:val=["']([^"']+)["']/i);
        const styleVal = styleMatch?.[1] ?? '';
        const headingLvl = styleVal.match(/(?:Heading|标题|Title)\s*(\d)?/i);
        if (headingLvl) {
          const lvl = Math.min(4, Math.max(1, Number(headingLvl[1] ?? 1)));
          lines.push(`${'#'.repeat(lvl)} ${text}`);
        } else {
          lines.push(text);
        }
      }
      pos = pEnd + 6;
    } else {
      pos = Math.min(nextP === -1 ? body.length : nextP + 4, nextTbl === -1 ? body.length : nextTbl + 6);
    }
  }

  // Extract Word native footnotes & endnotes so sample sizes, citations, and caveats in footnotes are preserved
  const footnotes = extractOoxmlNotes(archive['word/footnotes.xml'], 'footnote', '');
  const endnotes = extractOoxmlNotes(archive['word/endnotes.xml'], 'endnote', 'end-');
  const allNotes = [...footnotes, ...endnotes];
  if (allNotes.length > 0) {
    lines.push('');
    for (const note of allNotes) {
      lines.push(`[^${note.marker}]: ${note.text}`);
    }
  }

  return {
    markdown: lines.join('\n').replace(/\n{3,}/g, '\n\n').trim(),
    paragraphCount,
    tableCount,
    footnoteCount: allNotes.length,
  };
}

/**
 * Generates a valid, standards-compliant minimal .docx archive from plain Markdown text.
 * Useful for tests, fixtures, and exporting plain text into native Word comment format.
 */
export function createMinimalDocxFromMarkdown(markdown: string, title = 'Document'): Uint8Array {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const bodyParts: string[] = [];

  let i = 0;
  while (i < lines.length) {
    const trimmed = lines[i].trim();
    if (!trimmed) {
      i++;
      continue;
    }

    // Markdown table -> OOXML <w:tbl>
    if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
      const tblRows: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('|') && lines[i].trim().endsWith('|')) {
        const cells = lines[i]
          .trim()
          .slice(1, -1)
          .split('|')
          .map((c) => c.trim());
        const isSep = cells.every((c) => /^:?-{2,}:?$/.test(c));
        if (!isSep) {
          const cellsXml = cells
            .map(
              (c) =>
                `<w:tc><w:p><w:r><w:t xml:space="preserve">${escapeXml(c.replace(/\*\*/g, ''))}</w:t></w:r></w:p></w:tc>`
            )
            .join('');
          tblRows.push(`<w:tr>${cellsXml}</w:tr>`);
        }
        i++;
      }
      bodyParts.push(`<w:tbl>${tblRows.join('')}</w:tbl>`);
      continue;
    }

    const heading = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (heading) {
      const lvl = heading[1].length;
      bodyParts.push(
        `<w:p><w:pPr><w:pStyle w:val="Heading${lvl}"/></w:pPr><w:r><w:t xml:space="preserve">${escapeXml(heading[2])}</w:t></w:r></w:p>`
      );
    } else {
      bodyParts.push(
        `<w:p><w:r><w:t xml:space="preserve">${escapeXml(trimmed.replace(/\*\*/g, ''))}</w:t></w:r></w:p>`
      );
    }
    i++;
  }

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const docRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
</Relationships>`;

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <w:body>
    ${bodyParts.join('\n    ')}
    <w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr>
  </w:body>
</w:document>`;

  return zipSync({
    '[Content_Types].xml': strToU8(contentTypes),
    '_rels/.rels': strToU8(rootRels),
    'word/_rels/document.xml.rels': strToU8(docRels),
    'word/document.xml': strToU8(documentXml),
    'docProps/core.xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${escapeXml(title)}</dc:title></cp:coreProperties>`
    ),
  });
}

function buildCommentLinesForAnnotation(ann: AnnotationItem): string[] {
  const statusMap: Record<ClaimStatus, string> = {
    verified: '已实证/已附出处',
    unverified: '缺出处待核',
    conflict: '冲突高危',
    inference: '推断/套话信号',
    unknown: '来源未明',
  };
  const lines = [
    `【VeriMark · ${statusMap[ann.status]}】${ann.marginNote ?? ann.title}`,
    `判定依据：${ann.explanation}`,
  ];
  if (ann.evidenceRefs.length > 0) {
    lines.push(`关联证据：${ann.evidenceRefs.map((e) => e.label).slice(0, 3).join('；')}`);
  }
  if (ann.rewriteOptions.length > 0) {
    lines.push(`安全改写参考：${ann.rewriteOptions[0].suggested}`);
  }
  return lines;
}

function buildScholarOverviewCommentLines(report: InspectionReport): string[] {
  const s = report.scholarSummary;
  const lines = [
    `【VeriMark 审校总览 · ${report.verdict}】`,
    `体裁与模板：${s.genreLabel}${s.rhetoricExemptionActive ? '（已启用文学修辞豁免）' : ''} ｜ ${report.profile.name}`,
    `总评：${s.oneLineVerdict}`,
    `信源态势：${s.echoChamberNote}`,
  ];
  if (s.probingQuestions.length > 0) {
    lines.push('—— 建议审阅追问 ——');
    s.probingQuestions.slice(0, 3).forEach((q, idx) => {
      lines.push(`${idx + 1}. ${q.question}`);
    });
  }
  return lines;
}

/**
 * Non-destructively clones the user's original .docx and injects genuine Microsoft Word / WPS
 * native margin comments (word/comments.xml + w:commentRangeStart/End) anchored onto the exact
 * flagged paragraphs — zero damage to original typography, styles, or embedded images.
 */
export function exportAnnotatedDocx(
  originalBytes: Uint8Array,
  report: InspectionReport,
  targetFilePath?: string
): Uint8Array {
  const archive = safeUnzipDocx(originalBytes);
  const docEntry = archive['word/document.xml'];
  if (!docEntry) {
    throw new Error('无效的 .docx 文件：缺少 word/document.xml。');
  }

  let docXml = strFromU8(docEntry);
  const existingCommentsXml = archive['word/comments.xml'] ? strFromU8(archive['word/comments.xml']) : null;

  // Determine next safe comment ID above any existing user comments
  let nextCommentId = 100;
  if (existingCommentsXml) {
    for (const m of existingCommentsXml.matchAll(/w:id=["'](\d+)["']/g)) {
      const id = Number(m[1]);
      if (id >= nextCommentId) nextCommentId = id + 1;
    }
  }

  const fileAnnotations = report.annotations.filter(
    (a) =>
      a.humanDecision?.action !== 'ignored' &&
      (!targetFilePath || a.anchor.filePath === targetFilePath) &&
      a.status !== 'verified'
  );

  // Locate all <w:p> spans with their plain text for accurate non-destructive anchoring
  interface ParaSpan {
    start: number;
    end: number;
    xml: string;
    plain: string;
    commentIds: number[];
  }
  const paras: ParaSpan[] = [];
  const pRegex = /<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g;
  let pm: RegExpExecArray | null;
  while ((pm = pRegex.exec(docXml)) !== null) {
    paras.push({
      start: pm.index,
      end: pm.index + pm[0].length,
      xml: pm[0],
      plain: extractParagraphPlainText(pm[0]),
      commentIds: [],
    });
  }

  const newCommentXmlItems: string[] = [];
  const nowIso = report.generatedAt || new Date().toISOString();

  const makeCommentNode = (id: number, lines: string[], initials = 'VM'): string => {
    const pNodes = lines
      .map(
        (l) =>
          `<w:p><w:r><w:t xml:space="preserve">${escapeXml(l)}</w:t></w:r></w:p>`
      )
      .join('');
    return `<w:comment w:id="${id}" w:author="VeriMark 审校批注" w:date="${escapeXml(nowIso)}" w:initials="${initials}">${pNodes}</w:comment>`;
  };

  // Anchor Comment #0 (30-second Scholar Overview Card) on the first non-empty paragraph
  const firstNonEmpty = paras.find((p) => p.plain.length > 0);
  if (firstNonEmpty) {
    const overviewId = nextCommentId++;
    firstNonEmpty.commentIds.push(overviewId);
    newCommentXmlItems.push(makeCommentNode(overviewId, buildScholarOverviewCommentLines(report)));
  }

  // Anchor each flagged annotation onto its best-matching paragraph
  for (const ann of fileAnnotations.slice(0, 60)) {
    const quoteSnippet = ann.anchor.exactQuote.replace(/\*\*/g, '').replace(/\|/g, ' ').trim();
    const probe = quoteSnippet.slice(0, 26);
    const shortProbe = quoteSnippet.slice(0, 14);
    let targetPara =
      (probe.length >= 4 ? paras.find((p) => p.plain.includes(probe)) : undefined) ??
      (shortProbe.length >= 4 ? paras.find((p) => p.plain.includes(shortProbe)) : undefined) ??
      paras[Math.min(Math.max(0, ann.anchor.lineStart - 1), Math.max(0, paras.length - 1))];

    if (!targetPara) continue;
    const cid = nextCommentId++;
    targetPara.commentIds.push(cid);
    newCommentXmlItems.push(makeCommentNode(cid, buildCommentLinesForAnnotation(ann)));
  }

  // Splice comment range markers into word/document.xml from back to front so offsets stay exact
  for (let i = paras.length - 1; i >= 0; i--) {
    const p = paras[i];
    if (p.commentIds.length === 0) continue;
    let updatedP = p.xml;
    const startsXml = p.commentIds.map((id) => `<w:commentRangeStart w:id="${id}"/>`).join('');
    const endsXml = p.commentIds
      .map(
        (id) =>
          `<w:commentRangeEnd w:id="${id}"/><w:r><w:rPr><w:rStyle w:val="CommentReference"/></w:rPr><w:commentReference w:id="${id}"/></w:r>`
      )
      .join('');

    const pPrEnd = updatedP.indexOf('</w:pPr>');
    if (pPrEnd !== -1) {
      const insertAt = pPrEnd + '</w:pPr>'.length;
      updatedP = updatedP.slice(0, insertAt) + startsXml + updatedP.slice(insertAt);
    } else {
      const openEnd = updatedP.indexOf('>') + 1;
      updatedP = updatedP.slice(0, openEnd) + startsXml + updatedP.slice(openEnd);
    }
    const closeIdx = updatedP.lastIndexOf('</w:p>');
    updatedP = updatedP.slice(0, closeIdx) + endsXml + updatedP.slice(closeIdx);

    docXml = docXml.slice(0, p.start) + updatedP + docXml.slice(p.end);
  }

  archive['word/document.xml'] = strToU8(docXml);

  // Merge or create word/comments.xml
  if (existingCommentsXml && existingCommentsXml.includes('</w:comments>')) {
    const idx = existingCommentsXml.lastIndexOf('</w:comments>');
    const merged =
      existingCommentsXml.slice(0, idx) +
      '\n  ' +
      newCommentXmlItems.join('\n  ') +
      '\n' +
      existingCommentsXml.slice(idx);
    archive['word/comments.xml'] = strToU8(merged);
  } else {
    const freshComments = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:comments xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  ${newCommentXmlItems.join('\n  ')}
</w:comments>`;
    archive['word/comments.xml'] = strToU8(freshComments);
  }

  // Ensure [Content_Types].xml registers /word/comments.xml
  const ctBytes = archive['[Content_Types].xml'];
  if (ctBytes) {
    let ctXml = strFromU8(ctBytes);
    if (!ctXml.includes('/word/comments.xml')) {
      const override =
        '  <Override PartName="/word/comments.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"/>\n';
      ctXml = ctXml.replace('</Types>', `${override}</Types>`);
      archive['[Content_Types].xml'] = strToU8(ctXml);
    }
  }

  // Ensure word/_rels/document.xml.rels links comments.xml
  const relsPath = 'word/_rels/document.xml.rels';
  let relsXml = archive[relsPath]
    ? strFromU8(archive[relsPath])
    : `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n</Relationships>`;
  if (!relsXml.includes('relationships/comments')) {
    const relTag =
      '  <Relationship Id="rIdVerimarkComments" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="comments.xml"/>\n';
    relsXml = relsXml.replace('</Relationships>', `${relTag}</Relationships>`);
    archive[relsPath] = strToU8(relsXml);
  }

  return zipSync(archive);
}

/**
 * Encodes a Unicode string (including Chinese/Emoji) as PDF UTF-16BE hex string with BOM (FEFF)
 * so native PDF sticky-note comments render cleanly in Acrobat, Preview, Chrome, and WPS.
 */
function encodePdfUnicodeHex(text: string): PDFHexString {
  let hex = 'FEFF';
  for (let i = 0; i < text.length; i++) {
    hex += text.charCodeAt(i).toString(16).padStart(4, '0').toUpperCase();
  }
  return PDFHexString.of(hex);
}

/**
 * Non-destructively clones the original PDF and attaches native PDF sticky-note margin annotations
 * (/Subtype /Text) onto the right margin of each flagged page without altering original typography.
 */
export async function exportAnnotatedPdf(
  originalBytes: Uint8Array,
  report: InspectionReport,
  targetFilePath?: string
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.load(originalBytes, { ignoreEncryption: true });
  const pages = pdfDoc.getPages();
  if (pages.length === 0) {
    return originalBytes;
  }

  const colorForStatus = (status: ClaimStatus): [number, number, number] => {
    if (status === 'conflict') return [0.76, 0.22, 0.17];
    if (status === 'unverified') return [0.78, 0.52, 0.08];
    if (status === 'inference') return [0.42, 0.31, 0.65];
    if (status === 'unknown') return [0.42, 0.45, 0.5];
    return [0.16, 0.49, 0.34];
  };

  const addStickyNote = (
    pageIdx: number,
    yRatioFromTop: number,
    title: string,
    body: string,
    rgb: [number, number, number]
  ) => {
    const safeIdx = Math.min(Math.max(0, pageIdx), pages.length - 1);
    const page = pages[safeIdx];
    const { width, height } = page.getSize();
    const y = Math.max(24, Math.min(height - 34, height * (1 - yRatioFromTop)));
    const x = Math.max(12, width - 32);

    const annotDict = pdfDoc.context.obj({
      Type: PDFName.of('Annot'),
      Subtype: PDFName.of('Text'),
      Rect: [x, y, x + 20, y + 20],
      Contents: encodePdfUnicodeHex(body),
      T: encodePdfUnicodeHex(title),
      Name: PDFName.of('Comment'),
      C: rgb,
      F: 4, // Print flag
      Open: false,
      Subj: PDFString.of('VeriMark Marginalia'),
    });
    const annotRef = pdfDoc.context.register(annotDict);
    page.node.addAnnot(annotRef);
  };

  // Page 1 top-right: Editorial Overview sticky note
  addStickyNote(
    0,
    0.06,
    `VeriMark 审校总览 (${report.verdict})`,
    buildScholarOverviewCommentLines(report).join('\n'),
    report.verdict === 'FAIL' ? [0.76, 0.22, 0.17] : report.verdict === 'PASS' ? [0.16, 0.49, 0.34] : [0.78, 0.52, 0.08]
  );

  // Per-page margin sticky notes for flagged annotations
  const fileAnnotations = report.annotations.filter(
    (a) =>
      a.humanDecision?.action !== 'ignored' &&
      (!targetFilePath || a.anchor.filePath === targetFilePath) &&
      a.status !== 'verified'
  );

  const perPageCount = new Map<number, number>();
  for (const ann of fileAnnotations.slice(0, 60)) {
    const pageIdx = Math.max(0, (ann.anchor.pageNumber ?? 1) - 1);
    const slot = perPageCount.get(pageIdx) ?? 0;
    perPageCount.set(pageIdx, slot + 1);
    const yRatio = Math.min(0.92, 0.14 + slot * 0.075);

    addStickyNote(
      pageIdx,
      yRatio,
      `VeriMark · L${ann.anchor.lineStart}`,
      buildCommentLinesForAnnotation(ann).join('\n'),
      colorForStatus(ann.status)
    );
  }

  return pdfDoc.save();
}
