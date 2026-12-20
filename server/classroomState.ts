import crypto from 'crypto';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import type { WebSocket } from 'ws';
import {
  verifySchoolAdminAccess,
  verifySchoolMemberAccess,
} from './supabaseRoutes';

export interface WsBoardStroke {
  id: string;
  authorUid: string;
  authorName: string;
  tool: 'pen' | 'highlighter' | 'eraser' | 'line' | 'rect' | 'circle' | 'text';
  color: string;
  size: number;
  points: { x: number; y: number }[];
  text?: string;
  createdAt: string;
}

export interface WsClassroomSlide {
  id: string;
  title?: string;
  bodyText?: string;
  imageUrl?: string;
  width?: number;
  height?: number;
  notes?: string;
  strokes: WsBoardStroke[];
}

export interface WsParticipantInfo {
  uid: string;
  displayName: string;
  role: 'teacher' | 'student';
  handRaised: boolean;
  canDraw: boolean;
  joinedAt: string;
}

export interface WsChatMessage {
  id: string;
  uid: string;
  senderName: string;
  senderRole: 'teacher' | 'student';
  text: string;
  createdAt: string;
}

export interface WsPollState {
  id: string;
  question: string;
  options: string[];
  votes: Record<string, number>;
  createdAt: string;
}

export interface ClassroomActor {
  uid: string;
  displayName: string;
  role: 'teacher' | 'student';
}

export interface ConnectedWsClient extends ClassroomActor {
  ws: WebSocket;
  handRaised: boolean;
  joinedAt: string;
  isAlive: boolean;
}

export interface HttpParticipantEntry extends ClassroomActor {
  handRaised: boolean;
  joinedAt: string;
  lastSeenAt: number;
}

export interface ClassroomRoom {
  key: string;
  schoolId: string;
  materialId: string;
  title: string;
  classId: string;
  slides: WsClassroomSlide[];
  currentSlideIndex: number;
  allowClassDraw: boolean;
  drawGrants: Set<string>;
  participants: Map<WebSocket, ConnectedWsClient>;
  httpParticipants: Map<string, HttpParticipantEntry>;
  messages: WsChatMessage[];
  activePoll: WsPollState | null;
  laser: { x: number; y: number; active: boolean; updatedAt: number };
}

export const HOST_ROLES = new Set([
  'Platform Super Admin',
  'School Proprietor',
  'Headteacher/Principal',
  'School Administrator',
  'Assistant Administrator',
  'Examination Officer',
  'Teacher',
  'Class Teacher',
]);

const ALLOWED_STROKE_TOOLS = new Set([
  'pen',
  'highlighter',
  'eraser',
  'line',
  'rect',
  'circle',
  'text',
]);

const sharedRooms = new Map<string, ClassroomRoom>();

export function getClassroomRoomsMap(): Map<string, ClassroomRoom> {
  return sharedRooms;
}

export function getPlatformOwnerEmail(): string {
  return (process.env.PLATFORM_OWNER_EMAIL || 'godsentbuz@gmail.com').trim().toLowerCase();
}

export function sanitizeSlide(raw: unknown, idx: number): WsClassroomSlide {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const strokes = Array.isArray(s.strokes)
    ? s.strokes
        .filter((st): st is Record<string, unknown> => Boolean(st && typeof st === 'object'))
        .slice(0, 800)
        .map((st, sIdx) => ({
          id: String(st.id || `st_${idx}_${sIdx}`),
          authorUid: String(st.authorUid || ''),
          authorName: String(st.authorName || 'Teacher').slice(0, 80),
          tool: (ALLOWED_STROKE_TOOLS.has(String(st.tool))
            ? String(st.tool)
            : 'pen') as WsBoardStroke['tool'],
          color: String(st.color || '#0f172a').slice(0, 32),
          size: Math.min(48, Math.max(1, Number(st.size || 3))),
          points: Array.isArray(st.points)
            ? st.points.slice(0, 2000).map((p) => {
                const pt = (p && typeof p === 'object' ? p : {}) as Record<string, unknown>;
                return {
                  x: Math.min(1200, Math.max(0, Number(pt.x || 0))),
                  y: Math.min(2400, Math.max(0, Number(pt.y || 0))),
                };
              })
            : [],
          ...(typeof st.text === 'string' && st.text.trim()
            ? { text: st.text.trim().slice(0, 300) }
            : {}),
          createdAt: String(st.createdAt || new Date().toISOString()),
        }))
    : [];

  const wNum = Number(s.width);
  const hNum = Number(s.height);
  return {
    id: String(s.id || `slide_${idx + 1}`).slice(0, 64),
    ...(typeof s.title === 'string' && s.title.trim() ? { title: s.title.trim().slice(0, 140) } : {}),
    ...(typeof s.bodyText === 'string' && s.bodyText.trim()
      ? { bodyText: s.bodyText.trim().slice(0, 2000) }
      : {}),
    ...(typeof s.imageUrl === 'string' && s.imageUrl.trim()
      ? { imageUrl: s.imageUrl.trim().slice(0, 1000) }
      : {}),
    ...(Number.isFinite(wNum) && wNum > 0 ? { width: Math.min(4000, Math.round(wNum)) } : {}),
    ...(Number.isFinite(hNum) && hNum > 0 ? { height: Math.min(4000, Math.round(hNum)) } : {}),
    ...(typeof s.notes === 'string' && s.notes.trim() ? { notes: s.notes.trim().slice(0, 1500) } : {}),
    strokes,
  };
}

export function buildParticipantList(room: ClassroomRoom): WsParticipantInfo[] {
  const now = Date.now();
  const byUid = new Map<string, WsParticipantInfo>();

  for (const [uid, hp] of room.httpParticipants.entries()) {
    if (now - hp.lastSeenAt > 25000) {
      room.httpParticipants.delete(uid);
      continue;
    }
    const canDraw = hp.role === 'teacher' || room.allowClassDraw || room.drawGrants.has(hp.uid);
    byUid.set(hp.uid, {
      uid: hp.uid,
      displayName: hp.displayName,
      role: hp.role,
      handRaised: hp.handRaised,
      canDraw,
      joinedAt: hp.joinedAt,
    });
  }

  for (const c of room.participants.values()) {
    const canDraw = c.role === 'teacher' || room.allowClassDraw || room.drawGrants.has(c.uid);
    const existing = byUid.get(c.uid);
    if (!existing || c.role === 'teacher') {
      byUid.set(c.uid, {
        uid: c.uid,
        displayName: c.displayName,
        role: c.role,
        handRaised: c.handRaised || Boolean(existing?.handRaised),
        canDraw,
        joinedAt: c.joinedAt,
      });
    }
  }
  return Array.from(byUid.values());
}

export function broadcastToWsPeers(
  room: ClassroomRoom,
  payload: unknown,
  exceptWs?: WebSocket
): void {
  if (room.participants.size === 0) return;
  const serialized = JSON.stringify(payload);
  for (const [sock] of room.participants.entries()) {
    if (sock !== exceptWs && sock.readyState === 1) {
      sock.send(serialized);
    }
  }
}

export function buildRoomSyncPayload(room: ClassroomRoom, actor: ClassroomActor) {
  return {
    type: 'state:sync',
    uid: actor.uid,
    role: actor.role,
    displayName: actor.displayName,
    title: room.title,
    slides: room.slides,
    currentSlideIndex: room.currentSlideIndex,
    allowClassDraw: room.allowClassDraw,
    participants: buildParticipantList(room),
    messages: room.messages,
    activePoll: room.activePoll,
    laser: Date.now() - room.laser.updatedAt < 4000 ? room.laser : { x: 0, y: 0, active: false },
  };
}

export function buildInitialSlidesFromMaterial(mData: Record<string, unknown>, roomTitle: string): WsClassroomSlide[] {
  const rec =
    mData.recordedTeaching && typeof mData.recordedTeaching === 'object'
      ? (mData.recordedTeaching as Record<string, unknown>)
      : null;

  if (Array.isArray(rec?.slides) && rec.slides.length > 0) {
    return rec.slides.slice(0, 60).map((sl, i) => sanitizeSlide(sl, i));
  }
  if (Array.isArray(mData.slides) && mData.slides.length > 0) {
    return mData.slides.slice(0, 60).map((sl, i) => sanitizeSlide(sl, i));
  }

  const attachUrl = typeof mData.attachmentUrl === 'string' ? mData.attachmentUrl.trim() : '';
  const attachMime = typeof mData.attachmentMime === 'string' ? mData.attachmentMime.toLowerCase() : '';
  const attachName = typeof mData.attachmentName === 'string' ? mData.attachmentName : '';
  const desc = typeof mData.description === 'string' ? mData.description.trim() : '';
  const isImageAttach =
    Boolean(attachUrl) &&
    (attachMime.startsWith('image/') || /\.(png|jpe?g|webp)$/i.test(attachName || attachUrl));

  if (isImageAttach) {
    return [
      sanitizeSlide(
        {
          id: 'board-1',
          title: roomTitle,
          imageUrl: attachUrl,
          ...(desc ? { notes: desc } : {}),
          strokes: [],
        },
        0
      ),
    ];
  }

  return [
    sanitizeSlide(
      {
        id: 'board-1',
        title: `${roomTitle} · Board 1`,
        ...(desc ? { bodyText: desc } : {}),
        strokes: [],
      },
      0
    ),
  ];
}

export async function authorizeAndGetClassroomRoom(params: {
  adminClient: SupabaseClient;
  user: User;
  schoolId: string;
  materialId: string;
}): Promise<
  | { ok: true; room: ClassroomRoom; actor: ClassroomActor; mData: Record<string, unknown> }
  | { ok: false; status: number; code: number; message: string }
> {
  const { adminClient, user, schoolId, materialId } = params;
  const isPlatformAdmin =
    (user.email || '').trim().toLowerCase() === getPlatformOwnerEmail();

  const memberAccess = await verifySchoolMemberAccess(
    adminClient,
    schoolId,
    user.id,
    isPlatformAdmin
  );
  if (!memberAccess.allowed) {
    return { ok: false, status: 403, code: 4003, message: 'Active school membership required.' };
  }

  const isAdmin = await verifySchoolAdminAccess(
    adminClient,
    schoolId,
    user.id,
    isPlatformAdmin
  );
  const memberRole = String(memberAccess.role || '');
  const isHost = isAdmin || HOST_ROLES.has(memberRole);

  const { data: matRow, error: matErr } = await adminClient
    .from('learning_materials')
    .select('id, data')
    .eq('id', materialId)
    .eq('school_id', schoolId)
    .maybeSingle();

  if (matErr || !matRow) {
    return {
      ok: false,
      status: 404,
      code: 4004,
      message: 'Online classroom session was not found.',
    };
  }

  const mData = (matRow.data && typeof matRow.data === 'object' ? matRow.data : {}) as Record<
    string,
    unknown
  >;
  const roomClassId = String(mData.classId || '');
  const roomTitle = String(mData.title || 'Live Teaching Board');

  if (!isHost && roomClassId) {
    const linked = memberAccess.linkedStudentIds || [];
    if (linked.length === 0) {
      return {
        ok: false,
        status: 403,
        code: 4003,
        message: 'No linked student enrollment for this class.',
      };
    }
    const { data: stuRows } = await adminClient
      .from('students')
      .select('id, data')
      .eq('school_id', schoolId)
      .in('id', linked);
    const hasClassStudent = (stuRows || []).some((sr) => {
      const sd = (sr.data && typeof sr.data === 'object' ? sr.data : {}) as Record<
        string,
        unknown
      >;
      return String(sd.classId || '') === roomClassId;
    });
    if (!hasClassStudent) {
      return {
        ok: false,
        status: 403,
        code: 4003,
        message: 'This live class belongs to another grade/class.',
      };
    }
  }

  const { data: profileRow } = await adminClient
    .from('school_members')
    .select('display_name')
    .eq('school_id', schoolId)
    .eq('uid', user.id)
    .maybeSingle();

  const displayName =
    String(
      profileRow?.display_name ||
        user.user_metadata?.displayName ||
        user.email?.split('@')[0] ||
        (isHost ? 'Teacher' : 'Student')
    ).trim() || 'Participant';

  const roomKey = `${schoolId}::${materialId}`;
  let room = sharedRooms.get(roomKey);
  if (!room) {
    room = {
      key: roomKey,
      schoolId,
      materialId,
      title: roomTitle,
      classId: roomClassId,
      slides: buildInitialSlidesFromMaterial(mData, roomTitle),
      currentSlideIndex: 0,
      allowClassDraw: false,
      drawGrants: new Set<string>(),
      participants: new Map(),
      httpParticipants: new Map(),
      messages: [],
      activePoll: null,
      laser: { x: 0, y: 0, active: false, updatedAt: 0 },
    };
    sharedRooms.set(roomKey, room);
  }

  return {
    ok: true,
    room,
    actor: {
      uid: user.id,
      displayName,
      role: isHost ? 'teacher' : 'student',
    },
    mData,
  };
}

export function applyClassroomAction(params: {
  room: ClassroomRoom;
  actor: ClassroomActor;
  msg: Record<string, unknown>;
  senderWs?: WebSocket;
}): void {
  const { room, actor, msg, senderWs } = params;
  const type = String(msg.type || '');
  const canDrawNow =
    actor.role === 'teacher' || room.allowClassDraw || room.drawGrants.has(actor.uid);

  if (type === 'board:stroke_add') {
    if (!canDrawNow) return;
    const slideIndex = Number(msg.slideIndex ?? room.currentSlideIndex);
    if (!Number.isInteger(slideIndex) || slideIndex < 0 || slideIndex >= room.slides.length) {
      return;
    }
    const rawStroke = (msg.stroke && typeof msg.stroke === 'object'
      ? msg.stroke
      : {}) as Record<string, unknown>;
    const tool = String(rawStroke.tool || 'pen');
    if (!ALLOWED_STROKE_TOOLS.has(tool)) return;

    const points = Array.isArray(rawStroke.points)
      ? rawStroke.points.slice(0, 2000).map((p) => {
          const pt = (p && typeof p === 'object' ? p : {}) as Record<string, unknown>;
          return {
            x: Math.min(1200, Math.max(0, Number(pt.x || 0))),
            y: Math.min(2400, Math.max(0, Number(pt.y || 0))),
          };
        })
      : [];
    if (points.length === 0) return;

    const strokeId = String(rawStroke.id || crypto.randomBytes(6).toString('hex')).slice(0, 64);
    const targetSlide = room.slides[slideIndex];
    if (targetSlide.strokes.some((s) => s.id === strokeId)) return;

    const stroke: WsBoardStroke = {
      id: strokeId,
      authorUid: actor.uid,
      authorName: actor.displayName,
      tool: tool as WsBoardStroke['tool'],
      color: String(rawStroke.color || '#0f172a').slice(0, 32),
      size: Math.min(48, Math.max(1, Number(rawStroke.size || 3))),
      points,
      ...(typeof rawStroke.text === 'string' && rawStroke.text.trim()
        ? { text: rawStroke.text.trim().slice(0, 300) }
        : {}),
      createdAt: new Date().toISOString(),
    };

    if (targetSlide.strokes.length >= 800) {
      targetSlide.strokes.shift();
    }
    targetSlide.strokes.push(stroke);
    broadcastToWsPeers(room, { type: 'board:stroke_add', slideIndex, stroke });
    return;
  }

  if (type === 'board:stroke_undo') {
    if (!canDrawNow) return;
    const slideIndex = Number(msg.slideIndex ?? room.currentSlideIndex);
    const slide = room.slides[slideIndex];
    if (!slide || slide.strokes.length === 0) return;
    if (actor.role === 'teacher') {
      slide.strokes.pop();
    } else {
      for (let i = slide.strokes.length - 1; i >= 0; i--) {
        if (slide.strokes[i].authorUid === actor.uid) {
          slide.strokes.splice(i, 1);
          break;
        }
      }
    }
    broadcastToWsPeers(room, { type: 'board:slide_strokes', slideIndex, strokes: slide.strokes });
    return;
  }

  if (type === 'board:clear_slide') {
    if (actor.role !== 'teacher') return;
    const slideIndex = Number(msg.slideIndex ?? room.currentSlideIndex);
    const slide = room.slides[slideIndex];
    if (!slide) return;
    slide.strokes = [];
    broadcastToWsPeers(room, { type: 'board:slide_strokes', slideIndex, strokes: [] });
    return;
  }

  if (type === 'board:slide_change') {
    if (actor.role !== 'teacher') return;
    const nextIdx = Number(msg.slideIndex ?? 0);
    if (!Number.isInteger(nextIdx) || nextIdx < 0 || nextIdx >= room.slides.length) return;
    room.currentSlideIndex = nextIdx;
    broadcastToWsPeers(room, { type: 'board:slide_change', slideIndex: nextIdx });
    return;
  }

  if (type === 'board:slide_add') {
    if (actor.role !== 'teacher') return;
    if (room.slides.length >= 60) return;
    const nextSlide = sanitizeSlide(msg.slide, room.slides.length);
    room.slides.push(nextSlide);
    room.currentSlideIndex = room.slides.length - 1;
    broadcastToWsPeers(room, {
      type: 'board:slides_sync',
      slides: room.slides,
      currentSlideIndex: room.currentSlideIndex,
    });
    return;
  }

  if (type === 'board:slides_sync') {
    if (actor.role !== 'teacher') return;
    if (!Array.isArray(msg.slides) || msg.slides.length === 0) return;
    room.slides = msg.slides.slice(0, 60).map((s, i) => sanitizeSlide(s, i));
    room.currentSlideIndex = Math.min(
      room.slides.length - 1,
      Math.max(0, Number(msg.currentSlideIndex ?? 0))
    );
    broadcastToWsPeers(room, {
      type: 'board:slides_sync',
      slides: room.slides,
      currentSlideIndex: room.currentSlideIndex,
    });
    return;
  }

  if (type === 'board:laser') {
    if (actor.role !== 'teacher') return;
    const x = Math.min(1200, Math.max(0, Number(msg.x || 0)));
    const y = Math.min(2400, Math.max(0, Number(msg.y || 0)));
    const active = Boolean(msg.active);
    room.laser = { x, y, active, updatedAt: Date.now() };
    broadcastToWsPeers(room, { type: 'board:laser', x, y, active }, senderWs);
    return;
  }

  if (type === 'hand:toggle') {
    const targetUid =
      actor.role === 'teacher' && typeof msg.targetUid === 'string'
        ? msg.targetUid
        : actor.uid;
    for (const c of room.participants.values()) {
      if (c.uid === targetUid) {
        c.handRaised =
          actor.role === 'teacher' && targetUid !== actor.uid
            ? Boolean(msg.raised ?? false)
            : !c.handRaised;
      }
    }
    const hp = room.httpParticipants.get(targetUid);
    if (hp) {
      hp.handRaised =
        actor.role === 'teacher' && targetUid !== actor.uid
          ? Boolean(msg.raised ?? false)
          : !hp.handRaised;
    }
    broadcastToWsPeers(room, {
      type: 'participants:update',
      participants: buildParticipantList(room),
      allowClassDraw: room.allowClassDraw,
    });
    return;
  }

  if (type === 'permission:toggle_draw') {
    if (actor.role !== 'teacher') return;
    const targetUid = String(msg.targetUid || '');
    if (targetUid === 'ALL') {
      room.allowClassDraw =
        typeof msg.allowed === 'boolean' ? msg.allowed : !room.allowClassDraw;
    } else if (targetUid) {
      const next =
        typeof msg.allowed === 'boolean' ? msg.allowed : !room.drawGrants.has(targetUid);
      if (next) room.drawGrants.add(targetUid);
      else room.drawGrants.delete(targetUid);
    }
    broadcastToWsPeers(room, {
      type: 'participants:update',
      participants: buildParticipantList(room),
      allowClassDraw: room.allowClassDraw,
    });
    return;
  }

  if (type === 'chat:send') {
    const text = typeof msg.text === 'string' ? msg.text.trim().slice(0, 500) : '';
    if (!text) return;
    const chatMsg: WsChatMessage = {
      id: `msg_${crypto.randomBytes(5).toString('hex')}`,
      uid: actor.uid,
      senderName: actor.displayName,
      senderRole: actor.role,
      text,
      createdAt: new Date().toISOString(),
    };
    if (room.messages.length >= 120) room.messages.shift();
    room.messages.push(chatMsg);
    broadcastToWsPeers(room, { type: 'chat:message', message: chatMsg });
    return;
  }

  if (type === 'poll:create') {
    if (actor.role !== 'teacher') return;
    const question = typeof msg.question === 'string' ? msg.question.trim().slice(0, 220) : '';
    const options = Array.isArray(msg.options)
      ? msg.options
          .map((o) => String(o || '').trim().slice(0, 100))
          .filter(Boolean)
          .slice(0, 5)
      : [];
    if (!question || options.length < 2) return;
    room.activePoll = {
      id: `poll_${crypto.randomBytes(4).toString('hex')}`,
      question,
      options,
      votes: {},
      createdAt: new Date().toISOString(),
    };
    broadcastToWsPeers(room, { type: 'poll:update', activePoll: room.activePoll });
    return;
  }

  if (type === 'poll:vote') {
    if (!room.activePoll) return;
    const optionIndex = Number(msg.optionIndex);
    if (
      !Number.isInteger(optionIndex) ||
      optionIndex < 0 ||
      optionIndex >= room.activePoll.options.length
    ) {
      return;
    }
    room.activePoll.votes[actor.uid] = optionIndex;
    broadcastToWsPeers(room, { type: 'poll:update', activePoll: room.activePoll });
    return;
  }

  if (type === 'poll:close') {
    if (actor.role !== 'teacher') return;
    room.activePoll = null;
    broadcastToWsPeers(room, { type: 'poll:update', activePoll: null });
    return;
  }

  if (type === 'board:saved_notice') {
    if (actor.role !== 'teacher') return;
    broadcastToWsPeers(room, {
      type: 'board:saved_notice',
      savedAt: new Date().toISOString(),
      teacherName: actor.displayName,
    });
  }
}
