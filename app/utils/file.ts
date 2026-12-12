// app/utils/file.ts
import { zipSync } from 'fflate';

import { getFileBlobFromIDB } from '~/utils/storage';

import type { FileItem } from '~/types/chat';

export function formatBytes(bytes: number, decimals = 2): string {
  if (bytes === 0)
    return '0 Bytes';
  const k = 1024;
  const dm = decimals < 0
    ? 0
    : decimals;
  const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${Number.parseFloat((bytes / k ** i).toFixed(dm))} ${sizes[i]}`;
}

export function getFileIcon(filename: string, mimeType = ''): string {
  const ext = filename.includes('.')
    ? filename.split('.').pop()!.toLowerCase()
    : '';
  const mime = mimeType.toLowerCase();

  if ([
    'zip',
    'rar',
    '7z',
    'tar',
    'gz',
    'bz2',
    'xz',
  ].includes(ext) || mime.includes('zip')) {
    return 'i-heroicons-archive-box';
  }
  if ([
    'png',
    'jpg',
    'jpeg',
    'gif',
    'webp',
    'svg',
  ].includes(ext) || mime.startsWith('image/')) {
    return 'i-heroicons-photo';
  }
  if (['mp4', 'webm', 'mkv', 'mov', 'avi'].includes(ext) || mime.startsWith('video/'))
    return 'i-heroicons-film';
  if (['mp3', 'wav', 'ogg', 'flac', 'm4a'].includes(ext) || mime.startsWith('audio/'))
    return 'i-heroicons-musical-note';
  if ([
    'pdf',
    'doc',
    'docx',
    'xls',
    'xlsx',
    'ppt',
    'pptx',
    'txt',
    'csv',
  ].includes(ext)) {
    return 'i-heroicons-document-text';
  }
  if ([
    'js',
    'ts',
    'vue',
    'json',
    'html',
    'css',
    'py',
    'go',
    'rs',
    'md',
  ].includes(ext)) {
    return 'i-heroicons-code-bracket';
  }

  return 'i-heroicons-document';
}

export async function downloadFileFromIDB(item: FileItem): Promise<boolean> {
  const record = await getFileBlobFromIDB(item.id);
  if (!record?.blob)
    return false;

  const blobUrl = URL.createObjectURL(record.blob);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = item.name || 'download';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(blobUrl);
  return true;
}

export async function downloadFolderAsZipFromIDB(files: FileItem[], folderName: string): Promise<void> {
  const zipData: Record<string, Uint8Array> = {};

  for (const file of files) {
    const record = await getFileBlobFromIDB(file.id);
    if (!record?.blob)
      continue;

    const buffer = await record.blob.arrayBuffer();
    zipData[file.relativePath || file.name] = new Uint8Array(buffer);
  }

  const zippedBuffer = zipSync(zipData, { level: 6 });
  const blob = new Blob([zippedBuffer as BlobPart], { type: 'application/zip' });
  const url = URL.createObjectURL(blob);

  const a = document.createElement('a');
  a.href = url;
  a.download = folderName.endsWith('.zip')
    ? folderName
    : `${folderName}.zip`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
