// app/utils/storage.ts
import { useLocalStorage } from '@vueuse/core';

import { generateLocalRandomUsername } from '~/utils/identity';

import type { ChatMessage, SavedRoom, StoredFileRecord, User } from '~/types/chat';

const PROFILE_KEY = 'p2p_e2ee_profile';
const ROOMS_KEY = 'p2p_saved_rooms';
const WIPE_CUTOFFS_KEY = 'p2p_room_wipe_cutoffs';
const GLOBAL_WIPE_KEY = 'p2p_global_wipe_cutoff';
const DB_NAME = 'p2p_secure_vault';
const DB_VERSION = 1;
const MESSAGES_STORE = 'messages';
const FILES_STORE = 'files';

const COLORS = [
  'indigo',
  'cyan',
  'violet',
  'emerald',
  'amber',
  'rose',
  'blue',
  'teal',
];

function createDefaultUser(): User {
  if (import.meta.server) {
    return {
      id: '',
      username: 'Guest',
      avatarColor: 'indigo',
      avatarUrl: '',
    };
  }
  const color = COLORS[Math.floor(Math.random() * COLORS.length)] ?? 'indigo';
  const name = generateLocalRandomUsername();
  return {
    id: crypto.randomUUID(),
    username: name,
    avatarColor: color,
    avatarUrl: `https://api.dicebear.com/9.x/thumbs/svg?seed=${encodeURIComponent(name)}`,
  };
}

function createDefaultRooms(): SavedRoom[] {
  return [
    {
      id: 'general',
      name: 'general',
      role: 'member',
      accessMode: 'open',
      joinedAt: Date.now(),
    },
  ];
}

// Shared reactive VueUse localStorage refs (auto-sync across tabs & handle JSON serialization)
let profileStorage: Ref<User> | null = null;
let roomsStorage: Ref<SavedRoom[]> | null = null;
let roomWipeCutoffsStorage: Ref<Record<string, number>> | null = null;
let globalWipeCutoffStorage: Ref<number> | null = null;

export function useProfileStorage(): Ref<User> {
  if (import.meta.server) {
    return ref(createDefaultUser());
  }
  profileStorage ??= useLocalStorage<User>(PROFILE_KEY, createDefaultUser, {
    mergeDefaults: true,
  });
  return profileStorage;
}

export function useSavedRoomsStorage(): Ref<SavedRoom[]> {
  if (import.meta.server) {
    return ref([]);
  }
  roomsStorage ??= useLocalStorage<SavedRoom[]>(ROOMS_KEY, createDefaultRooms);
  return roomsStorage;
}

function useWipeCutoffsStorage() {
  if (import.meta.server) {
    return {
      roomCutoffs: ref<Record<string, number>>({}),
      globalCutoff: ref(0),
    };
  }
  roomWipeCutoffsStorage ??= useLocalStorage<Record<string, number>>(WIPE_CUTOFFS_KEY, {});
  globalWipeCutoffStorage ??= useLocalStorage<number>(GLOBAL_WIPE_KEY, 0);
  return {
    roomCutoffs: roomWipeCutoffsStorage,
    globalCutoff: globalWipeCutoffStorage,
  };
}

export function getOrCreateUserProfile(): User {
  return useProfileStorage().value;
}

export function updateUserProfile(updates: Partial<User>): User {
  const store = useProfileStorage();
  const current = store.value;
  const nextUsername = updates.username?.trim() || current.username;
  const nextAvatarUrl = updates.avatarUrl !== undefined
    ? updates.avatarUrl
    : (updates.username
        ? `https://api.dicebear.com/9.x/thumbs/svg?seed=${encodeURIComponent(nextUsername)}`
        : current.avatarUrl);

  const updated: User = {
    ...current,
    ...updates,
    username: nextUsername,
    avatarUrl: nextAvatarUrl,
  };
  store.value = updated;
  return updated;
}

export function getSavedRooms(): SavedRoom[] {
  return useSavedRoomsStorage().value;
}

export function upsertSavedRoom(room: SavedRoom): SavedRoom[] {
  const store = useSavedRoomsStorage();
  const next = [...store.value];
  const idx = next.findIndex(r => r.id === room.id);
  if (idx >= 0) {
    next[idx] = {
      ...next[idx]!,
      ...room,
    };
  } else {
    next.push(room);
  }
  store.value = next;
  return next;
}

export function removeSavedRoom(roomId: string): SavedRoom[] {
  const store = useSavedRoomsStorage();
  const next = store.value.filter(r => r.id !== roomId);
  store.value = next;
  return next;
}

export function getRoomWipeCutoff(roomId: string): number {
  const { roomCutoffs, globalCutoff } = useWipeCutoffsStorage();
  return Math.max(globalCutoff.value || 0, roomCutoffs.value[roomId] || 0);
}

export function setRoomWipeCutoff(roomId: string, timestamp = Date.now()): void {
  const { roomCutoffs } = useWipeCutoffsStorage();
  roomCutoffs.value = {
    ...roomCutoffs.value,
    [roomId]: timestamp,
  };
}

export function setGlobalWipeCutoff(timestamp = Date.now()): void {
  const { globalCutoff } = useWipeCutoffsStorage();
  globalCutoff.value = timestamp;
}

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(MESSAGES_STORE)) {
        const msgStore = db.createObjectStore(MESSAGES_STORE, { keyPath: 'id' });
        msgStore.createIndex('roomId', 'roomId', { unique: false });
      }
      if (!db.objectStoreNames.contains(FILES_STORE)) {
        const fileStore = db.createObjectStore(FILES_STORE, { keyPath: 'id' });
        fileStore.createIndex('roomId', 'roomId', { unique: false });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function saveMessageToIDB(message: ChatMessage): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(MESSAGES_STORE, 'readwrite');
    tx.objectStore(MESSAGES_STORE).put(toRaw(message));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getMessagesFromIDB(roomId: string, channelContext: string): Promise<ChatMessage[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(MESSAGES_STORE, 'readonly');
    const index = tx.objectStore(MESSAGES_STORE).index('roomId');
    const request = index.getAll(IDBKeyRange.only(roomId));

    request.onsuccess = () => {
      const results = ((request.result as ChatMessage[]) || []).filter(
        m => (m.channelContext || 'room') === channelContext,
      );
      results.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
      resolve(results);
    };
    request.onerror = () => reject(request.error);
  });
}

export async function getAllStoredMessages(): Promise<ChatMessage[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(MESSAGES_STORE, 'readonly');
    const req = tx.objectStore(MESSAGES_STORE).getAll();
    req.onsuccess = () => {
      const list = (req.result as ChatMessage[]) || [];
      list.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
      resolve(list);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function getAllStoredFiles(): Promise<StoredFileRecord[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(FILES_STORE, 'readonly');
    const req = tx.objectStore(FILES_STORE).getAll();
    req.onsuccess = () => {
      const list = (req.result as StoredFileRecord[]) || [];
      list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      resolve(list);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function markMessageDeletedInIDB(messageId: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(MESSAGES_STORE, 'readwrite');
    const store = tx.objectStore(MESSAGES_STORE);
    const getReq = store.get(messageId);

    getReq.onsuccess = () => {
      const msg = getReq.result as ChatMessage | undefined;
      if (msg) {
        msg.isDeleted = true;
        msg.content = 'This message was deleted.';
        msg.files = undefined;
        store.put(msg);
      }
    };

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteSingleMessageFromIDB(messageId: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(MESSAGES_STORE, 'readwrite');
    tx.objectStore(MESSAGES_STORE).delete(messageId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteMessagesByRoom(roomId: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(MESSAGES_STORE, 'readwrite');
    const store = tx.objectStore(MESSAGES_STORE);
    const index = store.index('roomId');
    const req = index.getAllKeys(IDBKeyRange.only(roomId));

    req.onsuccess = () => {
      for (const key of req.result) {
        store.delete(key);
      }
    };

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteFilesByRoom(roomId: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(FILES_STORE, 'readwrite');
    const store = tx.objectStore(FILES_STORE);
    const index = store.index('roomId');
    const req = index.getAllKeys(IDBKeyRange.only(roomId));

    req.onsuccess = () => {
      for (const key of req.result) {
        store.delete(key);
      }
    };

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function pruneOrphanedFiles(): Promise<number> {
  const [messages, files] = await Promise.all([
    getAllStoredMessages(),
    getAllStoredFiles(),
  ]);

  const referencedFileIds = new Set<string>();
  for (const msg of messages) {
    if (!msg.isDeleted && msg.files) {
      for (const f of msg.files) {
        referencedFileIds.add(f.id);
      }
    }
  }

  const orphans = files.filter(f => !referencedFileIds.has(f.id));
  for (const orphan of orphans) {
    await deleteFileBlobFromIDB(orphan.id);
  }
  return orphans.length;
}

export async function saveFileBlobToIDB(record: StoredFileRecord): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(FILES_STORE, 'readwrite');
    tx.objectStore(FILES_STORE).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getFileBlobFromIDB(fileId: string): Promise<StoredFileRecord | undefined> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(FILES_STORE, 'readonly');
    const req = tx.objectStore(FILES_STORE).get(fileId);
    req.onsuccess = () => resolve(req.result as StoredFileRecord | undefined);
    req.onerror = () => reject(req.error);
  });
}

export async function deleteFileBlobFromIDB(fileId: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(FILES_STORE, 'readwrite');
    tx.objectStore(FILES_STORE).delete(fileId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function clearAllVaultData(): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([MESSAGES_STORE, FILES_STORE], 'readwrite');
    tx.objectStore(MESSAGES_STORE).clear();
    tx.objectStore(FILES_STORE).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getStorageUsage(): Promise<{ usedBytes: number; quotaBytes: number }> {
  if (!navigator.storage?.estimate) {
    return { usedBytes: 0, quotaBytes: 0 };
  }
  const estimate = await navigator.storage.estimate();
  return {
    usedBytes: estimate.usage || 0,
    quotaBytes: estimate.quota || 0,
  };
}
