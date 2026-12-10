import { PDFDocument } from "pdf-lib";

type RedactionBox = {
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
};

type PdfJsPage = {
  getViewport: (options: { scale: number }) => { width: number; height: number };
  render: (options: {
    canvas: HTMLCanvasElement;
    canvasContext: CanvasRenderingContext2D;
    viewport: { width: number; height: number };
  }) => { promise: Promise<void> };
  cleanup: () => void;
};

let pdfJsPromise: Promise<typeof import("pdfjs-dist/legacy/build/pdf.mjs")> | null = null;
const workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString();

async function getPdfJs() {
  if (!pdfJsPromise) {
    pdfJsPromise = import("pdfjs-dist/legacy/build/pdf.mjs").then((pdfjs) => {
      pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;
      return pdfjs;
    });
  }
  return pdfJsPromise;
}

function canvasToPng(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error("The browser could not render a redacted page."));
        return;
      }
      void blob.arrayBuffer().then((buffer) => resolve(new Uint8Array(buffer)), reject);
    }, "image/png");
  });
}

/**
 * Render pages to images and paint redaction boxes into those pixels before
 * embedding them in a new PDF. Flattening is intentional: no covered text or
 * vector objects remain in the output PDF's content stream.
 */
export async function flattenPdfWithRedactions(
  bytes: Uint8Array,
  pageCount: number,
  boxes: RedactionBox[],
  onProgress?: (completedPages: number, totalPages: number) => void,
): Promise<Uint8Array> {
  const pdfjs = await getPdfJs();
  const source = await pdfjs.getDocument({ data: bytes.slice(0) }).promise;
  const output = await PDFDocument.create();
  const maxCanvasPixels = 16_000_000;

  try {
    for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
      const page = (await source.getPage(pageNumber)) as unknown as PdfJsPage;
      const baseViewport = page.getViewport({ scale: 1 });
      const scale = Math.min(2, Math.sqrt(maxCanvasPixels / (baseViewport.width * baseViewport.height)));
      const viewport = page.getViewport({ scale });
      const canvas = window.document.createElement("canvas");
      canvas.width = Math.max(1, Math.ceil(viewport.width));
      canvas.height = Math.max(1, Math.ceil(viewport.height));
      const context = canvas.getContext("2d", { alpha: false });
      if (!context) {
        throw new Error("Canvas rendering is not available in this browser.");
      }

      await page.render({ canvas, canvasContext: context, viewport }).promise;
      context.fillStyle = "#000000";
      for (const box of boxes) {
        if (box.page !== pageNumber) continue;
        context.fillRect(
          Math.floor(box.x * scale),
          Math.floor(box.y * scale),
          Math.ceil(box.width * scale),
          Math.ceil(box.height * scale),
        );
      }

      const image = await output.embedPng(await canvasToPng(canvas));
      const outputPage = output.addPage([baseViewport.width, baseViewport.height]);
      outputPage.drawImage(image, {
        x: 0,
        y: 0,
        width: baseViewport.width,
        height: baseViewport.height,
      });
      page.cleanup();
      canvas.width = 0;
      canvas.height = 0;
      onProgress?.(pageNumber, pageCount);
    }

    return new Uint8Array(await output.save({ useObjectStreams: true }));
  } finally {
    await source.destroy();
  }
}
