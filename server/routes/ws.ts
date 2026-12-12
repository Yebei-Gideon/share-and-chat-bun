// server/routes/ws.ts
interface PeerInfo {
  id: string;
  username: string;
  avatarColor: string;
  avatarUrl: string;
  publicKeyJwk?: JsonWebKey;
  safetyFingerprint?: string;
}

interface SocketRoomMeta {
  roomId: string;
  userId: string;
  username?: string;
}

interface RoomState {
  id: string;
  name: string;
  accessMode: 'open' | 'approval';
  locked: boolean;
  hostId: string;
  hostPeer: any;
  approvedPeers: Map<string, { peer: any; user: PeerInfo }>;
  approvedUserIds: Set<string>;
  pendingKnocks: Map<string, { peer: any; user: PeerInfo }>;
  bannedIds: Set<string>;
  graceTimers: Map<string, ReturnType<typeof setTimeout>>;
  cleanupTimer?: ReturnType<typeof setTimeout>;
}

const ROOM_IDLE_TTL_MS = 5 * 60 * 1000;
const DISCONNECT_GRACE_MS = 8 * 1000;

const rooms = new Map<string, RoomState>();
const socketRooms = new WeakMap<object, Map<string, SocketRoomMeta>>();

function log(scope: string, message: string, meta?: Record<string, unknown>) {
  const ts = new Date().toISOString();
  if (meta) {
    console.log(`[${ts}] [Signaling:${scope}] ${message}`, JSON.stringify(meta));
  } else {
    console.log(`[${ts}] [Signaling:${scope}] ${message}`);
  }
}

function sendJson(peer: any, payload: unknown) {
  try {
    peer.send(JSON.stringify(payload));
  } catch (err) {
    log('WS', 'Failed to send payload to socket (likely closed)', {
      error: String(err),
    });
  }
}

function getPeerRoomMap(peer: object): Map<string, SocketRoomMeta> {
  let map = socketRooms.get(peer);
  if (!map) {
    map = new Map<string, SocketRoomMeta>();
    socketRooms.set(peer, map);
  }
  return map;
}

function clearGraceTimer(room: RoomState, userId: string): boolean {
  const existing = room.graceTimers.get(userId);
  if (existing) {
    clearTimeout(existing);
    room.graceTimers.delete(userId);
    return true;
  }
  return false;
}

function clearRoomCleanupTimer(room?: RoomState) {
  if (room?.cleanupTimer) {
    clearTimeout(room.cleanupTimer);
    room.cleanupTimer = undefined;
  }
}

function broadcastToApprovedPeers(room: RoomState, payload: unknown, excludeUserId?: string) {
  for (const [peerId, peerEntry] of room.approvedPeers) {
    if (peerId !== excludeUserId) {
      sendJson(peerEntry.peer, payload);
    }
  }
}

function broadcastPendingList(room: RoomState) {
  if (!room.hostPeer)
    return;
  const pending = Array.from(room.pendingKnocks.values()).map(p => p.user);
  log('Room', `Broadcasting pending knock list (${pending.length}) to host`, {
    roomId: room.id,
    hostId: room.hostId,
  });
  sendJson(room.hostPeer, {
    type: 'pending-list',
    roomId: room.id,
    pending,
  });
}

function isRoomIdle(room: RoomState): boolean {
  return room.approvedPeers.size === 0
    && room.pendingKnocks.size === 0
    && room.graceTimers.size === 0;
}

function scheduleRoomCleanupIfEmpty(roomId: string, room: RoomState) {
  if (!isRoomIdle(room))
    return;

  clearRoomCleanupTimer(room);
  room.cleanupTimer = setTimeout(() => {
    const current = rooms.get(roomId);
    if (current && isRoomIdle(current)) {
      rooms.delete(roomId);
      log('Room', 'Cleaned up idle room after TTL', { roomId });
    }
  }, ROOM_IDLE_TTL_MS);
}

function detachUserFromRoom(peer: object, roomId: string, userId: string) {
  const room = rooms.get(roomId);
  if (!room)
    return;

  clearGraceTimer(room, userId);

  let pendingChanged = false;
  const pendingEntry = room.pendingKnocks.get(userId);
  if (pendingEntry?.peer === peer) {
    room.pendingKnocks.delete(userId);
    pendingChanged = true;
  }

  const approvedEntry = room.approvedPeers.get(userId);
  if (approvedEntry?.peer === peer) {
    room.approvedPeers.delete(userId);
    broadcastToApprovedPeers(room, {
      type: 'peer-left',
      roomId,
      userId,
    });
  }

  if (pendingChanged) {
    broadcastPendingList(room);
  }
  scheduleRoomCleanupIfEmpty(roomId, room);
}

function peerOwnsSession(room: RoomState, peer: object, userId: string): boolean {
  return room.approvedPeers.get(userId)?.peer === peer
    || room.pendingKnocks.get(userId)?.peer === peer;
}

function scheduleGracefulDetach(peer: object, roomId: string, userId: string, username?: string) {
  const room = rooms.get(roomId);
  if (!room || !peerOwnsSession(room, peer, userId))
    return;

  clearGraceTimer(room, userId);
  log('WS', `Starting ${DISCONNECT_GRACE_MS}ms reconnect grace period`, {
    roomId,
    user: username,
    userId,
  });

  const timer = setTimeout(() => {
    room.graceTimers.delete(userId);
    const currentRoom = rooms.get(roomId);
    if (currentRoom && peerOwnsSession(currentRoom, peer, userId)) {
      log('WS', 'Grace period expired; detaching peer from channel', {
        roomId,
        user: username,
        userId,
      });
      detachUserFromRoom(peer, roomId, userId);
    }
  }, DISCONNECT_GRACE_MS);

  room.graceTimers.set(userId, timer);
}

function createRoomState(
  roomId: string,
  roomName: string,
  accessMode: 'open' | 'approval',
  hostUser: PeerInfo,
  hostPeer: any,
): RoomState {
  const room: RoomState = {
    id: roomId,
    name: roomName,
    accessMode,
    locked: false,
    hostId: hostUser.id,
    hostPeer,
    approvedPeers: new Map(),
    approvedUserIds: new Set([hostUser.id]),
    pendingKnocks: new Map(),
    bannedIds: new Set(),
    graceTimers: new Map(),
  };
  rooms.set(roomId, room);
  return room;
}

function getOtherApprovedPeers(room: RoomState, excludeUserId: string): PeerInfo[] {
  return Array.from(room.approvedPeers.values())
    .filter(p => p.user.id !== excludeUserId)
    .map(p => p.user);
}

function handleLeaveRoom(peer: object, msg: any) {
  const peerRooms = getPeerRoomMap(peer);
  const meta = peerRooms.get(msg.roomId);
  if (!meta)
    return;

  peerRooms.delete(msg.roomId);
  detachUserFromRoom(peer, msg.roomId, meta.userId);
  log('Room', 'Peer left channel gracefully', {
    roomId: msg.roomId,
    user: meta.username,
  });
}

function handleCreateRoom(peer: any, msg: any) {
  let room = rooms.get(msg.roomId);
  clearRoomCleanupTimer(room);

  if (!room) {
    room = createRoomState(
      msg.roomId,
      msg.roomName || msg.roomId,
      msg.accessMode || 'approval',
      msg.user,
      peer,
    );
    log('Room', 'Created new moderated channel', {
      roomId: room.id,
      host: msg.user.username,
      hostId: msg.user.id,
      accessMode: room.accessMode,
    });
  } else if (room.hostId === msg.user.id) {
    room.hostPeer = peer;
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

  const recoveredWithinGrace = clearGraceTimer(room, msg.user.id);
  const previousEntry = room.approvedPeers.get(msg.user.id);

  room.approvedPeers.set(msg.user.id, { peer, user: msg.user });
  getPeerRoomMap(peer).set(room.id, {
    roomId: room.id,
    userId: msg.user.id,
    username: msg.user.username,
  });

  sendJson(peer, {
    type: 'room-joined',
    roomId: room.id,
    isHost: room.hostId === msg.user.id,
    hostId: room.hostId,
    accessMode: room.accessMode,
    locked: room.locked,
    peers: getOtherApprovedPeers(room, msg.user.id),
  });

  if (!previousEntry && !recoveredWithinGrace) {
    broadcastToApprovedPeers(room, {
      type: 'peer-joined',
      roomId: room.id,
      user: msg.user,
    }, msg.user.id);
  }

  broadcastPendingList(room);
}

function admitPeerOnJoin(
  peer: any,
  room: RoomState,
  user: PeerInfo,
  isHost: boolean,
  isPreviouslyApproved: boolean,
  recoveredWithinGrace: boolean,
) {
  if (isHost)
    room.hostPeer = peer;

  const wasAlreadyPresent = room.approvedPeers.has(user.id);
  room.approvedUserIds.add(user.id);
  room.pendingKnocks.delete(user.id);

  const existingPeers = getOtherApprovedPeers(room, user.id);
  room.approvedPeers.set(user.id, { peer, user });

  log('Admission', 'Peer admitted into channel', {
    roomId: room.id,
    user: user.username,
    isHost,
    reconnected: (isPreviouslyApproved && !isHost) || recoveredWithinGrace,
    activePeers: room.approvedPeers.size,
  });

  sendJson(peer, {
    type: 'room-joined',
    roomId: room.id,
    isHost,
    hostId: room.hostId,
    accessMode: room.accessMode,
    locked: room.locked,
    peers: existingPeers,
  });

  if (!wasAlreadyPresent && !recoveredWithinGrace) {
    broadcastToApprovedPeers(room, {
      type: 'peer-joined',
      roomId: room.id,
      user,
    }, user.id);
  }

  if (isHost)
    broadcastPendingList(room);
}

function queuePeerKnock(peer: any, room: RoomState, user: PeerInfo, recoveredWithinGrace: boolean) {
  const wasAlreadyKnocking = room.pendingKnocks.has(user.id);
  room.pendingKnocks.set(user.id, { peer, user });

  log('Admission', 'Peer placed in waiting lobby (knocking)', {
    roomId: room.id,
    user: user.username,
    userId: user.id,
    pendingCount: room.pendingKnocks.size,
    reboundSocket: wasAlreadyKnocking || recoveredWithinGrace,
  });

  sendJson(peer, {
    type: 'waiting-approval',
    roomId: room.id,
    hostId: room.hostId,
  });

  if (!wasAlreadyKnocking && !recoveredWithinGrace) {
    broadcastPendingList(room);
  }
}

function handleJoinRequest(peer: any, msg: any) {
  let room = rooms.get(msg.roomId);
  clearRoomCleanupTimer(room);

  if (!room) {
    const defaultAccessMode = msg.roomId === 'general'
      ? 'open'
      : 'approval';
    room = createRoomState(msg.roomId, msg.roomId, defaultAccessMode, msg.user, peer);
    log('Room', 'Auto-initialized channel on first join', {
      roomId: room.id,
      host: msg.user.username,
      accessMode: room.accessMode,
    });
  }

  if (room.bannedIds.has(msg.user.id)) {
    log('Admission', 'Rejected banned peer', {
      roomId: room.id,
      user: msg.user.username,
      userId: msg.user.id,
    });
    sendJson(peer, {
      type: 'denied',
      roomId: room.id,
      reason: 'You have been banned from this channel.',
    });
    return;
  }

  const isHost = room.hostId === msg.user.id;
  const isPreviouslyApproved = room.approvedUserIds.has(msg.user.id);

  if (room.locked && !isHost && !isPreviouslyApproved) {
    log('Admission', 'Rejected peer because channel is locked', {
      roomId: room.id,
      user: msg.user.username,
    });
    sendJson(peer, {
      type: 'denied',
      roomId: room.id,
      reason: 'This channel is currently locked by the moderator.',
    });
    return;
  }

  const recoveredWithinGrace = clearGraceTimer(room, msg.user.id);
  getPeerRoomMap(peer).set(room.id, {
    roomId: room.id,
    userId: msg.user.id,
    username: msg.user.username,
  });

  const canEnterDirectly = isHost || room.accessMode === 'open' || isPreviouslyApproved;
  if (canEnterDirectly) {
    admitPeerOnJoin(peer, room, msg.user, isHost, isPreviouslyApproved, recoveredWithinGrace);
  } else {
    queuePeerKnock(peer, room, msg.user, recoveredWithinGrace);
  }
}

function handleAdmitDecision(peer: object, msg: any) {
  const room = rooms.get(msg.roomId);
  const senderId = getPeerRoomMap(peer).get(msg.roomId)?.userId;
  if (!room || room.hostId !== senderId) {
    log('Moderator', 'Unauthorized admit-decision ignored', { roomId: msg.roomId, senderId });
    return;
  }

  const pending = room.pendingKnocks.get(msg.targetUserId);
  if (!pending) {
    log('Moderator', 'Target user no longer in pendingKnocks', {
      roomId: room.id,
      targetUserId: msg.targetUserId,
    });
    return;
  }

  clearGraceTimer(room, msg.targetUserId);
  room.pendingKnocks.delete(msg.targetUserId);
  broadcastPendingList(room);

  if (!msg.approved) {
    log('Moderator', 'Denied peer knock', { roomId: room.id, deniedUser: pending.user.username });
    sendJson(pending.peer, {
      type: 'denied',
      roomId: room.id,
      reason: 'The moderator declined your request to join.',
    });
    return;
  }

  room.approvedUserIds.add(pending.user.id);
  const existingPeers = Array.from(room.approvedPeers.values()).map(p => p.user);
  room.approvedPeers.set(pending.user.id, pending);
  log('Moderator', 'Approved & whitelisted peer', {
    roomId: room.id,
    admittedUser: pending.user.username,
  });

  sendJson(pending.peer, {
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
  clearGraceTimer(room, targetUserId);
  const target = room.approvedPeers.get(targetUserId);
  room.approvedPeers.delete(targetUserId);
  room.approvedUserIds.delete(targetUserId);
  room.bannedIds.add(targetUserId);
  log('Moderator', 'Kicked & banned peer', { roomId: room.id, targetUserId });

  if (target) {
    sendJson(target.peer, {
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

function handleModAction(peer: object, msg: any) {
  const room = rooms.get(msg.roomId);
  const senderId = getPeerRoomMap(peer).get(msg.roomId)?.userId;
  if (!room || room.hostId !== senderId) {
    log('Moderator', 'Unauthorized mod-action ignored', { roomId: msg.roomId, senderId });
    return;
  }

  if (msg.action === 'kick' && msg.targetUserId) {
    handleKickAction(room, msg.targetUserId);
  } else if (msg.action === 'toggle-lock') {
    room.locked = !room.locked;
    log('Moderator', `Channel lock toggled: ${room.locked ? 'LOCKED' : 'UNLOCKED'}`, {
      roomId: room.id,
    });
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
    sendJson(target.peer, msg);
  } else {
    log('WebRTC', `Target peer not found for '${msg.type}'`, {
      roomId: msg.roomId,
      to: msg.to,
    });
  }
}

function routeSignalMessage(peer: any, msg: any) {
  if (msg.type === 'ping') {
    sendJson(peer, { type: 'pong', ts: msg.ts || Date.now() });
    return;
  }
  if (msg.type === 'leave-room' && msg.roomId) {
    handleLeaveRoom(peer, msg);
    return;
  }
  if (msg.type === 'create-room' && msg.roomId && msg.user) {
    handleCreateRoom(peer, msg);
    return;
  }
  if (msg.type === 'join-request' && msg.roomId && msg.user) {
    handleJoinRequest(peer, msg);
    return;
  }
  if (msg.type === 'admit-decision' && msg.roomId && msg.targetUserId) {
    handleAdmitDecision(peer, msg);
    return;
  }
  if (msg.type === 'mod-action' && msg.roomId) {
    handleModAction(peer, msg);
    return;
  }
  if (msg.roomId && msg.to) {
    handleWebRtcRelay(msg);
  }
}

export default defineWebSocketHandler({
  open() {
    log('WS', 'New client socket connected');
  },

  message(peer, raw) {
    let msg: any;
    try {
      msg = JSON.parse(raw.text());
    } catch (err) {
      log('WS', 'Received malformed JSON message', {
        error: String(err),
      });
      return;
    }

    routeSignalMessage(peer, msg);
  },

  close(peer, details) {
    const peerRooms = socketRooms.get(peer);
    const roomIds = peerRooms
      ? Array.from(peerRooms.keys())
      : [];
    const sampleMeta = peerRooms
      ? peerRooms.values().next().value
      : undefined;

    log('WS', 'Client socket closed', {
      code: details.code,
      reason: details.reason || 'none',
      user: sampleMeta?.username,
      rooms: roomIds,
    });

    if (!peerRooms)
      return;

    for (const [roomId, meta] of peerRooms.entries()) {
      if (details.code === 1000 && details.reason === 'pagehide') {
        detachUserFromRoom(peer, roomId, meta.userId);
      } else {
        scheduleGracefulDetach(peer, roomId, meta.userId, meta.username);
      }
    }
    peerRooms.clear();
  },
});
