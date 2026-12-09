// app/utils/storage.ts
import type { ChatMessage, SavedRoom, StoredFileRecord, User } from '~/types/chat'

const PROFILE_KEY = 'p2p_e2ee_profile'
const ROOMS_KEY = 'p2p_saved_rooms'
const DB_NAME = 'p2p_secure_vault'
const DB_VERSION = 1
const MESSAGES_STORE = 'messages'
const FILES_STORE = 'files'

const COLORS = ['indigo', 'cyan', 'violet', 'emerald', 'amber', 'rose', 'blue', 'teal']
const ADJECTIVES = ['Quantum', 'Cosmic', 'Neon', 'Cyber', 'Stellar', 'Lunar', 'Solar', 'Hyper']
const NOUNS = ['Falcon', 'Phantom', 'Nomad', 'Pulse', 'Spark', 'Vector', 'Orbit', 'Prism']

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
  const name = `${ADJECTIVES[Math.floor(Math.random() * ADJECTIVES.length)]}${NOUNS[Math.floor(Math.random() * NOUNS.length)]}${Math.floor(10 + Math.random() * 89)}`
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
  const updated: User = {
    ...current,
    ...updates,
    avatarUrl: updates.username
      ? `https://api.dicebear.com/9.x/thumbs/svg?seed=${encodeURIComponent(updates.username)}`
      : current.avatarUrl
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
