import { encryptJsonPayload } from '~/utils/crypto';

import type { EncryptedDataPayload, PeerSession } from './types';
// app/composables/p2p/utils.ts
import type { ChatMessage, FileItem, ReplyTarget } from '~/types/chat';

export function p2pLog(scope: string, msg: string, data?: unknown) {
  if (data !== undefined) {
    console.log(`[P2P:${scope}] ${msg}`, data);
  } else {
    console.log(`[P2P:${scope}] ${msg}`);
  }
}

export function normalizeFileItems(files?: FileItem[]): FileItem[] | undefined {
  if (!files)
    return undefined;

  return files.map(f => ({
    id: String(f.id),
    name: String(f.name),
    relativePath: String(f.relativePath ?? f.name),
    size: Number(f.size),
    type: String(f.type),
  }));
}

export function normalizeReplyTarget(replyTo?: ReplyTarget | null): ReplyTarget | null {
  if (!replyTo)
    return null;

  return {
    id: String(replyTo.id),
    senderName: String(replyTo.senderName),
    content: String(replyTo.content),
  };
}

export function sanitizeIncomingMessage(
  raw: ChatMessage,
  context: string,
  myUserId: string,
): ChatMessage {
  return {
    id: String(raw.id),
    roomId: String(raw.roomId),
    channelContext: context,
    senderId: String(raw.senderId),
    senderName: String(raw.senderName),
    avatarColor: String(raw.avatarColor),
    avatarUrl: String(raw.avatarUrl),
    content: String(raw.content),
    type: raw.type,
    files: normalizeFileItems(raw.files),
    replyTo: normalizeReplyTarget(raw.replyTo),
    timestamp: String(raw.timestamp),
    isMe: String(raw.senderId) === myUserId,
    isDeleted: Boolean(raw.isDeleted),
    encrypted: true,
  };
}

export async function sendEncryptedToSession(
  session: PeerSession,
  payload: EncryptedDataPayload,
) {
  if (!session.dc || session.dc.readyState !== 'open' || !session.aesKey)
    return;

  const encrypted = await encryptJsonPayload(session.aesKey, payload);
  session.dc.send(JSON.stringify({ e2ee: true, ...encrypted }));
}

export async function broadcastEncrypted(
  peers: Map<string, PeerSession>,
  payload: EncryptedDataPayload,
  targetPeerId?: string,
) {
  if (targetPeerId) {
    const target = peers.get(targetPeerId);
    if (target)
      await sendEncryptedToSession(target, payload);
    return;
  }

  for (const session of peers.values()) {
    await sendEncryptedToSession(session, payload);
  }
}
