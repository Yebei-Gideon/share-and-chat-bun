// app/composables/p2p/types.ts
import type { ChatMessage, RoomAccessMode, User } from '~/types/chat';

export const CHUNK_SIZE = 64 * 1024;
export const MAX_BUFFERED_AMOUNT = 512 * 1024;

export const ICE_SERVERS: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

export interface PeerSession {
  user: User;
  pc: RTCPeerConnection;
  dc: RTCDataChannel | null;
  aesKey: CryptoKey | null;
  connected: boolean;
}

export interface IncomingFileBuffer {
  fileId: string;
  roomId: string;
  name: string;
  relativePath: string;
  size: number;
  mimeType: string;
  receivedBytes: number;
  chunks: ArrayBuffer[];
}

export type EncryptedDataPayload
  = | { type: 'identity-sync'; user: User }
    | { type: 'history-sync'; roomId: string; messages: ChatMessage[] }
    | { type: 'chat'; message: ChatMessage }
    | { type: 'typing'; roomId: string; context: string; isTyping: boolean }
    | { type: 'delete'; roomId: string; messageId: string }
    | {
      type: 'file-start';
      transferId: string;
      fileId: string;
      name: string;
      relativePath: string;
      size: number;
      mimeType: string;
    }
    | { type: 'file-end'; transferId: string };

export type OutgoingSignalMessage
  = | { type: 'ping'; ts: number }
    | { type: 'leave-room'; roomId: string }
    | { type: 'create-room'; roomId: string; roomName: string; accessMode: RoomAccessMode; user: User }
    | { type: 'join-request'; roomId: string; user: User }
    | { type: 'admit-decision'; roomId: string; targetUserId: string; approved: boolean }
    | { type: 'mod-action'; roomId: string; action: 'kick'; targetUserId: string }
    | { type: 'mod-action'; roomId: string; action: 'toggle-lock' }
    | { type: 'mod-action'; roomId: string; action: 'set-access-mode'; accessMode: RoomAccessMode }
    | { type: 'offer'; roomId: string; from: string; to: string; senderUser: User; sdp: RTCSessionDescriptionInit }
    | { type: 'answer'; roomId: string; from: string; to: string; senderUser: User; sdp: RTCSessionDescriptionInit }
    | { type: 'ice-candidate'; roomId: string; from: string; to: string; candidate: RTCIceCandidateInit };

export type IncomingSignalMessage
  = | { type: 'pong'; ts?: number }
    | { type: 'waiting-approval'; roomId?: string }
    | { type: 'denied'; roomId?: string; reason?: string }
    | { type: 'kicked'; roomId?: string; reason?: string }
    | {
      type: 'room-joined';
      roomId?: string;
      isHost: boolean;
      hostId: string;
      locked: boolean;
      accessMode?: RoomAccessMode;
      peers: User[];
    }
    | { type: 'pending-list'; roomId?: string; pending?: User[] }
    | { type: 'room-lock-changed'; roomId?: string; locked: boolean }
    | { type: 'access-mode-changed'; roomId?: string; accessMode: RoomAccessMode }
    | { type: 'peer-joined'; roomId?: string; user: User }
    | { type: 'peer-left'; roomId?: string; userId: string }
    | { type: 'offer'; roomId?: string; from: string; to: string; senderUser?: User; sdp: RTCSessionDescriptionInit }
    | { type: 'answer'; roomId?: string; from: string; to: string; senderUser?: User; sdp: RTCSessionDescriptionInit }
    | { type: 'ice-candidate'; roomId?: string; from: string; to: string; candidate?: RTCIceCandidateInit };
