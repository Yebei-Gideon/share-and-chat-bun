// signaling/server.ts
import process from 'node:process';

interface PeerInfo {
  id: string;
  username: string;
  avatarColor: string;
  avatarUrl: string;
  publicKeyJwk: JsonWebKey;
}

interface RoomState {
  id: string;
  name: string;
  accessMode: 'open' | 'approval';
  locked: boolean;
  hostId: string;
  hostWs: any;
  approvedPeers: Map<string, { ws: any; user: PeerInfo }>;
  approvedUserIds: Set<string>;
  pendingKnocks: Map<string, { ws: any; user: PeerInfo }>;
  bannedIds: Set<string>;
  cleanupTimer?: ReturnType<typeof setTimeout>;
}

const ROOM_IDLE_TTL_MS = 5 * 60 * 1000;
const rooms = new Map<string, RoomState>();

function log(scope: string, message: string, meta?: Record<string, unknown>) {
  const ts = new Date().toISOString();
  if (meta) {
    console.log(`[${ts}] [Signaling:${scope}] ${message}`, JSON.stringify(meta));
  } else {
    console.log(`[${ts}] [Signaling:${scope}] ${message}`);
  }
}

function sendJson(ws: any, payload: unknown) {
  try {
    ws.send(JSON.stringify(payload));
  } catch (err) {
    log('WS', 'Failed to send payload to socket (likely closed)', {
      error: String(err),
    });
  }
}

function broadcastPendingList(room: RoomState) {
  if (!room.hostWs)
    return;
  const pending = Array.from(room.pendingKnocks.values()).map(p => p.user);
  log('Room', `Broadcasting pending knock list (${pending.length}) to host`, { roomId: room.id, hostId: room.hostId });
  sendJson(room.hostWs, {
    type: 'pending-list',
    roomId: room.id,
    pending,
  });
}

const port = Number(process.env.SIGNALING_PORT || 3001);

Bun.serve({
  hostname: '0.0.0.0',
  port,
  fetch(req, server) {
    const url = new URL(req.url);
    if (server.upgrade(req)) {
      log('HTTP', 'Upgraded incoming request to WebSocket', { path: url.pathname });
      return;
    }
    return new Response('E2EE WebRTC Signaling Relay Active', { status: 200 });
  },
  websocket: {
    open() {
      log('WS', 'New client socket connected');
    },

    message(ws, raw) {
      let msg: any;
      try {
        msg = JSON.parse(String(raw));
      } catch (err) {
        log('WS', 'Received malformed JSON message', {
          error: String(err),
        });
        return;
      }

      // 1. Create or claim room as Moderator
      if (msg.type === 'create-room' && msg.roomId && msg.user) {
        let room = rooms.get(msg.roomId);
        if (room?.cleanupTimer) {
          clearTimeout(room.cleanupTimer);
          room.cleanupTimer = undefined;
        }

        if (!room) {
          room = {
            id: msg.roomId,
            name: msg.roomName || msg.roomId,
            accessMode: msg.accessMode || 'approval',
            locked: false,
            hostId: msg.user.id,
            hostWs: ws,
            approvedPeers: new Map(),
            approvedUserIds: new Set([msg.user.id]),
            pendingKnocks: new Map(),
            bannedIds: new Set(),
          };
          rooms.set(msg.roomId, room);
          log('Room', 'Created new moderated channel', {
            roomId: room.id,
            host: msg.user.username,
            hostId: msg.user.id,
            accessMode: room.accessMode,
          });
        } else if (room.hostId === msg.user.id) {
          room.hostWs = ws;
          room.accessMode = msg.accessMode || room.accessMode;
          room.approvedUserIds.add(msg.user.id);
          log('Room', 'Host reclaimed existing channel', {
            roomId: room.id,
            host: msg.user.username,
            accessMode: room.accessMode,
          });
        } else {
          log('Room', 'Non-host attempted create-room on existing channel; treating as join', {
            roomId: room.id,
            user: msg.user.username,
          });
        }

        room.approvedPeers.set(msg.user.id, { ws, user: msg.user })
        ;(ws as any).data = { roomId: room.id, userId: msg.user.id, username: msg.user.username };

        const existingPeers = Array.from(room.approvedPeers.values())
          .filter(p => p.user.id !== msg.user.id)
          .map(p => p.user);

        sendJson(ws, {
          type: 'room-joined',
          roomId: room.id,
          isHost: room.hostId === msg.user.id,
          hostId: room.hostId,
          accessMode: room.accessMode,
          locked: room.locked,
          peers: existingPeers,
        });
        broadcastPendingList(room);
        return;
      }

      // 2. Join or Knock on an existing room
      if (msg.type === 'join-request' && msg.roomId && msg.user) {
        let room = rooms.get(msg.roomId);
        if (room?.cleanupTimer) {
          clearTimeout(room.cleanupTimer);
          room.cleanupTimer = undefined;
        }

        if (!room) {
          room = {
            id: msg.roomId,
            name: msg.roomId,
            accessMode: msg.roomId === 'general'
              ? 'open'
              : 'approval',
            locked: false,
            hostId: msg.user.id,
            hostWs: ws,
            approvedPeers: new Map(),
            approvedUserIds: new Set([msg.user.id]),
            pendingKnocks: new Map(),
            bannedIds: new Set(),
          };
          rooms.set(msg.roomId, room);
          log('Room', 'Auto-initialized channel on first join', {
            roomId: room.id,
            host: msg.user.username,
            accessMode: room.accessMode,
          });
        }

        if (room.bannedIds.has(msg.user.id)) {
          log('Admission', 'Rejected banned peer', { roomId: room.id, user: msg.user.username, userId: msg.user.id });
          sendJson(ws, { type: 'denied', roomId: room.id, reason: 'You have been banned from this channel.' });
          return;
        }

        const isHost = room.hostId === msg.user.id;
        const isPreviouslyApproved = room.approvedUserIds.has(msg.user.id);

        if (room.locked && !isHost && !isPreviouslyApproved) {
          log('Admission', 'Rejected peer because channel is locked', { roomId: room.id, user: msg.user.username });
          sendJson(ws, { type: 'denied', roomId: room.id, reason: 'This channel is currently locked by the moderator.' });
          return;
        }

        ;(ws as any).data = { roomId: room.id, userId: msg.user.id, username: msg.user.username };

        const canEnterDirectly = isHost || room.accessMode === 'open' || isPreviouslyApproved;

        if (canEnterDirectly) {
          if (isHost)
            room.hostWs = ws;

          room.approvedUserIds.add(msg.user.id);
          room.pendingKnocks.delete(msg.user.id);

          const existingPeers = Array.from(room.approvedPeers.values())
            .filter(p => p.user.id !== msg.user.id)
            .map(p => p.user);

          room.approvedPeers.set(msg.user.id, { ws, user: msg.user });
          log('Admission', 'Peer admitted into channel', {
            roomId: room.id,
            user: msg.user.username,
            isHost,
            reconnected: isPreviouslyApproved && !isHost,
            activePeers: room.approvedPeers.size,
          });

          sendJson(ws, {
            type: 'room-joined',
            roomId: room.id,
            isHost,
            hostId: room.hostId,
            accessMode: room.accessMode,
            locked: room.locked,
            peers: existingPeers,
          });

          for (const [peerId, peerEntry] of room.approvedPeers) {
            if (peerId !== msg.user.id) {
              sendJson(peerEntry.ws, {
                type: 'peer-joined',
                roomId: room.id,
                user: msg.user,
              });
            }
          }
          if (isHost)
            broadcastPendingList(room);
        } else {
          room.pendingKnocks.set(msg.user.id, { ws, user: msg.user });
          log('Admission', 'Peer placed in waiting lobby (knocking)', {
            roomId: room.id,
            user: msg.user.username,
            userId: msg.user.id,
            pendingCount: room.pendingKnocks.size,
          });
          sendJson(ws, {
            type: 'waiting-approval',
            roomId: room.id,
            hostId: room.hostId,
          });
          broadcastPendingList(room);
        }
        return;
      }

      // 3. Moderator Admission Decision (Approve / Deny)
      if (msg.type === 'admit-decision' && msg.roomId && msg.targetUserId) {
        const room = rooms.get(msg.roomId);
        const senderId = (ws as any).data?.userId;
        if (!room || room.hostId !== senderId) {
          log('Moderator', 'Unauthorized admit-decision ignored', { roomId: msg.roomId, senderId });
          return;
        }

        const pending = room.pendingKnocks.get(msg.targetUserId);
        if (!pending) {
          log('Moderator', 'Target user no longer in pendingKnocks', { roomId: room.id, targetUserId: msg.targetUserId });
          return;
        }

        room.pendingKnocks.delete(msg.targetUserId);
        broadcastPendingList(room);

        if (msg.approved) {
          room.approvedUserIds.add(pending.user.id);
          const existingPeers = Array.from(room.approvedPeers.values()).map(p => p.user);
          room.approvedPeers.set(pending.user.id, pending);
          log('Moderator', 'Approved & whitelisted peer', { roomId: room.id, admittedUser: pending.user.username });

          sendJson(pending.ws, {
            type: 'room-joined',
            roomId: room.id,
            isHost: false,
            hostId: room.hostId,
            accessMode: room.accessMode,
            locked: room.locked,
            peers: existingPeers,
          });

          for (const [peerId, peerEntry] of room.approvedPeers) {
            if (peerId !== pending.user.id) {
              sendJson(peerEntry.ws, {
                type: 'peer-joined',
                roomId: room.id,
                user: pending.user,
              });
            }
          }
        } else {
          log('Moderator', 'Denied peer knock', { roomId: room.id, deniedUser: pending.user.username });
          sendJson(pending.ws, {
            type: 'denied',
            roomId: room.id,
            reason: 'The moderator declined your request to join.',
          });
        }
        return;
      }

      // 4. Moderator Kick / Ban / Lock Controls
      if (msg.type === 'mod-action' && msg.roomId) {
        const room = rooms.get(msg.roomId);
        const senderId = (ws as any).data?.userId;
        if (!room || room.hostId !== senderId) {
          log('Moderator', 'Unauthorized mod-action ignored', { roomId: msg.roomId, senderId });
          return;
        }

        if (msg.action === 'kick' && msg.targetUserId) {
          const target = room.approvedPeers.get(msg.targetUserId);
          room.approvedPeers.delete(msg.targetUserId);
          room.approvedUserIds.delete(msg.targetUserId);
          room.bannedIds.add(msg.targetUserId);
          log('Moderator', 'Kicked & banned peer', { roomId: room.id, targetUserId: msg.targetUserId });

          if (target) {
            sendJson(target.ws, {
              type: 'kicked',
              roomId: room.id,
              reason: 'You were removed from this channel by the moderator.',
            });
          }
          for (const [, peerEntry] of room.approvedPeers) {
            sendJson(peerEntry.ws, {
              type: 'peer-left',
              roomId: room.id,
              userId: msg.targetUserId,
            });
          }
        } else if (msg.action === 'toggle-lock') {
          room.locked = !room.locked;
          log('Moderator', `Channel lock toggled: ${room.locked ? 'LOCKED' : 'UNLOCKED'}`, { roomId: room.id });
          for (const [, peerEntry] of room.approvedPeers) {
            sendJson(peerEntry.ws, {
              type: 'room-lock-changed',
              roomId: room.id,
              locked: room.locked,
            });
          }
        } else if (msg.action === 'set-access-mode' && msg.accessMode) {
          room.accessMode = msg.accessMode;
          log('Moderator', `Access mode updated to '${room.accessMode}'`, { roomId: room.id });
          for (const [, peerEntry] of room.approvedPeers) {
            sendJson(peerEntry.ws, {
              type: 'access-mode-changed',
              roomId: room.id,
              accessMode: room.accessMode,
            });
          }
        }
        return;
      }

      // 5. Targeted WebRTC Handshake Relay
      if (msg.roomId && msg.to) {
        const room = rooms.get(msg.roomId);
        if (!room) {
          log('WebRTC', 'Dropped signal for unknown room', { type: msg.type, roomId: msg.roomId });
          return;
        }
        const target = room.approvedPeers.get(msg.to);
        if (target) {
          log('WebRTC', `Relaying '${msg.type}'`, { roomId: msg.roomId, from: msg.from, to: msg.to });
          sendJson(target.ws, msg);
        } else {
          log('WebRTC', `Target peer not found for '${msg.type}'`, { roomId: msg.roomId, to: msg.to });
        }
      }
    },

    close(ws, code, reason) {
      const data = (ws as any).data as { roomId: string; userId: string; username?: string } | undefined;
      log('WS', 'Client socket closed', {
        code,
        reason: reason || 'none',
        user: data?.username,
        roomId: data?.roomId,
      });

      if (!data)
        return;
      const room = rooms.get(data.roomId);
      if (!room)
        return;

      room.pendingKnocks.delete(data.userId);
      if (room.approvedPeers.has(data.userId)) {
        room.approvedPeers.delete(data.userId);
        for (const [, peerEntry] of room.approvedPeers) {
          sendJson(peerEntry.ws, {
            type: 'peer-left',
            roomId: data.roomId,
            userId: data.userId,
          });
        }
      }
      broadcastPendingList(room);

      if (room.approvedPeers.size === 0 && room.pendingKnocks.size === 0) {
        if (room.cleanupTimer)
          clearTimeout(room.cleanupTimer);
        room.cleanupTimer = setTimeout(() => {
          const current = rooms.get(data.roomId);
          if (current && current.approvedPeers.size === 0 && current.pendingKnocks.size === 0) {
            rooms.delete(data.roomId);
            log('Room', 'Cleaned up idle room after TTL', { roomId: data.roomId });
          }
        }, ROOM_IDLE_TTL_MS);
      }
    },
  },
});

log('Boot', `E2EE WebRTC Signaling Relay listening on ws://localhost:${port}`);
