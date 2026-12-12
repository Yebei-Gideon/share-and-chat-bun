<!-- app/pages/profile.vue -->
<script setup lang="ts">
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
  updateUserProfile,
} from '~/utils/storage';

import type { ChatMessage, SavedRoom, StoredFileRecord, User } from '~/types/chat';

const toast = useToast();
const router = useRouter();
const p2pManager = useP2PManager();

const currentUser = useState<User>('p2p_user', () => ({
  id: '',
  username: 'Guest',
  avatarColor: 'indigo',
  avatarUrl: '',
}));
const savedRooms = useState<SavedRoom[]>('p2p_rooms', () => []);

const storageUsage = ref({ usedBytes: 0, quotaBytes: 0 });
const storedMessages = ref<ChatMessage[]>([]);
const storedFiles = ref<StoredFileRecord[]>([]);
const isLoadingStorage = ref(true);

async function refreshStorageData() {
  isLoadingStorage.value = true;
  try {
    const [usage, msgs, files] = await Promise.all([
      getStorageUsage(),
      getAllStoredMessages(),
      getAllStoredFiles(),
    ]);
    storageUsage.value = usage;
    storedMessages.value = msgs;
    storedFiles.value = files;
    savedRooms.value = getSavedRooms();
  } finally {
    isLoadingStorage.value = false;
  }
}

onMounted(async () => {
  currentUser.value = getOrCreateUserProfile();
  await refreshStorageData();
});

async function handleSaveProfile(payload: {
  username: string;
  avatarColor: string;
  avatarUrl: string;
  updatePastLocalMessages: boolean;
}) {
  const updated = updateUserProfile({
    username: payload.username,
    avatarColor: payload.avatarColor,
    avatarUrl: payload.avatarUrl,
  });

  currentUser.value = { ...updated };

  if (payload.updatePastLocalMessages) {
    const myMessages = storedMessages.value.filter(m => m.senderId === updated.id);
    for (const msg of myMessages) {
      msg.senderName = updated.username;
      msg.avatarUrl = updated.avatarUrl;
      msg.avatarColor = updated.avatarColor;
      await saveMessageToIDB(msg);
    }
  }

  toast.add({
    title: 'Profile saved',
    description: `Active identity updated to @${updated.username}`,
    icon: 'i-heroicons-check-circle',
    color: 'success',
  });
}

async function handleDeleteSingleFile(payload: { id: string; name: string }) {
  await deleteFileBlobFromIDB(payload.id);
  await refreshStorageData();
  toast.add({
    title: 'File deleted from vault',
    description: payload.name,
    icon: 'i-heroicons-trash',
    color: 'neutral',
  });
}

async function handleClearRoomMessages(roomId: string) {
  await deleteMessagesByRoom(roomId);
  setRoomWipeCutoff(roomId);
  p2pManager.clearRoomMessagesInMemory(roomId);
  if (import.meta.client) {
    localStorage.setItem('p2p_vault_cleared_room', JSON.stringify({
      roomId,
      at: Date.now(),
    }));
  }
  await refreshStorageData();
  toast.add({
    title: `Cleared messages in #${roomId}`,
    icon: 'i-heroicons-trash',
    color: 'neutral',
  });
}

async function handleClearRoomFiles(roomId: string) {
  await deleteFilesByRoom(roomId);
  await refreshStorageData();
  toast.add({
    title: `Deleted cached files for #${roomId}`,
    icon: 'i-heroicons-trash',
    color: 'neutral',
  });
}

async function handlePurgeRoom(roomId: string) {
  await Promise.all([
    deleteMessagesByRoom(roomId),
    deleteFilesByRoom(roomId),
  ]);
  setRoomWipeCutoff(roomId);
  savedRooms.value = p2pManager.leaveRoom(roomId);
  if (import.meta.client) {
    localStorage.setItem('p2p_vault_cleared_room', JSON.stringify({
      roomId,
      at: Date.now(),
    }));
  }
  await refreshStorageData();
  toast.add({
    title: `Purged #${roomId}`,
    description: 'Disconnected and removed saved room entry, messages, and cached files.',
    icon: 'i-heroicons-check-circle',
    color: 'success',
  });
}

async function handlePruneOrphans() {
  const removed = await pruneOrphanedFiles();
  await refreshStorageData();
  toast.add({
    title: removed > 0
      ? `Freed ${removed} orphaned file(s)`
      : 'No orphaned files found',
    icon: 'i-heroicons-sparkles',
    color: removed > 0
      ? 'success'
      : 'neutral',
  });
}

function handleExportVaultJson() {
  const payload = {
    exportedAt: new Date().toISOString(),
    profile: currentUser.value,
    savedRooms: savedRooms.value,
    messages: storedMessages.value,
  };
  const blob = new Blob([
    JSON.stringify(payload, null, 2),
  ], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `vault-backup-${currentUser.value.username}-${Date.now()}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

async function handleConfirmFullReset() {
  await clearAllVaultData();
  setGlobalWipeCutoff();
  p2pManager.clearAllMessagesInMemory();
  if (import.meta.client) {
    localStorage.setItem('p2p_vault_wiped_at', String(Date.now()));
  }
  await refreshStorageData();
  toast.add({
    title: 'Local vault wiped',
    description: 'All stored messages and cached files have been permanently deleted.',
    icon: 'i-heroicons-trash',
    color: 'error',
  });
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
      <ProfileIdentityCard
        :current-user="currentUser"
        @save="handleSaveProfile"
      />

      <ProfileNotificationsCard
        :username="currentUser.username"
        :saved-rooms="savedRooms"
      />

      <ProfileStorageManager
        :storage-usage="storageUsage"
        :stored-messages="storedMessages"
        :stored-files="storedFiles"
        :saved-rooms="savedRooms"
        :is-loading="isLoadingStorage"
        @refresh="refreshStorageData"
        @prune-orphans="handlePruneOrphans"
        @export-json="handleExportVaultJson"
        @clear-room-messages="handleClearRoomMessages"
        @clear-room-files="handleClearRoomFiles"
        @purge-room="handlePurgeRoom"
        @delete-file="handleDeleteSingleFile"
        @wipe-all="handleConfirmFullReset"
      />
    </main>
  </div>
</template>
