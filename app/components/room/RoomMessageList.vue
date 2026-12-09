<!-- app/components/room/RoomMessageList.vue -->
<script setup lang="ts">
import type { ContextMenuItem, DropdownMenuItem } from '@nuxt/ui'
import { useClipboard } from '@vueuse/core'
import type { ChatMessage, FileItem, ReplyTarget, User } from '~/types/chat'
import { formatMessageTimestamp } from '~/utils/chat'
import {
  downloadFileFromIDB,
  downloadFolderAsZipFromIDB,
  formatBytes,
  getFileIcon
} from '~/utils/file'
import { evaluateMessageNotification } from '~/utils/notifications'

const props = defineProps<{
  messages: ChatMessage[]
  currentUser: User
  roomSlug: string
  activeDmPeer: User | null
  typingUsernames?: string[]
}>()

const emit = defineEmits<{
  (e: 'reply', target: ReplyTarget): void
  (e: 'delete', messageId: string): void
  (e: 'dm-user', userId: string): void
}>()

const toast = useToast()
const { copy } = useClipboard()

const messagesContainerRef = ref<HTMLElement | null>(null)
const downloadingFileId = ref<string | null>(null)
const zippingMessageId = ref<string | null>(null)
const highlightedMessageId = ref<string | null>(null)
const activeDropdownMessageId = ref<string | null>(null)

// Touch long-press state
const touchSheetMessage = ref<ChatMessage | null>(null)
let longPressTimer: ReturnType<typeof setTimeout> | null = null
let touchStartPos = { x: 0, y: 0 }

watch(
  () => [props.messages.length, props.typingUsernames?.length ?? 0],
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

function isMessageAlertingMe(msg: ChatMessage): boolean {
  if (isMyMessage(msg) || msg.isDeleted)
    return false
  const original = msg.replyTo?.id
    ? props.messages.find(m => m.id === msg.replyTo!.id)
    : undefined
  const isReplyToMyMessage = original?.senderId === props.currentUser.id
  const match = evaluateMessageNotification(msg, props.currentUser, { isReplyToMyMessage })
  return match.shouldNotify && match.reason !== 'dm'
}

interface TextSegment {
  text: string
  mentionType: 'self' | 'all' | 'other' | null
}

function parseMentionSegments(content: string): TextSegment[] {
  const regex = /(@[a-zA-Z0-9_-]+)/g
  const parts = content.split(regex)
  const myHandle = `@${props.currentUser.username}`.toLowerCase()

  return parts.filter(Boolean).map((part) => {
    if (!part.startsWith('@')) {
      return { text: part, mentionType: null }
    }
    const lower = part.toLowerCase()
    if (lower === '@all' || lower === '@everyone') {
      return { text: part, mentionType: 'all' }
    }
    if (lower === myHandle) {
      return { text: part, mentionType: 'self' }
    }
    return { text: part, mentionType: 'other' }
  })
}

async function copyText(text: string, label = 'Copied to clipboard') {
  if (!text)
    return
  await copy(text)
  toast.add({
    title: label,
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

function scrollToMessage(targetId: string) {
  const el = document.getElementById(`msg-${targetId}`)
  if (!el) {
    toast.add({
      title: 'Original message not in current view',
      icon: 'i-heroicons-information-circle',
      color: 'neutral'
    })
    return
  }
  el.scrollIntoView({ behavior: 'smooth', block: 'center' })
  highlightedMessageId.value = targetId
  setTimeout(() => {
    if (highlightedMessageId.value === targetId) {
      highlightedMessageId.value = null
    }
  }, 1600)
}

function showMessageInfo(msg: ChatMessage) {
  toast.add({
    title: `Sent by @${msg.senderName}`,
    description: `${new Date(msg.timestamp).toLocaleString()} • ${msg.encrypted ? 'AES-256-GCM E2EE' : 'Standard'}`,
    icon: 'i-heroicons-shield-check',
    color: 'info'
  })
}

function buildMenuGroups(msg: ChatMessage): ContextMenuItem[][] {
  const primaryActions: ContextMenuItem[] = []

  if (!msg.isDeleted) {
    primaryActions.push({
      label: 'Reply',
      icon: 'i-heroicons-arrow-uturn-left',
      onSelect: () => startReply(msg)
    })
  }

  if (msg.content && !msg.isDeleted) {
    primaryActions.push({
      label: 'Copy Text',
      icon: 'i-heroicons-document-duplicate',
      onSelect: () => copyText(msg.content)
    })
  }

  if (msg.replyTo) {
    primaryActions.push({
      label: 'Jump to Replied Message',
      icon: 'i-heroicons-arrow-up-circle',
      onSelect: () => scrollToMessage(msg.replyTo!.id)
    })
  }

  const groups: ContextMenuItem[][] = []
  if (primaryActions.length > 0) {
    groups.push(primaryActions)
  }

  // Attachment actions
  if (!msg.isDeleted && msg.files && msg.files.length > 0) {
    const fileActions: ContextMenuItem[] = []
    if (msg.type === 'folder') {
      fileActions.push({
        label: `Download ZIP (${msg.files.length} files)`,
        icon: 'i-heroicons-arrow-down-tray',
        onSelect: () => handleDownloadFolderZip(msg.id, msg.files!)
      })
    } else if (msg.files.length === 1 && msg.files[0]) {
      const singleFile = msg.files[0]
      fileActions.push({
        label: `Save ${singleFile.name}`,
        icon: 'i-heroicons-arrow-down-tray',
        onSelect: () => handleDownloadSingleFile(singleFile)
      })
    }
    fileActions.push({
      label: 'Copy File Name(s)',
      icon: 'i-heroicons-clipboard',
      onSelect: () => copyText(msg.files!.map(f => f.relativePath || f.name).join('\n'), 'File names copied')
    })
    groups.push(fileActions)
  }

  // Peer & metadata actions
  const secondaryActions: ContextMenuItem[] = []
  if (!isMyMessage(msg) && props.activeDmPeer?.id !== msg.senderId) {
    secondaryActions.push({
      label: `Direct Message @${msg.senderName}`,
      icon: 'i-heroicons-lock-closed',
      onSelect: () => emit('dm-user', msg.senderId)
    })
  }
  secondaryActions.push({
    label: 'Copy @Username',
    icon: 'i-heroicons-at-symbol',
    onSelect: () => copyText(`@${msg.senderName}`, `Copied @${msg.senderName}`)
  })
  secondaryActions.push({
    label: 'Message Details',
    icon: 'i-heroicons-information-circle',
    onSelect: () => showMessageInfo(msg)
  })
  groups.push(secondaryActions)

  if (isMyMessage(msg) && !msg.isDeleted) {
    groups.push([
      {
        label: 'Delete Message',
        icon: 'i-heroicons-trash',
        color: 'error',
        onSelect: () => emit('delete', msg.id)
      }
    ])
  }

  return groups
}

// Memoized per message ID so Reka UI keeps stable references and anchor coordinates
const menuItemsById = computed<Record<string, ContextMenuItem[][]>>(() => {
  const map: Record<string, ContextMenuItem[][]> = {}
  for (const msg of props.messages) {
    map[msg.id] = buildMenuGroups(msg)
  }
  return map
})

function getContextItems(msgId: string): ContextMenuItem[][] {
  return menuItemsById.value[msgId] ?? []
}

function getDropdownItems(msgId: string): DropdownMenuItem[][] {
  return (menuItemsById.value[msgId] ?? []) as DropdownMenuItem[][]
}

function handleDropdownOpenChange(msgId: string, open: boolean) {
  if (open) {
    activeDropdownMessageId.value = msgId
  } else if (activeDropdownMessageId.value === msgId) {
    activeDropdownMessageId.value = null
  }
}

function handleTouchSheetSelect(item: ContextMenuItem) {
  item.onSelect?.(new Event('select'))
  touchSheetMessage.value = null
}

// Touch long-press handlers
function handleTouchStart(event: TouchEvent, msg: ChatMessage) {
  const touch = event.touches[0]
  if (!touch)
    return
  touchStartPos = { x: touch.clientX, y: touch.clientY }

  if (longPressTimer)
    clearTimeout(longPressTimer)

  longPressTimer = setTimeout(() => {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate(25)
    }
    touchSheetMessage.value = msg
  }, 450)
}

function handleTouchMove(event: TouchEvent) {
  if (!longPressTimer)
    return
  const touch = event.touches[0]
  if (!touch)
    return
  const dx = Math.abs(touch.clientX - touchStartPos.x)
  const dy = Math.abs(touch.clientY - touchStartPos.y)
  if (dx > 10 || dy > 10) {
    clearTimeout(longPressTimer)
    longPressTimer = null
  }
}

function handleTouchEnd() {
  if (longPressTimer) {
    clearTimeout(longPressTimer)
    longPressTimer = null
  }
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

onBeforeUnmount(() => {
  if (longPressTimer)
    clearTimeout(longPressTimer)
})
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
      class="flex gap-3 py-1 px-2 -mx-2 group transition-colors"
      :class="[
        isMyMessage(msg) ? 'flex-row-reverse text-right' : 'flex-row text-left',
        highlightedMessageId === msg.id
          ? 'bg-primary/15'
          : isMessageAlertingMe(msg)
            ? 'bg-warning/10 border-l-2 border-warning'
            : ''
      ]"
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

        <!-- Bubble + Sibling Action Toolbar -->
        <div class="relative max-w-full">
          <!-- Action Toolbar -->
          <div
            class="absolute -top-3.5 flex items-center bg-default text-highlighted border border-default z-10 divide-x divide-default transition-opacity"
            :class="[
              isMyMessage(msg) ? 'left-0' : 'right-0',
              activeDropdownMessageId === msg.id
                ? 'opacity-100 pointer-events-auto'
                : 'opacity-100 pointer-events-auto sm:opacity-0 sm:pointer-events-none sm:group-hover:opacity-100 sm:group-hover:pointer-events-auto sm:group-focus-within:opacity-100 sm:group-focus-within:pointer-events-auto'
            ]"
          >
            <UButton
              v-if="!msg.isDeleted"
              icon="i-heroicons-arrow-uturn-left"
              color="neutral"
              variant="ghost"
              size="xs"
              class="rounded-none"
              aria-label="Reply to message"
              @click="startReply(msg)"
            />

            <UButton
              v-if="isMyMessage(msg) && !msg.isDeleted"
              icon="i-heroicons-trash"
              color="error"
              variant="ghost"
              size="xs"
              class="rounded-none"
              aria-label="Delete message"
              @click="emit('delete', msg.id)"
            />

            <UDropdownMenu
              :items="getDropdownItems(msg.id)"
              :ui="{ content: 'rounded-none' }"
              @update:open="handleDropdownOpenChange(msg.id, $event)"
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

          <!-- Right-Click Context Menu -->
          <UContextMenu
            :items="getContextItems(msg.id)"
            :ui="{ content: 'rounded-none' }"
          >
            <div
              class="px-4 py-2.5 rounded-none text-sm border select-text"
              :class="[
                isMyMessage(msg)
                  ? 'bg-primary text-white border-primary'
                  : 'bg-elevated/60 text-highlighted border-default'
              ]"
              @touchstart.passive="handleTouchStart($event, msg)"
              @touchmove.passive="handleTouchMove"
              @touchend="handleTouchEnd"
              @touchcancel="handleTouchEnd"
            >
              <!-- Reply Quote (Clickable to jump to original) -->
              <button
                v-if="msg.replyTo"
                type="button"
                class="w-full mb-2 px-2.5 py-1.5 rounded-none text-xs border-l-2 text-left block hover:opacity-85 transition-opacity"
                :class="[
                  isMyMessage(msg)
                    ? 'bg-black/20 border-white text-white/95'
                    : 'bg-default border-primary text-muted'
                ]"
                @click="scrollToMessage(msg.replyTo.id)"
              >
                <span class="font-bold">@{{ msg.replyTo.senderName }}</span>: {{ msg.replyTo.content }}
              </button>

              <!-- Message Text with @mention Highlighting -->
              <p
                v-if="msg.content"
                class="whitespace-pre-wrap break-words leading-relaxed text-left"
                :class="[msg.isDeleted ? 'italic opacity-70' : '']"
              >
                <template v-if="!msg.isDeleted">
                  <template
                    v-for="(seg, sIdx) in parseMentionSegments(msg.content)"
                    :key="sIdx"
                  >
                    <span
                      v-if="seg.mentionType === 'self' || seg.mentionType === 'all'"
                      class="px-1 py-0.5 font-mono text-xs font-bold"
                      :class="isMyMessage(msg) ? 'bg-black/25 text-white' : 'bg-warning/20 text-warning'"
                    >{{ seg.text }}</span>
                    <span
                      v-else-if="seg.mentionType === 'other'"
                      class="font-mono text-xs font-semibold underline decoration-dotted"
                    >{{ seg.text }}</span>
                    <template v-else>
                      {{ seg.text }}
                    </template>
                  </template>
                </template>
                <template v-else>
                  {{ msg.content }}
                </template>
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
          </UContextMenu>
        </div>
      </div>
    </article>

    <!-- Touch Long-Press Action Modal -->
    <UModal
      :open="Boolean(touchSheetMessage)"
      :title="touchSheetMessage ? `@${touchSheetMessage.senderName}` : 'Message Actions'"
      :description="touchSheetMessage?.content?.slice(0, 80) || 'Choose an action'"
      :ui="{ content: 'rounded-none' }"
      @update:open="(val) => { if (!val) touchSheetMessage = null }"
    >
      <template #body>
        <div
          v-if="touchSheetMessage"
          class="divide-y divide-default border border-default"
        >
          <div
            v-for="(group, gIdx) in getContextItems(touchSheetMessage.id)"
            :key="gIdx"
            class="divide-y divide-default"
          >
            <button
              v-for="(item, iIdx) in group"
              :key="iIdx"
              type="button"
              class="w-full flex items-center gap-3 px-4 py-3 text-left text-sm font-medium hover:bg-elevated active:bg-elevated transition-colors"
              :class="item.color === 'error' ? 'text-error' : 'text-highlighted'"
              @click="handleTouchSheetSelect(item)"
            >
              <UIcon
                v-if="item.icon"
                :name="item.icon"
                class="w-4 h-4 flex-shrink-0"
              />
              <span>{{ item.label }}</span>
            </button>
          </div>
        </div>
      </template>
    </UModal>
  </div>
</template>
