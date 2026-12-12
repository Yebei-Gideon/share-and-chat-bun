/** app/types/chat.ts */
export type RoomAccessMode = 'open' | 'approval';
export type AdmissionState = 'connecting' | 'waiting-approval' | 'admitted' | 'denied' | 'kicked';
export type MessageType = 'text' | 'file' | 'folder' | 'system';

export interface User {
  id: string;
  username: string;
  avatarColor: string;
  avatarUrl: string;
  publicKeyJwk?: JsonWebKey;
  safetyFingerprint?: string;
}

export interface SavedRoom {
  id: string;
  name: string;
  role: 'host' | 'member';
  accessMode: RoomAccessMode;
  joinedAt: number;
}

export interface FileItem {
  id: string;
  name: string;
  relativePath: string;
  size: number;
  type: string;
}

export interface StoredFileRecord extends FileItem {
  roomId: string;
  blob: Blob;
  createdAt: number;
}

export interface ReplyTarget {
  id: string;
  senderName: string;
  content: string;
}

export interface ChatMessage {
  id: string;
  roomId: string;
  channelContext: string; // 'room' or 'dm:<peerId>'
  senderId: string;
  senderName: string;
  avatarColor: string;
  avatarUrl: string;
  content: string;
  type: MessageType;
  files?: FileItem[];
  replyTo?: ReplyTarget | null;
  timestamp: string;
  isMe?: boolean;
  isDeleted?: boolean;
  encrypted?: boolean;
}

export interface ActiveTransfer {
  transferId: string;
  fileId: string;
  fileName: string;
  totalBytes: number;
  transferredBytes: number;
  direction: 'sending' | 'receiving';
  peerName: string;
}

export interface UseP2POptions {
  createAsHost?: MaybeRefOrGetter<boolean>;
  accessMode?: MaybeRefOrGetter<RoomAccessMode>;
}
