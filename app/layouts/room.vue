<!-- app/layouts/room.vue -->
<script setup lang="ts">
import type { CommandPaletteGroup, ContextMenuItem } from '@nuxt/ui'
import { useClipboard } from '@vueuse/core'
import type { ChatMessage, SavedRoom, User } from '~/types/chat'
import { formatBytes } from '~/utils/file'
import {
  getMutedChannels,
  isChannelMuted,
  setChannelMuted
} from '~/utils/notifications'
import {
  getOrCreateUserProfile,
  getSavedRooms,
  getStorageUsage,
  upsertSavedRoom
} from '~/utils/storage'

const route = useRoute()
const router = useRouter()
const toast = useToast()
const { copy } = useClipboard()
const p2pManager = useP2PManager()

const currentUser = useState<User>('p2p_user', () => ({
  id: '',
  username: 'Guest',
  avatarColor: 'primary',
  avatarUrl: ''
}))
const savedRooms = useState<SavedRoom[]>('p2p_rooms', () => [])
const mutedChannels = useState<string[]>('p2p_muted_channels_state', () => [])
const vaultStats = useState('p2p_vault_stats', () => ({ usedBytes: 0, quotaBytes: 0 }))

const activeRoomPeers = useState<User[]>('p2p_active_peers', () => [])
const activeRoomMessages = useState<ChatMessage[]>('p2p_active_messages', () => [])
const requestedDmPeerId = useState<string | null>('p2p_requested_dm_peer_id', () => null)

const isCreateModalOpen = ref(false)
const sidebarFilter = ref('')

const newRoomName = ref('')
const newRoomAccessMode = ref<'approval' | 'open'>('approval')

async function refreshVaultStats() {
  vaultStats.value = await getStorageUsage()
}

function handleStorageSync(event: StorageEvent) {
  if (event.key === 'p2p_muted_channels') {
    mutedChannels.value = getMutedChannels()
  }
}

onMounted(async () => {
  currentUser.value = getOrCreateUserProfile()
  savedRooms.value = getSavedRooms()
  mutedChannels.value = getMutedChannels()
  p2pManager.connectAllSavedRooms()
  window.addEventListener('storage', handleStorageSync)
  await refreshVaultStats()
})

onBeforeUnmount(() => {
  if (import.meta.client) {
    window.removeEventListener('storage', handleStorageSync)
  }
})

const activeRoomSlug = computed(() => String(route.params.id || ''))

const filteredSavedRooms = computed(() => {
  const q = sidebarFilter.value.trim().toLowerCase()
  if (!q)
    return savedRooms.value
  return savedRooms.value.filter(r => r.name.toLowerCase().includes(q))
})

function isRoomMuted(roomId: string): boolean {
  return mutedChannels.value.includes(roomId)
}

function handleToggleChannelMute(room: SavedRoom) {
  const nextMuted = !isChannelMuted(room.id)
  mutedChannels.value = setChannelMuted(room.id, nextMuted)
  toast.add({
    title: nextMuted ? `Muted #${room.name}` : `Unmuted #${room.name}`,
    description: nextMuted
      ? 'You will not receive sound chimes or popups for this channel.'
      : 'Notifications enabled for @mentions and replies in this channel.',
    icon: nextMuted ? 'i-heroicons-bell-slash' : 'i-heroicons-bell',
    color: 'neutral'
  })
}

function handleLeaveSpecificRoom(roomId: string) {
  savedRooms.value = p2pManager.leaveRoom(roomId)
  toast.add({
    title: `Left #${roomId}`,
    description: 'Disconnected from room.',
    icon: 'i-heroicons-arrow-right-on-rectangle',
    color: 'neutral'
  })
  if (activeRoomSlug.value === roomId) {
    const fallback = savedRooms.value[0]
    router.push(fallback ? `/room/${fallback.id}` : '/')
  }
}

function getChannelContextMenuItems(room: SavedRoom): ContextMenuItem[][] {
  const muted = isRoomMuted(room.id)
  return [
    [
      {
        label: `Open #${room.name}`,
        icon: 'i-heroicons-arrow-top-right-on-square',
        onSelect: () => router.push(`/room/${room.id}`)
      },
      {
        label: muted ? 'Unmute Notifications' : 'Mute Notifications',
        icon: muted ? 'i-heroicons-bell' : 'i-heroicons-bell-slash',
        onSelect: () => handleToggleChannelMute(room)
      },
      {
        label: 'Copy Invite Link',
        icon: 'i-heroicons-link',
        onSelect: async () => {
          if (!import.meta.client)
            return
          const url = `${window.location.origin}/room/${room.id}`
          await copy(url)
          toast.add({
            title: 'Invite link copied',
            description: url,
            icon: 'i-heroicons-clipboard-document-check',
            color: 'primary'
          })
        }
      }
    ],
    [
      {
        label: `Leave #${room.name}`,
        icon: 'i-heroicons-arrow-right-on-rectangle',
        color: 'error',
        onSelect: () => handleLeaveSpecificRoom(room.id)
      }
    ]
  ]
}

const searchGroups = computed<CommandPaletteGroup[]>(() => {
  const groups: CommandPaletteGroup[] = [
    {
      id: 'channels',
      label: 'Channels',
      items: savedRooms.value.map(room => ({
        id: `room-${room.id}`,
        label: `#${room.name}`,
        suffix: isRoomMuted(room.id)
          ? 'Muted'
          : (p2pManager.roomStates.value[room.id]?.admissionState === 'admitted' ? 'Connected' : 'Saved'),
        icon: room.accessMode === 'approval' ? 'i-heroicons-lock-closed' : 'i-heroicons-hashtag',
        onSelect: () => router.push(`/room/${room.id}`)
      }))
    }
  ]

  if (activeRoomPeers.value.length > 0) {
    groups.push({
      id: 'peers',
      label: `Connected Users in #${activeRoomSlug.value}`,
      items: [
        {
          id: 'dm-public-room',
          label: `#${activeRoomSlug.value} (Room Chat)`,
          suffix: 'All Users',
          icon: 'i-heroicons-users',
          onSelect: () => {
            requestedDmPeerId.value = '__ROOM__'
          }
        },
        ...activeRoomPeers.value.map(peer => ({
          id: `peer-${peer.id}`,
          label: peer.username,
          suffix: 'Direct Message',
          avatar: { src: peer.avatarUrl, alt: peer.username },
          onSelect: () => {
            requestedDmPeerId.value = peer.id
          }
        }))
      ]
    })
  }

  const searchableMsgs = activeRoomMessages.value.filter(m => !m.isDeleted).slice(-40).reverse()
  if (searchableMsgs.length > 0) {
    groups.push({
      id: 'messages',
      label: 'Recent Messages & Files',
      items: searchableMsgs.map(msg => ({
        id: `msg-${msg.id}`,
        label: msg.content,
        suffix: `${msg.senderName} • ${new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
        icon: msg.files?.length ? 'i-heroicons-paper-clip' : 'i-heroicons-chat-bubble-left-right',
        onSelect: () => {
          const el = document.getElementById(`msg-${msg.id}`)
          el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
        }
      }))
    })
  }

  groups.push({
    id: 'actions',
    label: 'Actions',
    items: [
      {
        id: 'act-new-channel',
        label: 'Create New Channel',
        icon: 'i-heroicons-plus',
        onSelect: () => { isCreateModalOpen.value = true }
      },
      {
        id: 'act-profile',
        label: 'Profile, Notifications & Storage',
        suffix: currentUser.value.username,
        icon: 'i-heroicons-user-circle',
        onSelect: () => router.push('/profile')
      },
      {
        id: 'act-vault',
        label: 'Granular Storage Manager',
        suffix: formatBytes(vaultStats.value?.usedBytes ?? 0),
        icon: 'i-heroicons-circle-stack',
        onSelect: () => router.push('/profile#storage-heading')
      },
      {
        id: 'act-leave-room',
        label: `Leave #${activeRoomSlug.value}`,
        icon: 'i-heroicons-arrow-right-on-rectangle',
        onSelect: () => handleLeaveCurrentRoom()
      },
      {
        id: 'act-lobby',
        label: 'Back to Home',
        icon: 'i-heroicons-home',
        onSelect: () => router.push('/')
      }
    ]
  })

  return groups
})

function handleCreateChannel() {
  const slug = newRoomName.value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-|-$/g, '')

  if (!slug)
    return

  savedRooms.value = upsertSavedRoom({
    id: slug,
    name: slug,
    role: 'host',
    accessMode: newRoomAccessMode.value,
    joinedAt: Date.now()
  })

  isCreateModalOpen.value = false
  newRoomName.value = ''
  router.push(`/room/${slug}?host=1&mode=${newRoomAccessMode.value}`)
}

function handleLeaveCurrentRoom() {
  const target = activeRoomSlug.value
  if (!target)
    return
  handleLeaveSpecificRoom(target)
}
</script>

<template>
  <UDashboardGroup
    unit="px"
    storage="local"
    storage-key="ciphershare-room-dashboard-v2"
    class="bg-default text-default selection:bg-primary selection:text-white"
  >
    <UDashboardSidebar
      id="ciphershare-channels"
      collapsible
      resizable
      :min-size="220"
      :default-size="260"
      :max-size="340"
      class="rounded-none border-r border-default bg-elevated/30"
      :ui="{
        header: 'border-b border-default px-3 h-14',
        body: 'p-3 gap-4',
        footer: 'border-t border-default p-3'
      }"
    >
      <template #header="{ collapsed }">
        <div class="flex items-center justify-between w-full gap-2 min-w-0">
          <NuxtLink
            to="/"
            class="flex items-center gap-2.5 min-w-0 focus-visible:outline-2 focus-visible:outline-primary"
            aria-label="CipherShare Home"
          >
            <div class="w-8 h-8 rounded-none bg-primary text-white flex items-center justify-center flex-shrink-0">
              <UIcon
                name="i-heroicons-shield-check"
                class="w-4 h-4"
              />
            </div>
            <div
              v-if="!collapsed"
              class="min-w-0"
            >
              <p class="font-bold text-xs text-highlighted tracking-tight uppercase truncate">
                CipherShare
              </p>
              <p class="text-[10px] font-mono text-success truncate">
                {{ p2pManager.activeConnectedRoomsCount.value }} ROOM(S) LIVE
              </p>
            </div>
          </NuxtLink>

          <UDashboardSidebarCollapse
            v-if="!collapsed"
            class="rounded-none"
          />
        </div>
      </template>

      <template #default="{ collapsed }">
        <UDashboardSearchButton
          :collapsed="collapsed"
          label="Search..."
          class="rounded-none w-full"
        />

        <UInput
          v-if="!collapsed"
          v-model="sidebarFilter"
          icon="i-heroicons-magnifying-glass"
          placeholder="Filter channels..."
          size="xs"
          class="w-full"
          :ui="{ base: 'rounded-none' }"
          aria-label="Filter saved channels"
        />

        <div class="space-y-1.5">
          <div
            v-if="!collapsed"
            class="flex items-center justify-between px-1"
          >
            <span class="text-[10px] font-mono font-bold uppercase tracking-widest text-muted">
              Channels ({{ filteredSavedRooms.length }})
            </span>
            <UButton
              icon="i-heroicons-plus"
              color="primary"
              variant="ghost"
              size="xs"
              class="rounded-none"
              aria-label="Create new channel"
              @click="isCreateModalOpen = true"
            />
          </div>

          <!-- Channel List with Right-Click Context Menu -->
          <nav
            aria-label="Saved channels"
            class="space-y-1"
          >
            <UContextMenu
              v-for="room in filteredSavedRooms"
              :key="room.id"
              :items="getChannelContextMenuItems(room)"
              :ui="{ content: 'rounded-none' }"
            >
              <NuxtLink
                :to="`/room/${room.id}`"
                class="flex items-center justify-between gap-2 px-2.5 py-2 text-xs border transition-colors focus-visible:outline-2 focus-visible:outline-primary"
                :class="[
                  activeRoomSlug === room.id
                    ? 'border-primary bg-primary/10 text-highlighted font-bold'
                    : 'border-transparent hover:border-default hover:bg-default text-muted hover:text-highlighted',
                  collapsed ? 'justify-center px-1.5' : ''
                ]"
                :title="collapsed ? `#${room.name}${isRoomMuted(room.id) ? ' (Muted)' : ''}` : undefined"
              >
                <div class="flex items-center gap-2 min-w-0">
                  <UIcon
                    :name="room.accessMode === 'approval' ? 'i-heroicons-lock-closed' : 'i-heroicons-hashtag'"
                    class="w-4 h-4 flex-shrink-0"
                    :class="activeRoomSlug === room.id ? 'text-primary' : ''"
                  />
                  <span
                    v-if="!collapsed"
                    class="truncate"
                  >
                    {{ room.name }}
                  </span>
                </div>

                <div
                  v-if="!collapsed"
                  class="flex items-center gap-1 flex-shrink-0"
                >
                  <UIcon
                    v-if="isRoomMuted(room.id)"
                    name="i-heroicons-bell-slash"
                    class="w-3.5 h-3.5 text-muted"
                    aria-label="Notifications muted"
                  />

                  <UBadge
                    v-if="(p2pManager.roomStates.value[room.id]?.unreadCount ?? 0) > 0"
                    color="primary"
                    variant="solid"
                    size="xs"
                    class="rounded-none font-mono"
                  >
                    {{ p2pManager.roomStates.value[room.id]?.unreadCount }}
                  </UBadge>

                  <UBadge
                    v-else-if="(p2pManager.roomStates.value[room.id]?.pendingKnockCount ?? 0) > 0"
                    color="warning"
                    variant="subtle"
                    size="xs"
                    class="rounded-none font-mono"
                  >
                    {{ p2pManager.roomStates.value[room.id]?.pendingKnockCount }} req
                  </UBadge>

                  <UBadge
                    v-else-if="p2pManager.roomStates.value[room.id]?.admissionState === 'admitted'"
                    color="success"
                    variant="subtle"
                    size="xs"
                    class="rounded-none font-mono"
                  >
                    {{ p2pManager.roomStates.value[room.id]?.peerCount ?? 0 }}
                  </UBadge>
                </div>
              </NuxtLink>
            </UContextMenu>
          </nav>
        </div>

        <USeparator />

        <div
          v-if="!collapsed"
          class="p-3 border border-default bg-default space-y-2"
        >
          <div class="flex items-center justify-between text-[10px] font-mono">
            <span class="text-muted uppercase">Local Storage</span>
            <span class="font-bold text-highlighted">{{ formatBytes(vaultStats?.usedBytes ?? 0) }}</span>
          </div>
          <UButton
            to="/profile#storage-heading"
            icon="i-heroicons-circle-stack"
            color="neutral"
            variant="outline"
            size="xs"
            block
            class="rounded-none font-mono"
          >
            Manage Storage
          </UButton>
          <UButton
            v-if="activeRoomSlug"
            icon="i-heroicons-arrow-right-on-rectangle"
            color="error"
            variant="ghost"
            size="xs"
            block
            class="rounded-none font-mono"
            @click="handleLeaveCurrentRoom"
          >
            Leave #{{ activeRoomSlug }}
          </UButton>
        </div>
      </template>

      <template #footer="{ collapsed }">
        <NuxtLink
          to="/profile"
          class="flex items-center gap-2.5 p-2 rounded-none bg-default border border-default hover:border-primary transition-colors w-full text-left focus-visible:outline-2 focus-visible:outline-primary"
          aria-label="Customize profile, notifications, and storage"
        >
          <UChip
            color="success"
            position="bottom-right"
            inset
          >
            <UAvatar
              :alt="currentUser.username"
              :src="currentUser.avatarUrl"
              size="xs"
              class="rounded-none"
            />
          </UChip>
          <div
            v-if="!collapsed"
            class="min-w-0 flex-1"
          >
            <p class="text-xs font-bold text-highlighted truncate">
              {{ currentUser.username }}
            </p>
            <p class="text-[10px] font-mono text-muted truncate">
              PROFILE &amp; ALERTS
            </p>
          </div>
          <UIcon
            v-if="!collapsed"
            name="i-heroicons-pencil-square"
            class="w-3.5 h-3.5 text-muted flex-shrink-0"
          />
        </NuxtLink>
      </template>
    </UDashboardSidebar>

    <!-- Active Room Panel -->
    <slot />

    <!-- Global Search Modal (Cmd+K / Ctrl+K) -->
    <UDashboardSearch
      v-model:search-term="sidebarFilter"
      :groups="searchGroups"
      placeholder="Search channels, users, messages, or files..."
      :ui="{ content: 'rounded-none' }"
    />

    <!-- Create Channel Modal -->
    <UModal
      v-model:open="isCreateModalOpen"
      title="Create Private Channel"
      description="Create a new encrypted room where you manage access."
      :ui="{ content: 'rounded-none' }"
    >
      <template #body>
        <form
          class="space-y-4"
          @submit.prevent="handleCreateChannel"
        >
          <UFormField
            label="Channel Name"
            required
          >
            <UInput
              v-model="newRoomName"
              placeholder="e.g. design-handoff"
              icon="i-heroicons-hashtag"
              class="w-full"
              :ui="{ base: 'rounded-none' }"
              autofocus
            />
          </UFormField>

          <UFormField label="Entry Policy">
            <div
              role="radiogroup"
              aria-label="Entry policy"
              class="grid grid-cols-1 sm:grid-cols-2 gap-2.5"
            >
              <button
                type="button"
                role="radio"
                :aria-checked="newRoomAccessMode === 'approval'"
                class="p-3 rounded-none border text-left transition-colors focus-visible:outline-2 focus-visible:outline-primary"
                :class="newRoomAccessMode === 'approval' ? 'border-primary bg-primary/10' : 'border-default bg-elevated'"
                @click="newRoomAccessMode = 'approval'"
              >
                <div class="flex items-center gap-2 font-bold text-xs text-highlighted">
                  <UIcon
                    name="i-heroicons-hand-raised"
                    class="w-4 h-4 text-primary"
                  />
                  Approval Required
                </div>
                <p class="text-[11px] text-muted mt-1">
                  Users wait until you approve them.
                </p>
              </button>

              <button
                type="button"
                role="radio"
                :aria-checked="newRoomAccessMode === 'open'"
                class="p-3 rounded-none border text-left transition-colors focus-visible:outline-2 focus-visible:outline-primary"
                :class="newRoomAccessMode === 'open' ? 'border-primary bg-primary/10' : 'border-default bg-elevated'"
                @click="newRoomAccessMode = 'open'"
              >
                <div class="flex items-center gap-2 font-bold text-xs text-highlighted">
                  <UIcon
                    name="i-heroicons-globe-alt"
                    class="w-4 h-4 text-secondary"
                  />
                  Open Link
                </div>
                <p class="text-[11px] text-muted mt-1">
                  Anyone with the link joins directly.
                </p>
              </button>
            </div>
          </UFormField>

          <div class="flex justify-end gap-2 pt-2">
            <UButton
              color="neutral"
              variant="ghost"
              class="rounded-none"
              @click="isCreateModalOpen = false"
            >
              Cancel
            </UButton>
            <UButton
              type="submit"
              color="primary"
              class="rounded-none"
              :disabled="!newRoomName.trim()"
            >
              Create Channel
            </UButton>
          </div>
        </form>
      </template>
    </UModal>
  </UDashboardGroup>
</template>
