// app/composables/use-p2-p.ts
import { tryOnMounted, tryOnScopeDispose } from '@vueuse/core';

import type { FileItem, ReplyTarget, UseP2POptions, User } from '~/types/chat';

export function useP2P(
  roomId: MaybeRefOrGetter<string>,
  _currentUserRef: MaybeRefOrGetter<User>,
  options?: UseP2POptions,
) {
  const manager = useP2PManager();

  const activeSession = computed(() => {
    const id = toValue(roomId);
    return manager.ensureRoom(id, {
      createAsHost: Boolean(toValue(options?.createAsHost)),
      accessMode: toValue(options?.accessMode),
    });
  });

  watch(
    () => toValue(roomId),
    (newRoomId) => {
      if (import.meta.client) {
        manager.ensureRoom(newRoomId, {
          createAsHost: Boolean(toValue(options?.createAsHost)),
          accessMode: toValue(options?.accessMode),
        });
        manager.setViewingRoom(newRoomId);
      }
    },
    { immediate: true },
  );

  tryOnMounted(() => {
    manager.setViewingRoom(toValue(roomId));
  });

  tryOnScopeDispose(() => {
    if (toValue(roomId)) {
      manager.setViewingRoom(null);
    }
  });

  return {
    messages: computed(() => activeSession.value.messages.value),
    connectedPeers: computed(() => activeSession.value.connectedPeers.value),
    pendingKnocks: computed(() => activeSession.value.pendingKnocks.value),
    typingUsernames: computed(() => activeSession.value.typingUsernames.value),
    typingUserIds: computed(() => activeSession.value.typingUserIds.value),
    activeTransfers: computed(() => activeSession.value.activeTransfers.value),
    admissionState: computed(() => activeSession.value.admissionState.value),
    denialReason: computed(() => activeSession.value.denialReason.value),
    isHost: computed(() => activeSession.value.isHost.value),
    hostId: computed(() => activeSession.value.hostId.value),
    roomLocked: computed(() => activeSession.value.roomLocked.value),
    roomAccessMode: computed(() => activeSession.value.roomAccessMode.value),
    activeDmPeer: computed(() => activeSession.value.activeDmPeer.value),
    localFingerprint: computed(() => activeSession.value.localFingerprint.value),
    selectDmPeer: (peer: User | null) => activeSession.value.selectDmPeer(peer),
    selectDmPeerById: (userId: string | null) => activeSession.value.selectDmPeerById(userId),
    sendTextMessage: (
      content: string,
      files?: FileItem[],
      type: 'text' | 'file' | 'folder' = 'text',
      replyTo?: ReplyTarget | null,
    ) => activeSession.value.sendTextMessage(content, files, type, replyTo),
    sendFilesAndMessage: (
      rawFiles: File[],
      caption: string,
      isFolder: boolean,
      replyTo?: ReplyTarget | null,
    ) => activeSession.value.sendFilesAndMessage(rawFiles, caption, isFolder, replyTo),
    sendTyping: (isTyping: boolean) => activeSession.value.sendTyping(isTyping),
    deleteMessage: (messageId: string) => activeSession.value.deleteMessage(messageId),
    approvePeer: (targetUserId: string) => activeSession.value.approvePeer(targetUserId),
    denyPeer: (targetUserId: string) => activeSession.value.denyPeer(targetUserId),
    kickPeer: (targetUserId: string) => activeSession.value.kickPeer(targetUserId),
    toggleRoomLock: () => activeSession.value.toggleRoomLock(),
    setRoomAccessMode: (mode: 'open' | 'approval') => activeSession.value.setRoomAccessMode(mode),
    leaveCurrentRoom: () => manager.leaveRoom(toValue(roomId)),
  };
}
