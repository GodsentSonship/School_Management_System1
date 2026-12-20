import type http from 'http';
import { WebSocket, WebSocketServer } from 'ws';
import {
  applyClassroomAction,
  authorizeAndGetClassroomRoom,
  broadcastToWsPeers,
  buildParticipantList,
  buildRoomSyncPayload,
  getClassroomRoomsMap,
  type ClassroomRoom,
  type ConnectedWsClient,
} from './classroomState';
import { getSupabaseAdminClient } from './supabaseRoutes';

function sendJson(ws: WebSocket, payload: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

export function attachClassroomWebSocketServer(server: http.Server): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 });
  const rooms = getClassroomRoomsMap();

  const removeClient = (ws: WebSocket, room: ClassroomRoom | null) => {
    if (!room) return;
    if (room.participants.has(ws)) {
      room.participants.delete(ws);
      broadcastToWsPeers(room, {
        type: 'participants:update',
        participants: buildParticipantList(room),
        allowClassDraw: room.allowClassDraw,
      });
      if (room.participants.size === 0 && room.httpParticipants.size === 0) {
        setTimeout(() => {
          const latest = rooms.get(room.key);
          if (latest && latest.participants.size === 0 && latest.httpParticipants.size === 0) {
            rooms.delete(room.key);
          }
        }, 15 * 60 * 1000);
      }
    }
  };

  server.on('upgrade', (request, socket, head) => {
    try {
      const reqUrl = new URL(request.url || '/', 'http://localhost');
      if (reqUrl.pathname !== '/ws/classroom') {
        return;
      }
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', (ws) => {
    let joinedRoom: ClassroomRoom | null = null;
    let clientMeta: ConnectedWsClient | null = null;
    let authenticated = false;

    const authTimeout = setTimeout(() => {
      if (!authenticated) {
        sendJson(ws, { type: 'error', message: 'Classroom authentication timed out.' });
        ws.close(4001, 'Auth timeout');
      }
    }, 10000);

    ws.on('pong', () => {
      if (clientMeta) clientMeta.isAlive = true;
    });

    ws.on('close', () => {
      clearTimeout(authTimeout);
      removeClient(ws, joinedRoom);
    });

    ws.on('error', () => {
      clearTimeout(authTimeout);
      removeClient(ws, joinedRoom);
    });

    ws.on('message', async (rawData) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(rawData.toString()) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = String(msg.type || '');

      if (!authenticated) {
        if (type !== 'auth') {
          sendJson(ws, { type: 'error', message: 'Authenticate before joining classroom.' });
          return;
        }
        const token = String(msg.token || '').trim();
        const schoolId = String(msg.schoolId || '').trim();
        const materialId = String(msg.materialId || '').trim();

        if (!token || !schoolId || !materialId) {
          sendJson(ws, { type: 'error', message: 'Missing classroom credentials.' });
          ws.close(4002, 'Missing credentials');
          return;
        }

        const adminRes = getSupabaseAdminClient();
        if (!adminRes.ok || !adminRes.client) {
          sendJson(ws, { type: 'error', message: adminRes.error || 'Server auth unavailable.' });
          ws.close(4500, 'Auth unavailable');
          return;
        }

        try {
          const { data: userData, error: userErr } = await adminRes.client.auth.getUser(token);
          if (userErr || !userData.user) {
            sendJson(ws, { type: 'error', message: 'Session expired. Please sign in again.' });
            ws.close(4003, 'Invalid session');
            return;
          }

          const authRes = await authorizeAndGetClassroomRoom({
            adminClient: adminRes.client,
            user: userData.user,
            schoolId,
            materialId,
          });
          if (!authRes.ok) {
            sendJson(ws, { type: 'error', message: authRes.message });
            ws.close(authRes.code, 'Access denied');
            return;
          }

          const { room, actor } = authRes;
          clearTimeout(authTimeout);
          authenticated = true;
          joinedRoom = room;
          clientMeta = {
            ws,
            uid: actor.uid,
            displayName: actor.displayName,
            role: actor.role,
            handRaised: room.httpParticipants.get(actor.uid)?.handRaised || false,
            joinedAt: new Date().toISOString(),
            isAlive: true,
          };
          room.httpParticipants.delete(actor.uid);
          room.participants.set(ws, clientMeta);

          sendJson(ws, buildRoomSyncPayload(room, actor));

          broadcastToWsPeers(
            room,
            {
              type: 'participants:update',
              participants: buildParticipantList(room),
              allowClassDraw: room.allowClassDraw,
            },
            ws
          );
        } catch {
          sendJson(ws, { type: 'error', message: 'Failed to verify classroom access.' });
          ws.close(4500, 'Auth error');
        }
        return;
      }

      if (!joinedRoom || !clientMeta) return;
      applyClassroomAction({
        room: joinedRoom,
        actor: clientMeta,
        msg,
        senderWs: ws,
      });
    });
  });

  const heartbeat = setInterval(() => {
    for (const room of rooms.values()) {
      for (const [sock, meta] of room.participants.entries()) {
        if (!meta.isAlive) {
          sock.terminate();
          room.participants.delete(sock);
          continue;
        }
        meta.isAlive = false;
        sock.ping();
      }
    }
  }, 25000);

  wss.on('close', () => {
    clearInterval(heartbeat);
  });

  return wss;
}
