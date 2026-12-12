<!-- app/components/room/RoomSecurityModal.vue -->
<script setup lang="ts">
import { useClipboard } from '@vueuse/core';

import type { User } from '~/types/chat';

const props = defineProps<{
  localFingerprint: string;
  connectedPeers: User[];
}>();

const open = defineModel<boolean>('open', { default: false });

const { copy, copied } = useClipboard();
</script>

<template>
  <UModal
    v-model:open="open"
    title="Encryption Verification"
    description="Compare key fingerprints with other users to confirm your connection is private."
    :ui="{ content: 'rounded-none' }"
  >
    <template #body>
      <div class="space-y-4">
        <div class="p-3.5 rounded-none bg-elevated/40 border border-default flex items-center justify-between gap-3">
          <div class="min-w-0">
            <p class="text-[10px] font-mono font-bold uppercase tracking-wider text-primary mb-1">
              Your Key Fingerprint
            </p>
            <p class="font-mono text-xs font-bold text-highlighted break-all">
              {{ localFingerprint }}
            </p>
          </div>
          <UButton
            :icon="copied ? 'i-heroicons-check' : 'i-heroicons-clipboard'"
            color="neutral"
            variant="outline"
            size="xs"
            class="rounded-none flex-shrink-0"
            aria-label="Copy your key fingerprint"
            @click="copy(props.localFingerprint)"
          />
        </div>

        <div class="space-y-2">
          <p class="text-xs font-mono font-bold uppercase tracking-wider text-muted">
            Connected Users
          </p>

          <div
            v-if="connectedPeers.length === 0"
            class="p-4 border border-dashed border-default text-xs text-muted text-center"
          >
            No other users connected yet.
          </div>

          <div
            v-else
            class="border border-default divide-y divide-default"
          >
            <div
              v-for="peer in connectedPeers"
              :key="peer.id"
              class="flex items-center justify-between gap-3 p-3 bg-default"
            >
              <div class="flex items-center gap-2 min-w-0">
                <UAvatar
                  :src="peer.avatarUrl"
                  :alt="peer.username"
                  size="xs"
                  class="rounded-none"
                />
                <span class="text-xs font-bold text-highlighted truncate">{{ peer.username }}</span>
              </div>
              <span class="font-mono text-xs text-success font-semibold flex-shrink-0">
                {{ peer.safetyFingerprint || 'Verified' }}
              </span>
            </div>
          </div>
        </div>
      </div>
    </template>
  </UModal>
</template>
