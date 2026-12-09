<!-- app/pages/room/[id].vue -->
<script setup lang="ts">
import type { ContextMenuItem } from '@nuxt/ui'
import { useClipboard, useMagicKeys, whenever } from '@vueuse/core'
import type { ChatMessage, ReplyTarget, User } from '~/types/chat'
import { getOrCreateUserProfile } from '~/utils/storage'

definePageMeta({
  layout: 'room'
})

const route = useRoute()
const router = useRouter()
const toast = useToast()

const currentUser = useState<User>('p2p_user', () => ({
  id: '',
  username: 'Guest',
  avatarColor: 'primary',
  avatarUrl: ''
}))

function handleStorageProfileSync(event: StorageEvent) {
  if (event.key === 'p2p_e2ee_profile' && event.newValue) {
    try {
      currentUser.value = JSON.parse(event.newValue) as User
    } catch {
      // Ignore malformed storage payload
    }
  }
}

onMounted(() => {
  currentUser.value = getOrCreateUserProfile()
  window.addEventListener('storage', handleStorageProfileSync)
})

onBeforeUnmount(() => {
  if (import.meta.client) {
    window.removeEventListener('storage', handleStorageProfileSync)
  }
})

const roomSlug = computed(() => String(route.params.id || 'general'))
const createAsHost = computed(() => route.query.host === '1')
const initialMode = computed<'open' | 'approval'>(() =>
  route.query.mode === 'open' ? 'open' : 'approval'
)

const p2p = useP2P(roomSlug, currentUser, {
  createAsHost,
  accessMode: initialMode
})

const messages = computed(() => p2p?.messages?.value ?? [])
const connectedPeers = computed(() => p2p?.connectedPeers?.value ?? [])
const pendingKnocks = computed(() => p2p?.pendingKnocks?.value ?? [])
const typingUsernames = computed(() => p2p?.typingUsernames?.value ?? [])
const typingUserIds = computed(() => p2p?.typingUserIds?.value ?? [])
const activeTransfers = computed(() => p2p?.activeTransfers?.value ?? {})
const admissionState = computed(() => p2p?.admissionState?.value ?? 'connecting')
const denialReason = computed(() => p2p?.denialReason?.value ?? '')
const isHost = computed(() => Boolean(p2p?.isHost?.value))
const roomLocked = computed(() => Boolean(p2p?.roomLocked?.value))
const roomAccessMode = computed(() => p2p?.roomAccessMode?.value ?? 'open')
const activeDmPeer = computed(() => p2p?.activeDmPeer?.value ?? null)
const localFingerprint = computed(() => p2p?.localFingerprint?.value ?? '')

const activeRoomPeers = useState<User[]>('p2p_active_peers', () => [])
const activeRoomMessages = useState<ChatMessage[]>('p2p_active_messages', () => [])
const requestedDmPeerId = useState<string | null>('p2p_requested_dm_peer_id', () => null)

watchEffect(() => {
  activeRoomPeers.value = connectedPeers.value
  activeRoomMessages.value = messages.value
})

watch(
  () => `${currentUser.value.username}|${currentUser.value.avatarUrl}|${currentUser.value.avatarColor}`,
  () => {
    for (const msg of messages.value) {
      if (msg.senderId === currentUser.value.id) {
        msg.senderName = currentUser.value.username
        msg.avatarUrl = currentUser.value.avatarUrl
        msg.avatarColor = currentUser.value.avatarColor
      }
    }
  }
)

watch(requestedDmPeerId, async (targetId) => {
  if (!targetId)
    return
  if (targetId === '__ROOM__') {
    await p2p.selectDmPeer(null)
  } else {
    await p2p.selectDmPeerById(targetId)
  }
  requestedDmPeerId.value = null
})

onBeforeUnmount(() => {
  activeRoomPeers.value = []
  activeRoomMessages.value = []
  requestedDmPeerId.value = null
})

const messageSearchQuery = ref('')
const messageTypeFilter = ref<'all' | 'files' | 'text'>('all')
const showInspectorBento = ref(true)
const searchInputWrapperRef = ref<HTMLElement | null>(null)

const { copy, copied } = useClipboard()

if (import.meta.client) {
  const keys = useMagicKeys()
  const slashKey = keys['/']
  if (slashKey) {
    whenever(slashKey, () => {
      const tag = document.activeElement?.tagName.toLowerCase()
      if (tag === 'input' || tag === 'textarea')
        return
      searchInputWrapperRef.value?.querySelector('input')?.focus()
    })
  }
}

const filteredMessages = computed(() => {
  let list = messages.value

  if (messageTypeFilter.value === 'files') {
    list = list.filter(m => m.type === 'file' || m.type === 'folder' || (m.files && m.files.length > 0))
  } else if (messageTypeFilter.value === 'text') {
    list = list.filter(m => m.type === 'text' && (!m.files || m.files.length === 0))
  }

  const q = messageSearchQuery.value.trim().toLowerCase()
  if (!q)
    return list

  return list.filter((m) => {
    const contentMatch = m.content.toLowerCase().includes(q)
    const senderMatch = m.senderName.toLowerCase().includes(q)
    const fileMatch = m.files?.some(f => f.name.toLowerCase().includes(q) || f.relativePath?.toLowerCase().includes(q))
    return contentMatch || senderMatch || Boolean(fileMatch)
  })
})

const sharedFilesCount = computed(() =>
  messages.value.reduce((acc, m) => acc + (m.files?.length ?? 0), 0)
)

const replyingTo = ref<ReplyTarget | null>(null)
const isModDrawerOpen = ref(false)
const isSecurityModalOpen = ref(false)

watch(admissionState, (state) => {
  if (state === 'admitted' && route.query.host) {
    router.replace(`/room/${roomSlug.value}`)
  }
})

async function handleCopyInvite() {
  if (!import.meta.client)
    return
  const url = `${window.location.origin}/room/${roomSlug.value}`
  await copy(url)
  toast.add({
    title: 'Invite link copied',
    description: url,
    icon: 'i-heroicons-clipboard-document-check',
    color: 'primary'
  })
}

async function handleSendText(content: string) {
  await p2p.sendTextMessage(content, undefined, 'text', replyingTo.value)
  replyingTo.value = null
}

async function handleSendFiles(payload: { files: File[], caption: string, isFolder: boolean }) {
  await p2p.sendFilesAndMessage(payload.files, payload.caption, payload.isFolder, replyingTo.value)
  replyingTo.value = null
}

function getSidebarPeerMenuItems(peer: User): ContextMenuItem[][] {
  const groups: ContextMenuItem[][] = [
    [
      {
        label: activeDmPeer.value?.id === peer.id ? 'Return to Room Chat' : `Direct Message @${peer.username}`,
        icon: 'i-heroicons-lock-closed',
        onSelect: () => p2p.selectDmPeer(activeDmPeer.value?.id === peer.id ? null : peer)
      },
      {
        label: 'Copy Key Fingerprint',
        icon: 'i-heroicons-finger-print',
        disabled: !peer.safetyFingerprint,
        onSelect: async () => {
          if (!peer.safetyFingerprint)
            return
          await copy(peer.safetyFingerprint)
          toast.add({
            title: 'Key fingerprint copied',
            description: peer.safetyFingerprint,
            icon: 'i-heroicons-clipboard-document-check',
            color: 'success'
          })
        }
      }
    ]
  ]

  if (isHost.value) {
    groups.push([
      {
        label: `Remove ${peer.username}`,
        icon: 'i-heroicons-no-symbol',
        color: 'error',
        onSelect: () => p2p.kickPeer(peer.id)
      }
    ])
  }

  return groups
}
</script>

<template>
  <UDashboardPanel
    id="active-room-panel"
    class="rounded-none"
    :ui="{
      body: 'p-0 flex-1 overflow-hidden'
    }"
  >
    <template #header>
      <UDashboardNavbar
        class="rounded-none border-b border-default bg-default px-3 sm:px-4 h-14"
        :ui="{
          left: 'gap-2 min-w-0',
          right: 'gap-1.5 sm:gap-2'
        }"
      >
        <template #leading>
          <UDashboardSidebarCollapse class="rounded-none" />
        </template>

        <template #title>
          <div class="flex items-center gap-2 min-w-0">
            <UIcon
              :name="activeDmPeer ? 'i-heroicons-lock-closed' : (roomLocked ? 'i-heroicons-lock-closed' : 'i-heroicons-hashtag')"
              class="w-4 h-4 text-primary flex-shrink-0"
            />
            <span class="font-bold text-sm text-highlighted truncate">
              {{ activeDmPeer ? activeDmPeer.username : roomSlug }}
            </span>

            <UBadge
              v-if="activeDmPeer"
              color="secondary"
              variant="subtle"
              size="xs"
              class="rounded-none font-mono hidden sm:inline-flex"
            >
              Direct Message
            </UBadge>

            <UBadge
              v-if="isHost"
              color="primary"
              variant="subtle"
              size="xs"
              class="rounded-none font-mono hidden md:inline-flex"
            >
              Host
            </UBadge>

            <UBadge
              color="success"
              variant="subtle"
              size="xs"
              class="rounded-none font-mono hidden sm:inline-flex"
            >
              {{ connectedPeers.length }} Online
            </UBadge>
          </div>
        </template>

        <template #right>
          <UButton
            v-if="activeDmPeer"
            icon="i-heroicons-arrow-uturn-left"
            color="secondary"
            variant="soft"
            size="xs"
            class="rounded-none font-mono"
            @click="p2p.selectDmPeer(null)"
          >
            <span class="hidden sm:inline">Back to #{{ roomSlug }}</span>
          </UButton>

          <UButton
            :icon="copied ? 'i-heroicons-check' : 'i-heroicons-link'"
            color="neutral"
            variant="outline"
            size="xs"
            class="rounded-none font-mono"
            aria-label="Copy room invite link"
            @click="handleCopyInvite"
          >
            <span class="hidden md:inline">{{ copied ? 'Copied' : 'Copy Link' }}</span>
          </UButton>

          <UButton
            icon="i-heroicons-finger-print"
            color="neutral"
            variant="outline"
            size="xs"
            class="rounded-none font-mono"
            aria-label="Verify encryption fingerprints"
            @click="isSecurityModalOpen = true"
          >
            <span class="hidden lg:inline">Keys</span>
          </UButton>

          <UButton
            v-if="isHost"
            icon="i-heroicons-shield-exclamation"
            :color="pendingKnocks.length > 0 ? 'primary' : 'neutral'"
            :variant="pendingKnocks.length > 0 ? 'solid' : 'outline'"
            size="xs"
            class="rounded-none font-mono"
            aria-label="Open room settings"
            @click="isModDrawerOpen = true"
          >
            <span class="hidden sm:inline">Manage</span>
            <UBadge
              v-if="pendingKnocks.length > 0"
              color="neutral"
              variant="solid"
              size="xs"
              class="rounded-none ml-1"
            >
              {{ pendingKnocks.length }}
            </UBadge>
          </UButton>

          <UButton
            to="/profile"
            color="neutral"
            variant="outline"
            size="xs"
            class="rounded-none font-mono"
            aria-label="Open profile and storage settings"
          >
            <template #leading>
              <UAvatar
                :src="currentUser.avatarUrl"
                :alt="currentUser.username"
                size="3xs"
                class="rounded-none"
              />
            </template>
            <span class="hidden md:inline">{{ currentUser.username }}</span>
          </UButton>

          <UButton
            :icon="showInspectorBento ? 'i-heroicons-view-columns' : 'i-heroicons-squares-2x2'"
            color="neutral"
            variant="ghost"
            size="xs"
            class="rounded-none hidden xl:inline-flex"
            :aria-pressed="showInspectorBento"
            aria-label="Toggle room info panel"
            @click="showInspectorBento = !showInspectorBento"
          />

          <UColorModeButton
            size="xs"
            class="rounded-none"
          />
        </template>
      </UDashboardNavbar>

      <UDashboardToolbar
        v-if="admissionState === 'admitted'"
        class="rounded-none border-b border-default bg-elevated/30 px-3 sm:px-4 py-2 flex flex-wrap items-center justify-between gap-2"
      >
        <div class="flex items-center gap-2 flex-1 min-w-[200px] max-w-md">
          <div
            ref="searchInputWrapperRef"
            class="flex-1"
          >
            <UInput
              v-model="messageSearchQuery"
              icon="i-heroicons-magnifying-glass"
              placeholder="Search messages or files... ( / )"
              size="xs"
              class="w-full"
              :ui="{ base: 'rounded-none' }"
              aria-label="Search messages and files in current channel"
            >
              <template
                v-if="messageSearchQuery"
                #trailing
              >
                <UButton
                  icon="i-heroicons-x-mark"
                  color="neutral"
                  variant="ghost"
                  size="xs"
                  class="rounded-none"
                  aria-label="Clear search"
                  @click="messageSearchQuery = ''"
                />
              </template>
            </UInput>
          </div>

          <div
            role="group"
            aria-label="Filter message types"
            class="inline-flex border border-default bg-default"
          >
            <button
              v-for="tab in ([
                { key: 'all', label: 'All' },
                { key: 'files', label: 'Files' },
                { key: 'text', label: 'Text' }
              ] as const)"
              :key="tab.key"
              type="button"
              class="px-2.5 py-1 text-[11px] font-mono uppercase transition-colors focus-visible:outline-2 focus-visible:outline-primary"
              :class="messageTypeFilter === tab.key ? 'bg-primary text-white font-bold' : 'text-muted hover:text-highlighted'"
              @click="messageTypeFilter = tab.key"
            >
              {{ tab.label }}
            </button>
          </div>
        </div>

        <div class="flex items-center gap-2 text-[11px] font-mono text-muted">
          <span v-if="messageSearchQuery || messageTypeFilter !== 'all'">
            SHOWING {{ filteredMessages.length }} OF {{ messages.length }}
          </span>
          <span v-else>
            {{ messages.length }} MSG • {{ sharedFilesCount }} FILE{{ sharedFilesCount === 1 ? '' : 'S' }}
          </span>
        </div>
      </UDashboardToolbar>
    </template>

    <template #body>
      <div class="h-full w-full flex flex-col overflow-hidden">
        <RoomGateState
          v-if="admissionState !== 'admitted'"
          :state="admissionState"
          :room-slug="roomSlug"
          :local-fingerprint="localFingerprint"
          :denial-reason="denialReason"
        />

        <div
          v-else
          class="flex-1 h-full grid grid-cols-1 xl:grid-cols-12 overflow-hidden"
        >
          <div
            class="flex flex-col h-full min-h-0 overflow-hidden"
            :class="showInspectorBento ? 'xl:col-span-9 xl:border-r xl:border-default' : 'xl:col-span-12'"
          >
            <RoomPendingQueue
              v-if="isHost"
              :pending-knocks="pendingKnocks"
              @approve="p2p.approvePeer"
              @deny="p2p.denyPeer"
            />

            <RoomPeerBar
              :room-slug="roomSlug"
              :peers="connectedPeers"
              :active-dm-peer="activeDmPeer"
              :is-host="isHost"
              :typing-usernames="typingUsernames"
              @select="p2p.selectDmPeer"
              @kick-peer="p2p.kickPeer"
            />

            <RoomTransferHud :transfers="activeTransfers" />

            <RoomMessageList
              :messages="filteredMessages"
              :current-user="currentUser"
              :room-slug="roomSlug"
              :active-dm-peer="activeDmPeer"
              :typing-usernames="typingUsernames"
              @reply="replyingTo = $event"
              @delete="p2p.deleteMessage"
              @dm-user="p2p.selectDmPeerById"
            />

            <RoomComposer
              :room-slug="roomSlug"
              :active-dm-username="activeDmPeer?.username"
              :replying-to="replyingTo"
              :typing-usernames="typingUsernames"
              @send-text="handleSendText"
              @send-files="handleSendFiles"
              @cancel-reply="replyingTo = null"
              @typing="p2p.sendTyping"
            />
          </div>

          <aside
            v-if="showInspectorBento"
            aria-label="Room information"
            class="hidden xl:flex xl:col-span-3 flex-col h-full overflow-y-auto bg-elevated/20 divide-y divide-default"
          >
            <div class="p-4 space-y-2.5">
              <div class="flex items-center justify-between">
                <span class="text-[10px] font-mono font-bold uppercase tracking-widest text-muted">
                  Encryption
                </span>
                <UBadge
                  color="success"
                  variant="subtle"
                  size="xs"
                  class="rounded-none font-mono"
                >
                  AES-256-GCM
                </UBadge>
              </div>
              <p class="text-xs text-muted leading-relaxed">
                Messages and files are encrypted in your browser and sent directly between users.
              </p>
              <div class="p-2.5 border border-default bg-default font-mono text-[11px] break-all text-highlighted">
                <span class="text-muted block text-[9px] uppercase mb-0.5">Your Key Fingerprint</span>
                {{ localFingerprint || 'Generating...' }}
              </div>
            </div>

            <div class="grid grid-cols-2 divide-x divide-default">
              <div class="p-4">
                <span class="text-[10px] font-mono uppercase text-muted block">Messages</span>
                <span class="text-xl font-extrabold font-mono text-highlighted">{{ messages.length }}</span>
              </div>
              <div class="p-4">
                <span class="text-[10px] font-mono uppercase text-muted block">Files</span>
                <span class="text-xl font-extrabold font-mono text-highlighted">{{ sharedFilesCount }}</span>
              </div>
            </div>

            <div class="p-4 space-y-3 flex-1">
              <div class="flex items-center justify-between">
                <span class="text-[10px] font-mono font-bold uppercase tracking-widest text-muted">
                  Online Users ({{ connectedPeers.length }})
                </span>
                <span class="text-[10px] font-mono text-muted">
                  SELECT FOR DM
                </span>
              </div>

              <div
                v-if="connectedPeers.length === 0"
                class="p-4 border border-dashed border-default text-center space-y-2"
              >
                <p class="text-xs text-muted">
                  No other users connected yet.
                </p>
                <UButton
                  size="xs"
                  color="primary"
                  variant="soft"
                  icon="i-heroicons-link"
                  class="rounded-none font-mono"
                  @click="handleCopyInvite"
                >
                  Copy Invite Link
                </UButton>
              </div>

              <div
                v-else
                class="space-y-1.5"
              >
                <UContextMenu
                  v-for="peer in connectedPeers"
                  :key="peer.id"
                  :items="getSidebarPeerMenuItems(peer)"
                  :ui="{ content: 'rounded-none' }"
                >
                  <button
                    type="button"
                    class="w-full p-2.5 border text-left transition-colors flex items-center justify-between gap-2 focus-visible:outline-2 focus-visible:outline-primary"
                    :class="activeDmPeer?.id === peer.id ? 'border-secondary bg-secondary/10' : 'border-default bg-default hover:border-primary'"
                    @click="p2p.selectDmPeer(activeDmPeer?.id === peer.id ? null : peer)"
                  >
                    <div class="flex items-center gap-2 min-w-0">
                      <UAvatar
                        :src="peer.avatarUrl"
                        :alt="peer.username"
                        size="xs"
                        class="rounded-none"
                      />
                      <div class="min-w-0">
                        <span class="text-xs font-bold text-highlighted truncate block">
                          {{ peer.username }}
                        </span>
                        <span
                          v-if="typingUserIds.includes(peer.id)"
                          class="text-[10px] font-mono text-primary block"
                        >
                          typing...
                        </span>
                      </div>
                    </div>
                    <UBadge
                      :color="activeDmPeer?.id === peer.id ? 'secondary' : 'neutral'"
                      variant="subtle"
                      size="xs"
                      class="rounded-none font-mono flex-shrink-0"
                    >
                      {{ activeDmPeer?.id === peer.id ? 'ACTIVE' : 'DM' }}
                    </UBadge>
                  </button>
                </UContextMenu>
              </div>
            </div>
          </aside>
        </div>

        <RoomModDrawer
          v-if="isHost"
          v-model:open="isModDrawerOpen"
          :room-locked="roomLocked"
          :room-access-mode="roomAccessMode"
          :pending-knocks="pendingKnocks"
          :connected-peers="connectedPeers"
          @toggle-lock="p2p.toggleRoomLock"
          @set-access-mode="p2p.setRoomAccessMode"
          @approve-peer="p2p.approvePeer"
          @deny-peer="p2p.denyPeer"
          @kick-peer="p2p.kickPeer"
        />

        <RoomSecurityModal
          v-model:open="isSecurityModalOpen"
          :local-fingerprint="localFingerprint"
          :connected-peers="connectedPeers"
        />
      </div>
    </template>
  </UDashboardPanel>
</template>
