/**
 * The ONLY module that imports `pdfjs-dist` (D-BP1, D-BP2; doc/buste-paga/README.md § 6.1).
 * In the browser it loads the library lazily with the worker next to it; in Node (tests, scripts) the `legacy` build.
 * The PDF never leaves the device here: this reads bytes and returns positioned words.
 */

export interface PdfTextItem {
  str: string;
  /** Left edge, PDF user space (bottom-left origin), rounded to a tenth of a point. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** `x + width`: the edge amounts are aligned to. */
  right: number;
}

export interface PdfPage {
  number: number;
  width: number;
  height: number;
  items: PdfTextItem[];
}

const round1 = (n: number) => Math.round(n * 10) / 10;

type PdfJs = typeof import('pdfjs-dist');

async function loadPdfJs(): Promise<PdfJs> {
  if (typeof window === 'undefined') {
    return (await import('pdfjs-dist/legacy/build/pdf.mjs')) as unknown as PdfJs;
  }
  const lib = await import('pdfjs-dist');
  if (!lib.GlobalWorkerOptions.workerSrc) {
    lib.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
  }
  return lib;
}

/** Positioned words of every page. A PDF with no text layer (a scan) gives pages with no items. */
export async function extractPdfText(bytes: Uint8Array): Promise<PdfPage[]> {
  const { getDocument } = await loadPdfJs();
  // Copy: pdfjs transfers the buffer to its worker and would detach the caller's.
  const task = getDocument({
    // `isEvalSupported` of the dossier no longer exists in pdfjs-dist 6: there is no eval path to turn off.
    data: new Uint8Array(bytes),
    disableFontFace: true,
    useSystemFonts: false,
    useWorkerFetch: false,
    verbosity: 0,
  });
  const doc = await task.promise;
  try {
    const pages: PdfPage[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const viewport = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      const items: PdfTextItem[] = [];
      for (const it of content.items) {
        if (!('str' in it) || it.str.trim() === '') continue;
        const x = round1(it.transform[4]);
        const width = round1(it.width);
        items.push({ str: it.str, x, y: round1(it.transform[5]), width, height: round1(it.height), right: round1(x + width) });
      }
      pages.push({ number: n, width: round1(viewport.width), height: round1(viewport.height), items });
    }
    return pages;
  } finally {
    await task.destroy();
  }
}
