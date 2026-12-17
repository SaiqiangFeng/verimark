export interface ParsedPdfResult {
  text: string;
  pageCount: number;
  /** 1-indexed line number where each PDF page begins (index 0 => Page 1). */
  pageStarts: number[];
}

/**
 * Extracts readable line-preserved text and per-page line offsets from a PDF binary
 * using pdfjs-dist legacy build (zero native binaries, pure JS on Node 22).
 */
export async function parsePdfBytes(bytes: Uint8Array): Promise<ParsedPdfResult> {
  const pdfjsLib = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(bytes),
    useWorkerFetch: false,
    disableFontFace: true,
    verbosity: 0,
  });

  const pdf = await loadingTask.promise;
  const allLines: string[] = [];
  const pageStarts: number[] = [];

  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    pageStarts.push(allLines.length + 1);
    allLines.push(`<!-- Page ${p} -->`);

    // Reconstruct reading lines using Y-coordinate bucketing from PDF text transform matrix
    let currentY: number | null = null;
    let currentLineParts: string[] = [];

    const flushLine = () => {
      const joined = currentLineParts.join(' ').replace(/\s{2,}/g, ' ').trim();
      if (joined) allLines.push(joined);
      currentLineParts = [];
    };

    for (const rawItem of content.items) {
      if (!('str' in rawItem)) continue;
      const str = rawItem.str;
      if (!str.trim()) continue;
      const y = Array.isArray(rawItem.transform) ? Math.round(rawItem.transform[5] / 3) * 3 : null;
      if (currentY !== null && y !== null && Math.abs(y - currentY) > 4) {
        flushLine();
      }
      currentY = y;
      currentLineParts.push(str);
    }
    flushLine();
    allLines.push('');
  }

  return {
    text: allLines.join('\n').trim(),
    pageCount: pdf.numPages,
    pageStarts,
  };
}
