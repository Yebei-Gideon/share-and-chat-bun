// app/composables/p2p/use-p2-pmessaging.ts
import { useDocumentVisibility, useTimeoutFn } from '@vueuse/core';

import {
  evaluateMessageNotification,
  playNotificationSound,
  unlockNotificationAudio,
} from '~/utils/notifications';
import {
  deleteFileBlobFromIDB,
  getMessagesFromIDB,
  getRoomWipeCutoff,
  markMessageDeletedInIDB,
  saveMessageToIDB,
} from '~/utils/storage';

import {
  broadcastEncrypted,
  normalizeFileItems,
  normalizeReplyTarget,
  p2pLog,
  sanitizeIncomingMessage,
} from './utils';

import type { PeerSession } from './types';
import type { ChatMessage, FileItem, ReplyTarget, User } from '~/types/chat';

export function useP2PMessaging(deps: {
  peers: Map<string, PeerSession>;
  getRoomId: () => string;
  getCurrentUser: () => User;
  activeDmPeer: Ref<User | null>;
}) {
  const toast = useToast();
  const router = useRouter();
  const visibility = useDocumentVisibility();
  const {
    isGlobalMuted,
    isChannelMuted,
    ensurePermissions,
    showDesktopAlert,
  } = useNotificationPrefs();

  const messages = ref<ChatMessage[]>([]);
  const typingUsers = ref<Record<string, string>>({});
  const typingTimers = new Map<string, ReturnType<typeof useTimeoutFn>>();

  const currentChannelContext = computed(() =>
    deps.activeDmPeer.value
      ? `dm:${deps.activeDmPeer.value.id}`
      : 'room');
  const typingUsernames = computed(() => Object.values(typingUsers.value));
  const typingUserIds = computed(() => Object.keys(typingUsers.value));

  function sortMessagesChronologically() {
    messages.value.sort(
      (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime(),
    );
  }

  async function reloadChannelMessages() {
    messages.value = await getMessagesFromIDB(deps.getRoomId(), currentChannelContext.value);
    sortMessagesChronologically();
  }

  async function selectDmPeer(peer: User | null) {
    deps.activeDmPeer.value = peer;
    clearTypingState();
    await reloadChannelMessages();
  }

  async function handleHistorySync(session: PeerSession, roomId: string, incomingMessages: ChatMessage[]) {
    const activeRoom = deps.getRoomId();
    if (roomId !== activeRoom || !Array.isArray(incomingMessages))
      return;

    const myId = deps.getCurrentUser().id;
    const wipeCutoff = getRoomWipeCutoff(activeRoom);
    const existingLocal = await getMessagesFromIDB(activeRoom, 'room');
    const existingIds = new Set(existingLocal.map(m => m.id));

    let addedCount = 0;
    for (const rawMsg of incomingMessages) {
      if (!rawMsg?.id || existingIds.has(rawMsg.id))
        continue;

      const msgTime = new Date(rawMsg.timestamp).getTime();
      if (!Number.isNaN(msgTime) && msgTime <= wipeCutoff)
        continue;

      const cleanMsg = sanitizeIncomingMessage(rawMsg, 'room', myId);
      await saveMessageToIDB(cleanMsg);
      existingIds.add(cleanMsg.id);
      addedCount++;

      if (currentChannelContext.value === 'room' && !messages.value.some(m => m.id === cleanMsg.id)) {
        messages.value.push(cleanMsg);
      }
    }

    if (addedCount > 0) {
      if (currentChannelContext.value === 'room') {
        sortMessagesChronologically();
      }
      p2pLog('HistorySync', `Synced ${addedCount} previous message(s) from ${session.user.username}`);
    }
  }

  async function checkIsReplyToUser(storedMsg: ChatMessage, context: string, currentUserId: string): Promise<boolean> {
    const replyId = storedMsg.replyTo?.id;
    if (!replyId)
      return false;

    const localOriginal = messages.value.find(m => m.id === replyId)
      ?? (await getMessagesFromIDB(storedMsg.roomId, context)).find(m => m.id === replyId);
    return localOriginal?.senderId === currentUserId;
  }

  async function notifyIncomingChat(
    storedMsg: ChatMessage,
    currentUser: User,
    context: string,
    isCurrentRoomAndChannel: boolean,
  ) {
    const isReplyToMyMessage = await checkIsReplyToUser(storedMsg, context, currentUser.id);
    const isMuted = isGlobalMuted.value || isChannelMuted(storedMsg.roomId);
    const match = evaluateMessageNotification(storedMsg, currentUser, {
      isReplyToMyMessage,
      isMuted,
    });

    if (!match.shouldNotify || !match.reason)
      return;

    playNotificationSound(match.reason);

    const previewBody = storedMsg.content
      || (storedMsg.files?.length
        ? `Sent ${storedMsg.files.length} file(s)`
        : 'New message');

    const iconMap = {
      'mention-all': 'i-heroicons-megaphone',
      'mention-user': 'i-heroicons-at-symbol',
      'reply': 'i-heroicons-arrow-uturn-left',
      'dm': 'i-heroicons-lock-closed',
    } as const;

    toast.add({
      title: match.label,
      description: previewBody.slice(0, 90),
      icon: iconMap[match.reason],
      color: match.reason === 'mention-all'
        ? 'warning'
        : 'primary',
      actions: !isCurrentRoomAndChannel
        ? [
            {
              label: 'Open',
              color: 'neutral',
              variant: 'outline',
              onClick: () => {
                router.push(`/room/${storedMsg.roomId}`);
              },
            },
          ]
        : undefined,
    });

    if (visibility.value === 'hidden' || !isCurrentRoomAndChannel) {
      await showDesktopAlert(match.label, previewBody, `msg-${storedMsg.id}`);
    }
  }

  async function handleIncomingChat(session: PeerSession, incomingMsg: ChatMessage) {
    const context = incomingMsg.channelContext.startsWith('dm:')
      ? `dm:${session.user.id}`
      : 'room';

    clearPeerTyping(session.user.id);

    const currentUser = deps.getCurrentUser();
    const storedMsg = sanitizeIncomingMessage(incomingMsg, context, currentUser.id);
    await saveMessageToIDB(storedMsg);

    const isCurrentRoomAndChannel = storedMsg.roomId === deps.getRoomId() && context === currentChannelContext.value;
    if (isCurrentRoomAndChannel && !messages.value.some(m => m.id === storedMsg.id)) {
      messages.value.push(storedMsg);
      sortMessagesChronologically();
    }

    await notifyIncomingChat(storedMsg, currentUser, context, isCurrentRoomAndChannel);
  }

  function handleIncomingTyping(session: PeerSession, roomId: string, rawContext: string, isTyping: boolean) {
    const normalizedContext = rawContext.startsWith('dm:')
      ? `dm:${session.user.id}`
      : 'room';

    if (roomId !== deps.getRoomId() || normalizedContext !== currentChannelContext.value)
      return;

    if (isTyping) {
      typingUsers.value = { ...typingUsers.value, [session.user.id]: session.user.username };

      let timer = typingTimers.get(session.user.id);
      if (!timer) {
        timer = useTimeoutFn(() => clearPeerTyping(session.user.id), 3000, { immediate: false });
        typingTimers.set(session.user.id, timer);
      }
      timer.start();
    } else {
      clearPeerTyping(session.user.id);
    }
  }

  async function handleIncomingDelete(messageId: string) {
    const target = messages.value.find(m => m.id === messageId);
    if (target) {
      if (target.files) {
        for (const f of target.files) {
          await deleteFileBlobFromIDB(f.id);
        }
      }
      target.isDeleted = true;
      target.content = 'This message was deleted.';
      target.files = undefined;
    }
    await markMessageDeletedInIDB(messageId);
  }

  async function sendTextMessage(
    content: string,
    files?: FileItem[],
    type: 'text' | 'file' | 'folder' = 'text',
    replyTo?: ReplyTarget | null,
  ) {
    unlockNotificationAudio();
    void ensurePermissions();

    const activeRoom = deps.getRoomId();
    const user = toRaw(deps.getCurrentUser());
    const targetPeerId = deps.activeDmPeer.value?.id;
    const context = currentChannelContext.value;

    const msg: ChatMessage = {
      id: crypto.randomUUID(),
      roomId: activeRoom,
      channelContext: context,
      senderId: String(user.id),
      senderName: String(user.username),
      avatarColor: String(user.avatarColor),
      avatarUrl: String(user.avatarUrl),
      content: String(content),
      type,
      files: normalizeFileItems(files),
      replyTo: normalizeReplyTarget(replyTo),
      timestamp: new Date().toISOString(),
      isMe: true,
      encrypted: true,
    };

    messages.value.push(msg);
    await saveMessageToIDB(msg);
    await broadcastEncrypted(deps.peers, {
      type: 'chat',
      message: { ...msg, isMe: false },
    }, targetPeerId);
  }

  function sendTyping(isTyping: boolean) {
    broadcastEncrypted(
      deps.peers,
      {
        type: 'typing',
        roomId: deps.getRoomId(),
        context: currentChannelContext.value,
        isTyping,
      },
      deps.activeDmPeer.value?.id,
    );
  }

  async function deleteMessage(messageId: string) {
    const target = messages.value.find(m => m.id === messageId);
    if (!target)
      return;

    if (target.files) {
      for (const f of target.files) {
        await deleteFileBlobFromIDB(f.id);
      }
    }

    target.isDeleted = true;
    target.content = 'This message was deleted.';
    target.files = undefined;

    await markMessageDeletedInIDB(messageId);
    await broadcastEncrypted(
      deps.peers,
      {
        type: 'delete',
        roomId: deps.getRoomId(),
        messageId,
      },
      deps.activeDmPeer.value?.id,
    );
  }

  function clearPeerTyping(userId: string) {
    const timer = typingTimers.get(userId);
    if (timer) {
      timer.stop();
      typingTimers.delete(userId);
    }
    if (userId in typingUsers.value) {
      const { [userId]: _, ...rest } = typingUsers.value;
      typingUsers.value = rest;
    }
  }

  function clearTypingState() {
    for (const timer of typingTimers.values()) {
      timer.stop();
    }
    typingTimers.clear();
    typingUsers.value = {};
  }

  return {
    messages,
    typingUsernames,
    typingUserIds,
    reloadChannelMessages,
    selectDmPeer,
    handleHistorySync,
    handleIncomingChat,
    handleIncomingTyping,
    handleIncomingDelete,
    sendTextMessage,
    sendTyping,
    deleteMessage,
    clearPeerTyping,
    clearTypingState,
  };
}
