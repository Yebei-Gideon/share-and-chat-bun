// app/utils/storage.ts
import type { ChatMessage, SavedRoom, StoredFileRecord, User } from '~/types/chat'
import { generateLocalRandomUsername } from '~/utils/identity'

const PROFILE_KEY = 'p2p_e2ee_profile'
const ROOMS_KEY = 'p2p_saved_rooms'
const WIPE_CUTOFFS_KEY = 'p2p_room_wipe_cutoffs'
const GLOBAL_WIPE_KEY = 'p2p_global_wipe_cutoff'
const DB_NAME = 'p2p_secure_vault'
const DB_VERSION = 1
const MESSAGES_STORE = 'messages'
const FILES_STORE = 'files'

const COLORS = ['indigo', 'cyan', 'violet', 'emerald', 'amber', 'rose', 'blue', 'teal']

export function getOrCreateUserProfile(): User {
  if (import.meta.server) {
    return { id: '', username: 'Guest', avatarColor: 'indigo', avatarUrl: '' }
  }

  const raw = localStorage.getItem(PROFILE_KEY)
  if (raw) {
    try {
      return JSON.parse(raw) as User
    } catch {
      // Regenerate below
    }
  }

  const color = COLORS[Math.floor(Math.random() * COLORS.length)] ?? 'indigo'
  const name = generateLocalRandomUsername()
  const user: User = {
    id: crypto.randomUUID(),
    username: name,
    avatarColor: color,
    avatarUrl: `https://api.dicebear.com/9.x/thumbs/svg?seed=${encodeURIComponent(name)}`
  }

  localStorage.setItem(PROFILE_KEY, JSON.stringify(user))
  return user
}

export function updateUserProfile(updates: Partial<User>): User {
  const current = getOrCreateUserProfile()
  const nextUsername = updates.username?.trim() || current.username
  const nextAvatarUrl = updates.avatarUrl !== undefined
    ? updates.avatarUrl
    : (updates.username
        ? `https://api.dicebear.com/9.x/thumbs/svg?seed=${encodeURIComponent(nextUsername)}`
        : current.avatarUrl)

  const updated: User = {
    ...current,
    ...updates,
    username: nextUsername,
    avatarUrl: nextAvatarUrl
  }
  localStorage.setItem(PROFILE_KEY, JSON.stringify(updated))
  return updated
}

export function getSavedRooms(): SavedRoom[] {
  if (import.meta.server)
    return []
  const raw = localStorage.getItem(ROOMS_KEY)
  if (!raw) {
    const defaults: SavedRoom[] = [
      { id: 'general', name: 'general', role: 'member', accessMode: 'open', joinedAt: Date.now() }
    ]
    localStorage.setItem(ROOMS_KEY, JSON.stringify(defaults))
    return defaults
  }
  try {
    return JSON.parse(raw) as SavedRoom[]
  } catch {
    return []
  }
}

export function upsertSavedRoom(room: SavedRoom): SavedRoom[] {
  const rooms = getSavedRooms()
  const idx = rooms.findIndex(r => r.id === room.id)
  if (idx >= 0) {
    rooms[idx] = { ...rooms[idx]!, ...room }
  } else {
    rooms.push(room)
  }
  localStorage.setItem(ROOMS_KEY, JSON.stringify(rooms))
  return rooms
}

export function removeSavedRoom(roomId: string): SavedRoom[] {
  const rooms = getSavedRooms().filter(r => r.id !== roomId)
  localStorage.setItem(ROOMS_KEY, JSON.stringify(rooms))
  return rooms
}

export function getRoomWipeCutoff(roomId: string): number {
  if (import.meta.server)
    return 0
  const globalCutoff = Number(localStorage.getItem(GLOBAL_WIPE_KEY) || 0)
  try {
    const raw = localStorage.getItem(WIPE_CUTOFFS_KEY)
    const map = raw ? (JSON.parse(raw) as Record<string, number>) : {}
    return Math.max(globalCutoff, map[roomId] || 0)
  } catch {
    return globalCutoff
  }
}

export function setRoomWipeCutoff(roomId: string, timestamp = Date.now()): void {
  if (import.meta.server)
    return
  try {
    const raw = localStorage.getItem(WIPE_CUTOFFS_KEY)
    const map = raw ? (JSON.parse(raw) as Record<string, number>) : {}
    map[roomId] = timestamp
    localStorage.setItem(WIPE_CUTOFFS_KEY, JSON.stringify(map))
  } catch {
    // Ignore storage quota errors
  }
}

export function setGlobalWipeCutoff(timestamp = Date.now()): void {
  if (import.meta.server)
    return
  localStorage.setItem(GLOBAL_WIPE_KEY, String(timestamp))
}

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION)

    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(MESSAGES_STORE)) {
        const msgStore = db.createObjectStore(MESSAGES_STORE, { keyPath: 'id' })
        msgStore.createIndex('roomId', 'roomId', { unique: false })
      }
      if (!db.objectStoreNames.contains(FILES_STORE)) {
        const fileStore = db.createObjectStore(FILES_STORE, { keyPath: 'id' })
        fileStore.createIndex('roomId', 'roomId', { unique: false })
      }
    }

    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export async function saveMessageToIDB(message: ChatMessage): Promise<void> {
  const db = await openDB()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(MESSAGES_STORE, 'readwrite')
    tx.objectStore(MESSAGES_STORE).put(toRaw(message))
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

export async function getMessagesFromIDB(roomId: string, channelContext: string): Promise<ChatMessage[]> {
  const db = await openDB()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(MESSAGES_STORE, 'readonly')
    const index = tx.objectStore(MESSAGES_STORE).index('roomId')
    const request = index.getAll(IDBKeyRange.only(roomId))

    request.onsuccess = () => {
      const results = ((request.result as ChatMessage[]) || []).filter(
        m => (m.channelContext || 'room') === channelContext
      )
      results.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime())
      resolve(results)
    }
    request.onerror = () => reject(request.error)
  })
}

export async function getAllStoredMessages(): Promise<ChatMessage[]> {
  const db = await openDB()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(MESSAGES_STORE, 'readonly')
    const req = tx.objectStore(MESSAGES_STORE).getAll()
    req.onsuccess = () => {
      const list = (req.result as ChatMessage[]) || []
      list.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
      resolve(list)
    }
    req.onerror = () => reject(req.error)
  })
}

export async function getAllStoredFiles(): Promise<StoredFileRecord[]> {
  const db = await openDB()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(FILES_STORE, 'readonly')
    const req = tx.objectStore(FILES_STORE).getAll()
    req.onsuccess = () => {
      const list = (req.result as StoredFileRecord[]) || []
      list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
      resolve(list)
    }
    req.onerror = () => reject(req.error)
  })
}

export async function markMessageDeletedInIDB(messageId: string): Promise<void> {
  const db = await openDB()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(MESSAGES_STORE, 'readwrite')
    const store = tx.objectStore(MESSAGES_STORE)
    const getReq = store.get(messageId)

    getReq.onsuccess = () => {
      const msg = getReq.result as ChatMessage | undefined
      if (msg) {
        msg.isDeleted = true
        msg.content = 'This message was deleted.'
        msg.files = undefined
        store.put(msg)
      }
    }

    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

export async function deleteSingleMessageFromIDB(messageId: string): Promise<void> {
  const db = await openDB()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(MESSAGES_STORE, 'readwrite')
    tx.objectStore(MESSAGES_STORE).delete(messageId)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

export async function deleteMessagesByRoom(roomId: string): Promise<void> {
  const db = await openDB()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(MESSAGES_STORE, 'readwrite')
    const store = tx.objectStore(MESSAGES_STORE)
    const index = store.index('roomId')
    const req = index.getAllKeys(IDBKeyRange.only(roomId))

    req.onsuccess = () => {
      for (const key of req.result) {
        store.delete(key)
      }
    }

    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

export async function deleteFilesByRoom(roomId: string): Promise<void> {
  const db = await openDB()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(FILES_STORE, 'readwrite')
    const store = tx.objectStore(FILES_STORE)
    const index = store.index('roomId')
    const req = index.getAllKeys(IDBKeyRange.only(roomId))

    req.onsuccess = () => {
      for (const key of req.result) {
        store.delete(key)
      }
    }

    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

export async function pruneOrphanedFiles(): Promise<number> {
  const [messages, files] = await Promise.all([
    getAllStoredMessages(),
    getAllStoredFiles()
  ])

  const referencedFileIds = new Set<string>()
  for (const msg of messages) {
    if (!msg.isDeleted && msg.files) {
      for (const f of msg.files) {
        referencedFileIds.add(f.id)
      }
    }
  }

  const orphans = files.filter(f => !referencedFileIds.has(f.id))
  for (const orphan of orphans) {
    await deleteFileBlobFromIDB(orphan.id)
  }
  return orphans.length
}

export async function saveFileBlobToIDB(record: StoredFileRecord): Promise<void> {
  const db = await openDB()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(FILES_STORE, 'readwrite')
    tx.objectStore(FILES_STORE).put(record)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

export async function getFileBlobFromIDB(fileId: string): Promise<StoredFileRecord | undefined> {
  const db = await openDB()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(FILES_STORE, 'readonly')
    const req = tx.objectStore(FILES_STORE).get(fileId)
    req.onsuccess = () => resolve(req.result as StoredFileRecord | undefined)
    req.onerror = () => reject(req.error)
  })
}

export async function deleteFileBlobFromIDB(fileId: string): Promise<void> {
  const db = await openDB()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(FILES_STORE, 'readwrite')
    tx.objectStore(FILES_STORE).delete(fileId)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

export async function clearAllVaultData(): Promise<void> {
  const db = await openDB()
  return new Promise((resolve, reject) => {
    const tx = db.transaction([MESSAGES_STORE, FILES_STORE], 'readwrite')
    tx.objectStore(MESSAGES_STORE).clear()
    tx.objectStore(FILES_STORE).clear()
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

export async function getStorageUsage(): Promise<{ usedBytes: number, quotaBytes: number }> {
  if (!navigator.storage?.estimate) {
    return { usedBytes: 0, quotaBytes: 0 }
  }
  const estimate = await navigator.storage.estimate()
  return {
    usedBytes: estimate.usage || 0,
    quotaBytes: estimate.quota || 0
  }
}
