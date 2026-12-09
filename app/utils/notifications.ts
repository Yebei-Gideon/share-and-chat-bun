// app/utils/notifications.ts
import type { ChatMessage, User } from '~/types/chat'

export const MUTE_STORAGE_KEY = 'p2p_notifications_muted'
export const MUTED_CHANNELS_STORAGE_KEY = 'p2p_muted_channels'

export type NotificationTriggerReason = 'mention-all' | 'mention-user' | 'reply' | 'dm'

export interface NotificationMatch {
  shouldNotify: boolean
  reason: NotificationTriggerReason | null
  label: string
}

let sharedAudioCtx: AudioContext | null = null

function getAudioContext(): AudioContext | null {
  if (import.meta.server || typeof window === 'undefined')
    return null
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!AudioCtx)
    return null
  if (!sharedAudioCtx) {
    sharedAudioCtx = new AudioCtx()
  }
  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => {})
  }
  return sharedAudioCtx
}

/**
 * Call once on user interaction so browsers allow Web Audio playback.
 */
export function unlockNotificationAudio(): void {
  getAudioContext()
}

export function isNotificationsMuted(): boolean {
  if (import.meta.server)
    return false
  return localStorage.getItem(MUTE_STORAGE_KEY) === 'true'
}

export function setNotificationsMuted(muted: boolean): void {
  if (import.meta.server)
    return
  localStorage.setItem(MUTE_STORAGE_KEY, muted ? 'true' : 'false')
}

export function getMutedChannels(): string[] {
  if (import.meta.server)
    return []
  try {
    const raw = localStorage.getItem(MUTED_CHANNELS_STORAGE_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

export function isChannelMuted(roomId: string): boolean {
  if (!roomId)
    return false
  return getMutedChannels().includes(roomId)
}

export function setChannelMuted(roomId: string, muted: boolean): string[] {
  if (import.meta.server || !roomId)
    return []
  const current = new Set(getMutedChannels())
  if (muted) {
    current.add(roomId)
  } else {
    current.delete(roomId)
  }
  const next = Array.from(current)
  localStorage.setItem(MUTED_CHANNELS_STORAGE_KEY, JSON.stringify(next))
  return next
}

export function toggleChannelMuted(roomId: string): boolean {
  const nextMuted = !isChannelMuted(roomId)
  setChannelMuted(roomId, nextMuted)
  return nextMuted
}

export function clearAllMutedChannels(): void {
  if (import.meta.server)
    return
  localStorage.setItem(MUTED_CHANNELS_STORAGE_KEY, JSON.stringify([]))
}

export function getBrowserNotificationPermission(): NotificationPermission | 'unsupported' {
  if (import.meta.server || typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported'
  }
  return Notification.permission
}

export async function requestBrowserNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (import.meta.server || typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported'
  }
  if (Notification.permission === 'default') {
    return await Notification.requestPermission()
  }
  return Notification.permission
}

/**
 * Synthesizes a clean chime using Web Audio API (no external MP3 files required).
 */
export function playNotificationSound(reason: NotificationTriggerReason): void {
  if (isNotificationsMuted())
    return
  const ctx = getAudioContext()
  if (!ctx)
    return

  const now = ctx.currentTime

  // - mention-all: 3-note rising triad (C5 -> E5 -> G5)
  // - reply / mention-user / dm: crisp 2-note chime (E5 -> B5)
  const notes = reason === 'mention-all'
    ? [
        { freq: 523.25, start: 0, duration: 0.14, gain: 0.14 },
        { freq: 659.25, start: 0.11, duration: 0.14, gain: 0.14 },
        { freq: 783.99, start: 0.22, duration: 0.26, gain: 0.16 }
      ]
    : [
        { freq: 659.25, start: 0, duration: 0.13, gain: 0.15 },
        { freq: 987.77, start: 0.11, duration: 0.24, gain: 0.16 }
      ]

  for (const note of notes) {
    const osc = ctx.createOscillator()
    const gainNode = ctx.createGain()

    osc.type = 'sine'
    osc.frequency.setValueAtTime(note.freq, now + note.start)

    gainNode.gain.setValueAtTime(0.0001, now + note.start)
    gainNode.gain.exponentialRampToValueAtTime(note.gain, now + note.start + 0.02)
    gainNode.gain.exponentialRampToValueAtTime(0.0001, now + note.start + note.duration)

    osc.connect(gainNode)
    gainNode.connect(ctx.destination)

    osc.start(now + note.start)
    osc.stop(now + note.start + note.duration + 0.02)
  }
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Evaluates whether an incoming message should alert the current user,
 * respecting global and per-channel mute settings.
 */
export function evaluateMessageNotification(
  msg: ChatMessage,
  currentUser: User,
  options?: { isReplyToMyMessage?: boolean, ignoreMuteSettings?: boolean }
): NotificationMatch {
  if (!msg || msg.isDeleted || msg.senderId === currentUser.id) {
    return { shouldNotify: false, reason: null, label: '' }
  }

  if (!options?.ignoreMuteSettings) {
    if (isNotificationsMuted() || isChannelMuted(msg.roomId)) {
      return { shouldNotify: false, reason: null, label: '' }
    }
  }

  const text = msg.content || ''

  // 1. Direct Message
  if ((msg.channelContext || '').startsWith('dm:')) {
    return {
      shouldNotify: true,
      reason: 'dm',
      label: `Direct message from @${msg.senderName}`
    }
  }

  // 2. Explicit @username mention (word-boundary safe, case-insensitive)
  if (currentUser.username) {
    const userRegex = new RegExp(`(^|\\s)@${escapeRegex(currentUser.username)}(?=$|\\s|[.,!?;:])`, 'i')
    if (userRegex.test(text)) {
      return {
        shouldNotify: true,
        reason: 'mention-user',
        label: `@${msg.senderName} mentioned you in #${msg.roomId}`
      }
    }
  }

  // 3. Broadcast @all or @everyone mention
  const allRegex = /(^|\s)@(all|everyone)(?=$|\s|[.,!?;:])/i
  if (allRegex.test(text)) {
    return {
      shouldNotify: true,
      reason: 'mention-all',
      label: `@${msg.senderName} mentioned @all in #${msg.roomId}`
    }
  }

  // 4. Direct reply to a message sent by currentUser
  const repliedToMe = Boolean(options?.isReplyToMyMessage)
    || Boolean(msg.replyTo && currentUser.username && msg.replyTo.senderName.toLowerCase() === currentUser.username.toLowerCase())

  if (repliedToMe) {
    return {
      shouldNotify: true,
      reason: 'reply',
      label: `@${msg.senderName} replied to you in #${msg.roomId}`
    }
  }

  return { shouldNotify: false, reason: null, label: '' }
}

/**
 * Triggers native desktop notification when tab is unfocused or user is in another room.
 */
export function showDesktopNotification(title: string, body: string, tag?: string): void {
  if (import.meta.server || typeof window === 'undefined' || !('Notification' in window))
    return
  if (Notification.permission !== 'granted')
    return

  try {
    const notification = new Notification(title, {
      body: body.slice(0, 140),
      tag,
      silent: true
    })
    notification.onclick = () => {
      window.focus()
      notification.close()
    }
  } catch {
    // Ignore environments that restrict Notification constructor
  }
}
