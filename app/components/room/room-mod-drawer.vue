<!-- app/components/room/RoomModDrawer.vue -->
<script setup lang="ts">
import type { User } from '~/types/chat';

defineProps<{
  roomLocked: boolean;
  roomAccessMode: 'open' | 'approval';
  pendingKnocks: User[];
  connectedPeers: User[];
}>();

const emit = defineEmits<{
  (e: 'toggle-lock'): void;
  (e: 'set-access-mode', mode: 'open' | 'approval'): void;
  (e: 'approve-peer', userId: string): void;
  (e: 'deny-peer', userId: string): void;
  (e: 'kick-peer', userId: string): void;
}>();

const open = defineModel<boolean>('open', { default: false });
</script>

<template>
  <USlideover
    v-model:open="open"
    title="Room Settings"
    description="Manage room access, join requests, and connected users."
    :ui="{ content: 'rounded-none' }"
  >
    <template #body>
      <div class="space-y-6">
        <!-- Access Controls Bento Block -->
        <div class="border border-default bg-elevated/30 divide-y divide-default">
          <div class="p-4 flex items-center justify-between gap-3">
            <div>
              <p class="text-xs font-bold text-highlighted">
                Lock Room
              </p>
              <p class="text-[11px] text-muted">
                Block all new join requests.
              </p>
            </div>
            <UButton
              :color="roomLocked ? 'warning' : 'neutral'"
              :variant="roomLocked ? 'solid' : 'outline'"
              :icon="roomLocked ? 'i-heroicons-lock-closed' : 'i-heroicons-lock-open'"
              size="xs"
              class="rounded-none font-mono"
              @click="emit('toggle-lock')"
            >
              {{ roomLocked ? 'Locked' : 'Unlocked' }}
            </UButton>
          </div>

          <div class="p-4 flex items-center justify-between gap-3">
            <div>
              <p class="text-xs font-bold text-highlighted">
                Entry Policy
              </p>
              <p class="text-[11px] text-muted">
                Require host approval before joining.
              </p>
            </div>
            <UButton
              color="primary"
              variant="soft"
              size="xs"
              class="rounded-none font-mono"
              @click="emit('set-access-mode', roomAccessMode === 'approval' ? 'open' : 'approval')"
            >
              {{ roomAccessMode === 'approval' ? 'Approval Required' : 'Open Link' }}
            </UButton>
          </div>
        </div>

        <!-- Pending Requests -->
        <div class="space-y-2">
          <div class="flex items-center justify-between">
            <h4 class="text-xs font-mono font-bold uppercase tracking-wider text-muted">
              Pending Requests
            </h4>
            <UBadge
              color="primary"
              variant="subtle"
              size="xs"
              class="rounded-none font-mono"
            >
              {{ pendingKnocks.length }}
            </UBadge>
          </div>

          <div
            v-if="pendingKnocks.length === 0"
            class="p-4 border border-dashed border-default text-center text-xs text-muted"
          >
            No pending requests.
          </div>

          <div
            v-else
            class="border border-default divide-y divide-default"
          >
            <div
              v-for="knock in pendingKnocks"
              :key="knock.id"
              class="flex items-center justify-between gap-2 p-3 bg-default"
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
                  <p class="text-[10px] font-mono text-muted truncate">
                    {{ knock.safetyFingerprint || 'Verifying key...' }}
                  </p>
                </div>
              </div>

              <div class="flex items-center gap-1 flex-shrink-0">
                <UButton
                  icon="i-heroicons-check"
                  color="success"
                  variant="soft"
                  size="xs"
                  class="rounded-none font-mono"
                  @click="emit('approve-peer', knock.id)"
                >
                  Admit
                </UButton>
                <UButton
                  icon="i-heroicons-x-mark"
                  color="error"
                  variant="ghost"
                  size="xs"
                  class="rounded-none"
                  aria-label="Decline request"
                  @click="emit('deny-peer', knock.id)"
                />
              </div>
            </div>
          </div>
        </div>

        <!-- Connected Users -->
        <div class="space-y-2">
          <div class="flex items-center justify-between">
            <h4 class="text-xs font-mono font-bold uppercase tracking-wider text-muted">
              Connected Users
            </h4>
            <UBadge
              color="secondary"
              variant="subtle"
              size="xs"
              class="rounded-none font-mono"
            >
              {{ connectedPeers.length }}
            </UBadge>
          </div>

          <div
            v-if="connectedPeers.length === 0"
            class="p-4 border border-dashed border-default text-center text-xs text-muted"
          >
            No other users connected.
          </div>

          <div
            v-else
            class="border border-default divide-y divide-default"
          >
            <div
              v-for="peer in connectedPeers"
              :key="peer.id"
              class="flex items-center justify-between gap-2 p-3 bg-default"
            >
              <div class="flex items-center gap-2.5 min-w-0">
                <UAvatar
                  :src="peer.avatarUrl"
                  :alt="peer.username"
                  size="sm"
                  class="rounded-none"
                />
                <div class="min-w-0">
                  <p class="text-xs font-bold text-highlighted truncate">
                    {{ peer.username }}
                  </p>
                  <p class="text-[10px] font-mono text-muted truncate">
                    {{ peer.safetyFingerprint || 'Connected' }}
                  </p>
                </div>
              </div>

              <UButton
                icon="i-heroicons-no-symbol"
                color="error"
                variant="soft"
                size="xs"
                class="rounded-none font-mono"
                @click="emit('kick-peer', peer.id)"
              >
                Remove
              </UButton>
            </div>
          </div>
        </div>
      </div>
    </template>
  </USlideover>
</template>
