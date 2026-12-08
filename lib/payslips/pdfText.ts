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

type PdfJsPage = Awaited<ReturnType<Awaited<ReturnType<PdfJs['getDocument']>['promise']>['getPage']>>;
type PdfJsTextContent = Awaited<ReturnType<PdfJsPage['getTextContent']>>;

/**
 * The page's text items, through a reader. NOT `page.getTextContent()`: it loops `for await` over a ReadableStream, which
 * Safari 26.3 cannot do (no `Symbol.asyncIterator` on streams), in the `legacy` build too.
 */
async function readTextItems(page: PdfJsPage): Promise<PdfJsTextContent['items']> {
  const reader = (page.streamTextContent() as ReadableStream<PdfJsTextContent>).getReader();
  const items: PdfJsTextContent['items'] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return items;
    for (const item of value.items) items.push(item);
  }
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
      const items: PdfTextItem[] = [];
      for (const it of await readTextItems(page)) {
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

export interface RenderedPage {
  /** Canvas pixels per PDF point: a source box (PDF user space) multiplies by it. */
  scale: number;
  /** The page's height in PDF points, to turn the bottom-left origin of a box into a top-left one. */
  pageHeight: number;
  pageCount: number;
  /** Releases the document. Call it when the canvas goes away: destroying it earlier clears what was painted. */
  destroy(): Promise<void>;
}

/**
 * Paints one page into `canvas`, `cssWidth` CSS pixels wide (review window, D-BP20). The only other use of pdfjs: it
 * lives here so this module stays its one door. The canvas is drawn at the device's pixel ratio and sized by CSS.
 */
export async function renderPdfPage(bytes: Uint8Array, pageNumber: number, canvas: HTMLCanvasElement, cssWidth: number): Promise<RenderedPage> {
  const { getDocument } = await loadPdfJs();
  const task = getDocument({ data: new Uint8Array(bytes), disableFontFace: true, useSystemFonts: false, useWorkerFetch: false, verbosity: 0 });
  try {
    const doc = await task.promise;
    const page = await doc.getPage(Math.min(Math.max(1, pageNumber), doc.numPages));
    const base = page.getViewport({ scale: 1 });
    const scale = cssWidth / base.width;
    const ratio = typeof window === 'undefined' ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    const viewport = page.getViewport({ scale: scale * ratio });
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    canvas.style.width = `${cssWidth}px`;
    canvas.style.height = `${Math.floor(base.height * scale)}px`;
    await page.render({ canvas, viewport, background: 'rgb(255,255,255)' }).promise;
    return { scale, pageHeight: base.height, pageCount: doc.numPages, destroy: () => task.destroy() };
  } catch (e) {
    await task.destroy();
    throw e;
  }
}
