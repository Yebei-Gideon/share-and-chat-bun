<!-- app/components/profile/ProfileStorageManager.vue -->
<script setup lang="ts">
import { formatMessageTimestamp } from '~/utils/chat';
import { downloadFileFromIDB, formatBytes, getFileIcon } from '~/utils/file';

import type { ChatMessage, SavedRoom, StoredFileRecord } from '~/types/chat';

const props = defineProps<{
  storageUsage: { usedBytes: number; quotaBytes: number };
  storedMessages: ChatMessage[];
  storedFiles: StoredFileRecord[];
  savedRooms: SavedRoom[];
  isLoading: boolean;
}>();

const emit = defineEmits<{
  (e: 'refresh'): void;
  (e: 'pruneOrphans'): void;
  (e: 'exportJson'): void;
  (e: 'clearRoomMessages', roomId: string): void;
  (e: 'clearRoomFiles', roomId: string): void;
  (e: 'purgeRoom', roomId: string): void;
  (e: 'deleteFile', payload: { id: string; name: string }): void;
  (e: 'wipeAll'): Promise<void> | void;
}>();

const fileSearchQuery = ref('');
const fileRoomFilter = ref<string>('all');
const confirmResetOpen = ref(false);

const totalCachedFileBytes = computed(() =>
  props.storedFiles.reduce((acc, f) => acc + (f.size || 0), 0));

const quotaPercent = computed(() => {
  if (!props.storageUsage.quotaBytes)
    return 0;
  return Math.min(100, Number(((props.storageUsage.usedBytes / props.storageUsage.quotaBytes) * 100).toFixed(2)));
});

interface RoomStorageSummary {
  roomId: string;
  messageCount: number;
  dmMessageCount: number;
  fileCount: number;
  fileBytes: number;
  isSaved: boolean;
}

const roomStorageBreakdown = computed<RoomStorageSummary[]>(() => {
  const roomIds = new Set<string>([
    ...props.savedRooms.map(r => r.id),
    ...props.storedMessages.map(m => m.roomId),
    ...props.storedFiles.map(f => f.roomId),
  ]);

  const summaries: RoomStorageSummary[] = [];
  for (const roomId of roomIds) {
    const msgs = props.storedMessages.filter(m => m.roomId === roomId);
    const files = props.storedFiles.filter(f => f.roomId === roomId);
    summaries.push({
      roomId,
      messageCount: msgs.filter(m => !(m.channelContext || 'room').startsWith('dm:')).length,
      dmMessageCount: msgs.filter(m => (m.channelContext || 'room').startsWith('dm:')).length,
      fileCount: files.length,
      fileBytes: files.reduce((sum, f) => sum + (f.size || 0), 0),
      isSaved: props.savedRooms.some(r => r.id === roomId),
    });
  }

  return summaries.sort((a, b) => (b.fileBytes + b.messageCount * 256) - (a.fileBytes + a.messageCount * 256));
});

const filteredStoredFiles = computed(() => {
  let list = props.storedFiles;
  if (fileRoomFilter.value !== 'all') {
    list = list.filter(f => f.roomId === fileRoomFilter.value);
  }
  const q = fileSearchQuery.value.trim().toLowerCase();
  if (!q)
    return list;
  return list.filter(f =>
    f.name.toLowerCase().includes(q)
    || f.relativePath?.toLowerCase().includes(q)
    || f.roomId.toLowerCase().includes(q));
});

const referencedFileIds = computed(() => {
  const set = new Set<string>();
  for (const m of props.storedMessages) {
    if (!m.isDeleted && m.files) {
      for (const f of m.files) {
        set.add(f.id);
      }
    }
  }
  return set;
});

const orphanedFilesCount = computed(() =>
  props.storedFiles.filter(f => !referencedFileIds.value.has(f.id)).length);

async function handleDownloadStoredFile(record: StoredFileRecord) {
  await downloadFileFromIDB({
    id: record.id,
    name: record.name,
    relativePath: record.relativePath,
    size: record.size,
    type: record.type,
  });
}

async function handleConfirmFullReset() {
  confirmResetOpen.value = false;
  await emit('wipeAll');
}
</script>

<template>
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
          :loading="isLoading"
          @click="emit('refresh')"
        >
          Refresh
        </UButton>
        <UButton
          icon="i-heroicons-sparkles"
          color="secondary"
          variant="soft"
          size="xs"
          class="rounded-none font-mono"
          @click="emit('pruneOrphans')"
        >
          Prune Orphans ({{ orphanedFilesCount }})
        </UButton>
        <UButton
          icon="i-heroicons-arrow-down-tray"
          color="neutral"
          variant="outline"
          size="xs"
          class="rounded-none font-mono"
          @click="emit('exportJson')"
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
              @click="emit('clearRoomMessages', room.roomId)"
            >
              Clear Messages
            </UButton>
            <UButton
              size="xs"
              color="neutral"
              variant="outline"
              class="rounded-none font-mono"
              :disabled="room.fileCount === 0"
              @click="emit('clearRoomFiles', room.roomId)"
            >
              Clear Files
            </UButton>
            <UButton
              size="xs"
              color="error"
              variant="ghost"
              icon="i-heroicons-trash"
              class="rounded-none font-mono"
              @click="emit('purgeRoom', room.roomId)"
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
              @click="emit('deleteFile', { id: file.id, name: file.name })"
            />
          </div>
        </div>
      </div>
    </div>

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
  </section>
</template>
