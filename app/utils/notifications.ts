// app/utils/notifications.ts
import type { ChatMessage, User } from '~/types/chat';

export type NotificationTriggerReason = 'mention-all' | 'mention-user' | 'reply' | 'dm';

export interface NotificationMatch {
  shouldNotify: boolean;
  reason: NotificationTriggerReason | null;
  label: string;
}

let sharedAudioCtx: AudioContext | null = null;

function isAudioContextConstructor(value: unknown): value is typeof AudioContext {
  return typeof value === 'function';
}

function getWebkitAudioContext(): typeof AudioContext | undefined {
  if (!('webkitAudioContext' in window))
    return undefined;
  const candidate: unknown = Reflect.get(window, 'webkitAudioContext');
  return isAudioContextConstructor(candidate)
    ? candidate
    : undefined;
}

function getAudioContext(): AudioContext | null {
  if (import.meta.server)
    return null;
  const AudioCtx = window.AudioContext || getWebkitAudioContext();
  if (!AudioCtx)
    return null;
  sharedAudioCtx ??= new AudioCtx();
  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

export function unlockNotificationAudio(): void {
  getAudioContext();
}

export function playNotificationSound(reason: NotificationTriggerReason): void {
  const ctx = getAudioContext();
  if (!ctx)
    return;

  const now = ctx.currentTime;
  const notes = reason === 'mention-all'
    ? [
        {
          freq: 523.25,
          start: 0,
          duration: 0.14,
          gain: 0.14,
        },
        {
          freq: 659.25,
          start: 0.11,
          duration: 0.14,
          gain: 0.14,
        },
        {
          freq: 783.99,
          start: 0.22,
          duration: 0.26,
          gain: 0.16,
        },
      ]
    : [
        {
          freq: 659.25,
          start: 0,
          duration: 0.13,
          gain: 0.15,
        },
        {
          freq: 987.77,
          start: 0.11,
          duration: 0.24,
          gain: 0.16,
        },
      ];

  for (const note of notes) {
    const osc = ctx.createOscillator();
    const gainNode = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(note.freq, now + note.start);

    gainNode.gain.setValueAtTime(0.0001, now + note.start);
    gainNode.gain.exponentialRampToValueAtTime(note.gain, now + note.start + 0.02);
    gainNode.gain.exponentialRampToValueAtTime(0.0001, now + note.start + note.duration);

    osc.connect(gainNode);
    gainNode.connect(ctx.destination);

    osc.start(now + note.start);
    osc.stop(now + note.start + note.duration + 0.02);
  }
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function evaluateMessageNotification(
  msg: ChatMessage,
  currentUser: User,
  options?: { isReplyToMyMessage?: boolean; isMuted?: boolean },
): NotificationMatch {
  if (!msg || msg.isDeleted || msg.senderId === currentUser.id || options?.isMuted) {
    return { shouldNotify: false, reason: null, label: '' };
  }

  const text = msg.content || '';

  if ((msg.channelContext || '').startsWith('dm:')) {
    return {
      shouldNotify: true,
      reason: 'dm',
      label: `Direct message from @${msg.senderName}`,
    };
  }

  if (currentUser.username) {
    const userRegex = new RegExp(`(^|\\s)@${escapeRegex(currentUser.username)}(?=$|\\s|[.,!?;:])`, 'i');
    if (userRegex.test(text)) {
      return {
        shouldNotify: true,
        reason: 'mention-user',
        label: `@${msg.senderName} mentioned you in #${msg.roomId}`,
      };
    }
  }

  if (/(?:^|\s)@(?:all|everyone)(?=$|[\s.,!?;:])/i.test(text)) {
    return {
      shouldNotify: true,
      reason: 'mention-all',
      label: `@${msg.senderName} mentioned @all in #${msg.roomId}`,
    };
  }

  const repliedToMe = Boolean(options?.isReplyToMyMessage)
    || Boolean(msg.replyTo && currentUser.username && msg.replyTo.senderName.toLowerCase() === currentUser.username.toLowerCase());

  if (repliedToMe) {
    return {
      shouldNotify: true,
      reason: 'reply',
      label: `@${msg.senderName} replied to you in #${msg.roomId}`,
    };
  }

  return { shouldNotify: false, reason: null, label: '' };
}
