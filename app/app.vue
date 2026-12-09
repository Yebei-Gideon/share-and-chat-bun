<!-- app/app.vue -->
<script setup lang="ts">
import type { SavedRoom, User } from '~/types/chat'
import {
  getBrowserNotificationPermission,
  getMutedChannels,
  requestBrowserNotificationPermission,
  unlockNotificationAudio
} from '~/utils/notifications'
import { getOrCreateUserProfile, getSavedRooms } from '~/utils/storage'

const currentUser = useState<User>('p2p_user', () => getOrCreateUserProfile())
const savedRooms = useState<SavedRoom[]>('p2p_rooms', () => getSavedRooms())
const mutedChannels = useState<string[]>('p2p_muted_channels_state', () => [])
const p2pManager = useP2PManager()

const notifPermission = ref<NotificationPermission | 'unsupported'>('granted')
const promptDismissedThisSession = ref(false)

const showPermissionCard = computed(() =>
  notifPermission.value === 'default' && !promptDismissedThisSession.value
)

async function triggerNativePermissionPrompt() {
  unlockNotificationAudio()
  const result = await requestBrowserNotificationPermission()
  notifPermission.value = result
  if (result !== 'default') {
    detachFirstGestureListeners()
  }
}

function handleFirstUserGesture() {
  if (notifPermission.value === 'default') {
    void triggerNativePermissionPrompt()
  }
  detachFirstGestureListeners()
}

function detachFirstGestureListeners() {
  if (import.meta.server)
    return
  window.removeEventListener('pointerdown', handleFirstUserGesture, true)
  window.removeEventListener('keydown', handleFirstUserGesture, true)
}

function dismissPromptForSession() {
  promptDismissedThisSession.value = true
  detachFirstGestureListeners()
}

function handleGlobalStorageSync(event: StorageEvent) {
  if (event.key === 'p2p_e2ee_profile' && event.newValue) {
    try {
      currentUser.value = JSON.parse(event.newValue) as User
    } catch {
      // Ignore malformed storage payload
    }
  } else if (event.key === 'p2p_saved_rooms') {
    savedRooms.value = getSavedRooms()
    p2pManager.connectAllSavedRooms()
  } else if (event.key === 'p2p_muted_channels') {
    mutedChannels.value = getMutedChannels()
  } else if (event.key === 'p2p_vault_wiped_at') {
    p2pManager.clearAllMessagesInMemory()
  } else if (event.key === 'p2p_vault_cleared_room' && event.newValue) {
    try {
      const payload = JSON.parse(event.newValue) as { roomId?: string }
      if (payload.roomId) {
        p2pManager.clearRoomMessagesInMemory(payload.roomId)
      }
    } catch {
      // Ignore malformed storage payload
    }
  }
}

onMounted(async () => {
  currentUser.value = getOrCreateUserProfile()
  savedRooms.value = getSavedRooms()
  mutedChannels.value = getMutedChannels()
  p2pManager.connectAllSavedRooms()
  window.addEventListener('storage', handleGlobalStorageSync)

  notifPermission.value = getBrowserNotificationPermission()

  if (notifPermission.value === 'default') {
    await triggerNativePermissionPrompt()

    if (notifPermission.value === 'default') {
      window.addEventListener('pointerdown', handleFirstUserGesture, { capture: true, once: true })
      window.addEventListener('keydown', handleFirstUserGesture, { capture: true, once: true })
    }
  }
})

onBeforeUnmount(() => {
  if (import.meta.client) {
    window.removeEventListener('storage', handleGlobalStorageSync)
    detachFirstGestureListeners()
  }
})
</script>

<template>
  <UApp>
    <!-- Browser-style Permission Popup Card -->
    <Transition
      enter-active-class="transition duration-150 ease-out"
      enter-from-class="opacity-0 -translate-y-2"
      enter-to-class="opacity-100 translate-y-0"
      leave-active-class="transition duration-100 ease-in"
      leave-from-class="opacity-100 translate-y-0"
      leave-to-class="opacity-0 -translate-y-2"
    >
      <div
        v-if="showPermissionCard"
        role="dialog"
        aria-label="Notification permission request"
        class="fixed top-3 left-3 sm:left-6 z-50 w-[calc(100vw-1.5rem)] max-w-sm border border-default bg-default shadow-xl p-4 space-y-3"
      >
        <div class="flex items-start justify-between gap-3">
          <div class="flex items-start gap-2.5">
            <div class="p-2 border border-default bg-elevated text-primary flex-shrink-0">
              <UIcon
                name="i-heroicons-bell-alert"
                class="w-4 h-4"
              />
            </div>
            <div class="space-y-1">
              <p class="text-xs font-bold text-highlighted">
                Allow notifications &amp; sound alerts?
              </p>
              <p class="text-[11px] text-muted leading-relaxed">
                Get instant chimes and desktop popups when someone mentions <span class="font-mono text-highlighted">@all</span>, <span class="font-mono text-highlighted">@{{ currentUser.username }}</span>, or replies to you.
              </p>
            </div>
          </div>

          <button
            type="button"
            aria-label="Close permission prompt"
            class="text-muted hover:text-highlighted p-0.5"
            @click="dismissPromptForSession"
          >
            <UIcon
              name="i-heroicons-x-mark"
              class="w-4 h-4"
            />
          </button>
        </div>

        <div class="flex items-center justify-end gap-2 pt-1">
          <UButton
            size="xs"
            color="neutral"
            variant="outline"
            class="rounded-none font-mono"
            @click="dismissPromptForSession"
          >
            Block
          </UButton>
          <UButton
            size="xs"
            color="primary"
            variant="solid"
            class="rounded-none font-mono"
            @click="triggerNativePermissionPrompt"
          >
            Allow
          </UButton>
        </div>
      </div>
    </Transition>

    <NuxtLayout>
      <NuxtPage />
    </NuxtLayout>
  </UApp>
</template>
