import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { buildApiUrl, getSupabaseAccessToken } from './supabase';
import { describeDocumentGeometry, type DocumentGeometryInfo } from './officeDocumentRenderer';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export type PdfDocHandle = pdfjsLib.PDFDocumentProxy;

const activeRenderTasks = new WeakMap<HTMLCanvasElement, pdfjsLib.RenderTask>();

export async function fetchProtectedMaterialBlob(params: {
  url: string;
  schoolId?: string;
  materialId?: string;
}): Promise<Blob> {
  const { url, schoolId, materialId } = params;
  const parsed = new URL(url);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Invalid material URL protocol.');
  }

  // Prefer same-origin authenticated proxy so browser iframe/CORS policies never block class files
  if (schoolId) {
    const token = await getSupabaseAccessToken();
    if (token) {
      const proxyParams = new URLSearchParams({
        schoolId,
        url: parsed.toString(),
      });
      if (materialId) proxyParams.set('materialId', materialId);
      const proxyRes = await fetch(buildApiUrl(`/api/materials/proxy?${proxyParams.toString()}`), {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (proxyRes.ok) {
        return await proxyRes.blob();
      }
    }
  }

  const directRes = await fetch(parsed.toString(), { mode: 'cors' });
  if (!directRes.ok) {
    throw new Error(`Unable to load document (HTTP ${directRes.status}).`);
  }
  return await directRes.blob();
}

export async function loadPdfDocument(params: {
  blob?: Blob | null;
  url?: string;
  schoolId?: string;
  materialId?: string;
}): Promise<PdfDocHandle> {
  let bytes: ArrayBuffer;
  if (params.blob) {
    bytes = await params.blob.arrayBuffer();
  } else if (params.url) {
    const fetchedBlob = await fetchProtectedMaterialBlob({
      url: params.url,
      schoolId: params.schoolId,
      materialId: params.materialId,
    });
    bytes = await fetchedBlob.arrayBuffer();
  } else {
    throw new Error('No PDF file source provided.');
  }

  const task = pdfjsLib.getDocument({ data: new Uint8Array(bytes) });
  return await task.promise;
}

export async function getPdfPageGeometry(
  pdfDoc: PdfDocHandle,
  pageNumber: number
): Promise<{
  basePtWidth: number;
  basePtHeight: number;
  cssBaseWidth: number;
  cssBaseHeight: number;
  geometry: DocumentGeometryInfo;
}> {
  const page = await pdfDoc.getPage(pageNumber);
  const baseVp = page.getViewport({ scale: 1 });
  const widthMm = (baseVp.width / 72) * 25.4;
  const heightMm = (baseVp.height / 72) * 25.4;
  const cssBaseWidth = (baseVp.width / 72) * 96;
  const cssBaseHeight = (baseVp.height / 72) * 96;
  return {
    basePtWidth: baseVp.width,
    basePtHeight: baseVp.height,
    cssBaseWidth,
    cssBaseHeight,
    geometry: describeDocumentGeometry(cssBaseWidth, cssBaseHeight, widthMm, heightMm),
  };
}

export async function renderPdfPageToCanvas(params: {
  pdfDoc: PdfDocHandle;
  pageNumber: number;
  canvas: HTMLCanvasElement;
  zoom?: number;
}): Promise<{
  width: number;
  height: number;
  cssWidth: number;
  cssHeight: number;
  geometry: DocumentGeometryInfo;
}> {
  const { pdfDoc, pageNumber, canvas, zoom = 1.25 } = params;
  const prevTask = activeRenderTasks.get(canvas);
  if (prevTask) {
    try {
      prevTask.cancel();
    } catch {
      // Ignore cancel race
    }
  }

  const page = await pdfDoc.getPage(pageNumber);
  const baseVp = page.getViewport({ scale: 1 });
  const widthMm = (baseVp.width / 72) * 25.4;
  const heightMm = (baseVp.height / 72) * 25.4;
  const cssBaseW = (baseVp.width / 72) * 96;
  const cssBaseH = (baseVp.height / 72) * 96;
  const geometry = describeDocumentGeometry(cssBaseW, cssBaseH, widthMm, heightMm);

  const dpr = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1;
  // Convert PDF points (72 DPI) to CSS pixels (96 DPI) * zoom * dpr so zoom=1 matches real A4 paper scale cleanly
  const cssScale = zoom * (96 / 72);
  const cssWidth = Math.max(1, Math.round(baseVp.width * cssScale));
  const cssHeight = Math.max(1, Math.round(baseVp.height * cssScale));

  const viewport = page.getViewport({ scale: cssScale * dpr });
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  canvas.style.width = `${cssWidth}px`;
  canvas.style.height = `${cssHeight}px`;

  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const renderTask = page.render({
    canvasContext: ctx,
    canvas,
    viewport,
  });
  activeRenderTasks.set(canvas, renderTask);
  await renderTask.promise;
  return { width: canvas.width, height: canvas.height, cssWidth, cssHeight, geometry };
}

export async function convertPdfToSlidePages(params: {
  fileOrBlob: Blob;
  baseTitle: string;
  maxPages?: number;
}): Promise<{ file: File; width: number; height: number }[]> {
  const { fileOrBlob, baseTitle, maxPages = 20 } = params;
  const pdfDoc = await loadPdfDocument({ blob: fileOrBlob });
  const totalPages = Math.min(pdfDoc.numPages, maxPages);
  const pages: { file: File; width: number; height: number }[] = [];

  try {
    for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
      const page = await pdfDoc.getPage(pageNum);
      const baseVp = page.getViewport({ scale: 1 });
      const longestSide = Math.max(300, baseVp.width, baseVp.height);
      const targetScale = Math.min(2.4, 1440 / longestSide);
      const viewport = page.getViewport({ scale: targetScale });

      const offCanvas = document.createElement('canvas');
      offCanvas.width = Math.max(1, Math.floor(viewport.width));
      offCanvas.height = Math.max(1, Math.floor(viewport.height));
      const ctx = offCanvas.getContext('2d');
      if (!ctx) continue;

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, offCanvas.width, offCanvas.height);

      await page.render({
        canvasContext: ctx,
        canvas: offCanvas,
        viewport,
      }).promise;

      const jpegBlob = await new Promise<Blob | null>((resolve) =>
        offCanvas.toBlob((b) => resolve(b), 'image/jpeg', 0.9)
      );
      if (jpegBlob) {
        const cleanSlug = baseTitle.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48) || 'slide';
        pages.push({
          file: new File([jpegBlob], `${cleanSlug}_page_${pageNum}.jpg`, {
            type: 'image/jpeg',
          }),
          width: offCanvas.width,
          height: offCanvas.height,
        });
      }
    }
  } finally {
    await disposePdfDocument(pdfDoc);
  }

  return pages;
}

export async function convertPdfToSlideImageFiles(params: {
  fileOrBlob: Blob;
  baseTitle: string;
  maxPages?: number;
}): Promise<File[]> {
  const pages = await convertPdfToSlidePages(params);
  return pages.map((p) => p.file);
}

export async function disposePdfDocument(pdfDoc: PdfDocHandle | null | undefined): Promise<void> {
  if (!pdfDoc) return;
  try {
    await pdfDoc.cleanup();
  } catch {
    // ignore cleanup error
  }
  const maybeDestroy = (pdfDoc as unknown as { destroy?: () => Promise<void> | void }).destroy;
  if (typeof maybeDestroy === 'function') {
    try {
      await maybeDestroy.call(pdfDoc);
    } catch {
      // ignore destroy error
    }
  }
}

