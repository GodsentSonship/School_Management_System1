import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  Eraser,
  ExternalLink,
  FileText,
  Hand,
  Highlighter,
  ImagePlus,
  Layers,
  MessageSquare,
  Minus,
  MousePointer,
  PenTool,
  Plus,
  Save,
  Send,
  Square,
  Trash2,
  Type,
  Undo2,
  Users,
  Video,
  X,
} from 'lucide-react';
import type { BoardStroke, ClassroomSlide, LearningMaterial } from '../../types/edugap';
import { buildApiUrl, getSupabaseAccessToken, safeReadJsonOrNull } from '../../lib/supabase';
import {
  convertPdfToSlidePages,
  fetchProtectedMaterialBlob,
} from '../../lib/pdfCanvasRenderer';
import { convertPptxToSlideImageFiles } from '../../lib/officeDocumentRenderer';
import { saveTeacherBoardLesson, uploadTeacherMaterialFile } from '../../services/edugapService';
import { Button, Input } from '../ui/Primitives';
import {
  drawBoardStroke,
  renderBoardBackdropAndSlide,
  resolveSlideBoardDimensions,
} from './boardRenderer';

interface ParticipantInfo {
  uid: string;
  displayName: string;
  role: 'teacher' | 'student';
  handRaised: boolean;
  canDraw: boolean;
  joinedAt: string;
}

interface ClassroomChatMessage {
  id: string;
  uid: string;
  senderName: string;
  senderRole: 'teacher' | 'student';
  text: string;
  createdAt: string;
}

interface LivePollState {
  id: string;
  question: string;
  options: string[];
  votes: Record<string, number>;
  createdAt: string;
}

type BoardTool = BoardStroke['tool'] | 'laser';

interface LiveClassroomBoardModalProps {
  open: boolean;
  onClose: () => void;
  schoolId: string;
  material: LearningMaterial | null;
  availableSlideDecks?: LearningMaterial[];
  subjectName?: string;
  className?: string;
  initialRole?: 'teacher' | 'student';
  onMaterialSaved?: (updated: LearningMaterial) => void;
}

const BOARD_COLORS = ['#0f172a', '#0b3a75', '#dc2626', '#059669', '#d97706', '#7c3aed'];

function buildLocalFallbackSlides(material: LearningMaterial | null): ClassroomSlide[] {
  if (!material) return [];
  if (material.recordedTeaching?.slides?.length) {
    return material.recordedTeaching.slides;
  }
  if (material.slides?.length) {
    return material.slides;
  }
  const isImageAttach =
    Boolean(material.attachmentUrl) &&
    (Boolean(material.attachmentMime?.startsWith('image/')) ||
      /\.(png|jpe?g|webp)$/i.test(material.attachmentName || material.attachmentUrl || ''));
  if (isImageAttach && material.attachmentUrl) {
    return [
      {
        id: 'board-1',
        title: material.title,
        imageUrl: material.attachmentUrl,
        notes: material.description,
        strokes: [],
      },
    ];
  }
  return [
    {
      id: 'board-1',
      title: `${material.title} · Board 1`,
      bodyText: material.description || undefined,
      strokes: [],
    },
  ];
}

export const LiveClassroomBoardModal: React.FC<LiveClassroomBoardModalProps> = ({
  open,
  onClose,
  schoolId,
  material,
  availableSlideDecks = [],
  subjectName,
  className,
  initialRole = 'student',
  onMaterialSaved,
}) => {
  const [connStatus, setConnStatus] = useState<'connecting' | 'live' | 'reconnecting' | 'error'>(
    'connecting'
  );
  const [syncTransport, setSyncTransport] = useState<'ws' | 'http'>('ws');
  const [connError, setConnError] = useState('');
  const [selfUid, setSelfUid] = useState('');
  const [selfRole, setSelfRole] = useState<'teacher' | 'student'>(initialRole);
  const [selfName, setSelfName] = useState('');

  const [slides, setSlides] = useState<ClassroomSlide[]>([]);
  const [currentSlideIdx, setCurrentSlideIdx] = useState(0);
  const [allowClassDraw, setAllowClassDraw] = useState(false);
  const [participants, setParticipants] = useState<ParticipantInfo[]>([]);
  const [messages, setMessages] = useState<ClassroomChatMessage[]>([]);
  const [activePoll, setActivePoll] = useState<LivePollState | null>(null);

  const [activeTool, setActiveTool] = useState<BoardTool>('pen');
  const [brushColor, setBrushColor] = useState('#0f172a');
  const [brushSize, setBrushSize] = useState(4);
  const [sideTab, setSideTab] = useState<'chat' | 'people' | 'poll'>('chat');
  const [chatDraft, setChatDraft] = useState('');

  const [pendingTextPt, setPendingTextPt] = useState<{ x: number; y: number } | null>(null);
  const [textInputVal, setTextInputVal] = useState('');

  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOpt1, setPollOpt1] = useState('');
  const [pollOpt2, setPollOpt2] = useState('');
  const [pollOpt3, setPollOpt3] = useState('');

  const [savingBoard, setSavingBoard] = useState(false);
  const [saveNotice, setSaveNotice] = useState('');
  const [uploadingSlideImg, setUploadingSlideImg] = useState(false);
  const [showDeckImport, setShowDeckImport] = useState(false);

  const [laserPos, setLaserPos] = useState<{ x: number; y: number; active: boolean }>({
    x: 0,
    y: 0,
    active: false,
  });

  const wsRef = useRef<WebSocket | null>(null);
  const transportModeRef = useRef<'ws' | 'http'>('ws');
  const httpPollTimerRef = useRef<number | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const loadedImagesRef = useRef<Record<string, HTMLImageElement>>({});
  const loadingSlideUrlsRef = useRef<Record<string, string>>({});
  const objectUrlsToRevokeRef = useRef<string[]>([]);
  const drawingRef = useRef(false);
  const activeStrokeRef = useRef<BoardStroke | null>(null);
  const lastLaserSentRef = useRef(0);

  const selfParticipant = participants.find((p) => p.uid === selfUid);
  const canDraw =
    selfRole === 'teacher' || allowClassDraw || Boolean(selfParticipant?.canDraw);
  const selfHandRaised = Boolean(selfParticipant?.handRaised);
  const raisedHandsCount = participants.filter((p) => p.handRaised).length;

  const isAttachedPdf = Boolean(
    material?.attachmentUrl &&
      (material.attachmentMime === 'application/pdf' ||
        /\.pdf$/i.test(material.attachmentName || material.attachmentUrl || ''))
  );
  const isAttachedPptx = Boolean(
    material?.attachmentUrl &&
      (material.attachmentMime ===
        'application/vnd.openxmlformats-officedocument.presentationml.presentation' ||
        /\.pptx$/i.test(material.attachmentName || material.attachmentUrl || ''))
  );

  const applyServerSyncPayload = useCallback((msg: Record<string, unknown>) => {
    setConnStatus('live');
    setConnError('');
    setSelfUid(String(msg.uid || ''));
    setSelfRole(msg.role === 'teacher' ? 'teacher' : 'student');
    setSelfName(String(msg.displayName || 'Participant'));
    if (Array.isArray(msg.slides) && msg.slides.length > 0) {
      setSlides(msg.slides as ClassroomSlide[]);
    }
    setCurrentSlideIdx(Number(msg.currentSlideIndex || 0));
    setAllowClassDraw(Boolean(msg.allowClassDraw));
    setParticipants(
      Array.isArray(msg.participants) ? (msg.participants as ParticipantInfo[]) : []
    );
    setMessages(
      Array.isArray(msg.messages) ? (msg.messages as ClassroomChatMessage[]) : []
    );
    setActivePoll((msg.activePoll as LivePollState | null) || null);
    if (msg.laser && typeof msg.laser === 'object') {
      const l = msg.laser as { x?: number; y?: number; active?: boolean };
      setLaserPos({
        x: Number(l.x || 0),
        y: Number(l.y || 0),
        active: Boolean(l.active),
      });
    }
  }, []);

  const sendHttpAction = useCallback(
    async (payload: Record<string, unknown>) => {
      if (!material?.id || !schoolId) return;
      const token = await getSupabaseAccessToken();
      if (!token) return;
      try {
        const res = await fetch(
          buildApiUrl(`/api/classroom/${encodeURIComponent(schoolId)}/${encodeURIComponent(material.id)}/action`),
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify(payload),
          }
        );
        if (res.ok) {
          const data = await safeReadJsonOrNull<{ state?: Record<string, unknown> }>(res);
          if (data?.state && payload.type !== 'board:laser') {
            applyServerSyncPayload(data.state);
          }
        }
      } catch {
        // Retry on next poll
      }
    },
    [material?.id, schoolId, applyServerSyncPayload]
  );

  const sendAction = useCallback(
    (payload: Record<string, unknown>) => {
      const sock = wsRef.current;
      if (transportModeRef.current === 'ws' && sock && sock.readyState === WebSocket.OPEN) {
        sock.send(JSON.stringify(payload));
        return;
      }
      void sendHttpAction(payload);
    },
    [sendHttpAction]
  );

  // Connect WebSocket with automatic HTTP Live Sync fallback if proxy blocks WebSockets
  useEffect(() => {
    if (!open || !material?.id || !schoolId) return;

    let cancelled = false;
    let wsAttempts = 0;
    let wsAuthReceived = false;

    setSelfRole(initialRole);
    setSlides(buildLocalFallbackSlides(material));
    setCurrentSlideIdx(0);
    setConnStatus('connecting');
    setConnError('');
    transportModeRef.current = 'ws';
    setSyncTransport('ws');

    const startHttpSyncFallback = async () => {
      if (cancelled) return;
      transportModeRef.current = 'http';
      setSyncTransport('http');

      const pollOnce = async () => {
        if (cancelled) return;
        const token = await getSupabaseAccessToken();
        if (!token || cancelled) return;
        try {
          const res = await fetch(
            buildApiUrl(`/api/classroom/${encodeURIComponent(schoolId)}/${encodeURIComponent(material.id)}/sync`),
            {
              headers: { Authorization: `Bearer ${token}` },
            }
          );
          if (cancelled) return;
          if (res.status === 403 || res.status === 404) {
            const errBody = await safeReadJsonOrNull<{ error?: string }>(res);
            setConnStatus('error');
            setConnError(errBody?.error || 'Access denied to this live classroom.');
            return;
          }
          if (res.ok) {
            const state = await safeReadJsonOrNull<Record<string, unknown>>(res);
            if (state && !drawingRef.current) {
              applyServerSyncPayload(state);
            } else if (state) {
              setConnStatus('live');
            }
          }
        } catch {
          // Keep active local view and retry
        }
      };

      await pollOnce();
      if (httpPollTimerRef.current !== null) {
        window.clearInterval(httpPollTimerRef.current);
      }
      httpPollTimerRef.current = window.setInterval(() => {
        void pollOnce();
      }, 1300);
    };

    const connectWs = async () => {
      if (cancelled) return;
      setConnStatus(wsAttempts === 0 ? 'connecting' : 'reconnecting');

      const token = await getSupabaseAccessToken();
      if (cancelled) return;
      if (!token) {
        setConnStatus('error');
        setConnError('Authentication session missing. Sign in again to join the live classroom.');
        return;
      }

      const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      let ws: WebSocket;
      try {
        ws = new WebSocket(`${wsProto}//${window.location.host}/ws/classroom`);
      } catch {
        void startHttpSyncFallback();
        return;
      }
      wsRef.current = ws;

      const wsFallbackGuard = window.setTimeout(() => {
        if (!wsAuthReceived && !cancelled) {
          try {
            ws.close();
          } catch {
            // Ignore
          }
          void startHttpSyncFallback();
        }
      }, 3200);

      ws.onopen = () => {
        wsAttempts = 0;
        ws.send(
          JSON.stringify({
            type: 'auth',
            token,
            schoolId,
            materialId: material.id,
          })
        );
      };

      ws.onmessage = (event) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(event.data || '{}')) as Record<string, unknown>;
        } catch {
          return;
        }
        const mType = String(msg.type || '');

        if (mType === 'error') {
          window.clearTimeout(wsFallbackGuard);
          setConnStatus('error');
          setConnError(String(msg.message || 'Classroom connection error.'));
          return;
        }

        if (mType === 'state:sync') {
          window.clearTimeout(wsFallbackGuard);
          wsAuthReceived = true;
          transportModeRef.current = 'ws';
          setSyncTransport('ws');
          if (httpPollTimerRef.current !== null) {
            window.clearInterval(httpPollTimerRef.current);
            httpPollTimerRef.current = null;
          }
          applyServerSyncPayload(msg);
          return;
        }

        if (mType === 'participants:update') {
          setParticipants(
            Array.isArray(msg.participants) ? (msg.participants as ParticipantInfo[]) : []
          );
          if (typeof msg.allowClassDraw === 'boolean') {
            setAllowClassDraw(msg.allowClassDraw);
          }
          return;
        }

        if (mType === 'board:stroke_add') {
          const sIdx = Number(msg.slideIndex);
          const stroke = msg.stroke as BoardStroke | undefined;
          if (!stroke) return;
          setSlides((prev) =>
            prev.map((sl, idx) => {
              if (idx !== sIdx) return sl;
              const existing = sl.strokes || [];
              if (existing.some((x) => x.id === stroke.id)) return sl;
              return { ...sl, strokes: [...existing, stroke] };
            })
          );
          return;
        }

        if (mType === 'board:slide_strokes') {
          const sIdx = Number(msg.slideIndex);
          const nextStrokes = Array.isArray(msg.strokes) ? (msg.strokes as BoardStroke[]) : [];
          setSlides((prev) =>
            prev.map((sl, idx) => (idx === sIdx ? { ...sl, strokes: nextStrokes } : sl))
          );
          return;
        }

        if (mType === 'board:slide_change') {
          setCurrentSlideIdx(Number(msg.slideIndex || 0));
          return;
        }

        if (mType === 'board:slides_sync') {
          const nextSlides = Array.isArray(msg.slides) ? (msg.slides as ClassroomSlide[]) : [];
          setSlides(nextSlides);
          setCurrentSlideIdx(Number(msg.currentSlideIndex || 0));
          return;
        }

        if (mType === 'board:laser') {
          setLaserPos({
            x: Number(msg.x || 0),
            y: Number(msg.y || 0),
            active: Boolean(msg.active),
          });
          return;
        }

        if (mType === 'chat:message' && msg.message) {
          const chatMsg = msg.message as ClassroomChatMessage;
          setMessages((prev) =>
            prev.some((m) => m.id === chatMsg.id) ? prev : [...prev.slice(-119), chatMsg]
          );
          return;
        }

        if (mType === 'poll:update') {
          setActivePoll((msg.activePoll as LivePollState | null) || null);
          return;
        }

        if (mType === 'board:saved_notice') {
          setSaveNotice(
            `Lesson saved by ${String(msg.teacherName || 'Teacher')} — now available for students to save offline in-app.`
          );
        }
      };

      ws.onerror = () => {
        // Fallback handled in onclose or wsFallbackGuard
      };

      ws.onclose = (ev) => {
        window.clearTimeout(wsFallbackGuard);
        if (cancelled) return;
        if (ev.code === 4003 || ev.code === 4004) {
          setConnStatus('error');
          return;
        }
        wsAttempts += 1;
        if (!wsAuthReceived || wsAttempts >= 2) {
          void startHttpSyncFallback();
          return;
        }
        const delay = Math.min(4000, 1000 * wsAttempts);
        setConnStatus('reconnecting');
        reconnectTimerRef.current = window.setTimeout(() => {
          void connectWs();
        }, delay);
      };
    };

    void connectWs();

    return () => {
      cancelled = true;
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
      }
      if (httpPollTimerRef.current !== null) {
        window.clearInterval(httpPollTimerRef.current);
      }
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      objectUrlsToRevokeRef.current.forEach((u) => URL.revokeObjectURL(u));
      objectUrlsToRevokeRef.current = [];
      loadedImagesRef.current = {};
      loadingSlideUrlsRef.current = {};
      setSaveNotice('');
      setPendingTextPt(null);
    };
  }, [open, material?.id, schoolId, initialRole, applyServerSyncPayload]);

  const currentSlide = slides[currentSlideIdx];
  const currentSlideImg = currentSlide?.id ? loadedImagesRef.current[currentSlide.id] || null : null;
  const activeBoardDims = resolveSlideBoardDimensions(currentSlide, currentSlideImg);

  // Redraw board whenever slide or strokes update using exact slide orientation/aspect ratio
  const redrawCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const img = currentSlide?.id ? loadedImagesRef.current[currentSlide.id] || null : null;
    const dims = resolveSlideBoardDimensions(currentSlide, img);
    if (canvas.width !== dims.width || canvas.height !== dims.height) {
      canvas.width = dims.width;
      canvas.height = dims.height;
    }
    renderBoardBackdropAndSlide(ctx, currentSlide, img, true, dims.width, dims.height);
    const strokes = currentSlide?.strokes || [];
    for (const s of strokes) {
      drawBoardStroke(ctx, s);
    }
    if (activeStrokeRef.current) {
      drawBoardStroke(ctx, activeStrokeRef.current);
    }
  }, [currentSlide]);

  // Preload slide images safely via same-origin proxy (never fails on CORS)
  useEffect(() => {
    if (!open || !material) return;
    let cancelled = false;

    slides.forEach((sl) => {
      if (!sl.imageUrl) return;
      if (loadedImagesRef.current[sl.id] && loadingSlideUrlsRef.current[sl.id] === sl.imageUrl) {
        return;
      }
      if (loadingSlideUrlsRef.current[sl.id] === sl.imageUrl) return;
      loadingSlideUrlsRef.current[sl.id] = sl.imageUrl;

      const loadSlideImg = async () => {
        let imgSrc = sl.imageUrl || '';
        try {
          const blob = await fetchProtectedMaterialBlob({
            url: imgSrc,
            schoolId,
            materialId: material.id,
          });
          if (cancelled) return;
          const objUrl = URL.createObjectURL(blob);
          objectUrlsToRevokeRef.current.push(objUrl);
          imgSrc = objUrl;
        } catch {
          // Fallback to direct URL without crossOrigin taint barrier
        }
        if (cancelled) return;
        const img = new Image();
        img.onload = () => {
          if (cancelled) return;
          loadedImagesRef.current[sl.id] = img;
          redrawCanvas();
        };
        img.src = imgSrc;
      };
      void loadSlideImg();
    });

    redrawCanvas();
  }, [open, slides, currentSlideIdx, redrawCanvas, schoolId, material]);

  const getBoardCoords = (e: React.PointerEvent<HTMLCanvasElement>): { x: number; y: number } => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = activeBoardDims.width / Math.max(1, rect.width);
    const scaleY = activeBoardDims.height / Math.max(1, rect.height);
    return {
      x: Math.min(activeBoardDims.width, Math.max(0, (e.clientX - rect.left) * scaleX)),
      y: Math.min(activeBoardDims.height, Math.max(0, (e.clientY - rect.top) * scaleY)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!open || connStatus === 'error') return;
    const pt = getBoardCoords(e);

    if (activeTool === 'laser') {
      if (selfRole !== 'teacher') return;
      drawingRef.current = true;
      setLaserPos({ ...pt, active: true });
      sendAction({ type: 'board:laser', ...pt, active: true });
      return;
    }

    if (!canDraw) return;

    if (activeTool === 'text') {
      setPendingTextPt(pt);
      setTextInputVal('');
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    activeStrokeRef.current = {
      id: `st_${(selfUid || 'u').slice(0, 6)}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      authorUid: selfUid,
      authorName: selfName || (selfRole === 'teacher' ? 'Teacher' : 'Student'),
      tool: activeTool,
      color: brushColor,
      size: brushSize,
      points: [pt],
      createdAt: new Date().toISOString(),
    };
    redrawCanvas();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const pt = getBoardCoords(e);

    if (activeTool === 'laser') {
      if (selfRole !== 'teacher') return;
      setLaserPos({ ...pt, active: true });
      const now = Date.now();
      if (now - lastLaserSentRef.current > 65) {
        lastLaserSentRef.current = now;
        sendAction({ type: 'board:laser', ...pt, active: true });
      }
      return;
    }

    const stroke = activeStrokeRef.current;
    if (!stroke) return;

    if (stroke.tool === 'line' || stroke.tool === 'rect' || stroke.tool === 'circle') {
      stroke.points = [stroke.points[0], pt];
    } else {
      const lastPt = stroke.points[stroke.points.length - 1];
      if (!lastPt || Math.hypot(pt.x - lastPt.x, pt.y - lastPt.y) >= 2.5) {
        stroke.points.push(pt);
      }
    }
    redrawCanvas();
  };

  const finishStroke = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;

    if (activeTool === 'laser') {
      if (selfRole === 'teacher') {
        setLaserPos((p) => ({ ...p, active: false }));
        sendAction({ type: 'board:laser', x: 0, y: 0, active: false });
      }
      return;
    }

    const stroke = activeStrokeRef.current;
    activeStrokeRef.current = null;
    if (!stroke || stroke.points.length === 0) return;

    setSlides((prev) =>
      prev.map((sl, idx) =>
        idx === currentSlideIdx
          ? { ...sl, strokes: [...(sl.strokes || []), stroke] }
          : sl
      )
    );
    sendAction({
      type: 'board:stroke_add',
      slideIndex: currentSlideIdx,
      stroke,
    });
  };

  const handleCommitBoardText = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingTextPt || !textInputVal.trim() || !canDraw) return;
    const stroke: BoardStroke = {
      id: `txt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      authorUid: selfUid,
      authorName: selfName || 'Participant',
      tool: 'text',
      color: brushColor,
      size: Math.max(4, brushSize),
      points: [pendingTextPt],
      text: textInputVal.trim().slice(0, 300),
      createdAt: new Date().toISOString(),
    };
    setSlides((prev) =>
      prev.map((sl, idx) =>
        idx === currentSlideIdx
          ? { ...sl, strokes: [...(sl.strokes || []), stroke] }
          : sl
      )
    );
    sendAction({ type: 'board:stroke_add', slideIndex: currentSlideIdx, stroke });
    setPendingTextPt(null);
    setTextInputVal('');
  };

  // Upload image, PDF, or PowerPoint (.pptx) presentation (preserves exact page orientation & shape!)
  const handleUploadSlideOrPdf = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || selfRole !== 'teacher' || !material) return;
    setUploadingSlideImg(true);
    setSaveNotice('');
    try {
      const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
      const isPptx =
        file.type ===
          'application/vnd.openxmlformats-officedocument.presentationml.presentation' ||
        /\.pptx$/i.test(file.name);

      if (isPdf || isPptx) {
        const baseName = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'Presentation';
        let pageEntries: { file: File; width: number; height: number }[] = [];
        if (isPdf) {
          pageEntries = await convertPdfToSlidePages({
            fileOrBlob: file,
            baseTitle: baseName,
            maxPages: 25,
          });
        } else {
          const pptRes = await convertPptxToSlideImageFiles({
            blob: file,
            baseTitle: baseName,
            maxSlides: 30,
          });
          pageEntries = pptRes.files.map((f) => ({
            file: f,
            width: pptRes.width,
            height: pptRes.height,
          }));
        }

        if (pageEntries.length === 0) {
          throw new Error(`Could not extract slides from this ${isPptx ? 'PowerPoint' : 'PDF'} file.`);
        }
        const addedSlides: ClassroomSlide[] = [];
        for (let i = 0; i < pageEntries.length; i++) {
          const entry = pageEntries[i];
          const uploaded = await uploadTeacherMaterialFile({
            schoolId,
            classId: material.classId,
            file: entry.file,
          });
          addedSlides.push({
            id: `${isPptx ? 'pptx' : 'pdf'}_${Date.now()}_${i}`,
            title: `${baseName} · ${isPptx ? 'Slide' : 'Page'} ${i + 1}`,
            imageUrl: uploaded.attachmentUrl,
            width: entry.width,
            height: entry.height,
            strokes: [],
          });
        }
        const onlyEmptyPlaceholder =
          slides.length === 1 && !slides[0].imageUrl && (!slides[0].strokes || slides[0].strokes.length === 0);
        const merged = onlyEmptyPlaceholder ? addedSlides : [...slides, ...addedSlides];
        const targetIdx = onlyEmptyPlaceholder ? 0 : slides.length;
        setSlides(merged);
        setCurrentSlideIdx(targetIdx);
        sendAction({ type: 'board:slides_sync', slides: merged, currentSlideIndex: targetIdx });
        setSaveNotice(
          `Loaded ${addedSlides.length} ${isPptx ? 'PowerPoint slide' : 'PDF page'}${addedSlides.length === 1 ? '' : 's'} onto the live board!`
        );
      } else {
        const uploaded = await uploadTeacherMaterialFile({
          schoolId,
          classId: material.classId,
          file,
        });
        const newSlide: ClassroomSlide = {
          id: `slide_${Date.now()}`,
          title: file.name.replace(/\.[^.]+$/, '').slice(0, 80) || `Slide ${slides.length + 1}`,
          imageUrl: uploaded.attachmentUrl,
          strokes: [],
        };
        setSlides((prev) => [...prev, newSlide]);
        setCurrentSlideIdx(slides.length);
        sendAction({ type: 'board:slide_add', slide: newSlide });
        setSaveNotice(`Added slide "${newSlide.title}" live to the board.`);
      }
    } catch (err) {
      setSaveNotice(err instanceof Error ? err.message : 'Unable to upload presentation slide.');
    } finally {
      setUploadingSlideImg(false);
      e.target.value = '';
    }
  };

  const handleLoadAttachedPdfToBoard = async () => {
    if (selfRole !== 'teacher' || !material?.attachmentUrl) return;
    setUploadingSlideImg(true);
    setSaveNotice('');
    try {
      const fileBlob = await fetchProtectedMaterialBlob({
        url: material.attachmentUrl,
        schoolId,
        materialId: material.id,
      });
      const baseName = material.title || 'Lesson';
      let pageEntries: { file: File; width: number; height: number }[] = [];
      if (isAttachedPptx) {
        const pptRes = await convertPptxToSlideImageFiles({
          blob: fileBlob,
          baseTitle: baseName,
          maxSlides: 30,
        });
        pageEntries = pptRes.files.map((f) => ({
          file: f,
          width: pptRes.width,
          height: pptRes.height,
        }));
      } else {
        pageEntries = await convertPdfToSlidePages({
          fileOrBlob: fileBlob,
          baseTitle: baseName,
          maxPages: 25,
        });
      }

      if (pageEntries.length === 0) {
        throw new Error('No pages or slides found inside this document.');
      }
      const addedSlides: ClassroomSlide[] = [];
      for (let i = 0; i < pageEntries.length; i++) {
        const entry = pageEntries[i];
        const uploaded = await uploadTeacherMaterialFile({
          schoolId,
          classId: material.classId,
          file: entry.file,
        });
        addedSlides.push({
          id: `att_${Date.now()}_${i}`,
          title: `${baseName} · ${isAttachedPptx ? 'Slide' : 'Page'} ${i + 1}`,
          imageUrl: uploaded.attachmentUrl,
          width: entry.width,
          height: entry.height,
          strokes: [],
        });
      }
      const onlyEmptyPlaceholder =
        slides.length === 1 && !slides[0].imageUrl && (!slides[0].strokes || slides[0].strokes.length === 0);
      const merged = onlyEmptyPlaceholder ? addedSlides : [...slides, ...addedSlides];
      const targetIdx = onlyEmptyPlaceholder ? 0 : slides.length;
      setSlides(merged);
      setCurrentSlideIdx(targetIdx);
      sendAction({ type: 'board:slides_sync', slides: merged, currentSlideIndex: targetIdx });
      setSaveNotice(`Presenting ${addedSlides.length} original-layout page${addedSlides.length === 1 ? '' : 's'} live on the board!`);
    } catch (err) {
      setSaveNotice(err instanceof Error ? err.message : 'Unable to load attached document onto live board.');
    } finally {
      setUploadingSlideImg(false);
    }
  };

  const handleImportDeck = (deck: LearningMaterial) => {
    if (selfRole !== 'teacher') return;
    const importedSlides: ClassroomSlide[] =
      deck.recordedTeaching?.slides?.length
        ? deck.recordedTeaching.slides
        : deck.slides?.length
          ? deck.slides
          : deck.attachmentUrl && /\.(png|jpe?g|webp)$/i.test(deck.attachmentName || '')
            ? [{ id: `imp_${deck.id}`, title: deck.title, imageUrl: deck.attachmentUrl, strokes: [] }]
            : [{ id: `imp_${deck.id}`, title: deck.title, bodyText: deck.description, strokes: [] }];

    const onlyEmptyPlaceholder =
      slides.length === 1 && !slides[0].imageUrl && (!slides[0].strokes || slides[0].strokes.length === 0);
    const tagged = importedSlides.map((s, idx) => ({ ...s, id: `${s.id}_${Date.now()}_${idx}` }));
    const merged = onlyEmptyPlaceholder ? tagged : [...slides, ...tagged];
    const nextIdx = onlyEmptyPlaceholder ? 0 : slides.length;
    setSlides(merged);
    setCurrentSlideIdx(nextIdx);
    sendAction({ type: 'board:slides_sync', slides: merged, currentSlideIndex: nextIdx });
    setShowDeckImport(false);
    setSaveNotice(`Loaded "${deck.title}" (${importedSlides.length} slide${importedSlides.length === 1 ? '' : 's'}) onto the live board.`);
  };

  const handleSaveTeachingForOffline = async () => {
    if (selfRole !== 'teacher' || !material) return;
    setSavingBoard(true);
    setSaveNotice('');
    try {
      const updated = await saveTeacherBoardLesson({
        schoolId,
        materialId: material.id,
        slides,
        summaryNotes: `Recorded interactive board lesson (${slides.length} slide${slides.length === 1 ? '' : 's'}).`,
      });
      onMaterialSaved?.(updated);
      sendAction({ type: 'board:saved_notice' });
      setSaveNotice('Saved teaching board & slides! Students can now save this lesson for offline in-app viewing.');
    } catch (err) {
      setSaveNotice(err instanceof Error ? err.message : 'Unable to save board lesson.');
    } finally {
      setSavingBoard(false);
    }
  };

  const sortedParticipants = useMemo(() => {
    return [...participants].sort((a, b) => {
      if (a.role !== b.role) return a.role === 'teacher' ? -1 : 1;
      if (a.handRaised !== b.handRaised) return a.handRaised ? -1 : 1;
      return a.displayName.localeCompare(b.displayName);
    });
  }, [participants]);

  if (!open || !material) return null;

  const totalVotes = activePoll ? Object.keys(activePoll.votes).length : 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-1.5 sm:p-3 backdrop-blur-xs">
      <div className="flex h-[96vh] w-full max-w-[1440px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* Top Classroom Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3 sm:px-5 py-2.5 dark:border-slate-800 dark:bg-slate-950">
          <div className="min-w-0 flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#0b3a75] text-white">
              <PenTool className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
                <span
                  className={`rounded px-2 py-0.5 ${
                    connStatus === 'live'
                      ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-300'
                      : connStatus === 'error'
                        ? 'bg-rose-100 text-rose-900 dark:bg-rose-950/60 dark:text-rose-300'
                        : 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300'
                  }`}
                >
                  {connStatus === 'live'
                    ? syncTransport === 'http'
                      ? 'Live Presentation (Synced)'
                      : 'Live Interactive Board'
                    : connStatus === 'reconnecting'
                      ? 'Reconnecting...'
                      : connStatus === 'error'
                        ? 'Connection Issue'
                        : 'Connecting...'}
                </span>
                <span className="text-slate-500 truncate">
                  {subjectName || 'Subject'} {className ? `· ${className}` : ''}
                </span>
                <span className="font-mono text-slate-600 dark:text-slate-300">
                  {participants.length} in room
                </span>
              </div>
              <h2 className="truncate font-display text-sm sm:text-base font-bold text-slate-950 dark:text-white">
                {material.title}
              </h2>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {selfRole === 'teacher' &&
              (isAttachedPdf || isAttachedPptx) &&
              !slides.some((s) => s.imageUrl) && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={uploadingSlideImg}
                  onClick={handleLoadAttachedPdfToBoard}
                >
                  <FileText className="h-3.5 w-3.5" />
                  <span>
                    {uploadingSlideImg
                      ? 'Loading Slides...'
                      : isAttachedPptx
                        ? 'Present Attached PowerPoint'
                        : 'Present Attached PDF'}
                  </span>
                </Button>
              )}
            {material.meetingUrl && (
              <a
                href={material.meetingUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 text-xs font-semibold text-indigo-900 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-200"
              >
                <Video className="h-3.5 w-3.5" />
                <span>Audio/Video Call</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
            {selfRole === 'teacher' && (
              <Button
                size="sm"
                onClick={handleSaveTeachingForOffline}
                disabled={savingBoard || slides.length === 0}
              >
                <Save className="h-3.5 w-3.5" />
                <span>{savingBoard ? 'Saving...' : 'Save Teaching for Offline'}</span>
              </Button>
            )}
            {selfRole === 'student' && (
              <Button
                size="sm"
                variant={selfHandRaised ? 'primary' : 'outline'}
                onClick={() => sendAction({ type: 'hand:toggle' })}
              >
                <Hand className="h-3.5 w-3.5" />
                <span>{selfHandRaised ? 'Lower Hand' : 'Raise Hand'}</span>
              </Button>
            )}
            <Button size="sm" variant="outline" onClick={onClose}>
              <X className="h-4 w-4" /> Leave Room
            </Button>
          </div>
        </div>

        {(connError || saveNotice) && (
          <div
            className={`px-4 py-2 text-xs font-medium border-b ${
              connError
                ? 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200'
                : 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200'
            }`}
          >
            {connError || saveNotice}
          </div>
        )}

        {/* Main Classroom Grid: Left Board Stage + Right Participation Panel */}
        <div className="flex flex-1 min-h-0 flex-col lg:flex-row">
          {/* Teaching Board Column */}
          <div className="flex flex-1 min-w-0 flex-col bg-slate-100 dark:bg-slate-950 p-2 sm:p-3 gap-2">
            {/* Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-wrap items-center gap-1">
                {canDraw ? (
                  <>
                    {(
                      [
                        { id: 'pen', label: 'Pen', icon: PenTool },
                        { id: 'highlighter', label: 'Highlight', icon: Highlighter },
                        { id: 'line', label: 'Line', icon: Minus },
                        { id: 'rect', label: 'Box', icon: Square },
                        { id: 'circle', label: 'Circle', icon: Circle },
                        { id: 'text', label: 'Text', icon: Type },
                        { id: 'eraser', label: 'Eraser', icon: Eraser },
                        ...(selfRole === 'teacher'
                          ? [{ id: 'laser' as const, label: 'Pointer', icon: MousePointer }]
                          : []),
                      ] as const
                    ).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setActiveTool(t.id)}
                        title={t.label}
                        className={`inline-flex items-center gap-1 rounded-lg px-2 py-1.5 font-medium cursor-pointer transition-colors ${
                          activeTool === t.id
                            ? 'bg-[#0b3a75] text-white'
                            : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800'
                        }`}
                      >
                        <t.icon className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">{t.label}</span>
                      </button>
                    ))}

                    <span className="mx-1 h-5 w-px bg-slate-200 dark:bg-slate-700" />

                    <div className="flex items-center gap-1">
                      {BOARD_COLORS.map((col) => (
                        <button
                          key={col}
                          type="button"
                          onClick={() => setBrushColor(col)}
                          aria-label={`Select color ${col}`}
                          className={`h-5 w-5 rounded-full border-2 cursor-pointer transition-transform ${
                            brushColor === col
                              ? 'scale-110 border-slate-900 dark:border-white'
                              : 'border-transparent'
                          }`}
                          style={{ backgroundColor: col }}
                        />
                      ))}
                    </div>

                    <span className="mx-1 h-5 w-px bg-slate-200 dark:bg-slate-700" />

                    <select
                      value={brushSize}
                      onChange={(e) => setBrushSize(Number(e.target.value))}
                      className="h-7 rounded-md border border-slate-200 bg-white px-1.5 text-[11px] dark:border-slate-700 dark:bg-slate-800"
                    >
                      <option value={3}>Thin</option>
                      <option value={6}>Medium</option>
                      <option value={12}>Bold</option>
                    </select>

                    <button
                      type="button"
                      onClick={() => {
                        setSlides((prev) =>
                          prev.map((sl, idx) => {
                            const strokes = sl.strokes || [];
                            return idx === currentSlideIdx && strokes.length > 0
                              ? { ...sl, strokes: strokes.slice(0, -1) }
                              : sl;
                          })
                        );
                        sendAction({ type: 'board:stroke_undo', slideIndex: currentSlideIdx });
                      }}
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <Undo2 className="h-3.5 w-3.5" />
                      <span className="hidden md:inline">Undo</span>
                    </button>

                    {selfRole === 'teacher' && (
                      <button
                        type="button"
                        onClick={() => {
                          setSlides((prev) =>
                            prev.map((sl, idx) =>
                              idx === currentSlideIdx ? { ...sl, strokes: [] } : sl
                            )
                          );
                          sendAction({ type: 'board:clear_slide', slideIndex: currentSlideIdx });
                        }}
                        className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-rose-700 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span className="hidden md:inline">Clear</span>
                      </button>
                    )}
                  </>
                ) : (
                  <span className="px-2 py-1 text-slate-600 dark:text-slate-300">
                    Viewing Teacher&apos;s Board · Raise your hand or ask the teacher for board permission to write on the board.
                  </span>
                )}
              </div>

              {/* Slide Navigation & Teacher Slide Controls */}
              <div className="flex flex-wrap items-center gap-1.5">
                {selfRole === 'teacher' && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        const newSlide: ClassroomSlide = {
                          id: `board_${Date.now()}`,
                          title: `Teaching Board ${slides.length + 1}`,
                          strokes: [],
                        };
                        setSlides((prev) => [...prev, newSlide]);
                        setCurrentSlideIdx(slides.length);
                        sendAction({ type: 'board:slide_add', slide: newSlide });
                      }}
                      className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer"
                    >
                      <Plus className="h-3 w-3" /> Blank Board
                    </button>
                    <label className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer">
                      <ImagePlus className="h-3 w-3" />
                      <span>{uploadingSlideImg ? 'Loading Slides...' : 'Add Slide / PDF / PPTX'}</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,.pdf,application/pdf,.pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation"
                        disabled={uploadingSlideImg}
                        onChange={handleUploadSlideOrPdf}
                        className="hidden"
                      />
                    </label>
                    {availableSlideDecks.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowDeckImport((v) => !v)}
                        className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer"
                      >
                        <Layers className="h-3 w-3" /> Load Deck
                      </button>
                    )}
                  </>
                )}

                <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-1.5 py-0.5 dark:border-slate-700 dark:bg-slate-800">
                  <button
                    type="button"
                    disabled={selfRole !== 'teacher' || currentSlideIdx <= 0}
                    onClick={() => {
                      const nextIdx = Math.max(0, currentSlideIdx - 1);
                      setCurrentSlideIdx(nextIdx);
                      sendAction({ type: 'board:slide_change', slideIndex: nextIdx });
                    }}
                    className="p-0.5 disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <span className="font-mono text-[11px] font-bold tabular-nums px-1">
                    {slides.length > 0 ? `${currentSlideIdx + 1}/${slides.length}` : '1/1'}
                  </span>
                  <button
                    type="button"
                    disabled={selfRole !== 'teacher' || currentSlideIdx >= slides.length - 1}
                    onClick={() => {
                      const nextIdx = Math.min(slides.length - 1, currentSlideIdx + 1);
                      setCurrentSlideIdx(nextIdx);
                      sendAction({ type: 'board:slide_change', slideIndex: nextIdx });
                    }}
                    className="p-0.5 disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>

            {showDeckImport && selfRole === 'teacher' && (
              <div className="rounded-xl border border-indigo-200 bg-indigo-50/90 p-3 text-xs space-y-2 dark:border-indigo-900 dark:bg-indigo-950/40">
                <div className="flex items-center justify-between font-semibold text-indigo-950 dark:text-indigo-200">
                  <span>Import Uploaded Class Slides onto Live Teaching Board</span>
                  <button type="button" onClick={() => setShowDeckImport(false)} className="cursor-pointer">
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="flex flex-wrap gap-2">
                  {availableSlideDecks.map((deck) => (
                    <Button
                      key={deck.id}
                      size="sm"
                      variant="outline"
                      onClick={() => handleImportDeck(deck)}
                    >
                      {deck.title} ({deck.slides?.length || 1} slide{(deck.slides?.length || 1) === 1 ? '' : 's'})
                    </Button>
                  ))}
                </div>
              </div>
            )}

            {/* Canvas Board Stage */}
            <div className="relative flex flex-1 min-h-0 items-center justify-center overflow-hidden rounded-xl border border-slate-300 bg-slate-200/70 p-1 shadow-inner dark:border-slate-700 dark:bg-slate-900">
              <div
                className="relative flex max-h-full max-w-full items-center justify-center"
                style={{ aspectRatio: `${activeBoardDims.width} / ${activeBoardDims.height}` }}
              >
                <canvas
                  ref={canvasRef}
                  width={activeBoardDims.width}
                  height={activeBoardDims.height}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={finishStroke}
                  onPointerCancel={finishStroke}
                  style={{
                    touchAction: 'none',
                    aspectRatio: `${activeBoardDims.width} / ${activeBoardDims.height}`,
                  }}
                  className={`h-full w-full bg-white shadow-sm rounded-sm ${
                    canDraw ? 'cursor-crosshair' : 'cursor-default'
                  }`}
                />
                {laserPos.active && (
                  <div
                    className="pointer-events-none absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full bg-rose-600/90 ring-4 ring-rose-400/50"
                    style={{
                      left: `${(laserPos.x / activeBoardDims.width) * 100}%`,
                      top: `${(laserPos.y / activeBoardDims.height) * 100}%`,
                    }}
                  />
                )}
              </div>

              {pendingTextPt && (
                <form
                  onSubmit={handleCommitBoardText}
                  className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-2 rounded-xl border border-slate-300 bg-white p-2 shadow-xl dark:border-slate-700 dark:bg-slate-900"
                >
                  <Input
                    autoFocus
                    className="h-8 w-56 text-xs"
                    placeholder="Type text to place on board..."
                    value={textInputVal}
                    onChange={(e) => setTextInputVal(e.target.value)}
                  />
                  <Button size="sm" type="submit">Place</Button>
                  <Button size="sm" type="button" variant="ghost" onClick={() => setPendingTextPt(null)}>
                    Cancel
                  </Button>
                </form>
              )}
            </div>
          </div>

          {/* Right Participation Sidebar */}
          <div className="flex h-64 lg:h-auto lg:w-80 xl:w-96 shrink-0 flex-col border-t lg:border-t-0 lg:border-l border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="grid grid-cols-3 border-b border-slate-200 text-xs font-semibold dark:border-slate-800">
              <button
                type="button"
                onClick={() => setSideTab('chat')}
                className={`flex items-center justify-center gap-1.5 py-2.5 cursor-pointer ${
                  sideTab === 'chat'
                    ? 'border-b-2 border-[#0b3a75] text-[#0b3a75] dark:border-sky-400 dark:text-sky-400'
                    : 'text-slate-500'
                }`}
              >
                <MessageSquare className="h-3.5 w-3.5" />
                <span>Chat ({messages.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setSideTab('people')}
                className={`flex items-center justify-center gap-1.5 py-2.5 cursor-pointer ${
                  sideTab === 'people'
                    ? 'border-b-2 border-[#0b3a75] text-[#0b3a75] dark:border-sky-400 dark:text-sky-400'
                    : 'text-slate-500'
                }`}
              >
                <Users className="h-3.5 w-3.5" />
                <span>
                  Class ({participants.length})
                  {raisedHandsCount > 0 ? ` · ${raisedHandsCount}✋` : ''}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setSideTab('poll')}
                className={`flex items-center justify-center gap-1.5 py-2.5 cursor-pointer ${
                  sideTab === 'poll'
                    ? 'border-b-2 border-[#0b3a75] text-[#0b3a75] dark:border-sky-400 dark:text-sky-400'
                    : 'text-slate-500'
                }`}
              >
                <BarChart3 className="h-3.5 w-3.5" />
                <span>Poll{activePoll ? ' •' : ''}</span>
              </button>
            </div>

            {sideTab === 'chat' && (
              <>
                <div className="flex-1 overflow-y-auto p-3 space-y-2.5 text-xs">
                  {messages.length === 0 ? (
                    <p className="py-8 text-center text-slate-400">
                      Ask a question or answer the teacher here during the live lesson.
                    </p>
                  ) : (
                    messages.map((m) => (
                      <div
                        key={m.id}
                        className={`rounded-lg p-2.5 ${
                          m.senderRole === 'teacher'
                            ? 'bg-sky-50 border border-sky-200 dark:bg-sky-950/30 dark:border-sky-900'
                            : 'bg-slate-50 border border-slate-200 dark:bg-slate-800/70 dark:border-slate-700'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="font-bold text-slate-900 dark:text-white">
                            {m.senderName}{' '}
                            {m.senderRole === 'teacher' && (
                              <span className="text-[#0b3a75] dark:text-sky-400">(Teacher)</span>
                            )}
                          </span>
                          <span className="font-mono text-slate-400">
                            {new Date(m.createdAt).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </div>
                        <p className="mt-1 text-slate-700 dark:text-slate-200 break-words">{m.text}</p>
                      </div>
                    ))
                  )}
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!chatDraft.trim()) return;
                    sendAction({ type: 'chat:send', text: chatDraft.trim() });
                    setChatDraft('');
                  }}
                  className="flex items-center gap-2 border-t border-slate-200 p-2.5 dark:border-slate-800"
                >
                  <Input
                    className="h-9 text-xs"
                    placeholder="Type a question or comment..."
                    value={chatDraft}
                    onChange={(e) => setChatDraft(e.target.value)}
                  />
                  <Button size="sm" type="submit" disabled={!chatDraft.trim()}>
                    <Send className="h-3.5 w-3.5" />
                  </Button>
                </form>
              </>
            )}

            {sideTab === 'people' && (
              <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs">
                {selfRole === 'teacher' && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2 dark:border-slate-800 dark:bg-slate-950/40">
                    <label className="flex items-center justify-between gap-2 font-semibold cursor-pointer">
                      <span>Allow All Students to Draw on Board</span>
                      <input
                        type="checkbox"
                        checked={allowClassDraw}
                        onChange={(e) =>
                          sendAction({
                            type: 'permission:toggle_draw',
                            targetUid: 'ALL',
                            allowed: e.target.checked,
                          })
                        }
                      />
                    </label>
                    <p className="text-[11px] text-slate-500">
                      Or grant board pen access to one student below when they raise their hand.
                    </p>
                  </div>
                )}

                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {sortedParticipants.map((p) => (
                    <div key={p.uid} className="py-2.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 dark:text-white truncate flex items-center gap-1.5">
                          <span>{p.displayName}</span>
                          {p.handRaised && (
                            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900 dark:bg-amber-950 dark:text-amber-300">
                              Hand Raised
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 capitalize">
                          {p.role} {p.canDraw && p.role === 'student' ? '· Can draw on board' : ''}
                        </div>
                      </div>

                      {selfRole === 'teacher' && p.role === 'student' && (
                        <div className="flex items-center gap-1 shrink-0">
                          {p.handRaised && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                sendAction({ type: 'hand:toggle', targetUid: p.uid, raised: false })
                              }
                            >
                              Lower
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant={p.canDraw ? 'primary' : 'outline'}
                            onClick={() =>
                              sendAction({
                                type: 'permission:toggle_draw',
                                targetUid: p.uid,
                                allowed: !p.canDraw,
                              })
                            }
                          >
                            {p.canDraw ? 'Revoke Pen' : 'Allow Pen'}
                          </Button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {sideTab === 'poll' && (
              <div className="flex-1 overflow-y-auto p-3 space-y-4 text-xs">
                {activePoll ? (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-3 dark:border-slate-800 dark:bg-slate-950/50">
                    <div className="flex items-start justify-between gap-2">
                      <div className="font-bold text-sm text-slate-950 dark:text-white">
                        {activePoll.question}
                      </div>
                      <span className="font-mono text-[11px] text-slate-500 shrink-0 tabular-nums">
                        {totalVotes} vote{totalVotes === 1 ? '' : 's'}
                      </span>
                    </div>

                    <div className="space-y-2">
                      {activePoll.options.map((opt, idx) => {
                        const count = Object.values(activePoll.votes).filter((v) => v === idx).length;
                        const pct = totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
                        const isMine = activePoll.votes[selfUid] === idx;
                        return (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => sendAction({ type: 'poll:vote', optionIndex: idx })}
                            className={`w-full text-left rounded-lg border p-2.5 transition-colors cursor-pointer ${
                              isMine
                                ? 'border-[#0b3a75] bg-sky-50 dark:border-sky-500 dark:bg-sky-950/40'
                                : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 font-medium">
                              <span className="flex items-center gap-1.5">
                                {isMine && <CheckCircle2 className="h-3.5 w-3.5 text-[#0b3a75] dark:text-sky-400" />}
                                <span>{opt}</span>
                              </span>
                              <span className="font-mono text-[11px] tabular-nums">{pct}% ({count})</span>
                            </div>
                            <div className="mt-1.5 h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                              <div
                                className="h-full rounded-full bg-[#0b3a75] dark:bg-sky-400 transition-all"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    {selfRole === 'teacher' && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="w-full"
                        onClick={() => sendAction({ type: 'poll:close' })}
                      >
                        Close Live Poll
                      </Button>
                    )}
                  </div>
                ) : (
                  <p className="text-center text-slate-500 py-4">
                    No active class question poll right now.
                  </p>
                )}

                {selfRole === 'teacher' && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const opts = [pollOpt1, pollOpt2, pollOpt3].map((o) => o.trim()).filter(Boolean);
                      if (!pollQuestion.trim() || opts.length < 2) return;
                      sendAction({
                        type: 'poll:create',
                        question: pollQuestion.trim(),
                        options: opts,
                      });
                      setPollQuestion('');
                      setPollOpt1('');
                      setPollOpt2('');
                      setPollOpt3('');
                    }}
                    className="space-y-2.5 border-t border-slate-200 pt-3 dark:border-slate-800"
                  >
                    <div className="font-bold text-slate-900 dark:text-white">
                      Launch Quick Participation Poll
                    </div>
                    <Input
                      required
                      placeholder="Ask the class a quick question..."
                      value={pollQuestion}
                      onChange={(e) => setPollQuestion(e.target.value)}
                    />
                    <Input
                      required
                      placeholder="Option A"
                      value={pollOpt1}
                      onChange={(e) => setPollOpt1(e.target.value)}
                    />
                    <Input
                      required
                      placeholder="Option B"
                      value={pollOpt2}
                      onChange={(e) => setPollOpt2(e.target.value)}
                    />
                    <Input
                      placeholder="Option C (Optional)"
                      value={pollOpt3}
                      onChange={(e) => setPollOpt3(e.target.value)}
                    />
                    <Button size="sm" type="submit" className="w-full">
                      Send Poll to Students
                    </Button>
                  </form>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
