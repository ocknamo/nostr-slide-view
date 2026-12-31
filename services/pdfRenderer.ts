import { SlideError } from './slideError';

export const MAX_PAGES = 100;
const LONG_EDGE = 1920;

export interface RenderedPage {
  file: File;
  width: number;
  height: number;
}

const loadPdfjs = async () => {
  const [pdfjs, worker] = await Promise.all([
    import('pdfjs-dist/legacy/build/pdf.mjs'),
    import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  return pdfjs;
};

const toSlideError = (error: unknown): SlideError => {
  if (error instanceof SlideError) return error;
  const name = error instanceof Error ? error.name : '';
  if (name === 'PasswordException') {
    return new SlideError('pdfPassword', { cause: error });
  }
  if (name === 'InvalidPDFException') {
    return new SlideError('pdfInvalid', { cause: error });
  }
  return new SlideError('renderFailed', { cause: error });
};

const canvasToPng = (canvas: HTMLCanvasElement, name: string) =>
  new Promise<File>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(new File([blob], name, { type: 'image/png' }));
      else reject(new SlideError('renderFailed'));
    }, 'image/png');
  });

/** Renders every page to a PNG, in the browser. */
export const renderPdf = async (
  file: File,
  onProgress: (done: number, total: number) => void,
  signal: AbortSignal
): Promise<RenderedPage[]> => {
  try {
    const pdfjs = await loadPdfjs();
    const data = await file.arrayBuffer();
    signal.throwIfAborted();
    // Copied into the site by vite.config.ts. Japanese PDFs in particular
    // often need the cMaps, because they do not embed their fonts.
    const assets = `${import.meta.env.BASE_URL}pdfjs/`;
    const task = pdfjs.getDocument({
      data,
      cMapUrl: `${assets}cmaps/`,
      cMapPacked: true,
      standardFontDataUrl: `${assets}standard_fonts/`,
      wasmUrl: `${assets}wasm/`,
      iccUrl: `${assets}iccs/`,
    });
    try {
      const pdf = await task.promise;
      if (pdf.numPages > MAX_PAGES) throw new SlideError('pdfTooLong');

      const pages: RenderedPage[] = [];
      for (let number = 1; number <= pdf.numPages; number++) {
        signal.throwIfAborted();
        onProgress(number - 1, pdf.numPages);
        const page = await pdf.getPage(number);
        const size = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({
          scale: LONG_EDGE / Math.max(size.width, size.height),
        });
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(viewport.width));
        canvas.height = Math.max(1, Math.round(viewport.height));
        await page.render({ canvas, viewport }).promise;
        const { width, height } = canvas;
        const name = `slide-${String(number).padStart(3, '0')}.png`;
        pages.push({ file: await canvasToPng(canvas, name), width, height });
        page.cleanup();
        // Safari keeps the memory of a canvas until it is emptied.
        canvas.width = 0;
        canvas.height = 0;
      }
      onProgress(pdf.numPages, pdf.numPages);
      return pages;
    } finally {
      await task.destroy();
    }
  } catch (error) {
    if (signal.aborted) throw signal.reason;
    throw toSlideError(error);
  }
};
