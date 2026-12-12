// app/composables/p2p/use-p2-ptransfer.ts
import { useEventListener } from '@vueuse/core';

import { decryptBinaryChunk, encryptBinaryChunk } from '~/utils/crypto';
import { saveFileBlobToIDB } from '~/utils/storage';

import { CHUNK_SIZE, MAX_BUFFERED_AMOUNT } from './types';
import { sendEncryptedToSession } from './utils';

import type { IncomingFileBuffer, PeerSession } from './types';
import type { ActiveTransfer, FileItem, ReplyTarget, User } from '~/types/chat';

function waitForBufferedAmountLow(dc: RTCDataChannel): Promise<void> {
  if (dc.bufferedAmount <= MAX_BUFFERED_AMOUNT) {
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    const stop = useEventListener(dc, 'bufferedamountlow', () => {
      stop();
      resolve();
    }, { once: true });
  });
}

export function useP2PTransfer(deps: {
  peers: Map<string, PeerSession>;
  getRoomId: () => string;
  activeDmPeer: Ref<User | null>;
  sendTextMessage: (
    content: string,
    files?: FileItem[],
    type?: 'text' | 'file' | 'folder',
    replyTo?: ReplyTarget | null,
  ) => Promise<void>;
}) {
  const toast = useToast();
  const activeTransfers = ref<Record<string, ActiveTransfer>>({});
  const incomingFiles = new Map<string, IncomingFileBuffer>();

  function handleFileStart(
    session: PeerSession,
    data: {
      transferId: string;
      fileId: string;
      name: string;
      relativePath: string;
      size: number;
      mimeType: string;
    },
  ) {
    incomingFiles.set(data.transferId, {
      fileId: data.fileId,
      roomId: deps.getRoomId(),
      name: data.name,
      relativePath: data.relativePath || data.name,
      size: data.size,
      mimeType: data.mimeType,
      receivedBytes: 0,
      chunks: [],
    });

    activeTransfers.value[data.transferId] = {
      transferId: data.transferId,
      fileId: data.fileId,
      fileName: data.name,
      totalBytes: data.size,
      transferredBytes: 0,
      direction: 'receiving',
      peerName: session.user.username,
    };

    toast.add({
      title: `Receiving file from ${session.user.username}`,
      description: data.name,
      icon: 'i-heroicons-arrow-down-tray',
      color: 'primary',
    });
  }

  async function handleIncomingBinaryChunk(session: PeerSession, rawBuffer: ArrayBuffer) {
    if (!session.aesKey)
      return;

    const headerBytes = new Uint8Array(rawBuffer, 0, 36);
    const transferId = new TextDecoder().decode(headerBytes);
    const encryptedFrame = rawBuffer.slice(36);

    const buffer = incomingFiles.get(transferId);
    if (!buffer)
      return;

    const decryptedChunk = await decryptBinaryChunk(session.aesKey, encryptedFrame);
    buffer.chunks.push(decryptedChunk);
    buffer.receivedBytes += decryptedChunk.byteLength;

    if (activeTransfers.value[transferId]) {
      activeTransfers.value[transferId].transferredBytes = buffer.receivedBytes;
    }
  }

  async function handleFileEnd(transferId: string) {
    const buffer = incomingFiles.get(transferId);
    if (buffer) {
      const assembledBlob = new Blob(buffer.chunks, { type: buffer.mimeType });
      await saveFileBlobToIDB({
        id: buffer.fileId,
        roomId: buffer.roomId,
        name: buffer.name,
        relativePath: buffer.relativePath,
        size: buffer.size,
        type: buffer.mimeType,
        blob: assembledBlob,
        createdAt: Date.now(),
      });

      toast.add({
        title: 'File saved',
        description: `${buffer.name} stored in local browser storage.`,
        icon: 'i-heroicons-check-circle',
        color: 'success',
      });
      incomingFiles.delete(transferId);
    }

    const { [transferId]: _, ...rest } = activeTransfers.value;
    activeTransfers.value = rest;
  }

  async function streamFileToPeers(
    file: File,
    fileId: string,
    relativePath: string,
    targetPeerId?: string,
  ) {
    const targetSessions = Array.from(deps.peers.values()).filter(
      s => s.dc && s.dc.readyState === 'open' && s.aesKey && (!targetPeerId || s.user.id === targetPeerId),
    );

    if (targetSessions.length === 0)
      return;

    const transferId = crypto.randomUUID();
    const headerBytes = new TextEncoder().encode(transferId);

    activeTransfers.value[transferId] = {
      transferId,
      fileId,
      fileName: file.name,
      totalBytes: file.size,
      transferredBytes: 0,
      direction: 'sending',
      peerName: targetPeerId
        ? (targetSessions[0]?.user.username || 'User')
        : `${targetSessions.length} user(s)`,
    };

    for (const session of targetSessions) {
      await sendEncryptedToSession(session, {
        type: 'file-start',
        transferId,
        fileId,
        name: file.name,
        relativePath,
        size: file.size,
        mimeType: file.type || 'application/octet-stream',
      });
    }

    let offset = 0;
    while (offset < file.size) {
      const slice = file.slice(offset, offset + CHUNK_SIZE);
      const chunkBuffer = await slice.arrayBuffer();

      for (const session of targetSessions) {
        const dc = session.dc!;
        const encryptedFrame = await encryptBinaryChunk(session.aesKey!, chunkBuffer);

        const packet = new Uint8Array(36 + encryptedFrame.byteLength);
        packet.set(headerBytes, 0);
        packet.set(new Uint8Array(encryptedFrame), 36);

        await waitForBufferedAmountLow(dc);
        dc.send(packet.buffer);
      }

      offset += chunkBuffer.byteLength;
      if (activeTransfers.value[transferId]) {
        activeTransfers.value[transferId].transferredBytes = offset;
      }
    }

    for (const session of targetSessions) {
      await sendEncryptedToSession(session, { type: 'file-end', transferId });
    }

    const { [transferId]: _, ...rest } = activeTransfers.value;
    activeTransfers.value = rest;
  }

  async function sendFilesAndMessage(
    rawFiles: File[],
    caption: string,
    isFolder: boolean,
    replyTo?: ReplyTarget | null,
  ) {
    const fileItems: FileItem[] = [];
    const targetPeerId = deps.activeDmPeer.value?.id;

    for (const raw of rawFiles) {
      const fileId = crypto.randomUUID();
      const relativePath = raw.webkitRelativePath || raw.name;

      await saveFileBlobToIDB({
        id: fileId,
        roomId: deps.getRoomId(),
        name: raw.name,
        relativePath,
        size: raw.size,
        type: raw.type || 'application/octet-stream',
        blob: raw,
        createdAt: Date.now(),
      });

      await streamFileToPeers(raw, fileId, relativePath, targetPeerId);

      fileItems.push({
        id: fileId,
        name: raw.name,
        relativePath,
        size: raw.size,
        type: raw.type || 'application/octet-stream',
      });
    }

    const folderName = isFolder
      ? fileItems[0]?.relativePath.split('/')[0] ?? 'Folder'
      : 'Shared Files';
    const defaultText = isFolder
      ? `Shared folder: ${folderName}`
      : `Shared ${fileItems.length} file(s)`;
    const content = caption
      ? `${caption}\n\n[${defaultText}]`
      : defaultText;

    await deps.sendTextMessage(content, fileItems, isFolder ? 'folder' : 'file', replyTo);
  }

  function clearTransfers() {
    incomingFiles.clear();
    activeTransfers.value = {};
  }

  return {
    activeTransfers,
    handleFileStart,
    handleIncomingBinaryChunk,
    handleFileEnd,
    sendFilesAndMessage,
    clearTransfers,
  };
}
