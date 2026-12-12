<!-- app/components/room/RoomTransferHud.vue -->
<script setup lang="ts">
import { formatBytes } from '~/utils/file';

import type { ActiveTransfer } from '~/types/chat';

const props = defineProps<{
  transfers: Record<string, ActiveTransfer>;
}>();

const transferList = computed(() => Object.values(props.transfers));
</script>

<template>
  <div
    v-if="transferList.length > 0"
    role="status"
    aria-live="polite"
    class="bg-elevated/50 border-b border-default divide-y divide-default flex-shrink-0"
  >
    <div
      v-for="tx in transferList"
      :key="tx.transferId"
      class="px-4 sm:px-6 py-2.5 space-y-1.5"
    >
      <div class="flex items-center justify-between gap-3 text-xs">
        <span class="font-medium text-highlighted flex items-center gap-1.5 truncate">
          <UIcon
            :name="tx.direction === 'sending' ? 'i-heroicons-arrow-up-tray' : 'i-heroicons-arrow-down-tray'"
            class="w-3.5 h-3.5 text-primary flex-shrink-0"
          />
          <span>{{ tx.direction === 'sending' ? 'Sending to' : 'Receiving from' }} {{ tx.peerName }}:</span>
          <span class="font-mono text-[11px] truncate">{{ tx.fileName }}</span>
        </span>
        <span class="text-[11px] font-mono text-muted flex-shrink-0">
          {{ formatBytes(tx.transferredBytes) }} / {{ formatBytes(tx.totalBytes) }}
          ({{ tx.totalBytes ? Math.round((tx.transferredBytes / tx.totalBytes) * 100) : 100 }}%)
        </span>
      </div>
      <UProgress
        :model-value="tx.totalBytes ? Math.round((tx.transferredBytes / tx.totalBytes) * 100) : 100"
        size="xs"
        color="primary"
        class="rounded-none"
      />
    </div>
  </div>
</template>
