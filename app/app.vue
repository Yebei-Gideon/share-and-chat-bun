<!-- app/app.vue -->
<script setup lang="ts">
import type { SavedRoom, User } from '~/types/chat'
import { getOrCreateUserProfile, getSavedRooms } from '~/utils/storage'

const currentUser = useState<User>('p2p_user', () => getOrCreateUserProfile())
const savedRooms = useState<SavedRoom[]>('p2p_rooms', () => getSavedRooms())
const p2pManager = useP2PManager()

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

onMounted(() => {
  currentUser.value = getOrCreateUserProfile()
  savedRooms.value = getSavedRooms()
  p2pManager.connectAllSavedRooms()
  window.addEventListener('storage', handleGlobalStorageSync)
})

onBeforeUnmount(() => {
  if (import.meta.client) {
    window.removeEventListener('storage', handleGlobalStorageSync)
  }
})
</script>

<template>
  <UApp>
    <NuxtLayout>
      <NuxtPage />
    </NuxtLayout>
  </UApp>
</template>
