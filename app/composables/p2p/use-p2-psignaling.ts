// app/composables/p2p/use-p2-psignaling.ts
import { tryOnScopeDispose } from '@vueuse/core';

import {
  decryptJsonPayload,
  deriveSharedAesKey,
  generateEphemeralKeys,
} from '~/utils/crypto';
import { getMessagesFromIDB, upsertSavedRoom } from '~/utils/storage';

import { ICE_SERVERS, MAX_BUFFERED_AMOUNT } from './types';
import { useSharedSignalingSocket } from './use-shared-signaling-socket';
import { p2pLog, sendEncryptedToSession } from './utils';

import type {
  EncryptedDataPayload,
  IncomingSignalMessage,
  OutgoingSignalMessage,
  PeerSession,
} from './types';
import type { AdmissionState, ChatMessage, RoomAccessMode, UseP2POptions, User } from '~/types/chat';

type FileStartPayload = Extract<EncryptedDataPayload, { type: 'file-start' }>;
type RoomJoinedMessage = Extract<IncomingSignalMessage, { type: 'room-joined' }>;
type PendingListMessage = Extract<IncomingSignalMessage, { type: 'pending-list' }>;
type OfferMessage = Extract<IncomingSignalMessage, { type: 'offer' }>;
type AnswerMessage = Extract<IncomingSignalMessage, { type: 'answer' }>;
type IceCandidateMessage = Extract<IncomingSignalMessage, { type: 'ice-candidate' }>;

interface PeerSignalingMeta {
  pendingIceCandidates: RTCIceCandidateInit[];
  makingOffer: boolean;
  ignoreOffer: boolean;
}

export function useP2PSignaling(deps: {
  peers: Map<string, PeerSession>;
  getRoomId: () => string;
  getCurrentUser: () => User;
  options?: UseP2POptions;
  activeDmPeer: Ref<User | null>;
  reloadChannelMessages: () => Promise<void>;
  clearPeerTyping: (userId: string) => void;
  clearTypingState: () => void;
  clearTransfers: () => void;
  onHistorySync: (session: PeerSession, roomId: string, messages: ChatMessage[]) => Promise<void>;
  onIncomingChat: (session: PeerSession, message: ChatMessage) => Promise<void>;
  onIncomingTyping: (session: PeerSession, roomId: string, context: string, isTyping: boolean) => void;
  onIncomingDelete: (messageId: string) => Promise<void>;
  onFileStart: (session: PeerSession, data: FileStartPayload) => void;
  onIncomingBinaryChunk: (session: PeerSession, rawBuffer: ArrayBuffer) => Promise<void>;
  onFileEnd: (transferId: string) => Promise<void>;
}) {
  const toast = useToast();
  const sharedSocket = useSharedSignalingSocket();

  const connectedPeers = ref<User[]>([]);
  const pendingKnocks = ref<User[]>([]);
  const admissionState = ref<AdmissionState>('connecting');
  const denialReason = ref('');
  const isHost = ref(false);
  const hostId = ref('');
  const roomLocked = ref(false);
  const roomAccessMode = ref<RoomAccessMode>('open');
  const localFingerprint = ref('');

  let localKeys: Awaited<ReturnType<typeof generateEphemeralKeys>> | null = null;
  let rtcConfig: RTCConfiguration = ICE_SERVERS;
  let isDisposed = false;
  let hasJoinedOnce = false;

  const iceRestartTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const peerSignalingMeta = new Map<string, PeerSignalingMeta>();

  function getOrCreateSignalingMeta(userId: string): PeerSignalingMeta {
    let meta = peerSignalingMeta.get(userId);
    if (!meta) {
      meta = {
        pendingIceCandidates: [],
        makingOffer: false,
        ignoreOffer: false,
      };
      peerSignalingMeta.set(userId, meta);
    }
    return meta;
  }

  async function flushPendingIceCandidates(userId: string, pc: RTCPeerConnection) {
    const meta = peerSignalingMeta.get(userId);
    if (!meta || meta.pendingIceCandidates.length === 0 || !pc.remoteDescription)
      return;

    const queued = meta.pendingIceCandidates.splice(0, meta.pendingIceCandidates.length);
    for (const candidate of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch (err) {
        if (!meta.ignoreOffer) {
          p2pLog('WebRTC', 'Failed applying queued ICE candidate', err);
        }
      }
    }
  }

  async function resolveIceConfig() {
    try {
      const data = await $fetch<{ iceServers: RTCIceServer[] }>('/api/turn');
      if (data?.iceServers?.length) {
        rtcConfig = { iceServers: data.iceServers };
      }
    } catch {
      rtcConfig = ICE_SERVERS;
    }
  }

  function syncConnectedPeers() {
    connectedPeers.value = Array.from(deps.peers.values()).map(p => p.user);
  }

  async function broadcastIdentityUpdate() {
    const current = toRaw(deps.getCurrentUser());
    for (const session of deps.peers.values()) {
      if (session.connected && session.dc?.readyState === 'open' && session.aesKey) {
        await sendEncryptedToSession(session, {
          type: 'identity-sync',
          user: {
            ...current,
            safetyFingerprint: localFingerprint.value,
          },
        });
      }
    }
  }

  watch(
    () => {
      const u = deps.getCurrentUser();
      return `${u.username}|${u.avatarUrl}|${u.avatarColor}`;
    },
    () => {
      broadcastIdentityUpdate();
    },
  );

  function sendSignal(payload: OutgoingSignalMessage) {
    sharedSocket.send(payload);
  }

  async function handleDataChannelMessage(session: PeerSession, event: MessageEvent) {
    if (!session.aesKey)
      return;

    if (event.data instanceof ArrayBuffer) {
      await deps.onIncomingBinaryChunk(session, event.data);
      return;
    }

    const envelope = JSON.parse(event.data as string) as {
      e2ee?: boolean;
      iv: string;
      ciphertext: string;
    };
    if (!envelope.e2ee)
      return;

    const data = await decryptJsonPayload<EncryptedDataPayload>(
      session.aesKey,
      envelope.iv,
      envelope.ciphertext,
    );

    switch (data.type) {
      case 'identity-sync': {
        session.user = {
          ...session.user,
          ...data.user,
        };
        if (deps.activeDmPeer.value?.id === session.user.id) {
          deps.activeDmPeer.value = { ...session.user };
        }
        syncConnectedPeers();
        break;
      }
      case 'history-sync': {
        await deps.onHistorySync(session, data.roomId, data.messages);
        break;
      }
      case 'chat': {
        await deps.onIncomingChat(session, data.message);
        break;
      }
      case 'typing': {
        deps.onIncomingTyping(session, data.roomId, data.context, data.isTyping);
        break;
      }
      case 'delete': {
        await deps.onIncomingDelete(data.messageId);
        break;
      }
      case 'file-start': {
        deps.onFileStart(session, data);
        break;
      }
      case 'file-end': {
        await deps.onFileEnd(data.transferId);
        break;
      }
    }
  }

  function setupDataChannel(session: PeerSession, dc: RTCDataChannel) {
    dc.binaryType = 'arraybuffer';
    dc.bufferedAmountLowThreshold = MAX_BUFFERED_AMOUNT / 2;

    dc.onopen = async () => {
      p2pLog('DataChannel', `OPEN with ${session.user.username}`);
      const wasConnected = session.connected;
      session.connected = true;
      syncConnectedPeers();

      if (!wasConnected) {
        toast.add({
          title: 'Connected',
          description: `Encrypted connection active with ${session.user.username}`,
          icon: 'i-heroicons-shield-check',
          color: 'success',
        });
      }

      await sendEncryptedToSession(session, {
        type: 'identity-sync',
        user: {
          ...toRaw(deps.getCurrentUser()),
          safetyFingerprint: localFingerprint.value,
        },
      });

      const activeRoom = deps.getRoomId();
      const roomHistory = await getMessagesFromIDB(activeRoom, 'room');
      if (roomHistory.length > 0) {
        await sendEncryptedToSession(session, {
          type: 'history-sync',
          roomId: activeRoom,
          messages: roomHistory.slice(-200),
        });
      }
    };

    dc.onclose = () => {
      session.connected = false;
      deps.clearPeerTyping(session.user.id);
      syncConnectedPeers();
    };

    dc.onmessage = event => handleDataChannelMessage(session, event);
    session.dc = dc;
  }

  function clearIceRestartTimer(userId: string) {
    const timer = iceRestartTimers.get(userId);
    if (timer) {
      clearTimeout(timer);
      iceRestartTimers.delete(userId);
    }
  }

  async function sendOfferForSession(session: PeerSession, remoteUserId: string, iceRestart = false) {
    if (!localKeys || session.pc.signalingState === 'closed')
      return;

    const meta = getOrCreateSignalingMeta(remoteUserId);
    try {
      meta.makingOffer = true;
      const offer = await session.pc.createOffer(iceRestart
        ? { iceRestart: true }
        : undefined);
      if (session.pc.signalingState !== 'stable' && !iceRestart)
        return;

      await session.pc.setLocalDescription(offer);
      if (session.pc.localDescription) {
        sendSignal({
          type: 'offer',
          roomId: deps.getRoomId(),
          from: deps.getCurrentUser().id,
          to: remoteUserId,
          senderUser: {
            ...toRaw(deps.getCurrentUser()),
            publicKeyJwk: localKeys.publicKeyJwk,
            safetyFingerprint: localFingerprint.value,
          },
          sdp: session.pc.localDescription,
        });
      }
    } catch (err) {
      p2pLog('WebRTC', 'Failed creating/sending offer', err);
    } finally {
      meta.makingOffer = false;
    }
  }

  async function createPeerConnection(remoteUser: User, initiator: boolean): Promise<PeerSession> {
    clearIceRestartTimer(remoteUser.id);
    peerSignalingMeta.delete(remoteUser.id);
    const meta = getOrCreateSignalingMeta(remoteUser.id);

    const existing = deps.peers.get(remoteUser.id);
    if (existing) {
      existing.pc.close();
    }

    const pc = new RTCPeerConnection(rtcConfig);
    let aesKey: CryptoKey | null = null;

    if (localKeys && remoteUser.publicKeyJwk) {
      aesKey = await deriveSharedAesKey(localKeys.keyPair.privateKey, remoteUser.publicKeyJwk);
    }

    const session: PeerSession = {
      user: remoteUser,
      pc,
      dc: null,
      aesKey,
      connected: false,
    };
    deps.peers.set(remoteUser.id, session);
    syncConnectedPeers();

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        sendSignal({
          type: 'ice-candidate',
          roomId: deps.getRoomId(),
          from: deps.getCurrentUser().id,
          to: remoteUser.id,
          candidate: event.candidate.toJSON(),
        });
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        clearIceRestartTimer(remoteUser.id);
        return;
      }

      if (pc.connectionState === 'disconnected') {
        // Mobile network handoff or brief background pause: attempt ICE restart before dropping
        clearIceRestartTimer(remoteUser.id);
        const timer = setTimeout(async () => {
          iceRestartTimers.delete(remoteUser.id);
          if (pc.connectionState === 'disconnected' && localKeys) {
            const isPolite = deps.getCurrentUser().id < remoteUser.id;
            if (initiator || isPolite) {
              p2pLog('WebRTC', `Attempting ICE restart with ${remoteUser.username}`);
              await sendOfferForSession(session, remoteUser.id, true);
            }
          }
        }, 2000);
        iceRestartTimers.set(remoteUser.id, timer);
        return;
      }

      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        clearIceRestartTimer(remoteUser.id);
        peerSignalingMeta.delete(remoteUser.id);
        deps.clearPeerTyping(remoteUser.id);
        deps.peers.delete(remoteUser.id);
        if (deps.activeDmPeer.value?.id === remoteUser.id) {
          deps.activeDmPeer.value = null;
          deps.reloadChannelMessages();
        }
        syncConnectedPeers();
      }
    };

    if (initiator) {
      const dc = pc.createDataChannel('e2ee-p2p-stream', { ordered: true });
      setupDataChannel(session, dc);
      await sendOfferForSession(session, remoteUser.id, false);
    } else {
      meta.makingOffer = false;
      pc.ondatachannel = (event) => {
        setupDataChannel(session, event.channel);
      };
    }

    return session;
  }

  function approvePeer(targetUserId: string) {
    const knock = pendingKnocks.value.find(k => k.id === targetUserId);
    sendSignal({
      type: 'admit-decision',
      roomId: deps.getRoomId(),
      targetUserId,
      approved: true,
    });
    toast.add({
      title: 'User Admitted',
      description: `Approved ${knock?.username || 'user'} to join #${deps.getRoomId()}`,
      icon: 'i-heroicons-check-circle',
      color: 'success',
    });
  }

  function denyPeer(targetUserId: string) {
    const knock = pendingKnocks.value.find(k => k.id === targetUserId);
    sendSignal({
      type: 'admit-decision',
      roomId: deps.getRoomId(),
      targetUserId,
      approved: false,
    });
    toast.add({
      title: 'Request Declined',
      description: `Declined join request from ${knock?.username || 'user'}`,
      icon: 'i-heroicons-x-circle',
      color: 'warning',
    });
  }

  function kickPeer(targetUserId: string) {
    const session = deps.peers.get(targetUserId);
    sendSignal({
      type: 'mod-action',
      roomId: deps.getRoomId(),
      action: 'kick',
      targetUserId,
    });
    if (session) {
      toast.add({
        title: 'User Removed',
        description: `${session.user.username} was removed from #${deps.getRoomId()}`,
        icon: 'i-heroicons-no-symbol',
        color: 'error',
      });
      clearIceRestartTimer(targetUserId);
      peerSignalingMeta.delete(targetUserId);
      deps.clearPeerTyping(targetUserId);
      session.pc.close();
      deps.peers.delete(targetUserId);
      syncConnectedPeers();
    }
  }

  function toggleRoomLock() {
    sendSignal({
      type: 'mod-action',
      roomId: deps.getRoomId(),
      action: 'toggle-lock',
    });
  }

  function setRoomAccessMode(mode: RoomAccessMode) {
    sendSignal({
      type: 'mod-action',
      roomId: deps.getRoomId(),
      action: 'set-access-mode',
      accessMode: mode,
    });
  }

  function cleanupPeers() {
    for (const userId of iceRestartTimers.keys()) {
      clearIceRestartTimer(userId);
    }
    peerSignalingMeta.clear();
    for (const session of deps.peers.values()) {
      session.pc.close();
    }
    deps.peers.clear();
    pendingKnocks.value = [];
    deps.activeDmPeer.value = null;
    syncConnectedPeers();
  }

  function sendRoomAnnounce() {
    if (!localKeys)
      return;

    const activeRoom = deps.getRoomId();
    const user = toRaw(deps.getCurrentUser());
    const createAsHost = Boolean(toValue(deps.options?.createAsHost)) || isHost.value;
    const desiredMode = toValue(deps.options?.accessMode) || roomAccessMode.value || 'approval';

    const userPayload: User = {
      ...user,
      publicKeyJwk: localKeys.publicKeyJwk,
      safetyFingerprint: localFingerprint.value,
    };

    if (createAsHost) {
      sendSignal({
        type: 'create-room',
        roomId: activeRoom,
        roomName: activeRoom,
        accessMode: desiredMode,
        user: userPayload,
      });
    } else {
      sendSignal({
        type: 'join-request',
        roomId: activeRoom,
        user: userPayload,
      });
    }
  }

  async function hydrateSessionKey(session: PeerSession, senderUser?: User) {
    if (!senderUser?.publicKeyJwk || !localKeys || session.aesKey)
      return;

    session.user = {
      ...session.user,
      ...senderUser,
    };
    session.aesKey = await deriveSharedAesKey(
      localKeys.keyPair.privateKey,
      senderUser.publicKeyJwk,
    );
    syncConnectedPeers();
  }

  async function connectOrRecoverRemotePeer(remoteUser: User) {
    const existing = deps.peers.get(remoteUser.id);
    const state = existing?.pc.connectionState;
    if (state === 'connected' || state === 'connecting')
      return;

    if (existing && state === 'disconnected') {
      await sendOfferForSession(existing, remoteUser.id, true);
      return;
    }

    await createPeerConnection(remoteUser, true);
  }

  async function handleRoomJoinedSignal(msg: RoomJoinedMessage, activeRoom: string, userId: string) {
    const isSilentRejoin = hasJoinedOnce && admissionState.value === 'admitted';
    hasJoinedOnce = true;
    admissionState.value = 'admitted';
    isHost.value = Boolean(msg.isHost);
    hostId.value = msg.hostId;
    roomLocked.value = Boolean(msg.locked);
    roomAccessMode.value = msg.accessMode || 'open';

    upsertSavedRoom({
      id: activeRoom,
      name: activeRoom,
      role: msg.isHost ? 'host' : 'member',
      accessMode: roomAccessMode.value,
      joinedAt: Date.now(),
    });

    const remotePeers = msg.peers.filter(p => p.id !== userId);
    if (!isSilentRejoin) {
      toast.add({
        title: `Joined #${activeRoom}`,
        description: msg.isHost
          ? `Joined as Host (${remotePeers.length} other user(s) online)`
          : `Joined room (${remotePeers.length} user(s) online)`,
        icon: 'i-heroicons-check-circle',
        color: 'success',
      });
    }

    for (const remoteUser of remotePeers) {
      await connectOrRecoverRemotePeer(remoteUser);
    }
  }

  function handlePendingListSignal(msg: PendingListMessage, activeRoom: string) {
    const prevCount = pendingKnocks.value.length;
    pendingKnocks.value = msg.pending || [];
    const newest = pendingKnocks.value.at(-1);
    if (pendingKnocks.value.length <= prevCount || !newest)
      return;

    toast.add({
      title: 'Join Request',
      description: `${newest.username} wants to join #${activeRoom}`,
      icon: 'i-heroicons-hand-raised',
      color: 'primary',
      actions: [
        {
          label: 'Admit',
          color: 'success',
          onClick: () => approvePeer(newest.id),
        },
      ],
    });
  }

  function handleRoomLockChangedSignal(locked?: boolean) {
    roomLocked.value = Boolean(locked);
    toast.add({
      title: roomLocked.value ? 'Room Locked' : 'Room Unlocked',
      description: roomLocked.value
        ? 'New join requests are blocked.'
        : 'New users can now request to join.',
      icon: roomLocked.value ? 'i-heroicons-lock-closed' : 'i-heroicons-lock-open',
      color: roomLocked.value ? 'warning' : 'success',
    });
  }

  function handleAccessModeChangedSignal(accessMode: RoomAccessMode) {
    roomAccessMode.value = accessMode;
    toast.add({
      title: 'Entry Policy Updated',
      description: `Room set to ${accessMode === 'approval'
        ? 'Approval Required'
        : 'Open Link'}.`,
      icon: 'i-heroicons-shield-check',
      color: 'info',
    });
  }

  async function handlePeerLeftSignal(peerUserId: string, activeRoom: string) {
    const session = deps.peers.get(peerUserId);
    if (!session)
      return;

    toast.add({
      title: `${session.user.username} Left`,
      description: `Disconnected from #${activeRoom}`,
      icon: 'i-heroicons-user-minus',
      color: 'neutral',
    });
    clearIceRestartTimer(peerUserId);
    peerSignalingMeta.delete(peerUserId);
    deps.clearPeerTyping(peerUserId);
    session.pc.close();
    deps.peers.delete(peerUserId);
    if (deps.activeDmPeer.value?.id === peerUserId) {
      deps.activeDmPeer.value = null;
      await deps.reloadChannelMessages();
    }
    syncConnectedPeers();
  }

  async function handleOfferSignal(msg: OfferMessage, activeRoom: string, user: User) {
    if (msg.to !== user.id)
      return;

    const senderUser: User = msg.senderUser || {
      id: msg.from,
      username: 'User',
      avatarColor: 'indigo',
      avatarUrl: '',
    };

    const existing = deps.peers.get(msg.from);
    const session = existing && existing.pc.signalingState !== 'closed'
      ? existing
      : await createPeerConnection(senderUser, false);

    const meta = getOrCreateSignalingMeta(msg.from);
    const isPolite = user.id < msg.from;
    const offerCollision = meta.makingOffer || session.pc.signalingState !== 'stable';

    meta.ignoreOffer = !isPolite && offerCollision;
    if (meta.ignoreOffer) {
      p2pLog('WebRTC', `Ignoring colliding offer from ${senderUser.username} (impolite peer)`);
      return;
    }

    await hydrateSessionKey(session, msg.senderUser);

    if (offerCollision && session.pc.signalingState === 'have-local-offer') {
      await session.pc.setLocalDescription({ type: 'rollback' });
    }

    await session.pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
    await flushPendingIceCandidates(msg.from, session.pc);

    const answer = await session.pc.createAnswer();
    await session.pc.setLocalDescription(answer);
    if (session.pc.localDescription && localKeys) {
      sendSignal({
        type: 'answer',
        roomId: activeRoom,
        from: user.id,
        to: msg.from,
        senderUser: {
          ...user,
          publicKeyJwk: localKeys.publicKeyJwk,
          safetyFingerprint: localFingerprint.value,
        },
        sdp: session.pc.localDescription,
      });
    }
  }

  async function handleAnswerSignal(msg: AnswerMessage, userId: string) {
    if (msg.to !== userId)
      return;

    const session = deps.peers.get(msg.from);
    if (!session || session.pc.signalingState !== 'have-local-offer')
      return;

    await hydrateSessionKey(session, msg.senderUser);
    await session.pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
    await flushPendingIceCandidates(msg.from, session.pc);
  }

  async function handleIceCandidateSignal(msg: IceCandidateMessage, userId: string) {
    if (msg.to !== userId || !msg.candidate)
      return;

    const session = deps.peers.get(msg.from);
    if (!session)
      return;

    const meta = getOrCreateSignalingMeta(msg.from);
    if (!session.pc.remoteDescription) {
      meta.pendingIceCandidates.push(msg.candidate);
      return;
    }

    try {
      await session.pc.addIceCandidate(new RTCIceCandidate(msg.candidate));
    } catch (err) {
      if (!meta.ignoreOffer) {
        p2pLog('WebRTC', 'Failed adding ICE candidate', err);
      }
    }
  }

  async function handleIncomingSignal(msg: IncomingSignalMessage) {
    const activeRoom = deps.getRoomId();
    const user = toRaw(deps.getCurrentUser());

    switch (msg.type) {
      case 'waiting-approval': {
        admissionState.value = 'waiting-approval';
        toast.add({
          title: 'Waiting for Approval',
          description: `Request sent to join #${activeRoom}.`,
          icon: 'i-heroicons-hand-raised',
          color: 'primary',
        });
        break;
      }
      case 'denied': {
        admissionState.value = 'denied';
        denialReason.value = msg.reason || 'Access denied by host.';
        toast.add({
          title: 'Access Declined',
          description: denialReason.value,
          icon: 'i-heroicons-no-symbol',
          color: 'error',
        });
        break;
      }
      case 'kicked': {
        admissionState.value = 'kicked';
        denialReason.value = msg.reason || 'You were removed from this room.';
        cleanupPeers();
        toast.add({
          title: 'Removed from Room',
          description: denialReason.value,
          icon: 'i-heroicons-no-symbol',
          color: 'error',
        });
        break;
      }
      case 'room-joined': {
        await handleRoomJoinedSignal(msg, activeRoom, user.id);
        break;
      }
      case 'pending-list': {
        handlePendingListSignal(msg, activeRoom);
        break;
      }
      case 'room-lock-changed': {
        handleRoomLockChangedSignal(msg.locked);
        break;
      }
      case 'access-mode-changed': {
        handleAccessModeChangedSignal(msg.accessMode);
        break;
      }
      case 'peer-joined': {
        if (msg.user.id !== user.id && !deps.peers.has(msg.user.id)) {
          toast.add({
            title: `${msg.user.username} Joined`,
            description: `Connecting in #${activeRoom}...`,
            icon: 'i-heroicons-user-plus',
            color: 'info',
          });
          await createPeerConnection(msg.user, false);
        }
        break;
      }
      case 'peer-left': {
        await handlePeerLeftSignal(msg.userId, activeRoom);
        break;
      }
      case 'offer': {
        await handleOfferSignal(msg, activeRoom, user);
        break;
      }
      case 'answer': {
        await handleAnswerSignal(msg, user.id);
        break;
      }
      case 'ice-candidate': {
        await handleIceCandidateSignal(msg, user.id);
        break;
      }
    }
  }

  async function connectRoom(opts?: { resetPeers?: boolean }) {
    if (import.meta.server || isDisposed)
      return;

    if (opts?.resetPeers) {
      cleanupPeers();
      deps.clearTypingState();
      deps.clearTransfers();
      hasJoinedOnce = false;
    }

    denialReason.value = '';
    if (!hasJoinedOnce) {
      admissionState.value = 'connecting';
    }

    if (!localKeys) {
      localKeys = await generateEphemeralKeys();
      localFingerprint.value = localKeys.fingerprint;
    }

    await resolveIceConfig();
    await deps.reloadChannelMessages();

    sharedSocket.registerRoom(deps.getRoomId(), {
      onOpen: () => {
        if (!isDisposed && admissionState.value !== 'denied' && admissionState.value !== 'kicked') {
          sendRoomAnnounce();
        }
      },
      onMessage: handleIncomingSignal,
    });
  }

  function dispose() {
    isDisposed = true;
    sharedSocket.unregisterRoom(deps.getRoomId(), true);
    cleanupPeers();
  }

  tryOnScopeDispose(dispose);

  return {
    connectedPeers,
    pendingKnocks,
    admissionState,
    denialReason,
    isHost,
    hostId,
    roomLocked,
    roomAccessMode,
    localFingerprint,
    connectRoom,
    dispose,
    approvePeer,
    denyPeer,
    kickPeer,
    toggleRoomLock,
    setRoomAccessMode,
  };
}
