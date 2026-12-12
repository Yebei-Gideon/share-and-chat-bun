// signaling/server.ts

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

function broadcastToApprovedPeers(room: RoomState, payload: unknown, excludeUserId?: string) {
  for (const [peerId, peerEntry] of room.approvedPeers) {
    if (peerId !== excludeUserId) {
      sendJson(peerEntry.ws, payload);
    }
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

function clearRoomCleanupTimer(room?: RoomState) {
  if (room?.cleanupTimer) {
    clearTimeout(room.cleanupTimer);
    room.cleanupTimer = undefined;
  }
}

function createRoomState(
  roomId: string,
  roomName: string,
  accessMode: 'open' | 'approval',
  hostUser: PeerInfo,
  hostWs: any,
): RoomState {
  const room: RoomState = {
    id: roomId,
    name: roomName,
    accessMode,
    locked: false,
    hostId: hostUser.id,
    hostWs,
    approvedPeers: new Map(),
    approvedUserIds: new Set([hostUser.id]),
    pendingKnocks: new Map(),
    bannedIds: new Set(),
  };
  rooms.set(roomId, room);
  return room;
}

function getOtherApprovedPeers(room: RoomState, excludeUserId: string): PeerInfo[] {
  return Array.from(room.approvedPeers.values())
    .filter(p => p.user.id !== excludeUserId)
    .map(p => p.user);
}

function handleCreateRoom(ws: any, msg: any) {
  let room = rooms.get(msg.roomId);
  clearRoomCleanupTimer(room);

  if (!room) {
    room = createRoomState(
      msg.roomId,
      msg.roomName || msg.roomId,
      msg.accessMode || 'approval',
      msg.user,
      ws,
    );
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

  room.approvedPeers.set(msg.user.id, { ws, user: msg.user });
  ws.data = { roomId: room.id, userId: msg.user.id, username: msg.user.username };

  sendJson(ws, {
    type: 'room-joined',
    roomId: room.id,
    isHost: room.hostId === msg.user.id,
    hostId: room.hostId,
    accessMode: room.accessMode,
    locked: room.locked,
    peers: getOtherApprovedPeers(room, msg.user.id),
  });
  broadcastPendingList(room);
}

function admitPeerToRoom(ws: any, room: RoomState, user: PeerInfo, isHost: boolean, isPreviouslyApproved: boolean) {
  if (isHost)
    room.hostWs = ws;

  room.approvedUserIds.add(user.id);
  room.pendingKnocks.delete(user.id);

  const existingPeers = getOtherApprovedPeers(room, user.id);
  room.approvedPeers.set(user.id, { ws, user });

  log('Admission', 'Peer admitted into channel', {
    roomId: room.id,
    user: user.username,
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

  broadcastToApprovedPeers(room, {
    type: 'peer-joined',
    roomId: room.id,
    user,
  }, user.id);

  if (isHost)
    broadcastPendingList(room);
}

function placePeerInLobby(ws: any, room: RoomState, user: PeerInfo) {
  room.pendingKnocks.set(user.id, { ws, user });
  log('Admission', 'Peer placed in waiting lobby (knocking)', {
    roomId: room.id,
    user: user.username,
    userId: user.id,
    pendingCount: room.pendingKnocks.size,
  });
  sendJson(ws, {
    type: 'waiting-approval',
    roomId: room.id,
    hostId: room.hostId,
  });
  broadcastPendingList(room);
}

function handleJoinRequest(ws: any, msg: any) {
  let room = rooms.get(msg.roomId);
  clearRoomCleanupTimer(room);

  if (!room) {
    const defaultAccessMode = msg.roomId === 'general'
      ? 'open'
      : 'approval';
    room = createRoomState(msg.roomId, msg.roomId, defaultAccessMode, msg.user, ws);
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

  ws.data = { roomId: room.id, userId: msg.user.id, username: msg.user.username };

  const canEnterDirectly = isHost || room.accessMode === 'open' || isPreviouslyApproved;
  if (canEnterDirectly) {
    admitPeerToRoom(ws, room, msg.user, isHost, isPreviouslyApproved);
  } else {
    placePeerInLobby(ws, room, msg.user);
  }
}

function handleAdmitDecision(ws: any, msg: any) {
  const room = rooms.get(msg.roomId);
  const senderId = ws.data?.userId;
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

  if (!msg.approved) {
    log('Moderator', 'Denied peer knock', { roomId: room.id, deniedUser: pending.user.username });
    sendJson(pending.ws, {
      type: 'denied',
      roomId: room.id,
      reason: 'The moderator declined your request to join.',
    });
    return;
  }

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

  broadcastToApprovedPeers(room, {
    type: 'peer-joined',
    roomId: room.id,
    user: pending.user,
  }, pending.user.id);
}

function handleKickAction(room: RoomState, targetUserId: string) {
  const target = room.approvedPeers.get(targetUserId);
  room.approvedPeers.delete(targetUserId);
  room.approvedUserIds.delete(targetUserId);
  room.bannedIds.add(targetUserId);
  log('Moderator', 'Kicked & banned peer', { roomId: room.id, targetUserId });

  if (target) {
    sendJson(target.ws, {
      type: 'kicked',
      roomId: room.id,
      reason: 'You were removed from this channel by the moderator.',
    });
  }
  broadcastToApprovedPeers(room, {
    type: 'peer-left',
    roomId: room.id,
    userId: targetUserId,
  });
}

function handleModAction(ws: any, msg: any) {
  const room = rooms.get(msg.roomId);
  const senderId = ws.data?.userId;
  if (!room || room.hostId !== senderId) {
    log('Moderator', 'Unauthorized mod-action ignored', { roomId: msg.roomId, senderId });
    return;
  }

  if (msg.action === 'kick' && msg.targetUserId) {
    handleKickAction(room, msg.targetUserId);
  } else if (msg.action === 'toggle-lock') {
    room.locked = !room.locked;
    log('Moderator', `Channel lock toggled: ${room.locked ? 'LOCKED' : 'UNLOCKED'}`, { roomId: room.id });
    broadcastToApprovedPeers(room, {
      type: 'room-lock-changed',
      roomId: room.id,
      locked: room.locked,
    });
  } else if (msg.action === 'set-access-mode' && msg.accessMode) {
    room.accessMode = msg.accessMode;
    log('Moderator', `Access mode updated to '${room.accessMode}'`, { roomId: room.id });
    broadcastToApprovedPeers(room, {
      type: 'access-mode-changed',
      roomId: room.id,
      accessMode: room.accessMode,
    });
  }
}

function handleWebRtcRelay(msg: any) {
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

function routeSignalMessage(ws: any, msg: any) {
  if (msg.type === 'create-room' && msg.roomId && msg.user) {
    handleCreateRoom(ws, msg);
    return;
  }
  if (msg.type === 'join-request' && msg.roomId && msg.user) {
    handleJoinRequest(ws, msg);
    return;
  }
  if (msg.type === 'admit-decision' && msg.roomId && msg.targetUserId) {
    handleAdmitDecision(ws, msg);
    return;
  }
  if (msg.type === 'mod-action' && msg.roomId) {
    handleModAction(ws, msg);
    return;
  }
  if (msg.roomId && msg.to) {
    handleWebRtcRelay(msg);
  }
}

function scheduleRoomCleanupIfEmpty(roomId: string, room: RoomState) {
  if (room.approvedPeers.size > 0 || room.pendingKnocks.size > 0)
    return;

  clearRoomCleanupTimer(room);
  room.cleanupTimer = setTimeout(() => {
    const current = rooms.get(roomId);
    if (current && current.approvedPeers.size === 0 && current.pendingKnocks.size === 0) {
      rooms.delete(roomId);
      log('Room', 'Cleaned up idle room after TTL', { roomId });
    }
  }, ROOM_IDLE_TTL_MS);
}

const port = Number(Bun.env.SIGNALING_PORT || 3001);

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

      routeSignalMessage(ws, msg);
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
      if (room.approvedPeers.delete(data.userId)) {
        broadcastToApprovedPeers(room, {
          type: 'peer-left',
          roomId: data.roomId,
          userId: data.userId,
        });
      }
      broadcastPendingList(room);
      scheduleRoomCleanupIfEmpty(data.roomId, room);
    },
  },
});

log('Boot', `E2EE WebRTC Signaling Relay listening on ws://localhost:${port}`);
