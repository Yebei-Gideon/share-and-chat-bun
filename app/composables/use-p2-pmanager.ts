// app/composables/use-p2p-manager.ts
import { useEventListener } from '@vueuse/core';

import { getOrCreateUserProfile, getSavedRooms, removeSavedRoom } from '~/utils/storage';

import { useP2PMessaging } from './p2p/use-p2-pmessaging';
import { useP2PSignaling } from './p2p/use-p2-psignaling';
import { useP2PTransfer } from './p2p/use-p2-ptransfer';
import { useSharedSignalingSocket } from './p2p/use-shared-signaling-socket';

import type { PeerSession } from './p2p/types';
import type { EffectScope } from 'vue';
import type {
  ActiveTransfer,
  AdmissionState,
  ChatMessage,
  FileItem,
  ReplyTarget,
  RoomAccessMode,
  UseP2POptions,
  User,
} from '~/types/chat';

export interface ManagedRoomSession {
  roomId: string;
  scope: EffectScope;
  peers: Map<string, PeerSession>;
  activeDmPeer: Ref<User | null>;
  isViewing: Ref<boolean>;
  unreadCount: Ref<number>;
  messages: Ref<ChatMessage[]>;
  connectedPeers: Ref<User[]>;
  pendingKnocks: Ref<User[]>;
  typingUsernames: ComputedRef<string[]>;
  typingUserIds: ComputedRef<string[]>;
  activeTransfers: Ref<Record<string, ActiveTransfer>>;
  admissionState: Ref<AdmissionState>;
  denialReason: Ref<string>;
  isHost: Ref<boolean>;
  hostId: Ref<string>;
  roomLocked: Ref<boolean>;
  roomAccessMode: Ref<RoomAccessMode>;
  localFingerprint: Ref<string>;
  selectDmPeer: (peer: User | null) => Promise<void>;
  selectDmPeerById: (userId: string | null) => Promise<void>;
  sendTextMessage: (
    content: string,
    files?: FileItem[],
    type?: 'text' | 'file' | 'folder',
    replyTo?: ReplyTarget | null,
  ) => Promise<void>;
  sendFilesAndMessage: (
    rawFiles: File[],
    caption: string,
    isFolder: boolean,
    replyTo?: ReplyTarget | null,
  ) => Promise<void>;
  sendTyping: (isTyping: boolean) => void;
  deleteMessage: (messageId: string) => Promise<void>;
  approvePeer: (targetUserId: string) => void;
  denyPeer: (targetUserId: string) => void;
  kickPeer: (targetUserId: string) => void;
  toggleRoomLock: () => void;
  setRoomAccessMode: (mode: RoomAccessMode) => void;
  reconnect: (opts?: { createAsHost?: boolean; accessMode?: RoomAccessMode }) => Promise<void>;
  dispose: () => void;
}

const roomSessions = new Map<string, ManagedRoomSession>();
const roomRegistryVersion = ref(0);
const activeViewingRoomId = ref<string | null>(null);
let managerGlobalScope: EffectScope | null = null;

function buildManagedRoomSession(
  roomId: string,
  currentUserRef: Ref<User>,
  initialOptions?: { createAsHost?: boolean; accessMode?: RoomAccessMode },
): ManagedRoomSession {
  const scope = effectScope(true);

  return scope.run(() => {
    const peers = new Map<string, PeerSession>();
    const activeDmPeer = ref<User | null>(null);
    const isViewing = computed(() => activeViewingRoomId.value === roomId);
    const unreadCount = ref(0);

    const createAsHostRef = ref(Boolean(initialOptions?.createAsHost));
    const accessModeRef = ref<RoomAccessMode>(initialOptions?.accessMode || 'approval');

    const options: UseP2POptions = {
      createAsHost: createAsHostRef,
      accessMode: accessModeRef,
    };

    const getRoomId = () => roomId;
    const getCurrentUser = () => currentUserRef.value;

    const messaging = useP2PMessaging({
      peers,
      getRoomId,
      getCurrentUser,
      activeDmPeer,
    });

    const transfer = useP2PTransfer({
      peers,
      getRoomId,
      activeDmPeer,
      sendTextMessage: messaging.sendTextMessage,
    });

    const wrappedIncomingChat = async (session: PeerSession, message: ChatMessage) => {
      await messaging.handleIncomingChat(session, message);
      if (!isViewing.value) {
        unreadCount.value += 1;
      }
    };

    const signaling = useP2PSignaling({
      peers,
      getRoomId,
      getCurrentUser,
      options,
      activeDmPeer,
      reloadChannelMessages: messaging.reloadChannelMessages,
      clearPeerTyping: messaging.clearPeerTyping,
      clearTypingState: messaging.clearTypingState,
      clearTransfers: transfer.clearTransfers,
      onHistorySync: messaging.handleHistorySync,
      onIncomingChat: wrappedIncomingChat,
      onIncomingTyping: messaging.handleIncomingTyping,
      onIncomingDelete: messaging.handleIncomingDelete,
      onFileStart: transfer.handleFileStart,
      onIncomingBinaryChunk: transfer.handleIncomingBinaryChunk,
      onFileEnd: transfer.handleFileEnd,
    });

    watch(isViewing, (viewing) => {
      if (viewing) {
        unreadCount.value = 0;
      }
    });

    watch(
      () => `${currentUserRef.value.username}|${currentUserRef.value.avatarUrl}|${currentUserRef.value.avatarColor}`,
      () => {
        for (const msg of messaging.messages.value) {
          if (msg.senderId === currentUserRef.value.id) {
            msg.senderName = currentUserRef.value.username;
            msg.avatarUrl = currentUserRef.value.avatarUrl;
            msg.avatarColor = currentUserRef.value.avatarColor;
          }
        }
      },
    );

    async function selectDmPeerById(userId: string | null) {
      if (!userId) {
        await messaging.selectDmPeer(null);
        return;
      }
      const target = signaling.connectedPeers.value.find(p => p.id === userId) || null;
      await messaging.selectDmPeer(target);
    }

    async function reconnect(opts?: { createAsHost?: boolean; accessMode?: RoomAccessMode }) {
      if (opts?.createAsHost !== undefined) {
        createAsHostRef.value = opts.createAsHost;
      }
      if (opts?.accessMode !== undefined) {
        accessModeRef.value = opts.accessMode;
      }
      await signaling.connectRoom();
    }

    function dispose() {
      signaling.dispose();
      scope.stop();
    }

    signaling.connectRoom();

    return {
      roomId,
      scope,
      peers,
      activeDmPeer,
      isViewing,
      unreadCount,
      messages: messaging.messages,
      connectedPeers: signaling.connectedPeers,
      pendingKnocks: signaling.pendingKnocks,
      typingUsernames: messaging.typingUsernames,
      typingUserIds: messaging.typingUserIds,
      activeTransfers: transfer.activeTransfers,
      admissionState: signaling.admissionState,
      denialReason: signaling.denialReason,
      isHost: signaling.isHost,
      hostId: signaling.hostId,
      roomLocked: signaling.roomLocked,
      roomAccessMode: signaling.roomAccessMode,
      localFingerprint: signaling.localFingerprint,
      selectDmPeer: messaging.selectDmPeer,
      selectDmPeerById,
      sendTextMessage: messaging.sendTextMessage,
      sendFilesAndMessage: transfer.sendFilesAndMessage,
      sendTyping: messaging.sendTyping,
      deleteMessage: messaging.deleteMessage,
      approvePeer: signaling.approvePeer,
      denyPeer: signaling.denyPeer,
      kickPeer: signaling.kickPeer,
      toggleRoomLock: signaling.toggleRoomLock,
      setRoomAccessMode: signaling.setRoomAccessMode,
      reconnect,
      dispose,
    };
  })!;
}

export function useP2PManager() {
  const currentUser = useState<User>('p2p_user', () => getOrCreateUserProfile());
  const sharedSocket = useSharedSignalingSocket();

  function bindGlobalCleanup() {
    if (import.meta.server || managerGlobalScope)
      return;
    managerGlobalScope = effectScope(true);
    managerGlobalScope.run(() => {
      useEventListener(window, 'pagehide', () => {
        for (const session of roomSessions.values()) {
          session.dispose();
        }
        roomSessions.clear();
      });
    });
  }

  function ensureRoom(
    roomId: string,
    options?: { createAsHost?: boolean; accessMode?: RoomAccessMode },
  ): ManagedRoomSession {
    bindGlobalCleanup();
    const existing = roomSessions.get(roomId);
    if (existing) {
      if (options?.createAsHost && !existing.isHost.value) {
        existing.reconnect(options);
      }
      return existing;
    }

    const created = buildManagedRoomSession(roomId, currentUser, options);
    roomSessions.set(roomId, created);
    roomRegistryVersion.value++;
    return created;
  }

  function connectAllSavedRooms() {
    if (import.meta.server)
      return;
    bindGlobalCleanup();
    for (const room of getSavedRooms()) {
      ensureRoom(room.id, {
        createAsHost: false,
        accessMode: room.accessMode,
      });
    }
    sharedSocket.verifyOrReconnectNow();
  }

  function setViewingRoom(roomId: string | null) {
    activeViewingRoomId.value = roomId;
    if (roomId) {
      const session = roomSessions.get(roomId);
      if (session) {
        session.unreadCount.value = 0;
      }
      sharedSocket.verifyOrReconnectNow();
    }
  }

  function leaveRoom(roomId: string) {
    const session = roomSessions.get(roomId);
    if (session) {
      session.dispose();
      roomSessions.delete(roomId);
      roomRegistryVersion.value++;
    }
    if (activeViewingRoomId.value === roomId) {
      activeViewingRoomId.value = null;
    }
    return removeSavedRoom(roomId);
  }

  function clearRoomMessagesInMemory(roomId: string) {
    const session = roomSessions.get(roomId);
    if (session) {
      session.messages.value = [];
      session.unreadCount.value = 0;
    }
  }

  function clearAllMessagesInMemory() {
    for (const session of roomSessions.values()) {
      session.messages.value = [];
      session.unreadCount.value = 0;
    }
  }

  const roomStates = computed(() => {
    void roomRegistryVersion.value;
    const map: Record<string, {
      admissionState: AdmissionState;
      peerCount: number;
      unreadCount: number;
      pendingKnockCount: number;
      isHost: boolean;
    }> = {};

    for (const [id, session] of roomSessions.entries()) {
      map[id] = {
        admissionState: session.admissionState.value,
        peerCount: session.connectedPeers.value.length,
        unreadCount: session.unreadCount.value,
        pendingKnockCount: session.pendingKnocks.value.length,
        isHost: session.isHost.value,
      };
    }
    return map;
  });

  const totalUnreadCount = computed(() =>
    Object.values(roomStates.value).reduce((sum, r) => sum + r.unreadCount, 0));

  const activeConnectedRoomsCount = computed(() =>
    Object.values(roomStates.value).filter(r => r.admissionState === 'admitted').length);

  return {
    isSocketConnected: sharedSocket.isSocketConnected,
    ensureRoom,
    connectAllSavedRooms,
    setViewingRoom,
    leaveRoom,
    clearRoomMessagesInMemory,
    clearAllMessagesInMemory,
    roomStates,
    totalUnreadCount,
    activeConnectedRoomsCount,
  };
}
