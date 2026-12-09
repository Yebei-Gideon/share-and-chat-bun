<!-- app/pages/profile.vue -->
<script setup lang="ts">
import { useClipboard } from '@vueuse/core'
import type { ChatMessage, SavedRoom, StoredFileRecord, User } from '~/types/chat'
import { formatMessageTimestamp } from '~/utils/chat'
import { downloadFileFromIDB, formatBytes, getFileIcon } from '~/utils/file'
import {
  ACCENT_COLORS,
  AVATAR_PROVIDERS,
  buildFallbackAvatarDataUrl,
  fetchRandomUsername
} from '~/utils/identity'
import {
  clearAllMutedChannels,
  getBrowserNotificationPermission,
  getMutedChannels,
  isNotificationsMuted,
  playNotificationSound,
  requestBrowserNotificationPermission,
  setChannelMuted,
  setNotificationsMuted,
  unlockNotificationAudio
} from '~/utils/notifications'
import {
  clearAllVaultData,
  deleteFileBlobFromIDB,
  deleteFilesByRoom,
  deleteMessagesByRoom,
  getAllStoredFiles,
  getAllStoredMessages,
  getOrCreateUserProfile,
  getSavedRooms,
  getStorageUsage,
  pruneOrphanedFiles,
  saveMessageToIDB,
  setGlobalWipeCutoff,
  setRoomWipeCutoff,
  updateUserProfile
} from '~/utils/storage'

const toast = useToast()
const router = useRouter()
const { copy, copied } = useClipboard()
const p2pManager = useP2PManager()

const currentUser = useState<User>('p2p_user', () => ({
  id: '',
  username: 'Guest',
  avatarColor: 'indigo',
  avatarUrl: ''
}))

// Editable form draft
const draftUsername = ref('')
const draftColor = ref('indigo')
const selectedProviderId = ref('dicebear-thumbs')
const avatarSeed = ref('')
const customAvatarUrl = ref('')
const useCustomUrl = ref(false)
const updatePastLocalMessages = ref(true)
const isGeneratingName = ref(false)
const avatarLoadError = ref(false)

// Notification preferences
const browserNotifPermission = ref<NotificationPermission | 'unsupported'>('default')
const globalMuted = ref(false)
const mutedChannels = useState<string[]>('p2p_muted_channels_state', () => [])

// Storage telemetry & records
const storageUsage = ref({ usedBytes: 0, quotaBytes: 0 })
const storedMessages = ref<ChatMessage[]>([])
const storedFiles = ref<StoredFileRecord[]>([])
const savedRooms = useState<SavedRoom[]>('p2p_rooms', () => [])
const fileSearchQuery = ref('')
const fileRoomFilter = ref<string>('all')
const isLoadingStorage = ref(true)
const confirmResetOpen = ref(false)

const activeProvider = computed(() =>
  AVATAR_PROVIDERS.find(p => p.id === selectedProviderId.value) ?? AVATAR_PROVIDERS[0]!
)

const previewAvatarUrl = computed(() => {
  if (avatarLoadError.value) {
    return buildFallbackAvatarDataUrl(draftUsername.value || 'U', draftColor.value)
  }
  if (useCustomUrl.value && customAvatarUrl.value.trim()) {
    return customAvatarUrl.value.trim()
  }
  const seed = avatarSeed.value.trim() || draftUsername.value.trim() || 'seed'
  return activeProvider.value.buildUrl(seed, draftColor.value)
})

const hasUnsavedChanges = computed(() => {
  return (
    draftUsername.value.trim() !== currentUser.value.username
    || draftColor.value !== currentUser.value.avatarColor
    || previewAvatarUrl.value !== currentUser.value.avatarUrl
  )
})

// Granular storage aggregations
const totalCachedFileBytes = computed(() =>
  storedFiles.value.reduce((acc, f) => acc + (f.size || 0), 0)
)

const quotaPercent = computed(() => {
  if (!storageUsage.value.quotaBytes)
    return 0
  return Math.min(100, Number(((storageUsage.value.usedBytes / storageUsage.value.quotaBytes) * 100).toFixed(2)))
})

interface RoomStorageSummary {
  roomId: string
  messageCount: number
  dmMessageCount: number
  fileCount: number
  fileBytes: number
  isSaved: boolean
}

const roomStorageBreakdown = computed<RoomStorageSummary[]>(() => {
  const roomIds = new Set<string>([
    ...savedRooms.value.map(r => r.id),
    ...storedMessages.value.map(m => m.roomId),
    ...storedFiles.value.map(f => f.roomId)
  ])

  const summaries: RoomStorageSummary[] = []
  for (const roomId of roomIds) {
    const msgs = storedMessages.value.filter(m => m.roomId === roomId)
    const files = storedFiles.value.filter(f => f.roomId === roomId)
    summaries.push({
      roomId,
      messageCount: msgs.filter(m => !(m.channelContext || 'room').startsWith('dm:')).length,
      dmMessageCount: msgs.filter(m => (m.channelContext || 'room').startsWith('dm:')).length,
      fileCount: files.length,
      fileBytes: files.reduce((sum, f) => sum + (f.size || 0), 0),
      isSaved: savedRooms.value.some(r => r.id === roomId)
    })
  }

  return summaries.sort((a, b) => (b.fileBytes + b.messageCount * 256) - (a.fileBytes + a.messageCount * 256))
})

const filteredStoredFiles = computed(() => {
  let list = storedFiles.value
  if (fileRoomFilter.value !== 'all') {
    list = list.filter(f => f.roomId === fileRoomFilter.value)
  }
  const q = fileSearchQuery.value.trim().toLowerCase()
  if (!q)
    return list
  return list.filter(f =>
    f.name.toLowerCase().includes(q)
    || f.relativePath?.toLowerCase().includes(q)
    || f.roomId.toLowerCase().includes(q)
  )
})

const referencedFileIds = computed(() => {
  const set = new Set<string>()
  for (const m of storedMessages.value) {
    if (!m.isDeleted && m.files) {
      for (const f of m.files) {
        set.add(f.id)
      }
    }
  }
  return set
})

const orphanedFilesCount = computed(() =>
  storedFiles.value.filter(f => !referencedFileIds.value.has(f.id)).length
)

function detectProviderFromUrl(url: string) {
  if (!url)
    return
  if (url.includes('robohash.org')) {
    if (url.includes('set=set2'))
      selectedProviderId.value = 'robohash-monsters'
    else if (url.includes('set=set4'))
      selectedProviderId.value = 'robohash-cats'
    else
      selectedProviderId.value = 'robohash-robots'
    return
  }
  if (url.includes('ui-avatars.com')) {
    selectedProviderId.value = 'ui-avatars'
    return
  }
  const match = AVATAR_PROVIDERS.find(p =>
    p.category === 'DiceBear' && url.includes(`/${p.id.replace('dicebear-', '')}/`)
  )
  if (match) {
    selectedProviderId.value = match.id
  } else if (!url.includes('api.dicebear.com')) {
    useCustomUrl.value = true
    customAvatarUrl.value = url
  }
}

async function refreshStorageData() {
  isLoadingStorage.value = true
  try {
    const [usage, msgs, files] = await Promise.all([
      getStorageUsage(),
      getAllStoredMessages(),
      getAllStoredFiles()
    ])
    storageUsage.value = usage
    storedMessages.value = msgs
    storedFiles.value = files
    savedRooms.value = getSavedRooms()
  } finally {
    isLoadingStorage.value = false
  }
}

onMounted(async () => {
  const profile = getOrCreateUserProfile()
  currentUser.value = profile
  draftUsername.value = profile.username
  draftColor.value = profile.avatarColor || 'indigo'
  avatarSeed.value = profile.username
  detectProviderFromUrl(profile.avatarUrl)

  browserNotifPermission.value = getBrowserNotificationPermission()
  globalMuted.value = isNotificationsMuted()
  mutedChannels.value = getMutedChannels()

  await refreshStorageData()
})

watch([selectedProviderId, avatarSeed, customAvatarUrl, useCustomUrl], () => {
  avatarLoadError.value = false
})

async function handleRequestBrowserNotifPermission() {
  unlockNotificationAudio()
  browserNotifPermission.value = await requestBrowserNotificationPermission()
  if (browserNotifPermission.value === 'granted') {
    playNotificationSound('mention-user')
    toast.add({
      title: 'Browser notifications enabled',
      description: 'You will receive desktop popups and sound chimes for @mentions and replies.',
      icon: 'i-heroicons-bell-alert',
      color: 'success'
    })
  } else if (browserNotifPermission.value === 'denied') {
    toast.add({
      title: 'Notifications blocked by browser',
      description: 'Allow notifications in your browser address bar site settings and reload.',
      icon: 'i-heroicons-exclamation-triangle',
      color: 'warning'
    })
  }
}

function handleToggleGlobalMute(muted: boolean) {
  globalMuted.value = muted
  setNotificationsMuted(muted)
  if (!muted) {
    unlockNotificationAudio()
    playNotificationSound('mention-user')
  }
  toast.add({
    title: muted ? 'All channel notifications muted' : 'Notifications enabled across channels',
    icon: muted ? 'i-heroicons-bell-slash' : 'i-heroicons-bell',
    color: 'neutral'
  })
}

function handleToggleSpecificChannel(roomId: string) {
  const nextMuted = !mutedChannels.value.includes(roomId)
  mutedChannels.value = setChannelMuted(roomId, nextMuted)
  if (!nextMuted && !globalMuted.value) {
    unlockNotificationAudio()
  }
}

function handleEnableAllSpecificChannels() {
  globalMuted.value = false
  setNotificationsMuted(false)
  clearAllMutedChannels()
  mutedChannels.value = []
  unlockNotificationAudio()
  playNotificationSound('mention-all')
  toast.add({
    title: 'Notifications enabled for all channels',
    icon: 'i-heroicons-bell-alert',
    color: 'success'
  })
}

function handleTestSound() {
  unlockNotificationAudio()
  playNotificationSound('mention-all')
}

async function handleGenerateRandomUsername() {
  isGeneratingName.value = true
  try {
    const result = await fetchRandomUsername()
    draftUsername.value = result.username
    if (!useCustomUrl.value) {
      avatarSeed.value = result.username
    }
    toast.add({
      title: `Generated: ${result.username}`,
      description: `Source: ${result.source}`,
      icon: 'i-heroicons-sparkles',
      color: 'primary'
    })
  } finally {
    isGeneratingName.value = false
  }
}

function handleRandomizeAvatarSeed() {
  useCustomUrl.value = false
  avatarLoadError.value = false
  avatarSeed.value = `${draftUsername.value || 'user'}-${Math.random().toString(36).slice(2, 8)}`
}

async function handleSaveProfile() {
  const cleanName = draftUsername.value.trim()
  if (!cleanName) {
    toast.add({
      title: 'Username required',
      description: 'Please enter a display name before saving.',
      icon: 'i-heroicons-exclamation-triangle',
      color: 'warning'
    })
    return
  }

  const finalAvatarUrl = previewAvatarUrl.value
  const updated = updateUserProfile({
    username: cleanName,
    avatarColor: draftColor.value,
    avatarUrl: finalAvatarUrl
  })

  currentUser.value = { ...updated }

  if (updatePastLocalMessages.value) {
    const myMessages = storedMessages.value.filter(m => m.senderId === updated.id)
    for (const msg of myMessages) {
      msg.senderName = updated.username
      msg.avatarUrl = updated.avatarUrl
      msg.avatarColor = updated.avatarColor
      await saveMessageToIDB(msg)
    }
  }

  toast.add({
    title: 'Profile saved',
    description: `Active identity updated to @${updated.username}`,
    icon: 'i-heroicons-check-circle',
    color: 'success'
  })
}

async function handleDownloadStoredFile(record: StoredFileRecord) {
  await downloadFileFromIDB({
    id: record.id,
    name: record.name,
    relativePath: record.relativePath,
    size: record.size,
    type: record.type
  })
}

async function handleDeleteSingleFile(fileId: string, fileName: string) {
  await deleteFileBlobFromIDB(fileId)
  await refreshStorageData()
  toast.add({
    title: 'File deleted from vault',
    description: fileName,
    icon: 'i-heroicons-trash',
    color: 'neutral'
  })
}

async function handleClearRoomMessages(roomId: string) {
  await deleteMessagesByRoom(roomId)
  setRoomWipeCutoff(roomId)
  p2pManager.clearRoomMessagesInMemory(roomId)
  if (import.meta.client) {
    localStorage.setItem('p2p_vault_cleared_room', JSON.stringify({ roomId, at: Date.now() }))
  }
  await refreshStorageData()
  toast.add({
    title: `Cleared messages in #${roomId}`,
    icon: 'i-heroicons-trash',
    color: 'neutral'
  })
}

async function handleClearRoomFiles(roomId: string) {
  await deleteFilesByRoom(roomId)
  await refreshStorageData()
  toast.add({
    title: `Deleted cached files for #${roomId}`,
    icon: 'i-heroicons-trash',
    color: 'neutral'
  })
}

async function handlePurgeRoom(roomId: string) {
  await Promise.all([
    deleteMessagesByRoom(roomId),
    deleteFilesByRoom(roomId)
  ])
  setRoomWipeCutoff(roomId)
  savedRooms.value = p2pManager.leaveRoom(roomId)
  if (import.meta.client) {
    localStorage.setItem('p2p_vault_cleared_room', JSON.stringify({ roomId, at: Date.now() }))
  }
  await refreshStorageData()
  toast.add({
    title: `Purged #${roomId}`,
    description: 'Disconnected and removed saved room entry, messages, and cached files.',
    icon: 'i-heroicons-check-circle',
    color: 'success'
  })
}

async function handlePruneOrphans() {
  const removed = await pruneOrphanedFiles()
  await refreshStorageData()
  toast.add({
    title: removed > 0 ? `Freed ${removed} orphaned file(s)` : 'No orphaned files found',
    icon: 'i-heroicons-sparkles',
    color: removed > 0 ? 'success' : 'neutral'
  })
}

async function handleExportVaultJson() {
  const payload = {
    exportedAt: new Date().toISOString(),
    profile: currentUser.value,
    savedRooms: savedRooms.value,
    messages: storedMessages.value
  }
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `vault-backup-${currentUser.value.username}-${Date.now()}.json`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

async function handleConfirmFullReset() {
  await clearAllVaultData()
  setGlobalWipeCutoff()
  p2pManager.clearAllMessagesInMemory()
  if (import.meta.client) {
    localStorage.setItem('p2p_vault_wiped_at', String(Date.now()))
  }
  confirmResetOpen.value = false
  await refreshStorageData()
  toast.add({
    title: 'Local vault wiped',
    description: 'All stored messages and cached files have been permanently deleted.',
    icon: 'i-heroicons-trash',
    color: 'error'
  })
}
</script>

<template>
  <div class="min-h-screen bg-default text-highlighted flex flex-col">
    <!-- Top Header -->
    <header class="border-b border-default bg-default px-4 sm:px-8 h-14 flex items-center justify-between gap-3 sticky top-0 z-20">
      <div class="flex items-center gap-3 min-w-0">
        <UButton
          icon="i-heroicons-arrow-left"
          color="neutral"
          variant="outline"
          size="xs"
          class="rounded-none font-mono"
          @click="router.back()"
        >
          Back
        </UButton>
        <USeparator
          orientation="vertical"
          class="h-5"
        />
        <div class="flex items-center gap-2 min-w-0">
          <UIcon
            name="i-heroicons-user-circle"
            class="w-4 h-4 text-primary flex-shrink-0"
          />
          <h1 class="text-sm font-bold truncate">
            Identity, Alerts &amp; Storage Vault
          </h1>
        </div>
      </div>

      <div class="flex items-center gap-2">
        <UButton
          to="/"
          icon="i-heroicons-home"
          color="neutral"
          variant="ghost"
          size="xs"
          class="rounded-none font-mono"
        >
          <span class="hidden sm:inline">Rooms</span>
        </UButton>
        <UColorModeButton
          size="xs"
          class="rounded-none"
        />
      </div>
    </header>

    <!-- Main Bento Grid -->
    <main class="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-8 py-6 sm:py-8 space-y-8">
      <!-- SECTION 1: PROFILE & AVATAR STUDIO -->
      <section
        aria-labelledby="profile-heading"
        class="border border-default bg-default divide-y divide-default"
      >
        <div class="px-5 py-4 bg-elevated/30 flex flex-wrap items-center justify-between gap-3">
          <div>
            <span class="text-[10px] font-mono font-bold uppercase tracking-widest text-primary block">
              Local Browser Identity
            </span>
            <h2
              id="profile-heading"
              class="text-base font-bold text-highlighted"
            >
              Customize Username &amp; Avatar
            </h2>
          </div>

          <div class="flex items-center gap-2">
            <UBadge
              v-if="hasUnsavedChanges"
              color="warning"
              variant="subtle"
              size="xs"
              class="rounded-none font-mono"
            >
              Unsaved Changes
            </UBadge>
            <UButton
              icon="i-heroicons-check"
              color="primary"
              variant="solid"
              size="sm"
              class="rounded-none font-mono"
              :disabled="!hasUnsavedChanges"
              @click="handleSaveProfile"
            >
              Save &amp; Apply Everywhere
            </UButton>
          </div>
        </div>

        <div class="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-default">
          <!-- Left: Live Identity Card -->
          <div class="lg:col-span-4 p-5 space-y-5 bg-elevated/10 flex flex-col justify-between">
            <div class="space-y-4">
              <div class="border border-default bg-default p-4 flex items-center gap-4">
                <img
                  :src="previewAvatarUrl"
                  :alt="draftUsername || 'Avatar preview'"
                  class="w-20 h-20 object-cover border border-default bg-elevated flex-shrink-0"
                  @error="avatarLoadError = true"
                >
                <div class="min-w-0 space-y-1">
                  <span class="text-[10px] font-mono uppercase text-muted block">Live Preview</span>
                  <p class="text-base font-extrabold text-highlighted truncate">
                    {{ draftUsername || 'Anonymous' }}
                  </p>
                  <UBadge
                    color="success"
                    variant="subtle"
                    size="xs"
                    icon="i-heroicons-shield-check"
                    class="rounded-none font-mono"
                  >
                    Instant P2P Sync
                  </UBadge>
                </div>
              </div>

              <!-- Peer ID Box -->
              <div class="p-3 border border-default bg-default flex items-center justify-between gap-2">
                <div class="min-w-0">
                  <span class="text-[10px] font-mono uppercase text-muted block">Persistent Local ID</span>
                  <span class="font-mono text-xs text-highlighted truncate block">
                    {{ currentUser.id || 'Initializing...' }}
                  </span>
                </div>
                <UButton
                  v-if="currentUser.id"
                  :icon="copied ? 'i-heroicons-check' : 'i-heroicons-clipboard'"
                  color="neutral"
                  variant="outline"
                  size="xs"
                  class="rounded-none flex-shrink-0"
                  aria-label="Copy user ID"
                  @click="copy(currentUser.id)"
                />
              </div>

              <!-- Accent Color Selector -->
              <div class="space-y-2">
                <label class="text-xs font-mono font-bold uppercase text-muted block">
                  Badge Accent Color
                </label>
                <div class="grid grid-cols-4 gap-1.5">
                  <button
                    v-for="color in ACCENT_COLORS"
                    :key="color.id"
                    type="button"
                    class="px-2 py-1.5 border text-xs font-mono flex items-center gap-1.5 transition-colors"
                    :class="draftColor === color.id ? 'border-primary bg-primary/10 font-bold text-highlighted' : 'border-default bg-default text-muted hover:text-highlighted'"
                    @click="draftColor = color.id"
                  >
                    <span
                      class="w-2.5 h-2.5 flex-shrink-0"
                      :style="{ backgroundColor: color.hex }"
                    />
                    <span class="truncate">{{ color.label }}</span>
                  </button>
                </div>
              </div>
            </div>

            <label class="flex items-center gap-2 text-xs text-muted pt-3 border-t border-default cursor-pointer">
              <input
                v-model="updatePastLocalMessages"
                type="checkbox"
                class="rounded-none border-default text-primary focus:ring-primary"
              >
              <span>Also update my name &amp; avatar on past local messages</span>
            </label>
          </div>

          <!-- Right: Username & Public Avatar Generator -->
          <div class="lg:col-span-8 p-5 space-y-6">
            <!-- Username Field -->
            <div class="space-y-2">
              <div class="flex items-center justify-between">
                <label
                  for="profile-username-input"
                  class="text-xs font-mono font-bold uppercase text-muted"
                >
                  Display Username
                </label>
                <span class="text-[11px] font-mono text-muted">
                  {{ draftUsername.length }}/32
                </span>
              </div>
              <div class="flex flex-col sm:flex-row gap-2">
                <UInput
                  id="profile-username-input"
                  v-model="draftUsername"
                  maxlength="32"
                  placeholder="Enter display name..."
                  icon="i-heroicons-at-symbol"
                  class="flex-1"
                  :ui="{ base: 'rounded-none font-mono' }"
                />
                <UButton
                  icon="i-heroicons-sparkles"
                  color="secondary"
                  variant="soft"
                  size="sm"
                  class="rounded-none font-mono flex-shrink-0"
                  :loading="isGeneratingName"
                  @click="handleGenerateRandomUsername"
                >
                  Random Username (API)
                </UButton>
              </div>
            </div>

            <!-- Avatar Generator Controls -->
            <div class="space-y-3">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <span class="text-xs font-mono font-bold uppercase text-muted">
                  Avatar Style (Public APIs)
                </span>
                <div class="flex items-center gap-1.5">
                  <UButton
                    icon="i-heroicons-arrow-path"
                    color="primary"
                    variant="soft"
                    size="xs"
                    class="rounded-none font-mono"
                    @click="handleRandomizeAvatarSeed"
                  >
                    Shuffle Avatar
                  </UButton>
                  <UButton
                    :color="useCustomUrl ? 'primary' : 'neutral'"
                    :variant="useCustomUrl ? 'solid' : 'outline'"
                    size="xs"
                    class="rounded-none font-mono"
                    @click="useCustomUrl = !useCustomUrl"
                  >
                    {{ useCustomUrl ? 'Using Custom URL' : 'Custom Image URL' }}
                  </UButton>
                </div>
              </div>

              <!-- Custom URL Input -->
              <div
                v-if="useCustomUrl"
                class="p-3 border border-default bg-elevated/30 space-y-1.5"
              >
                <label class="text-[11px] font-mono text-muted block">
                  Direct Image or SVG URL (falls back automatically if unreachable)
                </label>
                <UInput
                  v-model="customAvatarUrl"
                  placeholder="https://example.com/avatar.png"
                  icon="i-heroicons-link"
                  size="sm"
                  :ui="{ base: 'rounded-none font-mono' }"
                />
              </div>

              <!-- Provider & Style Grid with Live Thumbnails -->
              <div
                v-else
                class="space-y-3"
              >
                <div class="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-2 max-h-64 overflow-y-auto pr-1">
                  <button
                    v-for="provider in AVATAR_PROVIDERS"
                    :key="provider.id"
                    type="button"
                    class="p-2 border text-left flex flex-col items-center gap-1.5 transition-colors"
                    :class="selectedProviderId === provider.id ? 'border-primary bg-primary/10 text-highlighted' : 'border-default bg-default hover:border-primary/60 text-muted'"
                    @click="selectedProviderId = provider.id"
                  >
                    <img
                      :src="provider.buildUrl(avatarSeed || draftUsername || 'seed', draftColor)"
                      :alt="provider.label"
                      loading="lazy"
                      class="w-12 h-12 object-cover border border-default bg-elevated"
                    >
                    <span class="text-[11px] font-mono font-semibold truncate w-full text-center">
                      {{ provider.label }}
                    </span>
                    <span class="text-[9px] font-mono uppercase opacity-70">
                      {{ provider.category }}
                    </span>
                  </button>
                </div>

                <div class="flex items-center gap-2">
                  <span class="text-[11px] font-mono text-muted flex-shrink-0">Avatar Seed:</span>
                  <UInput
                    v-model="avatarSeed"
                    size="xs"
                    placeholder="Type any seed text..."
                    class="flex-1"
                    :ui="{ base: 'rounded-none font-mono' }"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- SECTION 2: NOTIFICATION & MENTION PREFERENCES -->
      <section
        aria-labelledby="notifications-heading"
        class="border border-default bg-default divide-y divide-default"
      >
        <div class="px-5 py-4 bg-elevated/30 flex flex-wrap items-center justify-between gap-3">
          <div>
            <span class="text-[10px] font-mono font-bold uppercase tracking-widest text-warning block">
              @all • @{{ currentUser.username }} • Replies • DMs
            </span>
            <h2
              id="notifications-heading"
              class="text-base font-bold text-highlighted"
            >
              Channel Notification Preferences
            </h2>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <UButton
              icon="i-heroicons-speaker-wave"
              color="neutral"
              variant="outline"
              size="xs"
              class="rounded-none font-mono"
              :disabled="globalMuted"
              @click="handleTestSound"
            >
              Test Chime
            </UButton>

            <UButton
              v-if="browserNotifPermission !== 'granted' && browserNotifPermission !== 'unsupported'"
              icon="i-heroicons-bell-alert"
              color="primary"
              variant="solid"
              size="xs"
              class="rounded-none font-mono"
              @click="handleRequestBrowserNotifPermission"
            >
              Allow Desktop Popups
            </UButton>

            <UBadge
              v-else-if="browserNotifPermission === 'granted'"
              color="success"
              variant="subtle"
              size="xs"
              icon="i-heroicons-check-circle"
              class="rounded-none font-mono"
            >
              Desktop Popups Allowed
            </UBadge>
          </div>
        </div>

        <div class="p-5 space-y-5">
          <!-- Global All-Channels Master Toggle -->
          <div class="p-4 border border-default bg-elevated/20 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div class="space-y-1">
              <p class="text-sm font-bold text-highlighted">
                All Channels Notifications
              </p>
              <p class="text-xs text-muted">
                Play chimes and show alerts when someone mentions <span class="font-mono text-highlighted">@all</span>, <span class="font-mono text-highlighted">@{{ currentUser.username }}</span>, replies to your messages, or sends a DM.
              </p>
            </div>

            <div class="flex items-center gap-2 flex-shrink-0">
              <UButton
                size="xs"
                :color="!globalMuted ? 'primary' : 'neutral'"
                :variant="!globalMuted ? 'solid' : 'outline'"
                icon="i-heroicons-bell"
                class="rounded-none font-mono"
                @click="handleToggleGlobalMute(false)"
              >
                Enabled
              </UButton>
              <UButton
                size="xs"
                :color="globalMuted ? 'error' : 'neutral'"
                :variant="globalMuted ? 'solid' : 'outline'"
                icon="i-heroicons-bell-slash"
                class="rounded-none font-mono"
                @click="handleToggleGlobalMute(true)"
              >
                Mute All
              </UButton>
            </div>
          </div>

          <!-- Per-Channel Notification Overrides -->
          <div class="space-y-3">
            <div class="flex items-center justify-between">
              <span class="text-xs font-mono font-bold uppercase tracking-wider text-muted">
                Specific Channel Rules ({{ savedRooms.length }})
              </span>
              <UButton
                v-if="mutedChannels.length > 0 || globalMuted"
                size="xs"
                color="primary"
                variant="ghost"
                class="rounded-none font-mono"
                @click="handleEnableAllSpecificChannels"
              >
                Unmute All Channels
              </UButton>
            </div>

            <div
              v-if="savedRooms.length === 0"
              class="p-4 border border-dashed border-default text-xs text-muted text-center"
            >
              No saved channels yet. Join or create a channel to customize per-channel alerts.
            </div>

            <div
              v-else
              class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5"
            >
              <div
                v-for="room in savedRooms"
                :key="room.id"
                class="p-3 border border-default bg-default flex items-center justify-between gap-3"
              >
                <div class="min-w-0">
                  <p class="font-mono text-xs font-bold text-highlighted truncate">
                    #{{ room.name }}
                  </p>
                  <p class="text-[11px] font-mono text-muted">
                    {{ globalMuted || mutedChannels.includes(room.id) ? 'Muted' : 'Alerts Active' }}
                  </p>
                </div>

                <UButton
                  size="xs"
                  :color="globalMuted || mutedChannels.includes(room.id) ? 'neutral' : 'primary'"
                  :variant="globalMuted || mutedChannels.includes(room.id) ? 'outline' : 'soft'"
                  :icon="globalMuted || mutedChannels.includes(room.id) ? 'i-heroicons-bell-slash' : 'i-heroicons-bell'"
                  class="rounded-none font-mono flex-shrink-0"
                  :disabled="globalMuted"
                  @click="handleToggleSpecificChannel(room.id)"
                >
                  {{ mutedChannels.includes(room.id) ? 'Unmute' : 'Active' }}
                </UButton>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- SECTION 3: GRANULAR STORAGE MANAGEMENT -->
      <section
        aria-labelledby="storage-heading"
        class="border border-default bg-default divide-y divide-default"
      >
        <div class="px-5 py-4 bg-elevated/30 flex flex-wrap items-center justify-between gap-3">
          <div>
            <span class="text-[10px] font-mono font-bold uppercase tracking-widest text-secondary block">
              IndexedDB &amp; Browser Quota
            </span>
            <h2
              id="storage-heading"
              class="text-base font-bold text-highlighted"
            >
              Granular Storage Management
            </h2>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <UButton
              icon="i-heroicons-arrow-path"
              color="neutral"
              variant="outline"
              size="xs"
              class="rounded-none font-mono"
              :loading="isLoadingStorage"
              @click="refreshStorageData"
            >
              Refresh
            </UButton>
            <UButton
              icon="i-heroicons-sparkles"
              color="secondary"
              variant="soft"
              size="xs"
              class="rounded-none font-mono"
              @click="handlePruneOrphans"
            >
              Prune Orphans ({{ orphanedFilesCount }})
            </UButton>
            <UButton
              icon="i-heroicons-arrow-down-tray"
              color="neutral"
              variant="outline"
              size="xs"
              class="rounded-none font-mono"
              @click="handleExportVaultJson"
            >
              Export JSON
            </UButton>
            <UButton
              icon="i-heroicons-trash"
              color="error"
              variant="soft"
              size="xs"
              class="rounded-none font-mono"
              @click="confirmResetOpen = true"
            >
              Wipe All Data
            </UButton>
          </div>
        </div>

        <!-- Telemetry KPI Strip -->
        <div class="grid grid-cols-2 md:grid-cols-4 divide-y md:divide-y-0 md:divide-x divide-default">
          <div class="p-4">
            <span class="text-[10px] font-mono uppercase text-muted block">Browser Origin Usage</span>
            <span class="text-lg font-extrabold font-mono text-highlighted">
              {{ formatBytes(storageUsage.usedBytes) }}
            </span>
            <span class="text-[11px] font-mono text-muted block">
              of {{ storageUsage.quotaBytes ? formatBytes(storageUsage.quotaBytes) : 'Unknown' }} ({{ quotaPercent }}%)
            </span>
          </div>

          <div class="p-4">
            <span class="text-[10px] font-mono uppercase text-muted block">Cached File Blobs</span>
            <span class="text-lg font-extrabold font-mono text-highlighted">
              {{ formatBytes(totalCachedFileBytes) }}
            </span>
            <span class="text-[11px] font-mono text-muted block">
              across {{ storedFiles.length }} file(s)
            </span>
          </div>

          <div class="p-4">
            <span class="text-[10px] font-mono uppercase text-muted block">Stored Messages</span>
            <span class="text-lg font-extrabold font-mono text-highlighted">
              {{ storedMessages.length }}
            </span>
            <span class="text-[11px] font-mono text-muted block">
              in {{ roomStorageBreakdown.length }} room(s)
            </span>
          </div>

          <div class="p-4">
            <span class="text-[10px] font-mono uppercase text-muted block">Orphaned File Blobs</span>
            <span
              class="text-lg font-extrabold font-mono"
              :class="orphanedFilesCount > 0 ? 'text-warning' : 'text-success'"
            >
              {{ orphanedFilesCount }}
            </span>
            <span class="text-[11px] font-mono text-muted block">
              unreferenced by active messages
            </span>
          </div>
        </div>

        <!-- Quota Progress Bar -->
        <div
          v-if="storageUsage.quotaBytes > 0"
          class="px-5 py-3 bg-elevated/10 space-y-1.5"
        >
          <div class="flex justify-between text-[11px] font-mono text-muted">
            <span>ORIGIN QUOTA UTILIZATION</span>
            <span>{{ quotaPercent }}%</span>
          </div>
          <UProgress
            :model-value="quotaPercent"
            size="xs"
            color="secondary"
            class="rounded-none"
          />
        </div>

        <!-- Breakdown by Room / Channel -->
        <div class="p-5 space-y-3">
          <h3 class="text-xs font-mono font-bold uppercase tracking-wider text-muted">
            Storage Breakdown by Room
          </h3>

          <div
            v-if="roomStorageBreakdown.length === 0"
            class="p-6 border border-dashed border-default text-center text-xs text-muted"
          >
            No room data stored in IndexedDB yet.
          </div>

          <div
            v-else
            class="border border-default divide-y divide-default"
          >
            <div
              v-for="room in roomStorageBreakdown"
              :key="room.roomId"
              class="p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3 bg-default hover:bg-elevated/20"
            >
              <div class="space-y-1 min-w-0">
                <div class="flex items-center gap-2">
                  <NuxtLink
                    :to="`/room/${room.roomId}`"
                    class="font-mono text-sm font-bold text-primary hover:underline truncate"
                  >
                    #{{ room.roomId }}
                  </NuxtLink>
                  <UBadge
                    v-if="room.isSaved"
                    color="neutral"
                    variant="subtle"
                    size="xs"
                    class="rounded-none font-mono"
                  >
                    Pinned
                  </UBadge>
                </div>
                <p class="text-xs font-mono text-muted">
                  {{ room.messageCount }} room msg • {{ room.dmMessageCount }} DM msg • {{ room.fileCount }} file(s) ({{ formatBytes(room.fileBytes) }})
                </p>
              </div>

              <div class="flex flex-wrap items-center gap-1.5 flex-shrink-0">
                <UButton
                  size="xs"
                  color="neutral"
                  variant="outline"
                  class="rounded-none font-mono"
                  :disabled="room.messageCount + room.dmMessageCount === 0"
                  @click="handleClearRoomMessages(room.roomId)"
                >
                  Clear Messages
                </UButton>
                <UButton
                  size="xs"
                  color="neutral"
                  variant="outline"
                  class="rounded-none font-mono"
                  :disabled="room.fileCount === 0"
                  @click="handleClearRoomFiles(room.roomId)"
                >
                  Clear Files
                </UButton>
                <UButton
                  size="xs"
                  color="error"
                  variant="ghost"
                  icon="i-heroicons-trash"
                  class="rounded-none font-mono"
                  @click="handlePurgeRoom(room.roomId)"
                >
                  Purge Room
                </UButton>
              </div>
            </div>
          </div>
        </div>

        <!-- Individual Cached Files Explorer -->
        <div class="p-5 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="text-xs font-mono font-bold uppercase tracking-wider text-muted">
              Cached Files Inspector ({{ filteredStoredFiles.length }})
            </h3>

            <div class="flex flex-wrap items-center gap-2">
              <select
                v-model="fileRoomFilter"
                aria-label="Filter files by room"
                class="h-7 px-2 text-xs font-mono border border-default bg-default text-highlighted rounded-none focus:outline-none focus:border-primary"
              >
                <option value="all">
                  All Rooms
                </option>
                <option
                  v-for="r in roomStorageBreakdown"
                  :key="r.roomId"
                  :value="r.roomId"
                >
                  #{{ r.roomId }}
                </option>
              </select>

              <UInput
                v-model="fileSearchQuery"
                icon="i-heroicons-magnifying-glass"
                placeholder="Filter cached files..."
                size="xs"
                class="w-48 sm:w-64"
                :ui="{ base: 'rounded-none font-mono' }"
              />
            </div>
          </div>

          <div
            v-if="filteredStoredFiles.length === 0"
            class="p-6 border border-dashed border-default text-center text-xs text-muted"
          >
            No cached files match your filter.
          </div>

          <div
            v-else
            class="border border-default divide-y divide-default max-h-96 overflow-y-auto"
          >
            <div
              v-for="file in filteredStoredFiles"
              :key="file.id"
              class="p-3 flex items-center justify-between gap-3 bg-default hover:bg-elevated/30"
            >
              <div class="flex items-center gap-3 min-w-0 flex-1">
                <div class="p-2 border border-default bg-elevated text-primary flex-shrink-0">
                  <UIcon
                    :name="getFileIcon(file.name, file.type)"
                    class="w-4 h-4"
                  />
                </div>
                <div class="min-w-0 flex-1">
                  <div class="flex items-center gap-2">
                    <p class="text-xs font-bold text-highlighted truncate">
                      {{ file.relativePath || file.name }}
                    </p>
                    <UBadge
                      v-if="!referencedFileIds.has(file.id)"
                      color="warning"
                      variant="subtle"
                      size="xs"
                      class="rounded-none font-mono flex-shrink-0"
                    >
                      Orphaned
                    </UBadge>
                  </div>
                  <p class="text-[11px] font-mono text-muted truncate">
                    #{{ file.roomId }} • {{ formatBytes(file.size) }} • {{ file.createdAt ? formatMessageTimestamp(new Date(file.createdAt).toISOString()) : 'Cached' }}
                  </p>
                </div>
              </div>

              <div class="flex items-center gap-1 flex-shrink-0">
                <UButton
                  icon="i-heroicons-arrow-down-tray"
                  color="primary"
                  variant="soft"
                  size="xs"
                  class="rounded-none font-mono"
                  @click="handleDownloadStoredFile(file)"
                >
                  Save
                </UButton>
                <UButton
                  icon="i-heroicons-trash"
                  color="error"
                  variant="ghost"
                  size="xs"
                  class="rounded-none"
                  :aria-label="`Delete ${file.name}`"
                  @click="handleDeleteSingleFile(file.id, file.name)"
                />
              </div>
            </div>
          </div>
        </div>
      </section>
    </main>

    <!-- Confirm Full Vault Wipe Modal -->
    <UModal
      v-model:open="confirmResetOpen"
      title="Wipe All Local Vault Data?"
      description="This permanently deletes every stored message and cached file blob from IndexedDB in this browser. Your username and key identity will remain."
      :ui="{ content: 'rounded-none' }"
    >
      <template #body>
        <div class="flex justify-end gap-2 pt-2">
          <UButton
            color="neutral"
            variant="outline"
            size="sm"
            class="rounded-none font-mono"
            @click="confirmResetOpen = false"
          >
            Cancel
          </UButton>
          <UButton
            color="error"
            variant="solid"
            size="sm"
            icon="i-heroicons-trash"
            class="rounded-none font-mono"
            @click="handleConfirmFullReset"
          >
            Yes, Delete Everything
          </UButton>
        </div>
      </template>
    </UModal>
  </div>
</template>
