<!-- app/components/room/RoomMessageList.vue -->
<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'
import { useClipboard } from '@vueuse/core'
import type { ChatMessage, FileItem, ReplyTarget, User } from '~/types/chat'
import { formatMessageTimestamp } from '~/utils/chat'
import {
  downloadFileFromIDB,
  downloadFolderAsZipFromIDB,
  formatBytes,
  getFileIcon
} from '~/utils/file'

const props = defineProps<{
  messages: ChatMessage[]
  currentUser: User
  roomSlug: string
  activeDmPeer: User | null
}>()

const emit = defineEmits<{
  (e: 'reply', target: ReplyTarget): void
  (e: 'delete', messageId: string): void
}>()

const toast = useToast()
const { copy } = useClipboard()

const messagesContainerRef = ref<HTMLElement | null>(null)
const downloadingFileId = ref<string | null>(null)
const zippingMessageId = ref<string | null>(null)

watch(
  () => props.messages.length,
  async () => {
    await nextTick()
    if (messagesContainerRef.value) {
      messagesContainerRef.value.scrollTop = messagesContainerRef.value.scrollHeight
    }
  },
  { immediate: true }
)

function isMyMessage(msg: ChatMessage): boolean {
  return msg.senderId === props.currentUser.id
}

async function copyMessageText(content: string) {
  if (!content)
    return
  await copy(content)
  toast.add({
    title: 'Copied to clipboard',
    icon: 'i-heroicons-document-duplicate',
    color: 'neutral'
  })
}

function startReply(msg: ChatMessage) {
  emit('reply', {
    id: msg.id,
    senderName: msg.senderName,
    content: msg.content
  })
}

function getMessageMenuItems(msg: ChatMessage): DropdownMenuItem[][] {
  const items: DropdownMenuItem[][] = [
    [
      { label: 'Reply', icon: 'i-heroicons-arrow-uturn-left', onSelect: () => startReply(msg) },
      { label: 'Copy Text', icon: 'i-heroicons-document-duplicate', onSelect: () => copyMessageText(msg.content) }
    ]
  ]

  if (isMyMessage(msg) && !msg.isDeleted) {
    items.push([
      {
        label: 'Delete Message',
        icon: 'i-heroicons-trash',
        color: 'error',
        onSelect: () => emit('delete', msg.id)
      }
    ])
  }

  return items
}

async function handleDownloadSingleFile(file: FileItem) {
  downloadingFileId.value = file.id
  try {
    const ok = await downloadFileFromIDB(file)
    if (!ok) {
      toast.add({
        title: 'File not found locally',
        description: 'This file is no longer in browser storage.',
        icon: 'i-heroicons-exclamation-triangle',
        color: 'warning'
      })
    }
  } finally {
    downloadingFileId.value = null
  }
}

async function handleDownloadFolderZip(msgId: string, files: FileItem[]) {
  const folderName = files[0]?.relativePath?.split('/')[0] ?? 'Folder'
  zippingMessageId.value = msgId
  try {
    await downloadFolderAsZipFromIDB(files, folderName)
  } catch (err) {
    console.error('Failed to bundle zip from IndexedDB:', err)
    toast.add({
      title: 'ZIP creation failed',
      description: 'One or more files are missing from browser storage.',
      icon: 'i-heroicons-exclamation-triangle',
      color: 'error'
    })
  } finally {
    zippingMessageId.value = null
  }
}

function getFolderName(files: FileItem[]): string {
  return files[0]?.relativePath?.split('/')[0] ?? 'Folder'
}

function getTotalFilesSize(files: FileItem[]): number {
  return files.reduce((acc, f) => acc + f.size, 0)
}
</script>

<template>
  <div
    ref="messagesContainerRef"
    class="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-3 bg-default"
    role="log"
    aria-live="polite"
    aria-label="Message history"
  >
    <!-- Empty State Bento Box -->
    <div
      v-if="messages.length === 0"
      class="h-full flex items-center justify-center py-12"
    >
      <div class="w-full max-w-md border border-default bg-elevated/20 p-6 text-center space-y-2.5">
        <div class="w-10 h-10 border border-default bg-default text-primary flex items-center justify-center mx-auto">
          <UIcon
            :name="activeDmPeer ? 'i-heroicons-lock-closed' : 'i-heroicons-chat-bubble-left-right'"
            class="w-5 h-5"
          />
        </div>
        <h3 class="text-sm font-bold text-highlighted">
          {{
            activeDmPeer
              ? `Direct messages with ${activeDmPeer.username}`
              : `No messages in #${roomSlug} yet`
          }}
        </h3>
        <p class="text-xs text-muted leading-relaxed">
          {{
            activeDmPeer
              ? 'Messages and files sent here are visible only to you and this user.'
              : 'Messages and files are encrypted in your browser and sent directly to connected users.'
          }}
        </p>
      </div>
    </div>

    <!-- Message Feed -->
    <article
      v-for="msg in messages"
      :id="`msg-${msg.id}`"
      :key="msg.id"
      class="flex gap-3 py-1 group"
      :class="[isMyMessage(msg) ? 'flex-row-reverse text-right' : 'flex-row text-left']"
    >
      <UAvatar
        :alt="msg.senderName"
        :src="msg.avatarUrl"
        size="sm"
        class="mt-1 flex-shrink-0 rounded-none ring-1 ring-default"
      />

      <div
        class="flex flex-col max-w-[85%] sm:max-w-[72%]"
        :class="[isMyMessage(msg) ? 'items-end' : 'items-start']"
      >
        <div class="flex items-center gap-1.5 mb-1 text-[11px] font-mono text-muted">
          <span
            v-if="!isMyMessage(msg)"
            class="font-semibold text-highlighted font-sans"
          >
            {{ msg.senderName }}
          </span>
          <UIcon
            v-if="msg.encrypted"
            name="i-heroicons-lock-closed"
            class="w-3 h-3 text-success"
            aria-label="Encrypted"
          />
          <span>{{ formatMessageTimestamp(msg.timestamp) }}</span>
        </div>

        <div
          class="relative px-4 py-2.5 rounded-none text-sm border"
          :class="[
            isMyMessage(msg)
              ? 'bg-primary text-white border-primary'
              : 'bg-elevated/60 text-highlighted border-default'
          ]"
        >
          <!-- Action Toolbar -->
          <div
            v-if="!msg.isDeleted"
            class="absolute -top-3.5 hidden group-hover:flex group-focus-within:flex items-center bg-default border border-default z-10 divide-x divide-default"
            :class="[isMyMessage(msg) ? 'left-0' : 'right-0']"
          >
            <UButton
              icon="i-heroicons-arrow-uturn-left"
              color="neutral"
              variant="ghost"
              size="xs"
              class="rounded-none"
              aria-label="Reply to message"
              @click="startReply(msg)"
            />

            <UButton
              v-if="isMyMessage(msg)"
              icon="i-heroicons-trash"
              color="error"
              variant="ghost"
              size="xs"
              class="rounded-none"
              aria-label="Delete message"
              @click="emit('delete', msg.id)"
            />

            <UDropdownMenu
              :items="getMessageMenuItems(msg)"
              :ui="{ content: 'rounded-none' }"
            >
              <UButton
                icon="i-heroicons-ellipsis-horizontal"
                color="neutral"
                variant="ghost"
                size="xs"
                class="rounded-none"
                aria-label="More message actions"
              />
            </UDropdownMenu>
          </div>

          <!-- Reply Quote -->
          <div
            v-if="msg.replyTo"
            class="mb-2 px-2.5 py-1.5 rounded-none text-xs border-l-2 text-left"
            :class="[
              isMyMessage(msg)
                ? 'bg-black/20 border-white text-white/95'
                : 'bg-default border-primary text-muted'
            ]"
          >
            <span class="font-bold">@{{ msg.replyTo.senderName }}</span>: {{ msg.replyTo.content }}
          </div>

          <!-- Message Text -->
          <p
            v-if="msg.content"
            class="whitespace-pre-wrap break-words leading-relaxed text-left"
            :class="[msg.isDeleted ? 'italic opacity-70' : '']"
          >
            {{ msg.content }}
          </p>

          <!-- Folder Attachment Card -->
          <div
            v-if="msg.type === 'folder' && msg.files && msg.files.length > 0"
            class="mt-2.5 rounded-none border border-default bg-default text-highlighted max-w-xl divide-y divide-default"
          >
            <div class="flex items-center justify-between p-3 gap-3">
              <div class="flex items-center gap-2.5 min-w-0">
                <div class="p-2 border border-default bg-elevated text-secondary flex-shrink-0">
                  <UIcon
                    name="i-heroicons-folder"
                    class="w-4 h-4"
                  />
                </div>
                <div class="text-left min-w-0">
                  <h3 class="font-bold text-highlighted text-xs truncate">
                    {{ getFolderName(msg.files) }}
                  </h3>
                  <p class="text-[11px] font-mono text-muted">
                    {{ msg.files.length }} files • {{ formatBytes(getTotalFilesSize(msg.files)) }}
                  </p>
                </div>
              </div>

              <div class="flex items-center gap-1 flex-shrink-0">
                <UButton
                  icon="i-heroicons-arrow-down-tray"
                  color="secondary"
                  variant="soft"
                  size="xs"
                  class="rounded-none font-mono"
                  :loading="zippingMessageId === msg.id"
                  @click="handleDownloadFolderZip(msg.id, msg.files)"
                >
                  ZIP
                </UButton>

                <UButton
                  v-if="isMyMessage(msg) && !msg.isDeleted"
                  icon="i-heroicons-trash"
                  color="error"
                  variant="ghost"
                  size="xs"
                  class="rounded-none"
                  aria-label="Delete folder message"
                  @click="emit('delete', msg.id)"
                />
              </div>
            </div>

            <div class="max-h-36 overflow-y-auto divide-y divide-default text-xs text-left">
              <div
                v-for="(file, idx) in msg.files"
                :key="file.id || idx"
                class="flex items-center justify-between py-1.5 px-3 hover:bg-elevated/50"
              >
                <span class="font-mono text-[11px] text-toned truncate pr-2">
                  {{ file.relativePath || file.name }}
                </span>
                <span class="font-mono text-muted text-[11px] flex-shrink-0">
                  {{ formatBytes(file.size) }}
                </span>
              </div>
            </div>
          </div>

          <!-- File Attachment Cards -->
          <div
            v-else-if="msg.type === 'file' && msg.files && msg.files.length > 0"
            class="mt-2.5 grid grid-cols-1 gap-1.5 max-w-xl"
          >
            <div
              v-for="(file, idx) in msg.files"
              :key="file.id || idx"
              class="flex items-center justify-between gap-3 p-2.5 rounded-none border border-default bg-default text-highlighted hover:border-primary transition-colors"
            >
              <div class="flex items-center gap-2.5 min-w-0 flex-1">
                <div class="p-2 border border-default bg-elevated text-primary flex-shrink-0">
                  <UIcon
                    :name="getFileIcon(file.name, file.type)"
                    class="w-4 h-4"
                  />
                </div>
                <div class="min-w-0 flex-1 text-left">
                  <p
                    class="text-xs font-semibold truncate text-highlighted"
                    :title="file.name"
                  >
                    {{ file.name }}
                  </p>
                  <p class="text-[11px] font-mono text-muted truncate">
                    {{ formatBytes(file.size) }}
                  </p>
                </div>
              </div>

              <div class="flex items-center gap-1 flex-shrink-0">
                <UButton
                  icon="i-heroicons-arrow-down-tray"
                  color="primary"
                  variant="soft"
                  size="xs"
                  class="rounded-none font-mono"
                  :loading="downloadingFileId === file.id"
                  @click="handleDownloadSingleFile(file)"
                >
                  Save
                </UButton>

                <UButton
                  v-if="isMyMessage(msg) && !msg.isDeleted"
                  icon="i-heroicons-trash"
                  color="error"
                  variant="ghost"
                  size="xs"
                  class="rounded-none"
                  aria-label="Delete file message"
                  @click="emit('delete', msg.id)"
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </article>
  </div>
</template>
