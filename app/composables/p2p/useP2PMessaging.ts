// app/composables/p2p/useP2PMessaging.ts
import type { ChatMessage, FileItem, ReplyTarget, User } from '~/types/chat'
import {
  deleteFileBlobFromIDB,
  getMessagesFromIDB,
  getRoomWipeCutoff,
  markMessageDeletedInIDB,
  saveMessageToIDB
} from '~/utils/storage'
import type { PeerSession } from './types'
import {
  broadcastEncrypted,
  normalizeFileItems,
  normalizeReplyTarget,
  p2pLog,
  sanitizeIncomingMessage
} from './utils'

export function useP2PMessaging(deps: {
  peers: Map<string, PeerSession>
  getRoomId: () => string
  getCurrentUser: () => User
  activeDmPeer: Ref<User | null>
}) {
  const toast = useToast()

  const messages = ref<ChatMessage[]>([])
  const typingUsers = ref<Record<string, string>>({})
  const typingTimeouts = new Map<string, ReturnType<typeof setTimeout>>()

  const currentChannelContext = computed(() =>
    deps.activeDmPeer.value ? `dm:${deps.activeDmPeer.value.id}` : 'room'
  )
  const typingUsernames = computed(() => Object.values(typingUsers.value))
  const typingUserIds = computed(() => Object.keys(typingUsers.value))

  function sortMessagesChronologically() {
    messages.value.sort(
      (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
    )
  }

  async function reloadChannelMessages() {
    messages.value = await getMessagesFromIDB(deps.getRoomId(), currentChannelContext.value)
    sortMessagesChronologically()
  }

  async function selectDmPeer(peer: User | null) {
    deps.activeDmPeer.value = peer
    clearTypingState()
    await reloadChannelMessages()
  }

  async function handleHistorySync(session: PeerSession, roomId: string, incomingMessages: ChatMessage[]) {
    const activeRoom = deps.getRoomId()
    if (roomId !== activeRoom || !Array.isArray(incomingMessages))
      return

    const myId = deps.getCurrentUser().id
    const wipeCutoff = getRoomWipeCutoff(activeRoom)
    const existingLocal = await getMessagesFromIDB(activeRoom, 'room')
    const existingIds = new Set(existingLocal.map(m => m.id))

    let addedCount = 0
    for (const rawMsg of incomingMessages) {
      if (!rawMsg?.id || existingIds.has(rawMsg.id))
        continue

      const msgTime = new Date(rawMsg.timestamp).getTime()
      if (!Number.isNaN(msgTime) && msgTime <= wipeCutoff)
        continue

      const cleanMsg = sanitizeIncomingMessage(rawMsg, 'room', myId)
      await saveMessageToIDB(cleanMsg)
      existingIds.add(cleanMsg.id)
      addedCount++

      if (currentChannelContext.value === 'room' && !messages.value.some(m => m.id === cleanMsg.id)) {
        messages.value.push(cleanMsg)
      }
    }

    if (addedCount > 0) {
      if (currentChannelContext.value === 'room') {
        sortMessagesChronologically()
      }
      p2pLog('HistorySync', `Synced ${addedCount} previous message(s) from ${session.user.username}`)
    }
  }

  async function handleIncomingChat(session: PeerSession, incomingMsg: ChatMessage) {
    const context = incomingMsg.channelContext.startsWith('dm:')
      ? `dm:${session.user.id}`
      : 'room'

    // Clear sender's typing indicator immediately when their message arrives
    clearPeerTyping(session.user.id)

    const storedMsg = sanitizeIncomingMessage(incomingMsg, context, deps.getCurrentUser().id)
    await saveMessageToIDB(storedMsg)

    if (storedMsg.roomId === deps.getRoomId() && context === currentChannelContext.value) {
      if (!messages.value.some(m => m.id === storedMsg.id)) {
        messages.value.push(storedMsg)
        sortMessagesChronologically()
      }
    } else if (context.startsWith('dm:')) {
      toast.add({
        title: `Direct message from ${session.user.username}`,
        description: storedMsg.content.slice(0, 60),
        icon: 'i-heroicons-lock-closed',
        color: 'secondary'
      })
    }
  }

  function handleIncomingTyping(session: PeerSession, roomId: string, rawContext: string, isTyping: boolean) {
    const normalizedContext = rawContext.startsWith('dm:')
      ? `dm:${session.user.id}`
      : 'room'

    if (roomId !== deps.getRoomId() || normalizedContext !== currentChannelContext.value)
      return

    if (isTyping) {
      typingUsers.value = { ...typingUsers.value, [session.user.id]: session.user.username }
      if (typingTimeouts.has(session.user.id))
        clearTimeout(typingTimeouts.get(session.user.id))

      typingTimeouts.set(
        session.user.id,
        setTimeout(() => {
          clearPeerTyping(session.user.id)
        }, 3000)
      )
    } else {
      clearPeerTyping(session.user.id)
    }
  }

  async function handleIncomingDelete(messageId: string) {
    const target = messages.value.find(m => m.id === messageId)
    if (target) {
      if (target.files) {
        for (const f of target.files) {
          await deleteFileBlobFromIDB(f.id)
        }
      }
      target.isDeleted = true
      target.content = 'This message was deleted.'
      target.files = undefined
    }
    await markMessageDeletedInIDB(messageId)
  }

  async function sendTextMessage(
    content: string,
    files?: FileItem[],
    type: 'text' | 'file' | 'folder' = 'text',
    replyTo?: ReplyTarget | null
  ) {
    const activeRoom = deps.getRoomId()
    const user = toRaw(deps.getCurrentUser())
    const targetPeerId = deps.activeDmPeer.value?.id
    const context = currentChannelContext.value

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
      encrypted: true
    }

    messages.value.push(msg)
    await saveMessageToIDB(msg)
    await broadcastEncrypted(deps.peers, { type: 'chat', message: { ...msg, isMe: false } }, targetPeerId)
  }

  function sendTyping(isTyping: boolean) {
    broadcastEncrypted(
      deps.peers,
      {
        type: 'typing',
        roomId: deps.getRoomId(),
        context: currentChannelContext.value,
        isTyping
      },
      deps.activeDmPeer.value?.id
    )
  }

  async function deleteMessage(messageId: string) {
    const target = messages.value.find(m => m.id === messageId)
    if (!target)
      return

    if (target.files) {
      for (const f of target.files) {
        await deleteFileBlobFromIDB(f.id)
      }
    }

    target.isDeleted = true
    target.content = 'This message was deleted.'
    target.files = undefined

    await markMessageDeletedInIDB(messageId)
    await broadcastEncrypted(
      deps.peers,
      { type: 'delete', roomId: deps.getRoomId(), messageId },
      deps.activeDmPeer.value?.id
    )
  }

  function clearPeerTyping(userId: string) {
    const timer = typingTimeouts.get(userId)
    if (timer) {
      clearTimeout(timer)
      typingTimeouts.delete(userId)
    }
    if (userId in typingUsers.value) {
      const copy = { ...typingUsers.value }
      delete copy[userId]
      typingUsers.value = copy
    }
  }

  function clearTypingState() {
    for (const timer of typingTimeouts.values()) {
      clearTimeout(timer)
    }
    typingTimeouts.clear()
    typingUsers.value = {}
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
    clearTypingState
  }
}
