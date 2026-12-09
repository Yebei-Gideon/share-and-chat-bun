// app/composables/useP2P.ts
import type { UseP2POptions, User } from '~/types/chat'
import type { PeerSession } from './p2p/types'
import { useP2PMessaging } from './p2p/useP2PMessaging'
import { useP2PSignaling } from './p2p/useP2PSignaling'
import { useP2PTransfer } from './p2p/useP2PTransfer'

export function useP2P(
  roomId: MaybeRefOrGetter<string>,
  currentUserRef: MaybeRefOrGetter<User>,
  options?: UseP2POptions
) {
  const peers = new Map<string, PeerSession>()
  const activeDmPeer = ref<User | null>(null)

  const getRoomId = () => toValue(roomId)
  const getCurrentUser = () => toValue(currentUserRef)

  const messaging = useP2PMessaging({
    peers,
    getRoomId,
    getCurrentUser,
    activeDmPeer
  })

  const transfer = useP2PTransfer({
    peers,
    getRoomId,
    activeDmPeer,
    sendTextMessage: messaging.sendTextMessage
  })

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
    onIncomingChat: messaging.handleIncomingChat,
    onIncomingTyping: messaging.handleIncomingTyping,
    onIncomingDelete: messaging.handleIncomingDelete,
    onFileStart: transfer.handleFileStart,
    onIncomingBinaryChunk: transfer.handleIncomingBinaryChunk,
    onFileEnd: transfer.handleFileEnd
  })

  async function selectDmPeerById(userId: string | null) {
    if (!userId) {
      await messaging.selectDmPeer(null)
      return
    }
    const target = signaling.connectedPeers.value.find(p => p.id === userId) || null
    await messaging.selectDmPeer(target)
  }

  watch(() => toValue(roomId), () => signaling.connectRoom())
  onMounted(() => signaling.connectRoom())
  onBeforeUnmount(() => signaling.dispose())

  return {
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
    activeDmPeer,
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
    setRoomAccessMode: signaling.setRoomAccessMode
  }
}
