import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  FileText,
  Lock,
  Maximize2,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  WifiOff,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { ClassroomSlide, LearningMaterial } from '../../types/edugap';
import type { OfflineSavedLesson } from '../../lib/offlineLessons';
import {
  disposePdfDocument,
  fetchProtectedMaterialBlob,
  getPdfPageGeometry,
  loadPdfDocument,
  renderPdfPageToCanvas,
  type PdfDocHandle,
} from '../../lib/pdfCanvasRenderer';
import {
  describeDocumentGeometry,
  parseLegacyBinaryOfficePreview,
  parseOdtOrOdpDocument,
  parsePptxPresentation,
  parseRtfDocument,
  parseSpreadsheetDocument,
  renderDocxToContainer,
  type DocumentGeometryInfo,
  type ParsedPptxPresentation,
  type ParsedSpreadsheetDocument,
  type ParsedStructuredDocument,
} from '../../lib/officeDocumentRenderer';
import { formatDate } from '../../lib/utils';
import { Button } from '../ui/Primitives';
import {
  drawBoardStroke,
  renderBoardBackdropAndSlide,
  resolveSlideBoardDimensions,
} from './boardRenderer';

interface InAppLessonViewerModalProps {
  open: boolean;
  onClose: () => void;
  material: LearningMaterial | null;
  offlineEntry?: OfflineSavedLesson | null;
  subjectName?: string;
  className?: string;
  isOffline?: boolean;
}

type DocZoomMode = 'fit-width' | 'fit-page' | 'manual';

export const InAppLessonViewerModal: React.FC<InAppLessonViewerModalProps> = ({
  open,
  onClose,
  material,
  offlineEntry,
  subjectName,
  className,
  isOffline = false,
}) => {
  const activeMaterial = offlineEntry?.material || material;

  const slides: ClassroomSlide[] = useMemo(() => {
    if (!activeMaterial) return [];
    if (activeMaterial.recordedTeaching?.slides?.length) {
      return activeMaterial.recordedTeaching.slides;
    }
    if (activeMaterial.slides?.length) {
      return activeMaterial.slides;
    }
    return [];
  }, [activeMaterial]);

  const [slideIdx, setSlideIdx] = useState(0);
  const [visibleStrokeCount, setVisibleStrokeCount] = useState<number>(Infinity);
  const [replaying, setReplaying] = useState(false);
  const [boardSizeTick, setBoardSizeTick] = useState(0);

  // Attachment preview state (native in-app across all document formats)
  const [attachmentObjectUrl, setAttachmentObjectUrl] = useState<string | null>(null);
  const [attachmentLoading, setAttachmentLoading] = useState(false);
  const [attachmentError, setAttachmentError] = useState('');
  const [textPreview, setTextPreview] = useState<string | null>(null);
  const [imageGeometry, setImageGeometry] = useState<DocumentGeometryInfo | null>(null);

  // Shared viewport zoom state (default Fit Width preserves exact page shape without crumbling text)
  const [zoomMode, setZoomMode] = useState<DocZoomMode>('fit-width');
  const [manualZoom, setManualZoom] = useState(1);
  const [viewportWidth, setViewportWidth] = useState(820);
  const [viewportHeight, setViewportHeight] = useState(560);

  // Native PDF canvas reader state
  const [pdfDoc, setPdfDoc] = useState<PdfDocHandle | null>(null);
  const [pdfPageCount, setPdfPageCount] = useState(0);
  const [pdfPage, setPdfPage] = useState(1);
  const [pdfRendering, setPdfRendering] = useState(false);
  const [pdfBaseSize, setPdfBaseSize] = useState<{ w: number; h: number } | null>(null);
  const [pdfGeometry, setPdfGeometry] = useState<DocumentGeometryInfo | null>(null);

  // Word (.docx) preview state
  const [docxNaturalSize, setDocxNaturalSize] = useState<{ w: number; h: number } | null>(null);
  const [docxGeometry, setDocxGeometry] = useState<DocumentGeometryInfo | null>(null);
  const [docxRendered, setDocxRendered] = useState(false);

  // PowerPoint (.pptx) preview state
  const [pptxData, setPptxData] = useState<ParsedPptxPresentation | null>(null);
  const [pptxSlideIdx, setPptxSlideIdx] = useState(0);

  // Excel / CSV spreadsheet preview state
  const [spreadsheetData, setSpreadsheetData] = useState<ParsedSpreadsheetDocument | null>(null);
  const [activeSheetIdx, setActiveSheetIdx] = useState(0);

  // OpenDocument / RTF / Legacy binary structured pages state
  const [structuredDoc, setStructuredDoc] = useState<ParsedStructuredDocument | null>(null);
  const [structuredPageIdx, setStructuredPageIdx] = useState(0);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pdfCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const docViewportRef = useRef<HTMLDivElement | null>(null);
  const docxHostRef = useRef<HTMLDivElement | null>(null);
  const docxStyleRef = useRef<HTMLDivElement | null>(null);
  const loadedImagesRef = useRef<Record<string, HTMLImageElement>>({});

  useEffect(() => {
    setSlideIdx(0);
    setReplaying(false);
    setVisibleStrokeCount(Infinity);
    setPdfPage(1);
    setPptxSlideIdx(0);
    setActiveSheetIdx(0);
    setStructuredPageIdx(0);
    setZoomMode('fit-width');
    setManualZoom(1);
    setAttachmentError('');
  }, [open, activeMaterial?.id]);

  // Measure viewer container so Fit-Width / Fit-Page calculates exact proportional scaling
  useEffect(() => {
    if (!open) return;
    const el = docViewportRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 120) {
        setViewportWidth(rect.width);
      }
      if (rect.height > 120) {
        setViewportHeight(rect.height);
      }
    };
    updateSize();
    const ro = new ResizeObserver(() => updateSize());
    ro.observe(el);
    return () => ro.disconnect();
  }, [open, activeMaterial?.id, pdfDoc, docxRendered, pptxData, spreadsheetData, structuredDoc]);

  const attachMime = (
    offlineEntry?.attachmentBlob?.type ||
    activeMaterial?.attachmentMime ||
    ''
  ).toLowerCase();
  const attachName = activeMaterial?.attachmentName || '';
  const attachPathForExt = attachName || activeMaterial?.attachmentUrl?.split('?')[0] || '';

  const isPdfAttach =
    attachMime === 'application/pdf' || /\.pdf$/i.test(attachPathForExt);
  const isDocxAttach =
    attachMime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    /\.docx$/i.test(attachPathForExt);
  const isDocLegacyAttach =
    !isDocxAttach && (attachMime === 'application/msword' || /\.doc$/i.test(attachPathForExt));
  const isPptxAttach =
    attachMime === 'application/vnd.openxmlformats-officedocument.presentationml.presentation' ||
    /\.pptx$/i.test(attachPathForExt);
  const isPptLegacyAttach =
    !isPptxAttach &&
    (attachMime === 'application/vnd.ms-powerpoint' || /\.ppt$/i.test(attachPathForExt));
  const isSpreadsheetAttach =
    attachMime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
    attachMime === 'application/vnd.ms-excel' ||
    attachMime === 'text/csv' ||
    /\.(xlsx|xls|csv)$/i.test(attachPathForExt);
  const isOdtAttach =
    attachMime === 'application/vnd.oasis.opendocument.text' || /\.odt$/i.test(attachPathForExt);
  const isOdpAttach =
    attachMime === 'application/vnd.oasis.opendocument.presentation' ||
    /\.odp$/i.test(attachPathForExt);
  const isRtfAttach =
    attachMime === 'application/rtf' ||
    attachMime === 'text/rtf' ||
    /\.rtf$/i.test(attachPathForExt);
  const isImageAttach =
    attachMime.startsWith('image/') || /\.(png|jpe?g|webp|gif|svg)$/i.test(attachPathForExt);
  const isVideoAttach = attachMime.startsWith('video/') || /\.(mp4|webm)$/i.test(attachPathForExt);
  const isAudioAttach = attachMime.startsWith('audio/') || /\.(mp3|m4a|wav)$/i.test(attachPathForExt);
  const isTextAttach =
    !isSpreadsheetAttach &&
    !isRtfAttach &&
    (attachMime.startsWith('text/') || /\.(txt|md|json|log)$/i.test(attachPathForExt));

  // Load slide images & attached document cleanly
  useEffect(() => {
    if (!open || !activeMaterial) return;
    let cancelled = false;
    const urlsToRevoke: string[] = [];
    let openedPdf: PdfDocHandle | null = null;
    let openedPptx: ParsedPptxPresentation | null = null;
    let openedStructured: ParsedStructuredDocument | null = null;

    setAttachmentObjectUrl(null);
    setTextPreview(null);
    setImageGeometry(null);
    setPdfDoc(null);
    setPdfPageCount(0);
    setPdfBaseSize(null);
    setPdfGeometry(null);
    setDocxNaturalSize(null);
    setDocxGeometry(null);
    setDocxRendered(false);
    setPptxData(null);
    setSpreadsheetData(null);
    setStructuredDoc(null);
    setAttachmentError('');

    if (docxHostRef.current) docxHostRef.current.innerHTML = '';
    if (docxStyleRef.current) docxStyleRef.current.innerHTML = '';

    const loadAttachment = async () => {
      const offlineBlob = offlineEntry?.attachmentBlob;
      const remoteUrl = !isOffline ? activeMaterial.attachmentUrl : undefined;
      if (!offlineBlob && !remoteUrl) return;

      setAttachmentLoading(true);
      try {
        if (isPdfAttach) {
          const doc = await loadPdfDocument({
            blob: offlineBlob || null,
            url: offlineBlob ? undefined : remoteUrl,
            schoolId: offlineEntry?.schoolId || activeMaterial.schoolId,
            materialId: activeMaterial.id,
          });
          if (cancelled) {
            await disposePdfDocument(doc);
            return;
          }
          openedPdf = doc;
          setPdfDoc(doc);
          setPdfPageCount(doc.numPages || 1);
          setPdfPage(1);
          return;
        }

        const resolvedBlob =
          offlineBlob ||
          (remoteUrl
            ? await fetchProtectedMaterialBlob({
                url: remoteUrl,
                schoolId: offlineEntry?.schoolId || activeMaterial.schoolId,
                materialId: activeMaterial.id,
              })
            : undefined);

        if (!resolvedBlob || cancelled) return;

        if (isDocxAttach) {
          // Wait one tick for container refs to be mounted
          await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
          if (cancelled || !docxHostRef.current || !docxStyleRef.current) return;
          const res = await renderDocxToContainer(
            resolvedBlob,
            docxHostRef.current,
            docxStyleRef.current
          );
          if (cancelled) return;
          setDocxGeometry(res.geometry);
          setDocxNaturalSize({ w: res.naturalWidth, h: res.naturalHeight });
          setDocxRendered(true);
          return;
        }

        if (isPptxAttach) {
          const parsed = await parsePptxPresentation(resolvedBlob);
          if (cancelled) {
            parsed.dispose();
            return;
          }
          openedPptx = parsed;
          setPptxData(parsed);
          setPptxSlideIdx(0);
          return;
        }

        if (isSpreadsheetAttach) {
          const sheetDoc = await parseSpreadsheetDocument(resolvedBlob);
          if (!cancelled) {
            setSpreadsheetData(sheetDoc);
            setActiveSheetIdx(0);
          }
          return;
        }

        if (isOdtAttach || isOdpAttach) {
          const parsed = await parseOdtOrOdpDocument(resolvedBlob, isOdpAttach ? 'odp' : 'odt');
          if (cancelled) {
            parsed.dispose();
            return;
          }
          openedStructured = parsed;
          setStructuredDoc(parsed);
          setStructuredPageIdx(0);
          return;
        }

        if (isRtfAttach) {
          const parsed = await parseRtfDocument(resolvedBlob);
          if (!cancelled) {
            openedStructured = parsed;
            setStructuredDoc(parsed);
            setStructuredPageIdx(0);
          }
          return;
        }

        if (isDocLegacyAttach || isPptLegacyAttach) {
          const parsed = await parseLegacyBinaryOfficePreview(
            resolvedBlob,
            isPptLegacyAttach ? 'ppt' : 'doc'
          );
          if (!cancelled) {
            openedStructured = parsed;
            setStructuredDoc(parsed);
            setStructuredPageIdx(0);
          }
          return;
        }

        if (isTextAttach || resolvedBlob.type.startsWith('text/')) {
          const txt = await resolvedBlob.text();
          if (!cancelled) setTextPreview(txt.slice(0, 24000));
        } else {
          const objUrl = URL.createObjectURL(resolvedBlob);
          urlsToRevoke.push(objUrl);
          if (!cancelled) setAttachmentObjectUrl(objUrl);
        }
      } catch (err) {
        if (!cancelled) {
          if (
            !isPdfAttach &&
            !isDocxAttach &&
            !isPptxAttach &&
            !isSpreadsheetAttach &&
            !isOdtAttach &&
            !isOdpAttach &&
            !isRtfAttach &&
            !isDocLegacyAttach &&
            !isPptLegacyAttach &&
            !isTextAttach &&
            remoteUrl
          ) {
            setAttachmentObjectUrl(remoteUrl);
          } else {
            setAttachmentError(
              err instanceof Error
                ? err.message
                : 'Unable to display attached lesson file inside the viewer.'
            );
          }
        }
      } finally {
        if (!cancelled) setAttachmentLoading(false);
      }
    };

    void loadAttachment();

    // Load slide images via offline blob or same-origin proxy (zero CORS tainting)
    loadedImagesRef.current = {};
    slides.forEach((sl) => {
      const loadSlideImg = async () => {
        const blob = offlineEntry?.slideImageBlobs?.[sl.id];
        let src: string | undefined;
        if (blob) {
          src = URL.createObjectURL(blob);
          urlsToRevoke.push(src);
        } else if (sl.imageUrl && !isOffline) {
          try {
            const fetched = await fetchProtectedMaterialBlob({
              url: sl.imageUrl,
              schoolId: offlineEntry?.schoolId || activeMaterial.schoolId,
              materialId: activeMaterial.id,
            });
            if (cancelled) return;
            src = URL.createObjectURL(fetched);
            urlsToRevoke.push(src);
          } catch {
            src = sl.imageUrl;
          }
        }
        if (!src || cancelled) return;
        const img = new Image();
        img.onload = () => {
          if (cancelled) return;
          loadedImagesRef.current[sl.id] = img;
          setBoardSizeTick((t) => t + 1);
        };
        img.src = src;
        loadedImagesRef.current[sl.id] = img;
      };
      void loadSlideImg();
    });

    return () => {
      cancelled = true;
      urlsToRevoke.forEach((u) => URL.revokeObjectURL(u));
      if (openedPdf) void disposePdfDocument(openedPdf);
      if (openedPptx) openedPptx.dispose();
      if (openedStructured) openedStructured.dispose();
    };
  }, [
    open,
    offlineEntry,
    activeMaterial?.id,
    isOffline,
    slides.length,
    isPdfAttach,
    isDocxAttach,
    isDocLegacyAttach,
    isPptxAttach,
    isPptLegacyAttach,
    isSpreadsheetAttach,
    isOdtAttach,
    isOdpAttach,
    isRtfAttach,
    isTextAttach,
  ]);

  // Compute exact scale factor for a document of natural size (natW × natH)
  const computeScaleForDoc = (natW: number, natH: number): number => {
    const availW = Math.max(240, viewportWidth - 32);
    const availH = Math.max(220, viewportHeight - 32);
    if (zoomMode === 'fit-width') {
      return Math.min(2.0, Math.max(0.22, availW / Math.max(1, natW)));
    }
    if (zoomMode === 'fit-page') {
      return Math.min(2.0, Math.max(0.22, Math.min(availW / natW, availH / natH)));
    }
    return manualZoom;
  };

  // Render active PDF page at exact native aspect ratio & fit/zoom scale
  useEffect(() => {
    if (!open || !pdfDoc || !pdfCanvasRef.current) return;
    let cancelled = false;
    setPdfRendering(true);

    const run = async () => {
      try {
        const pageNum = Math.min(Math.max(1, pdfPage), pdfPageCount || 1);
        const geomInfo = await getPdfPageGeometry(pdfDoc, pageNum);
        if (cancelled) return;
        setPdfBaseSize({ w: geomInfo.cssBaseWidth, h: geomInfo.cssBaseHeight });
        setPdfGeometry(geomInfo.geometry);

        const targetZoom = computeScaleForDoc(geomInfo.cssBaseWidth, geomInfo.cssBaseHeight);
        if (!pdfCanvasRef.current) return;
        await renderPdfPageToCanvas({
          pdfDoc,
          pageNumber: pageNum,
          canvas: pdfCanvasRef.current,
          zoom: targetZoom,
        });
      } catch (err) {
        if (!cancelled && err && (err as { name?: string }).name !== 'RenderingCancelledException') {
          setAttachmentError('Could not render PDF page inside the app viewer.');
        }
      } finally {
        if (!cancelled) setPdfRendering(false);
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [open, pdfDoc, pdfPage, pdfPageCount, zoomMode, manualZoom, viewportWidth, viewportHeight]);

  const currentSlide = slides[slideIdx];
  const currentStrokes = currentSlide?.strokes || [];
  const activeBoardDims = resolveSlideBoardDimensions(
    currentSlide,
    currentSlide ? loadedImagesRef.current[currentSlide.id] || null : null
  );

  // Handle step-by-step teaching stroke replay
  useEffect(() => {
    if (!replaying) return;
    if (visibleStrokeCount >= currentStrokes.length) {
      setReplaying(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setVisibleStrokeCount((prev) => prev + 1);
    }, 380);
    return () => window.clearTimeout(timer);
  }, [replaying, visibleStrokeCount, currentStrokes.length]);

  // Draw current slide + strokes using exact slide orientation/dimensions
  useEffect(() => {
    if (!open || !currentSlide) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const img = loadedImagesRef.current[currentSlide.id] || null;
    const dims = resolveSlideBoardDimensions(currentSlide, img);
    if (canvas.width !== dims.width || canvas.height !== dims.height) {
      canvas.width = dims.width;
      canvas.height = dims.height;
    }
    renderBoardBackdropAndSlide(ctx, currentSlide, img, true, dims.width, dims.height);
    const limit = Math.min(currentStrokes.length, visibleStrokeCount);
    for (let i = 0; i < limit; i++) {
      drawBoardStroke(ctx, currentStrokes[i]);
    }
  }, [open, currentSlide, currentStrokes, visibleStrokeCount, slideIdx, boardSizeTick]);

  if (!open || !activeMaterial) return null;

  const hasAttachmentSource = Boolean(
    offlineEntry?.attachmentBlob || (!isOffline && activeMaterial.attachmentUrl)
  );

  const startReplay = () => {
    if (currentStrokes.length === 0) return;
    setVisibleStrokeCount(0);
    setReplaying(true);
  };

  // Resolve active geometry & scale for whichever document type is visible
  const currentSheet = spreadsheetData?.sheets[activeSheetIdx] || spreadsheetData?.sheets[0];
  const currentStructuredPage =
    structuredDoc?.pages[structuredPageIdx] || structuredDoc?.pages[0];

  const activeDocGeometry: DocumentGeometryInfo | null =
    pdfGeometry ||
    docxGeometry ||
    pptxData?.geometry ||
    (currentSheet
      ? describeDocumentGeometry(
          currentSheet.pageWidthPx,
          currentSheet.pageHeightPx,
          currentSheet.orientation === 'landscape' ? 297 : 210,
          currentSheet.orientation === 'landscape' ? 210 : 297
        )
      : null) ||
    currentStructuredPage?.geometry ||
    imageGeometry;

  const activeDocNaturalSize: { w: number; h: number } | null = isPdfAttach
    ? pdfBaseSize
    : isDocxAttach
      ? docxNaturalSize
      : isPptxAttach && pptxData
        ? { w: pptxData.geometry.widthPx, h: pptxData.geometry.heightPx }
        : isSpreadsheetAttach && currentSheet
          ? { w: currentSheet.pageWidthPx, h: currentSheet.pageHeightPx }
          : structuredDoc && currentStructuredPage
            ? {
                w: currentStructuredPage.geometry.widthPx,
                h: currentStructuredPage.geometry.heightPx,
              }
            : null;

  const effectiveScale = activeDocNaturalSize
    ? computeScaleForDoc(activeDocNaturalSize.w, activeDocNaturalSize.h)
    : manualZoom;

  const renderScaleToolbar = (extraLeft?: React.ReactNode) => (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-wrap items-center gap-2">
        {extraLeft}
        {activeDocGeometry && (
          <span className="inline-flex items-center rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
            {activeDocGeometry.label}
          </span>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <Button
          size="sm"
          variant={zoomMode === 'fit-width' ? 'primary' : 'outline'}
          onClick={() => setZoomMode('fit-width')}
        >
          Fit Width
        </Button>
        <Button
          size="sm"
          variant={zoomMode === 'fit-page' ? 'primary' : 'outline'}
          onClick={() => setZoomMode('fit-page')}
        >
          <Maximize2 className="h-3 w-3" /> Fit Page
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={effectiveScale <= 0.3}
          onClick={() => {
            setZoomMode('manual');
            setManualZoom(Math.max(0.3, Number((effectiveScale - 0.15).toFixed(2))));
          }}
          aria-label="Zoom out"
        >
          <ZoomOut className="h-3.5 w-3.5" />
        </Button>
        <span className="font-mono text-[11px] font-semibold tabular-nums w-12 text-center">
          {Math.round(effectiveScale * 100)}%
        </span>
        <Button
          size="sm"
          variant="outline"
          disabled={effectiveScale >= 2.5}
          onClick={() => {
            setZoomMode('manual');
            setManualZoom(Math.min(2.5, Number((effectiveScale + 0.15).toFixed(2))));
          }}
          aria-label="Zoom in"
        >
          <ZoomIn className="h-3.5 w-3.5" />
        </Button>
      </div>
    </div>
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-2 sm:p-4 backdrop-blur-xs"
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="flex h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900 select-none">
        {/* Protected In-App Viewer Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-950">
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
              <span className="inline-flex items-center gap-1 rounded bg-[#0b3a75] px-2 py-0.5 text-white">
                <Lock className="h-3 w-3" /> In-App Protected Lesson
              </span>
              {offlineEntry ? (
                <span className="inline-flex items-center gap-1 rounded bg-emerald-100 px-2 py-0.5 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-300">
                  <ShieldCheck className="h-3 w-3" /> Saved Offline in App
                </span>
              ) : null}
              {isOffline && (
                <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-2 py-0.5 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300">
                  <WifiOff className="h-3 w-3" /> Offline Mode
                </span>
              )}
              <span className="text-slate-500">
                {subjectName || 'Subject'} {className ? `· ${className}` : ''}
              </span>
            </div>
            <h2 className="truncate font-display text-base sm:text-lg font-bold text-slate-950 dark:text-white">
              {activeMaterial.title}
            </h2>
          </div>
          <Button size="sm" variant="outline" onClick={onClose}>
            <X className="h-4 w-4" /> Close Viewer
          </Button>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-5 space-y-5">
          {slides.length > 0 && currentSlide && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-950/40">
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={slideIdx <= 0}
                    onClick={() => {
                      setReplaying(false);
                      setVisibleStrokeCount(Infinity);
                      setSlideIdx((i) => Math.max(0, i - 1));
                    }}
                  >
                    <ChevronLeft className="h-3.5 w-3.5" /> Prev Slide
                  </Button>
                  <span className="font-mono font-semibold text-slate-700 dark:text-slate-200 tabular-nums">
                    Slide {slideIdx + 1} / {slides.length}
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={slideIdx >= slides.length - 1}
                    onClick={() => {
                      setReplaying(false);
                      setVisibleStrokeCount(Infinity);
                      setSlideIdx((i) => Math.min(slides.length - 1, i + 1));
                    }}
                  >
                    Next Slide <ChevronRight className="h-3.5 w-3.5" />
                  </Button>
                </div>

                {currentStrokes.length > 0 && (
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant={replaying ? 'gold' : 'primary'}
                      onClick={() => {
                        if (replaying) {
                          setReplaying(false);
                        } else {
                          startReplay();
                        }
                      }}
                    >
                      {replaying ? (
                        <>
                          <Pause className="h-3.5 w-3.5" /> Pause Teaching Replay
                        </>
                      ) : (
                        <>
                          <Play className="h-3.5 w-3.5" /> Replay Teacher Board ({currentStrokes.length} steps)
                        </>
                      )}
                    </Button>
                    {visibleStrokeCount < currentStrokes.length && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setReplaying(false);
                          setVisibleStrokeCount(Infinity);
                        }}
                      >
                        <RotateCcw className="h-3.5 w-3.5" /> Show Full Board
                      </Button>
                    )}
                  </div>
                )}
              </div>

              <div className="flex justify-center overflow-auto rounded-xl border border-slate-300 bg-slate-100 p-2 dark:border-slate-700 dark:bg-slate-950">
                <canvas
                  ref={canvasRef}
                  width={activeBoardDims.width}
                  height={activeBoardDims.height}
                  style={{ aspectRatio: `${activeBoardDims.width} / ${activeBoardDims.height}` }}
                  className="block max-h-[72vh] max-w-full w-auto h-auto rounded-md bg-white shadow-md"
                  onContextMenu={(e) => e.preventDefault()}
                />
              </div>

              {slides.length > 1 && (
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {slides.map((sl, idx) => (
                    <button
                      key={sl.id}
                      type="button"
                      onClick={() => {
                        setReplaying(false);
                        setVisibleStrokeCount(Infinity);
                        setSlideIdx(idx);
                      }}
                      className={`shrink-0 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                        idx === slideIdx
                          ? 'border-[#0b3a75] bg-[#0b3a75] text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                      }`}
                    >
                      {idx + 1}. {sl.title || `Slide ${idx + 1}`}
                    </button>
                  ))}
                </div>
              )}

              {currentSlide.notes && (
                <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3.5 text-xs text-slate-800 dark:border-sky-900 dark:bg-sky-950/30 dark:text-slate-200">
                  <div className="font-bold text-[#0b3a75] dark:text-sky-300 mb-1">Teacher Slide Notes</div>
                  <p className="whitespace-pre-wrap leading-relaxed">{currentSlide.notes}</p>
                </div>
              )}
            </div>
          )}

          {/* Attached File Protected In-App Display (Exact Aspect Ratio & Orientation Preserved) */}
          {hasAttachmentSource && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
                <span className="inline-flex items-center gap-1.5">
                  <FileText className="h-3.5 w-3.5 text-[#0b3a75] dark:text-sky-400" />
                  <span>Attached Lesson File: {attachName || 'Study Resource'}</span>
                </span>
                <span className="text-[11px] text-slate-500">Original Document Geometry · View-Only</span>
              </div>

              {attachmentLoading &&
                !pdfDoc &&
                !docxRendered &&
                !pptxData &&
                !spreadsheetData &&
                !structuredDoc &&
                !attachmentObjectUrl &&
                textPreview === null && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-10 text-center text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
                    Preparing original document pages safely inside EDUGAP...
                  </div>
                )}

              {attachmentError && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200">
                  {attachmentError}
                </div>
              )}

              {/* 1. PDF Native Canvas Reader (exact A4 landscape/portrait shape + crisp HiDPI) */}
              {isPdfAttach && pdfDoc && (
                <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-100 p-2.5 sm:p-3 dark:border-slate-800 dark:bg-slate-950">
                  {renderScaleToolbar(
                    <div className="flex items-center gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={pdfPage <= 1 || pdfRendering}
                        onClick={() => setPdfPage((p) => Math.max(1, p - 1))}
                      >
                        <ChevronLeft className="h-3.5 w-3.5" /> Prev
                      </Button>
                      <span className="font-mono font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                        Page {pdfPage} / {pdfPageCount}
                      </span>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={pdfPage >= pdfPageCount || pdfRendering}
                        onClick={() => setPdfPage((p) => Math.min(pdfPageCount, p + 1))}
                      >
                        Next <ChevronRight className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  )}

                  <div
                    ref={docViewportRef}
                    className="max-h-[70vh] overflow-auto rounded-lg bg-slate-200/80 p-2 sm:p-4 dark:bg-slate-900"
                  >
                    <canvas
                      ref={pdfCanvasRef}
                      onContextMenu={(e) => e.preventDefault()}
                      className="mx-auto block rounded-md bg-white shadow-lg"
                    />
                  </div>
                </div>
              )}

              {/* 2. Word (.docx) Geometry-Faithful Viewer */}
              {isDocxAttach && (
                <div
                  className={`space-y-2.5 rounded-xl border border-slate-200 bg-slate-100 p-2.5 sm:p-3 dark:border-slate-800 dark:bg-slate-950 ${
                    docxRendered ? '' : 'hidden'
                  }`}
                >
                  {docxRendered && renderScaleToolbar()}
                  <div ref={docxStyleRef} />
                  <div
                    ref={docViewportRef}
                    className="max-h-[70vh] overflow-auto rounded-lg bg-slate-200/80 p-2 sm:p-4 dark:bg-slate-900"
                  >
                    {docxNaturalSize && (
                      <div
                        className="mx-auto"
                        style={{
                          width: `${Math.round(docxNaturalSize.w * effectiveScale)}px`,
                          height: `${Math.round(docxNaturalSize.h * effectiveScale)}px`,
                          position: 'relative',
                        }}
                      >
                        <div
                          ref={docxHostRef}
                          style={{
                            width: `${docxNaturalSize.w}px`,
                            transform: `scale(${effectiveScale})`,
                            transformOrigin: 'top left',
                          }}
                        />
                      </div>
                    )}
                    {!docxNaturalSize && <div ref={docxHostRef} />}
                  </div>
                </div>
              )}

              {/* 3. PowerPoint (.pptx) Exact Coordinate Slide Viewer */}
              {isPptxAttach && pptxData && pptxData.slides.length > 0 && (
                <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-100 p-2.5 sm:p-3 dark:border-slate-800 dark:bg-slate-950">
                  {renderScaleToolbar(
                    <div className="flex items-center gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={pptxSlideIdx <= 0}
                        onClick={() => setPptxSlideIdx((i) => Math.max(0, i - 1))}
                      >
                        <ChevronLeft className="h-3.5 w-3.5" /> Prev
                      </Button>
                      <span className="font-mono font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                        Slide {pptxSlideIdx + 1} / {pptxData.slides.length}
                      </span>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={pptxSlideIdx >= pptxData.slides.length - 1}
                        onClick={() =>
                          setPptxSlideIdx((i) => Math.min(pptxData.slides.length - 1, i + 1))
                        }
                      >
                        Next <ChevronRight className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  )}

                  <div
                    ref={docViewportRef}
                    className="max-h-[70vh] overflow-auto rounded-lg bg-slate-200/80 p-2 sm:p-4 dark:bg-slate-900"
                  >
                    {(() => {
                      const activeSlide = pptxData.slides[pptxSlideIdx] || pptxData.slides[0];
                      const sw = pptxData.geometry.widthPx;
                      const sh = pptxData.geometry.heightPx;
                      return (
                        <div
                          className="mx-auto rounded-md shadow-xl overflow-hidden bg-white"
                          style={{
                            width: `${Math.round(sw * effectiveScale)}px`,
                            height: `${Math.round(sh * effectiveScale)}px`,
                            position: 'relative',
                          }}
                        >
                          <div
                            style={{
                              width: `${sw}px`,
                              height: `${sh}px`,
                              transform: `scale(${effectiveScale})`,
                              transformOrigin: 'top left',
                              position: 'relative',
                              backgroundColor: activeSlide.backgroundColor || '#ffffff',
                              overflow: 'hidden',
                            }}
                          >
                            {activeSlide.backgroundImageUrl && (
                              <img
                                src={activeSlide.backgroundImageUrl}
                                alt=""
                                draggable={false}
                                style={{
                                  position: 'absolute',
                                  inset: 0,
                                  width: '100%',
                                  height: '100%',
                                  objectFit: 'cover',
                                }}
                              />
                            )}
                            {activeSlide.elements.map((el, idx) => {
                              if (el.kind === 'image') {
                                return (
                                  <img
                                    key={idx}
                                    src={el.objectUrl}
                                    alt=""
                                    draggable={false}
                                    style={{
                                      position: 'absolute',
                                      left: `${el.x}px`,
                                      top: `${el.y}px`,
                                      width: `${el.w}px`,
                                      height: `${el.h}px`,
                                      objectFit: 'fill',
                                      transform: el.rotDeg ? `rotate(${el.rotDeg}deg)` : undefined,
                                    }}
                                  />
                                );
                              }
                              if (el.kind === 'table') {
                                return (
                                  <div
                                    key={idx}
                                    style={{
                                      position: 'absolute',
                                      left: `${el.x}px`,
                                      top: `${el.y}px`,
                                      width: `${el.w}px`,
                                      height: `${el.h}px`,
                                      overflow: 'hidden',
                                    }}
                                  >
                                    <table
                                      style={{
                                        width: '100%',
                                        borderCollapse: 'collapse',
                                        tableLayout: 'fixed',
                                      }}
                                    >
                                      <tbody>
                                        {el.rows.map((row, rIdx) => (
                                          <tr key={rIdx} style={{ height: `${row.heightPx}px` }}>
                                            {row.cells.map((cell, cIdx) => (
                                              <td
                                                key={cIdx}
                                                colSpan={cell.colSpan}
                                                rowSpan={cell.rowSpan}
                                                style={{
                                                  width: el.colWidthsPx[cIdx]
                                                    ? `${el.colWidthsPx[cIdx]}px`
                                                    : undefined,
                                                  backgroundColor: cell.fillColor || '#ffffff',
                                                  border: `1px solid ${cell.borderColor || '#cbd5e1'}`,
                                                  verticalAlign: cell.verticalAnchor,
                                                  padding: '4px 6px',
                                                }}
                                              >
                                                {cell.paragraphs.map((p, pIdx) => (
                                                  <div
                                                    key={pIdx}
                                                    style={{
                                                      textAlign: p.align,
                                                      lineHeight: 1.25,
                                                    }}
                                                  >
                                                    {p.bullet && (
                                                      <span style={{ fontSize: `${p.runs[0]?.fontSizePx || 13}px` }}>
                                                        {p.bullet}{' '}
                                                      </span>
                                                    )}
                                                    {p.runs.map((r, rI) => (
                                                      <span
                                                        key={rI}
                                                        style={{
                                                          fontFamily: r.fontFamily
                                                            ? `"${r.fontFamily}", Inter, sans-serif`
                                                            : undefined,
                                                          fontSize: `${r.fontSizePx}px`,
                                                          fontWeight: r.bold ? 700 : 400,
                                                          fontStyle: r.italic ? 'italic' : 'normal',
                                                          textDecoration: r.underline ? 'underline' : 'none',
                                                          color: r.color,
                                                          whiteSpace: 'pre-wrap',
                                                        }}
                                                      >
                                                        {r.text}
                                                      </span>
                                                    ))}
                                                  </div>
                                                ))}
                                              </td>
                                            ))}
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>
                                );
                              }
                              return (
                                <div
                                  key={idx}
                                  style={{
                                    position: 'absolute',
                                    left: `${el.x}px`,
                                    top: `${el.y}px`,
                                    width: `${el.w}px`,
                                    height: `${el.h}px`,
                                    backgroundColor: el.fillColor || 'transparent',
                                    border:
                                      el.borderColor && el.borderWidthPx > 0
                                        ? `${el.borderWidthPx}px solid ${el.borderColor}`
                                        : undefined,
                                    borderRadius: el.borderRadiusPx ? `${el.borderRadiusPx}px` : undefined,
                                    transform: el.rotDeg ? `rotate(${el.rotDeg}deg)` : undefined,
                                    padding: `${el.padding.top}px ${el.padding.right}px ${el.padding.bottom}px ${el.padding.left}px`,
                                    display: 'flex',
                                    flexDirection: 'column',
                                    justifyContent:
                                      el.verticalAnchor === 'middle'
                                        ? 'center'
                                        : el.verticalAnchor === 'bottom'
                                          ? 'flex-end'
                                          : 'flex-start',
                                    overflow: 'hidden',
                                    boxSizing: 'border-box',
                                  }}
                                >
                                  {el.paragraphs.map((p, pIdx) => (
                                    <div
                                      key={pIdx}
                                      style={{
                                        textAlign: p.align,
                                        marginTop: `${p.spaceBeforePx}px`,
                                        marginBottom: `${p.spaceAfterPx}px`,
                                        lineHeight: 1.26,
                                      }}
                                    >
                                      {p.bullet && (
                                        <span
                                          style={{
                                            fontSize: `${p.runs[0]?.fontSizePx || 18}px`,
                                            color: p.runs[0]?.color || '#0f172a',
                                          }}
                                        >
                                          {p.bullet}{' '}
                                        </span>
                                      )}
                                      {p.runs.map((r, rI) => (
                                        <span
                                          key={rI}
                                          style={{
                                            fontFamily: r.fontFamily
                                              ? `"${r.fontFamily}", Inter, sans-serif`
                                              : undefined,
                                            fontSize: `${r.fontSizePx}px`,
                                            fontWeight: r.bold ? 700 : 400,
                                            fontStyle: r.italic ? 'italic' : 'normal',
                                            textDecoration: r.underline ? 'underline' : 'none',
                                            color: r.color,
                                            whiteSpace: 'pre-wrap',
                                          }}
                                        >
                                          {r.text}
                                        </span>
                                      ))}
                                    </div>
                                  ))}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })()}
                  </div>

                  {pptxData.slides.length > 1 && (
                    <div className="flex gap-2 overflow-x-auto pb-1">
                      {pptxData.slides.map((sl, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setPptxSlideIdx(idx)}
                          className={`shrink-0 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                            idx === pptxSlideIdx
                              ? 'border-[#0b3a75] bg-[#0b3a75] text-white'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                          }`}
                        >
                          {idx + 1}. {sl.title}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* 4. Spreadsheets (.xlsx / .xls / .csv) Exact Sheet Columns & Landscape/Portrait Layout */}
              {isSpreadsheetAttach && spreadsheetData && currentSheet && (
                <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-100 p-2.5 sm:p-3 dark:border-slate-800 dark:bg-slate-950">
                  {renderScaleToolbar(
                    spreadsheetData.sheets.length > 1 ? (
                      <div className="flex flex-wrap gap-1">
                        {spreadsheetData.sheets.map((sh, idx) => (
                          <button
                            key={sh.name}
                            type="button"
                            onClick={() => setActiveSheetIdx(idx)}
                            className={`rounded px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                              idx === activeSheetIdx
                                ? 'bg-[#0b3a75] text-white'
                                : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200'
                            }`}
                          >
                            {sh.name}
                          </button>
                        ))}
                      </div>
                    ) : undefined
                  )}

                  <div
                    ref={docViewportRef}
                    className="max-h-[70vh] overflow-auto rounded-lg bg-slate-200/80 p-2 sm:p-4 dark:bg-slate-900"
                  >
                    <div
                      className="mx-auto"
                      style={{
                        width: `${Math.round(currentSheet.pageWidthPx * effectiveScale)}px`,
                        minHeight: `${Math.round(currentSheet.pageHeightPx * effectiveScale)}px`,
                        position: 'relative',
                      }}
                    >
                      <div
                        className="bg-white text-slate-900 shadow-lg rounded-sm p-6"
                        style={{
                          width: `${currentSheet.pageWidthPx}px`,
                          minHeight: `${currentSheet.pageHeightPx}px`,
                          transform: `scale(${effectiveScale})`,
                          transformOrigin: 'top left',
                          boxSizing: 'border-box',
                        }}
                      >
                        <div className="mb-3 flex items-center justify-between border-b border-slate-200 pb-2 text-xs text-slate-500">
                          <strong className="text-slate-900 text-sm">{currentSheet.name}</strong>
                          <span>
                            {currentSheet.orientation === 'landscape' ? 'Landscape Sheet' : 'Portrait Sheet'}
                          </span>
                        </div>
                        <table
                          className="border-collapse text-xs text-slate-800"
                          style={{ tableLayout: 'fixed', width: `${currentSheet.colWidthsPx.reduce((a, b) => a + b, 0)}px` }}
                        >
                          <colgroup>
                            {currentSheet.colWidthsPx.map((w, idx) => (
                              <col key={idx} style={{ width: `${w}px` }} />
                            ))}
                          </colgroup>
                          <tbody>
                            {currentSheet.rows.map((row, rIdx) => (
                              <tr key={rIdx} className={rIdx === 0 ? 'bg-slate-100 font-semibold' : 'odd:bg-white even:bg-slate-50/50'}>
                                {currentSheet.colWidthsPx.map((_, cIdx) => (
                                  <td
                                    key={cIdx}
                                    className="border border-slate-300 px-2 py-1.5 align-top whitespace-pre-wrap break-words"
                                  >
                                    {row[cIdx] ?? ''}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* 5. OpenDocument (.odt / .odp), Rich Text (.rtf), & Legacy Binary (.doc / .ppt) */}
              {structuredDoc && currentStructuredPage && (
                <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-100 p-2.5 sm:p-3 dark:border-slate-800 dark:bg-slate-950">
                  {structuredDoc.notice && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
                      {structuredDoc.notice}
                    </div>
                  )}
                  {renderScaleToolbar(
                    structuredDoc.pages.length > 1 ? (
                      <div className="flex items-center gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={structuredPageIdx <= 0}
                          onClick={() => setStructuredPageIdx((i) => Math.max(0, i - 1))}
                        >
                          <ChevronLeft className="h-3.5 w-3.5" /> Prev
                        </Button>
                        <span className="font-mono font-semibold tabular-nums">
                          Page {structuredPageIdx + 1} / {structuredDoc.pages.length}
                        </span>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={structuredPageIdx >= structuredDoc.pages.length - 1}
                          onClick={() =>
                            setStructuredPageIdx((i) =>
                              Math.min(structuredDoc.pages.length - 1, i + 1)
                            )
                          }
                        >
                          Next <ChevronRight className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    ) : undefined
                  )}

                  <div
                    ref={docViewportRef}
                    className="max-h-[70vh] overflow-auto rounded-lg bg-slate-200/80 p-2 sm:p-4 dark:bg-slate-900"
                  >
                    <div
                      className="mx-auto"
                      style={{
                        width: `${Math.round(currentStructuredPage.geometry.widthPx * effectiveScale)}px`,
                        minHeight: `${Math.round(currentStructuredPage.geometry.heightPx * effectiveScale)}px`,
                        position: 'relative',
                      }}
                    >
                      <div
                        className="bg-white text-slate-900 shadow-lg rounded-sm p-12 space-y-3"
                        style={{
                          width: `${currentStructuredPage.geometry.widthPx}px`,
                          minHeight: `${currentStructuredPage.geometry.heightPx}px`,
                          transform: `scale(${effectiveScale})`,
                          transformOrigin: 'top left',
                          boxSizing: 'border-box',
                        }}
                      >
                        {currentStructuredPage.title && (
                          <h3 className="text-lg font-bold text-[#0b3a75] border-b border-slate-200 pb-2">
                            {currentStructuredPage.title}
                          </h3>
                        )}
                        {currentStructuredPage.blocks.map((blk, bIdx) => {
                          if (blk.kind === 'heading') {
                            return (
                              <h4 key={bIdx} className="text-base font-bold text-slate-900 pt-1">
                                {blk.text}
                              </h4>
                            );
                          }
                          if (blk.kind === 'image' && blk.imageUrl) {
                            return (
                              <img
                                key={bIdx}
                                src={blk.imageUrl}
                                alt=""
                                draggable={false}
                                className="max-w-full h-auto rounded"
                              />
                            );
                          }
                          if (blk.kind === 'table' && blk.rows) {
                            return (
                              <table key={bIdx} className="w-full border-collapse text-xs">
                                <tbody>
                                  {blk.rows.map((r, rI) => (
                                    <tr key={rI}>
                                      {r.map((cell, cI) => (
                                        <td
                                          key={cI}
                                          className="border border-slate-300 px-2 py-1 align-top"
                                        >
                                          {cell}
                                        </td>
                                      ))}
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            );
                          }
                          return (
                            <p key={bIdx} className="text-sm leading-relaxed text-slate-800 whitespace-pre-wrap">
                              {blk.text}
                            </p>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* 6. Images (exact natural aspect ratio + Fit/Zoom) */}
              {isImageAttach && attachmentObjectUrl && (
                <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-100 p-2.5 sm:p-3 dark:border-slate-800 dark:bg-slate-950">
                  {renderScaleToolbar()}
                  <div
                    ref={docViewportRef}
                    className="max-h-[70vh] overflow-auto rounded-lg bg-slate-200/80 p-2 sm:p-4 dark:bg-slate-900"
                  >
                    <img
                      src={attachmentObjectUrl}
                      alt={attachName || activeMaterial.title}
                      draggable={false}
                      onLoad={(e) => {
                        const img = e.currentTarget;
                        if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                          setImageGeometry(
                            describeDocumentGeometry(img.naturalWidth, img.naturalHeight)
                          );
                        }
                      }}
                      onContextMenu={(e) => e.preventDefault()}
                      style={
                        imageGeometry
                          ? {
                              width: `${Math.round(
                                imageGeometry.widthPx *
                                  computeScaleForDoc(imageGeometry.widthPx, imageGeometry.heightPx)
                              )}px`,
                              height: 'auto',
                            }
                          : undefined
                      }
                      className="mx-auto block rounded-md bg-white shadow-md pointer-events-none"
                    />
                  </div>
                </div>
              )}

              {isVideoAttach && attachmentObjectUrl && (
                <video
                  src={attachmentObjectUrl}
                  controls
                  controlsList="nodownload"
                  disablePictureInPicture
                  onContextMenu={(e) => e.preventDefault()}
                  className="max-h-[64vh] w-full rounded-xl bg-black"
                />
              )}

              {isAudioAttach && attachmentObjectUrl && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950">
                  <audio
                    src={attachmentObjectUrl}
                    controls
                    controlsList="nodownload"
                    onContextMenu={(e) => e.preventDefault()}
                    className="w-full"
                  />
                </div>
              )}

              {textPreview !== null && (
                <pre className="max-h-[55vh] overflow-auto rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs font-mono text-slate-800 whitespace-pre-wrap dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200">
                  {textPreview}
                </pre>
              )}

              {!attachmentLoading &&
                !attachmentError &&
                !isImageAttach &&
                !isPdfAttach &&
                !isDocxAttach &&
                !isDocLegacyAttach &&
                !isPptxAttach &&
                !isPptLegacyAttach &&
                !isSpreadsheetAttach &&
                !isOdtAttach &&
                !isOdpAttach &&
                !isRtfAttach &&
                !isVideoAttach &&
                !isAudioAttach &&
                textPreview === null && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-xs text-amber-950 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200 space-y-1">
                    <div className="font-bold">Protected Lesson File ({attachName})</div>
                    <p>
                      This file is stored securely inside EDUGAP. Supported document preview formats include PDF, Word (.docx, .doc, .odt, .rtf), PowerPoint (.pptx, .ppt, .odp), Excel (.xlsx, .xls, .csv), Images, Audio, and Video.
                    </p>
                  </div>
                )}
            </div>
          )}

          {/* Lesson Summary / Recorded Notes */}
          {(activeMaterial.description || activeMaterial.recordedTeaching?.summaryNotes) && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs space-y-2 dark:border-slate-800 dark:bg-slate-950/50">
              <div className="flex flex-wrap items-center justify-between gap-2 text-slate-500">
                <strong className="text-slate-900 dark:text-white">Lesson Description &amp; Teaching Summary</strong>
                <span>
                  Teacher: {activeMaterial.recordedTeaching?.teacherName || activeMaterial.createdBy} ·{' '}
                  {formatDate(activeMaterial.recordedTeaching?.savedAt || activeMaterial.createdAt)}
                </span>
              </div>
              {activeMaterial.description && (
                <p className="text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                  {activeMaterial.description}
                </p>
              )}
              {activeMaterial.recordedTeaching?.summaryNotes && (
                <div className="border-t border-slate-200 pt-2 dark:border-slate-800">
                  <div className="font-semibold text-emerald-800 dark:text-emerald-300 mb-0.5">
                    Saved Class Takeaways:
                  </div>
                  <p className="text-slate-700 dark:text-slate-300 whitespace-pre-wrap">
                    {activeMaterial.recordedTeaching.summaryNotes}
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
