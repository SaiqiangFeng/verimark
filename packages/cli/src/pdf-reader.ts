export interface ParsedPdfResult {
  text: string;
  pageCount: number;
  /** 1-indexed line number where each PDF page begins (index 0 => Page 1). */
  pageStarts: number[];
}

/**
 * Installs minimal ES2024 polyfills (`Promise.withResolvers` and `URL.parse`) when running on
 * Node 20.x so `pdfjs-dist` legacy builds execute cleanly without crashing.
 */
export function ensureNode20PdfPolyfills(): void {
  const promiseCtor = Promise as unknown as {
    withResolvers?: <T>() => {
      promise: Promise<T>;
      resolve: (value: T | PromiseLike<T>) => void;
      reject: (reason?: unknown) => void;
    };
  };
  if (typeof promiseCtor.withResolvers !== 'function') {
    promiseCtor.withResolvers = function withResolvers<T>() {
      let resolve!: (value: T | PromiseLike<T>) => void;
      let reject!: (reason?: unknown) => void;
      const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
      });
      return { promise, resolve, reject };
    };
  }

  const urlCtor = URL as unknown as {
    parse?: (url: string, base?: string | URL) => URL | null;
  };
  if (typeof urlCtor.parse !== 'function') {
    urlCtor.parse = function parseUrl(url: string, base?: string | URL): URL | null {
      try {
        return base !== undefined ? new URL(url, base) : new URL(url);
      } catch {
        return null;
      }
    };
  }
}

/**
 * Extracts readable line-preserved text and per-page line offsets from a PDF binary
 * using pdfjs-dist legacy build (zero native binaries, pure JS on Node 20+).
 */
export async function parsePdfBytes(bytes: Uint8Array): Promise<ParsedPdfResult> {
  ensureNode20PdfPolyfills();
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
