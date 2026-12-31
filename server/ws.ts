import type { Server as HttpServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { readDb, writeDb } from './db.ts';
import { generateId, getUserByToken, sanitizeText } from './security.ts';

interface ClientSocket {
  ws: WebSocket;
  userId: string | null;
  displayName: string;
  isAdminSession: boolean;
  liveRoomId: string | null;
  conversationId: string | null;
}

const clients = new Set<ClientSocket>();
const liveRooms = new Map<string, Set<ClientSocket>>();

function safeSend(ws: WebSocket, payload: unknown) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

export function getOnlineUserIds(): string[] {
  const ids = new Set<string>();
  for (const client of clients) {
    if (client.userId) ids.add(client.userId);
  }
  return Array.from(ids);
}

export function broadcastToAll(payload: unknown) {
  for (const client of clients) {
    safeSend(client.ws, payload);
  }
}

export function broadcastToUser(userId: string, payload: unknown) {
  for (const client of clients) {
    if (client.userId === userId) {
      safeSend(client.ws, payload);
    }
  }
}

export function broadcastToAdmins(payload: unknown) {
  for (const client of clients) {
    if (client.isAdminSession) {
      safeSend(client.ws, payload);
    }
  }
}

export function broadcastToConversation(participantIds: string[], payload: unknown) {
  const target = new Set(participantIds);
  for (const client of clients) {
    if (client.userId && target.has(client.userId)) {
      safeSend(client.ws, payload);
    }
  }
}

export function broadcastToLiveRoom(liveId: string, payload: unknown) {
  const room = liveRooms.get(liveId);
  if (!room) return;
  for (const client of room) {
    safeSend(client.ws, payload);
  }
}

function broadcastPresence() {
  broadcastToAll({
    type: 'presence:update',
    onlineUserIds: getOnlineUserIds(),
  });
}

function leaveLiveRoom(client: ClientSocket) {
  if (!client.liveRoomId) return;
  const liveId = client.liveRoomId;
  const room = liveRooms.get(liveId);
  if (room) {
    room.delete(client);
    const db = readDb();
    const stream = db.liveStreams.find((s) => s.id === liveId);
    const activeCount = room.size;
    if (stream && client.userId) {
      stream.viewerIds = stream.viewerIds.filter((id) => id !== client.userId);
      writeDb(db);
    }
    broadcastToLiveRoom(liveId, {
      type: 'live:viewers',
      liveId,
      viewerCount: Math.max(activeCount, stream?.viewerIds.length || 0),
    });
    if (room.size === 0) liveRooms.delete(liveId);
  }
  client.liveRoomId = null;
}

export function attachWebSocketServer(server: HttpServer) {
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    const client: ClientSocket = {
      ws,
      userId: null,
      displayName: 'Guest',
      isAdminSession: false,
      liveRoomId: null,
      conversationId: null,
    };
    clients.add(client);

    safeSend(ws, {
      type: 'ws:connected',
      onlineUserIds: getOnlineUserIds(),
    });

    ws.on('message', (raw) => {
      let data: Record<string, unknown>;
      try {
        data = JSON.parse(raw.toString()) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = String(data.type || '');

      if (type === 'auth') {
        const token = typeof data.token === 'string' ? data.token : null;
        const found = getUserByToken(token);
        if (found) {
          client.userId = found.user.id;
          client.displayName = found.user.displayName;
          client.isAdminSession = Boolean(found.isAdminSession || found.user.role === 'admin');
          safeSend(ws, {
            type: 'auth:ok',
            userId: found.user.id,
            onlineUserIds: getOnlineUserIds(),
          });
          // Mark undelivered messages in user's conversations as delivered on reconnect
          const db = readDb();
          const myConvIds = new Set(
            db.conversations.filter((c) => c.participantIds.includes(found.user.id)).map((c) => c.id)
          );
          const touchedConvs = new Set<string>();
          for (const msg of db.messages) {
            if (myConvIds.has(msg.conversationId) && msg.senderId !== found.user.id) {
              if (!Array.isArray(msg.deliveredTo)) msg.deliveredTo = [];
              if (!msg.deliveredTo.includes(found.user.id)) {
                msg.deliveredTo.push(found.user.id);
                touchedConvs.add(msg.conversationId);
              }
            }
          }
          if (touchedConvs.size > 0) {
            writeDb(db);
            for (const cid of touchedConvs) {
              const conv = db.conversations.find((c) => c.id === cid);
              if (conv) {
                broadcastToConversation(conv.participantIds, {
                  type: 'chat:delivered',
                  conversationId: cid,
                  userId: found.user.id,
                });
              }
            }
          }
          broadcastPresence();
        } else {
          safeSend(ws, { type: 'auth:error', error: 'Invalid session token' });
        }
        return;
      }

      if (type === 'admin:auth') {
        const adminToken = typeof data.token === 'string' ? data.token : null;
        if (!adminToken) return;
        const db = readDb();
        const session = db.sessions.find((s) => s.token === adminToken && s.expiresAt > Date.now());
        if (session && session.isAdminSession) {
          client.isAdminSession = true;
          safeSend(ws, { type: 'admin:auth_ok' });
        }
        return;
      }

      if (type === 'presence:ping') {
        safeSend(ws, { type: 'presence:pong', onlineUserIds: getOnlineUserIds() });
        return;
      }

      if (type === 'chat:typing') {
        if (!client.userId) return;
        const conversationId = sanitizeText(data.conversationId, 80);
        const isTyping = Boolean(data.isTyping);
        const db = readDb();
        const conv = db.conversations.find((c) => c.id === conversationId);
        if (!conv || !conv.participantIds.includes(client.userId)) return;
        broadcastToConversation(conv.participantIds, {
          type: 'chat:typing',
          conversationId,
          userId: client.userId,
          displayName: client.displayName,
          isTyping,
        });
        return;
      }

      if (type === 'chat:read') {
        if (!client.userId) return;
        const conversationId = sanitizeText(data.conversationId, 80);
        const db = readDb();
        const conv = db.conversations.find((c) => c.id === conversationId);
        if (!conv || !conv.participantIds.includes(client.userId)) return;
        let changed = false;
        for (const msg of db.messages) {
          if (msg.conversationId === conversationId && !msg.readBy.includes(client.userId)) {
            msg.readBy.push(client.userId);
            changed = true;
          }
        }
        if (changed) writeDb(db);
        broadcastToConversation(conv.participantIds, {
          type: 'chat:read',
          conversationId,
          userId: client.userId,
        });
        return;
      }

      // Real WebRTC Signaling for Audio / Video Calls
      if (
        type === 'call:ring' ||
        type === 'call:offer' ||
        type === 'call:answer' ||
        type === 'call:ice' ||
        type === 'call:accept' ||
        type === 'call:reject' ||
        type === 'call:end'
      ) {
        if (!client.userId) {
          safeSend(ws, { type: 'call:error', error: 'Sign in required to place calls.' });
          return;
        }
        const targetUserId = sanitizeText(data.targetUserId, 80);
        if (!targetUserId) return;
        broadcastToUser(targetUserId, {
          ...data,
          fromUserId: client.userId,
          fromDisplayName: client.displayName,
        });
        return;
      }

      // Real Live Streaming Rooms
      if (type === 'live:join') {
        const liveId = sanitizeText(data.liveId, 80);
        if (!liveId) return;
        leaveLiveRoom(client);
        client.liveRoomId = liveId;
        if (!liveRooms.has(liveId)) liveRooms.set(liveId, new Set());
        liveRooms.get(liveId)!.add(client);
        const db = readDb();
        const stream = db.liveStreams.find((s) => s.id === liveId);
        if (stream && client.userId && !stream.viewerIds.includes(client.userId)) {
          stream.viewerIds.push(client.userId);
        }
        const viewerCount = Math.max(liveRooms.get(liveId)!.size, stream?.viewerIds.length || 0);
        if (stream && viewerCount > stream.peakViewers) {
          stream.peakViewers = viewerCount;
        }
        if (stream) writeDb(db);
        broadcastToLiveRoom(liveId, { type: 'live:viewers', liveId, viewerCount });
        return;
      }

      if (type === 'live:leave') {
        leaveLiveRoom(client);
        return;
      }

      // Real WebRTC Host-to-Viewer Live Stream Signaling
      if (type === 'live:watch' || type === 'live:offer' || type === 'live:answer' || type === 'live:ice') {
        const liveId = sanitizeText(data.liveId, 80);
        if (!liveId) return;
        const db = readDb();
        const stream = db.liveStreams.find((s) => s.id === liveId && s.status === 'live');
        if (!stream) return;

        if (type === 'live:watch') {
          if (!client.userId) return;
          if (stream.hostId === client.userId) return;
          broadcastToUser(stream.hostId, {
            type: 'live:watch',
            liveId,
            viewerId: client.userId,
            viewerName: client.displayName,
          });
          return;
        }

        const targetUserId = sanitizeText(data.targetUserId, 80);
        if (!targetUserId || !client.userId) return;
        broadcastToUser(targetUserId, {
          ...data,
          liveId,
          fromUserId: client.userId,
          fromDisplayName: client.displayName,
        });
        return;
      }

      if (type === 'live:comment') {
        if (!client.userId) return;
        const liveId = sanitizeText(data.liveId, 80);
        const text = sanitizeText(data.text, 400);
        if (!liveId || !text) return;
        const db = readDb();
        const stream = db.liveStreams.find((s) => s.id === liveId && s.status === 'live');
        if (!stream) return;
        const comment = {
          id: generateId('lcmt'),
          userId: client.userId,
          displayName: client.displayName,
          text,
          createdAt: new Date().toISOString(),
        };
        stream.comments.push(comment);
        if (stream.comments.length > 200) stream.comments = stream.comments.slice(-200);
        writeDb(db);
        broadcastToLiveRoom(liveId, { type: 'live:comment', liveId, comment });
        return;
      }

      if (type === 'live:reaction') {
        const liveId = sanitizeText(data.liveId, 80);
        const emoji = sanitizeText(data.emoji, 12) || '❤️';
        if (!liveId) return;
        const db = readDb();
        const stream = db.liveStreams.find((s) => s.id === liveId && s.status === 'live');
        if (!stream) return;
        stream.likesCount += 1;
        writeDb(db);
        broadcastToLiveRoom(liveId, {
          type: 'live:reaction',
          liveId,
          emoji,
          likesCount: stream.likesCount,
          fromDisplayName: client.displayName,
        });
      }
    });

    ws.on('close', () => {
      leaveLiveRoom(client);
      clients.delete(client);
      if (client.userId) broadcastPresence();
    });
  });

  return wss;
}
