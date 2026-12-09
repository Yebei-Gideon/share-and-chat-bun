<!-- app/components/room/RoomPeerBar.vue -->
<script setup lang="ts">
import type { User } from '~/types/chat'

defineProps<{
  roomSlug: string
  peers: User[]
  activeDmPeer: User | null
}>()

const emit = defineEmits<{
  (e: 'select', peer: User | null): void
}>()
</script>

<template>
  <nav
    v-if="peers.length > 0"
    aria-label="Connected users"
    class="px-4 sm:px-6 py-2 bg-elevated/30 border-b border-default flex items-center gap-2 overflow-x-auto flex-shrink-0"
  >
    <span class="text-[11px] font-mono font-bold uppercase tracking-wider text-muted flex-shrink-0">
      Connected:
    </span>

    <UButton
      size="xs"
      :color="!activeDmPeer ? 'primary' : 'neutral'"
      :variant="!activeDmPeer ? 'solid' : 'outline'"
      icon="i-heroicons-user-group"
      class="rounded-none font-mono flex-shrink-0"
      @click="emit('select', null)"
    >
      #{{ roomSlug }}
    </UButton>

    <UButton
      v-for="peer in peers"
      :key="peer.id"
      size="xs"
      :color="activeDmPeer?.id === peer.id ? 'secondary' : 'neutral'"
      :variant="activeDmPeer?.id === peer.id ? 'solid' : 'outline'"
      class="rounded-none flex-shrink-0"
      @click="emit('select', peer)"
    >
      <template #leading>
        <UAvatar
          :src="peer.avatarUrl"
          :alt="peer.username"
          size="3xs"
          class="rounded-none"
        />
      </template>
      {{ peer.username }}
    </UButton>
  </nav>
</template>
