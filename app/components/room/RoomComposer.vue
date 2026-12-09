<!-- app/components/room/RoomComposer.vue -->
<script setup lang="ts">
import { useDropZone } from '@vueuse/core'
import type { ReplyTarget } from '~/types/chat'
import { formatBytes, getFileIcon } from '~/utils/file'

const props = defineProps<{
  roomSlug: string
  activeDmUsername?: string
  replyingTo: ReplyTarget | null
  typingUsernames: string[]
}>()

const emit = defineEmits<{
  (e: 'send-text', content: string): Promise<void> | void
  (e: 'send-files', payload: { files: File[], caption: string, isFolder: boolean }): Promise<void> | void
  (e: 'cancel-reply'): void
  (e: 'typing', isTyping: boolean): void
}>()

const dropZoneRef = ref<HTMLElement | null>(null)
const textInput = ref('')
const fileInput = ref<HTMLInputElement | null>(null)
const folderInput = ref<HTMLInputElement | null>(null)
const stagedFiles = ref<File[]>([])
const isFolderUpload = ref(false)
const isSending = ref(false)

let typingTimer: ReturnType<typeof setTimeout> | null = null
let lastTypingSentAt = 0
const isTypingActive = ref(false)

const { isOverDropZone } = useDropZone(dropZoneRef, {
  onDrop(files) {
    if (!files || files.length === 0)
      return
    isFolderUpload.value = files.some(f => Boolean(f.webkitRelativePath && f.webkitRelativePath.includes('/')))
    stagedFiles.value.push(...files)
  }
})

const typingIndicatorText = computed(() => {
  if (props.typingUsernames.length === 0)
    return ''
  if (props.typingUsernames.length === 1)
    return `${props.typingUsernames[0]} is typing`
  if (props.typingUsernames.length === 2)
    return `${props.typingUsernames[0]} and ${props.typingUsernames[1]} are typing`
  return `${props.typingUsernames.length} people are typing`
})

function stopTyping() {
  if (typingTimer) {
    clearTimeout(typingTimer)
    typingTimer = null
  }
  if (isTypingActive.value) {
    isTypingActive.value = false
    lastTypingSentAt = 0
    emit('typing', false)
  }
}

function handleComposerInput() {
  if (!textInput.value.trim()) {
    stopTyping()
    return
  }

  const now = Date.now()
  if (!isTypingActive.value || now - lastTypingSentAt > 1500) {
    isTypingActive.value = true
    lastTypingSentAt = now
    emit('typing', true)
  }

  if (typingTimer)
    clearTimeout(typingTimer)

  typingTimer = setTimeout(() => {
    stopTyping()
  }, 2200)
}

function handleFileChange(event: Event) {
  const target = event.target as HTMLInputElement
  if (!target.files || target.files.length === 0)
    return

  const rawFiles = Array.from(target.files)
  isFolderUpload.value = rawFiles.some(f => Boolean(f.webkitRelativePath && f.webkitRelativePath.includes('/')))
  stagedFiles.value.push(...rawFiles)
  target.value = ''
}

function removeStagedFile(index: number) {
  stagedFiles.value.splice(index, 1)
  if (stagedFiles.value.length === 0) {
    isFolderUpload.value = false
  }
}

function clearStagedFiles() {
  stagedFiles.value = []
  isFolderUpload.value = false
}

async function handleComposerSubmit() {
  if (isSending.value)
    return

  const caption = textInput.value.trim()
  const hasFiles = stagedFiles.value.length > 0

  if (!hasFiles && !caption)
    return

  stopTyping()

  isSending.value = true
  try {
    if (hasFiles) {
      const filesToSend = [...stagedFiles.value]
      const folderFlag = isFolderUpload.value
      clearStagedFiles()
      await emit('send-files', { files: filesToSend, caption, isFolder: folderFlag })
    } else {
      await emit('send-text', caption)
    }
    textInput.value = ''
  } finally {
    isSending.value = false
  }
}

onBeforeUnmount(() => {
  stopTyping()
})
</script>

<template>
  <div
    ref="dropZoneRef"
    class="flex-shrink-0 relative"
  >
    <!-- Drag-and-Drop Overlay -->
    <div
      v-if="isOverDropZone"
      class="absolute inset-0 z-20 bg-primary/10 border-2 border-dashed border-primary flex items-center justify-center pointer-events-none"
    >
      <span class="px-3 py-1.5 bg-default border border-primary text-xs font-mono font-bold text-primary">
        Drop files to attach
      </span>
    </div>

    <!-- Animated Typing Indicator -->
    <div
      v-if="typingUsernames.length > 0"
      aria-live="polite"
      class="px-4 sm:px-6 py-1.5 text-xs font-mono text-primary flex items-center gap-2 bg-elevated/40 border-t border-default"
    >
      <span
        class="inline-flex items-center gap-1"
        aria-hidden="true"
      >
        <span class="w-1.5 h-1.5 bg-primary animate-bounce [animation-delay:-0.3s]" />
        <span class="w-1.5 h-1.5 bg-primary animate-bounce [animation-delay:-0.15s]" />
        <span class="w-1.5 h-1.5 bg-primary animate-bounce" />
      </span>
      <span>{{ typingIndicatorText }}...</span>
    </div>

    <!-- Composer Area -->
    <div class="p-3 sm:px-6 sm:py-4 bg-default border-t border-default space-y-2.5">
      <!-- Reply Banner -->
      <div
        v-if="replyingTo"
        class="flex items-center justify-between bg-elevated px-3 py-2 rounded-none border border-default border-l-4 border-l-primary"
      >
        <div class="flex items-center gap-2 text-xs truncate">
          <UIcon
            name="i-heroicons-arrow-uturn-left"
            class="w-3.5 h-3.5 text-primary flex-shrink-0"
          />
          <span class="text-muted">Replying to</span>
          <span class="font-bold text-highlighted">@{{ replyingTo.senderName }}</span>
          <span class="text-muted truncate max-w-xs">"{{ replyingTo.content }}"</span>
        </div>
        <UButton
          icon="i-heroicons-x-mark"
          color="neutral"
          variant="ghost"
          size="xs"
          class="rounded-none"
          aria-label="Cancel reply"
          @click="emit('cancel-reply')"
        />
      </div>

      <!-- Hidden File & Folder Inputs -->
      <input
        ref="fileInput"
        type="file"
        multiple
        class="hidden"
        @change="handleFileChange"
      >
      <input
        ref="folderInput"
        type="file"
        webkitdirectory
        directory
        multiple
        class="hidden"
        @change="handleFileChange"
      >

      <!-- Staged Files Bento List -->
      <div
        v-if="stagedFiles.length > 0"
        class="border border-default bg-elevated/40 divide-y divide-default"
      >
        <div class="flex items-center justify-between px-3 py-1.5">
          <span class="text-xs font-mono font-bold text-highlighted flex items-center gap-1.5">
            <UIcon
              :name="isFolderUpload ? 'i-heroicons-folder' : 'i-heroicons-paper-clip'"
              class="w-3.5 h-3.5 text-primary"
            />
            {{ isFolderUpload ? `Folder (${stagedFiles.length} files)` : `${stagedFiles.length} file(s) attached` }}
          </span>
          <UButton
            icon="i-heroicons-x-mark"
            color="neutral"
            variant="ghost"
            size="xs"
            class="rounded-none font-mono"
            label="Clear"
            @click="clearStagedFiles"
          />
        </div>

        <div class="max-h-32 overflow-y-auto divide-y divide-default">
          <div
            v-for="(file, idx) in stagedFiles"
            :key="idx"
            class="flex items-center justify-between gap-2 px-3 py-1.5 bg-default text-xs"
          >
            <div class="flex items-center gap-2 min-w-0 flex-1">
              <UIcon
                :name="getFileIcon(file.name, file.type)"
                class="w-4 h-4 text-primary flex-shrink-0"
              />
              <span class="truncate font-medium text-highlighted">{{ file.webkitRelativePath || file.name }}</span>
              <span class="font-mono text-muted text-[11px] flex-shrink-0">({{ formatBytes(file.size) }})</span>
            </div>

            <UButton
              icon="i-heroicons-x-mark"
              color="neutral"
              variant="ghost"
              size="xs"
              class="rounded-none"
              :aria-label="`Remove ${file.name}`"
              @click="removeStagedFile(idx)"
            />
          </div>
        </div>
      </div>

      <!-- Input Bar -->
      <form
        class="flex items-center gap-1 bg-elevated/40 border border-default focus-within:border-primary rounded-none px-2 py-1"
        @submit.prevent="handleComposerSubmit"
      >
        <UButton
          icon="i-heroicons-document-plus"
          color="neutral"
          variant="ghost"
          size="sm"
          class="rounded-none"
          aria-label="Attach files"
          @click="fileInput?.click()"
        />

        <UButton
          icon="i-heroicons-folder-plus"
          color="neutral"
          variant="ghost"
          size="sm"
          class="rounded-none"
          aria-label="Attach folder"
          @click="folderInput?.click()"
        />

        <input
          v-model="textInput"
          type="text"
          :placeholder="
            activeDmUsername
              ? `Direct message to @${activeDmUsername}...`
              : `Message #${roomSlug}...`
          "
          :aria-label="activeDmUsername ? `Direct message to ${activeDmUsername}` : `Message ${roomSlug}`"
          class="flex-1 bg-transparent border-none focus:outline-none focus:ring-0 px-2 py-2 text-highlighted placeholder:text-muted text-sm"
          autocomplete="off"
          @input="handleComposerInput"
          @blur="stopTyping"
        >

        <UButton
          type="submit"
          icon="i-heroicons-paper-airplane"
          color="primary"
          variant="solid"
          size="sm"
          class="rounded-none font-mono"
          :disabled="!textInput.trim() && stagedFiles.length === 0"
          :loading="isSending"
        >
          Send
        </UButton>
      </form>
    </div>
  </div>
</template>
