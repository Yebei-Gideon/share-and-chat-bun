<!-- app/components/room/RoomPendingQueue.vue -->
<script setup lang="ts">
import type { User } from '~/types/chat';

defineProps<{
  pendingKnocks: User[];
}>();

const emit = defineEmits<{
  (e: 'approve', userId: string): void;
  (e: 'deny', userId: string): void;
}>();
</script>

<template>
  <section
    v-if="pendingKnocks.length > 0"
    aria-label="Pending join requests"
    class="bg-primary/5 border-b border-default flex-shrink-0"
  >
    <div class="px-4 sm:px-6 py-2 border-b border-default flex items-center justify-between gap-2">
      <div class="flex items-center gap-2">
        <span class="w-2 h-2 bg-primary inline-block" />
        <span class="text-xs font-mono font-bold uppercase tracking-wider text-highlighted">
          Join Requests ({{ pendingKnocks.length }})
        </span>
      </div>
      <span class="text-[11px] font-mono text-muted hidden sm:inline">
        Compare key fingerprint before admitting
      </span>
    </div>

    <div class="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-default">
      <div
        v-for="knock in pendingKnocks"
        :key="knock.id"
        class="flex items-center justify-between gap-3 px-4 sm:px-6 py-2.5 bg-default"
      >
        <div class="flex items-center gap-2.5 min-w-0">
          <UAvatar
            :src="knock.avatarUrl"
            :alt="knock.username"
            size="sm"
            class="rounded-none"
          />
          <div class="min-w-0">
            <p class="text-xs font-bold text-highlighted truncate">
              {{ knock.username }}
            </p>
            <p class="text-[11px] font-mono text-muted truncate">
              {{ knock.safetyFingerprint || 'Generating key...' }}
            </p>
          </div>
        </div>

        <div class="flex items-center gap-1.5 flex-shrink-0">
          <UButton
            icon="i-heroicons-check"
            color="success"
            variant="soft"
            size="xs"
            class="rounded-none font-mono"
            @click="emit('approve', knock.id)"
          >
            Admit
          </UButton>
          <UButton
            icon="i-heroicons-x-mark"
            color="error"
            variant="ghost"
            size="xs"
            class="rounded-none font-mono"
            @click="emit('deny', knock.id)"
          >
            Decline
          </UButton>
        </div>
      </div>
    </div>
  </section>
</template>
