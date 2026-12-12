<!-- app/pages/index.vue -->
<script setup lang="ts">
import { formatTimeAgo, useActiveElement, useClipboard, useMagicKeys, whenever } from '@vueuse/core';

import { formatBytes } from '~/utils/file';
import { AVATAR_PROVIDERS, fetchRandomUsername } from '~/utils/identity';
import {
  getOrCreateUserProfile,
  getSavedRooms,
  updateUserProfile,
  upsertSavedRoom,
} from '~/utils/storage';

import type { SavedRoom, User } from '~/types/chat';

definePageMeta({
  layout: 'default',
});

const router = useRouter();
const toast = useToast();
const requestUrl = useRequestURL();

const currentUser = useState<User>('p2p_user', () => getOrCreateUserProfile());
const savedRooms = useState<SavedRoom[]>('p2p_rooms', () => getSavedRooms());
const vaultStats = useState('p2p_vault_stats', () => ({ usedBytes: 0, quotaBytes: 0 }));

const joinState = reactive({
  slug: '',
});

const createState = reactive({
  slug: '',
  accessMode: 'approval' as 'approval' | 'open',
});

const joinInputContainerRef = ref<HTMLElement | null>(null);
const isShufflingIdentity = ref(false);

const { copy, copied } = useClipboard();
const copiedRoomId = ref<string | null>(null);

const activeElement = useActiveElement();
const keys = useMagicKeys();

const isInputFocused = computed(() => {
  const tag = activeElement.value?.tagName.toLowerCase();
  return tag === 'input' || tag === 'textarea' || activeElement.value?.isContentEditable;
});

if (keys['/']) {
  whenever(keys['/'], () => {
    if (isInputFocused.value)
      return;
    joinInputContainerRef.value?.querySelector('input')?.focus();
  });
}

const sanitizedJoinPreview = computed(() =>
  joinState.slug
    .trim()
    .replace(/^.*\/room\//, '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-|-$/g, ''));

const sanitizedCreatePreview = computed(() =>
  createState.slug
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-|-$/g, ''));

const storagePercent = computed(() => {
  if (!vaultStats.value.quotaBytes)
    return 0;
  return Math.min(100, Math.round((vaultStats.value.usedBytes / vaultStats.value.quotaBytes) * 100));
});

async function handleQuickShuffleIdentity() {
  isShufflingIdentity.value = true;
  try {
    const { username, source } = await fetchRandomUsername();
    const provider = AVATAR_PROVIDERS[Math.floor(Math.random() * AVATAR_PROVIDERS.length)] ?? AVATAR_PROVIDERS[0]!;
    const avatarUrl = provider.buildUrl(username, currentUser.value.avatarColor);
    currentUser.value = updateUserProfile({ username, avatarUrl });
    toast.add({
      title: `Identity updated: ${username}`,
      description: `${provider.label} • ${source}`,
      icon: 'i-heroicons-sparkles',
      color: 'primary',
    });
  } finally {
    isShufflingIdentity.value = false;
  }
}

function handleJoinRoom() {
  const clean = sanitizedJoinPreview.value;
  if (!clean)
    return;
  router.push(`/room/${clean}`);
}

function handleQuickCreate() {
  const clean = sanitizedCreatePreview.value;
  if (!clean)
    return;

  savedRooms.value = upsertSavedRoom({
    id: clean,
    name: clean,
    role: 'host',
    accessMode: createState.accessMode,
    joinedAt: Date.now(),
  });

  router.push(`/room/${clean}?host=1&mode=${createState.accessMode}`);
}

async function copyRoomInvite(roomId: string) {
  const url = `${requestUrl.origin}/room/${roomId}`;
  await copy(url);
  copiedRoomId.value = roomId;
  toast.add({
    title: 'Invite link copied',
    description: url,
    icon: 'i-heroicons-clipboard-document-check',
    color: 'primary',
  });
}

function formatJoinedAgo(timestamp: number) {
  return formatTimeAgo(new Date(timestamp));
}
</script>

<template>
  <div class="max-w-7xl mx-auto py-8 sm:py-12 px-4 sm:px-6 lg:px-8 space-y-10">
    <!-- Primary Grid -->
    <section
      aria-label="CipherShare Workspace"
      class="grid grid-cols-1 md:grid-cols-6 lg:grid-cols-12 border-t border-l border-default bg-default"
    >
      <!-- Overview -->
      <div class="md:col-span-6 lg:col-span-8 p-6 sm:p-10 border-r border-b border-default flex flex-col justify-between gap-8 bg-default">
        <div class="space-y-4">
          <div class="flex flex-wrap items-center gap-2">
            <UBadge
              color="primary"
              variant="solid"
              size="sm"
              icon="i-heroicons-lock-closed"
              class="rounded-none font-mono uppercase tracking-wider"
            >
              End-to-End Encrypted
            </UBadge>
            <UBadge
              color="neutral"
              variant="outline"
              size="sm"
              class="rounded-none font-mono"
            >
              Browser-to-Browser
            </UBadge>
          </div>

          <h1 class="text-3xl sm:text-4xl lg:text-5xl font-extrabold text-highlighted tracking-tight leading-[1.1]">
            Direct File Sharing and Private Chat.
          </h1>

          <p class="text-sm sm:text-base text-muted max-w-2xl leading-relaxed">
            Send files, folders, and encrypted messages directly between browsers. Nothing is uploaded to a central server-your files and chat history stay on your device.
          </p>
        </div>

        <div class="flex flex-wrap items-center gap-3 pt-2">
          <UButton
            to="/room/general"
            icon="i-heroicons-hashtag"
            color="primary"
            size="lg"
            class="rounded-none font-bold px-6"
          >
            Join #general
          </UButton>

          <UButton
            to="/profile"
            icon="i-heroicons-user-circle"
            color="neutral"
            variant="outline"
            size="lg"
            class="rounded-none font-mono"
          >
            Customize Profile
          </UButton>

          <div class="hidden sm:flex items-center gap-2 px-3 py-2 border border-default bg-elevated/60 text-xs text-muted font-mono">
            <span>Quick Join:</span>
            <UKbd class="rounded-none">
              /
            </UKbd>
          </div>
        </div>
      </div>

      <!-- Profile & Local Storage -->
      <div class="md:col-span-6 lg:col-span-4 p-6 sm:p-8 border-r border-b border-default bg-elevated/30 flex flex-col justify-between gap-6">
        <div class="space-y-4">
          <div class="flex items-center justify-between">
            <span class="text-[11px] font-mono font-bold uppercase tracking-widest text-muted">
              Your Session
            </span>
            <span class="inline-flex items-center gap-1.5 text-xs font-mono text-success font-semibold">
              <span class="w-2 h-2 bg-success inline-block" />
              ONLINE
            </span>
          </div>

          <div class="p-4 border border-default bg-default space-y-3">
            <div class="flex items-center gap-3">
              <UAvatar
                :src="currentUser.avatarUrl"
                :alt="currentUser.username"
                size="md"
                class="rounded-none ring-1 ring-default"
              />
              <div class="min-w-0 flex-1">
                <p class="text-xs font-mono text-muted uppercase">
                  Display Name
                </p>
                <p class="text-sm font-bold text-highlighted truncate">
                  {{ currentUser.username }}
                </p>
              </div>
            </div>

            <div class="grid grid-cols-2 gap-1.5 pt-2 border-t border-default">
              <UButton
                to="/profile"
                icon="i-heroicons-pencil-square"
                color="primary"
                variant="soft"
                size="xs"
                block
                class="rounded-none font-mono"
              >
                Edit Profile
              </UButton>
              <UButton
                icon="i-heroicons-sparkles"
                color="secondary"
                variant="outline"
                size="xs"
                block
                class="rounded-none font-mono"
                :loading="isShufflingIdentity"
                @click="handleQuickShuffleIdentity"
              >
                Shuffle
              </UButton>
            </div>
          </div>
        </div>

        <div class="space-y-2.5 pt-2 border-t border-default">
          <div class="flex items-center justify-between text-xs font-mono">
            <span class="text-muted">LOCAL STORAGE</span>
            <span class="font-bold text-highlighted">{{ formatBytes(vaultStats.usedBytes) }}</span>
          </div>
          <UProgress
            :model-value="storagePercent"
            size="xs"
            color="primary"
            class="rounded-none"
            aria-label="Local browser storage usage"
          />
          <div class="flex items-center justify-between text-[11px] font-mono text-muted">
            <span>SAVED ROOMS: {{ savedRooms.length }}</span>
            <NuxtLink
              to="/profile#storage-heading"
              class="text-primary hover:underline font-semibold"
            >
              MANAGE VAULT →
            </NuxtLink>
          </div>
        </div>
      </div>

      <!-- Join Existing Room -->
      <div class="md:col-span-3 lg:col-span-6 p-6 sm:p-8 border-r border-b border-default bg-default flex flex-col justify-between gap-6">
        <div class="flex items-start justify-between gap-4">
          <div class="space-y-1">
            <div class="flex items-center gap-2">
              <UIcon
                name="i-heroicons-arrow-right-end-on-rectangle"
                class="w-5 h-5 text-secondary"
              />
              <h2 class="font-bold text-base text-highlighted tracking-tight">
                Join an Existing Room
              </h2>
            </div>
            <p class="text-xs text-muted">
              Paste an invite link or type a room name to connect.
            </p>
          </div>
          <span class="text-xs font-mono text-muted">01</span>
        </div>

        <UForm
          :state="joinState"
          class="space-y-4"
          @submit="handleJoinRoom"
        >
          <UFormField
            label="Invite Link or Room Name"
            name="slug"
          >
            <div ref="joinInputContainerRef">
              <UInput
                v-model="joinState.slug"
                placeholder="e.g. general or https://.../room/design"
                icon="i-heroicons-link"
                size="md"
                class="w-full"
                :ui="{ base: 'rounded-none' }"
              />
            </div>
          </UFormField>

          <div class="flex items-center justify-between gap-3">
            <span
              class="text-[11px] font-mono text-muted truncate"
              aria-live="polite"
            >
              {{ sanitizedJoinPreview ? `ROOM: #${sanitizedJoinPreview}` : 'ENTER ROOM NAME' }}
            </span>

            <UButton
              type="submit"
              color="secondary"
              variant="solid"
              size="md"
              class="rounded-none font-semibold"
              :disabled="!sanitizedJoinPreview"
            >
              Join Room
            </UButton>
          </div>
        </UForm>
      </div>

      <!-- Create Room -->
      <div class="md:col-span-3 lg:col-span-6 p-6 sm:p-8 border-r border-b border-default bg-default flex flex-col justify-between gap-6">
        <div class="flex items-start justify-between gap-4">
          <div class="space-y-1">
            <div class="flex items-center gap-2">
              <UIcon
                name="i-heroicons-shield-exclamation"
                class="w-5 h-5 text-primary"
              />
              <h2 class="font-bold text-base text-highlighted tracking-tight">
                Create a Private Room
              </h2>
            </div>
            <p class="text-xs text-muted">
              Start a room where you manage approvals, locks, and access.
            </p>
          </div>
          <span class="text-xs font-mono text-muted">02</span>
        </div>

        <UForm
          :state="createState"
          class="space-y-4"
          @submit="handleQuickCreate"
        >
          <UFormField
            label="New Room Name"
            name="slug"
          >
            <UInput
              v-model="createState.slug"
              placeholder="e.g. client-files"
              icon="i-heroicons-hashtag"
              size="md"
              class="w-full"
              :ui="{ base: 'rounded-none' }"
            />
          </UFormField>

          <div class="flex flex-wrap items-center justify-between gap-2">
            <UFieldGroup
              size="xs"
              aria-label="Room entry policy"
            >
              <UButton
                icon="i-heroicons-hand-raised"
                label="Approval Required"
                :color="createState.accessMode === 'approval' ? 'primary' : 'neutral'"
                :variant="createState.accessMode === 'approval' ? 'solid' : 'outline'"
                class="rounded-none"
                @click="createState.accessMode = 'approval'"
              />
              <UButton
                icon="i-heroicons-globe-alt"
                label="Open Link"
                :color="createState.accessMode === 'open' ? 'primary' : 'neutral'"
                :variant="createState.accessMode === 'open' ? 'solid' : 'outline'"
                class="rounded-none"
                @click="createState.accessMode = 'open'"
              />
            </UFieldGroup>

            <UButton
              type="submit"
              color="primary"
              size="md"
              class="rounded-none font-semibold"
              :disabled="!sanitizedCreatePreview"
            >
              Create Room
            </UButton>
          </div>
        </UForm>
      </div>

      <!-- How It Works -->
      <div class="md:col-span-2 lg:col-span-4 p-6 border-r border-b border-default bg-elevated/20 space-y-2">
        <div class="flex items-center gap-2 text-primary font-mono text-xs font-bold uppercase">
          <UIcon
            name="i-heroicons-key"
            class="w-4 h-4"
          />
          <span>Private Encryption Keys</span>
        </div>
        <p class="text-xs text-muted leading-relaxed">
          Your browser generates temporary encryption keys for each session so only people in the room can read messages.
        </p>
      </div>

      <div class="md:col-span-2 lg:col-span-4 p-6 border-r border-b border-default bg-elevated/20 space-y-2">
        <div class="flex items-center gap-2 text-secondary font-mono text-xs font-bold uppercase">
          <UIcon
            name="i-heroicons-arrows-right-left"
            class="w-4 h-4"
          />
          <span>Direct File &amp; Folder Transfers</span>
        </div>
        <p class="text-xs text-muted leading-relaxed">
          Files and folders are encrypted and sent directly between browsers without server upload size limits.
        </p>
      </div>

      <div class="md:col-span-2 lg:col-span-4 p-6 border-r border-b border-default bg-elevated/20 space-y-2">
        <div class="flex items-center gap-2 text-success font-mono text-xs font-bold uppercase">
          <UIcon
            name="i-heroicons-circle-stack"
            class="w-4 h-4"
          />
          <span>Saved Only on Your Device</span>
        </div>
        <p class="text-xs text-muted leading-relaxed">
          The server only helps browsers connect. Your messages, files, and folder archives stay in local browser storage.
        </p>
      </div>
    </section>

    <!-- Saved Rooms -->
    <section
      v-if="savedRooms.length > 0"
      aria-labelledby="saved-channels-heading"
      class="space-y-4"
    >
      <div class="flex items-center justify-between border-b border-default pb-3">
        <div class="flex items-center gap-2.5">
          <h2
            id="saved-channels-heading"
            class="text-xs font-mono font-bold uppercase tracking-widest text-highlighted"
          >
            Recent Rooms
          </h2>
          <UBadge
            color="primary"
            variant="subtle"
            size="xs"
            class="rounded-none font-mono"
          >
            {{ savedRooms.length }}
          </UBadge>
        </div>
        <span class="text-xs font-mono text-muted hidden sm:inline">
          SELECT A ROOM TO REJOIN
        </span>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 border-t border-l border-default">
        <div
          v-for="room in savedRooms"
          :key="room.id"
          class="group border-r border-b border-default bg-default hover:bg-elevated/60 transition-colors flex flex-col justify-between p-5 gap-4"
        >
          <div class="flex items-start justify-between gap-3">
            <ULink
              :to="`/room/${room.id}`"
              class="flex items-center gap-2.5 min-w-0 flex-1"
            >
              <div class="w-8 h-8 border border-default bg-elevated flex items-center justify-center flex-shrink-0 group-hover:border-primary transition-colors">
                <UIcon
                  :name="room.accessMode === 'approval' ? 'i-heroicons-lock-closed' : 'i-heroicons-hashtag'"
                  class="w-4 h-4 text-primary"
                />
              </div>
              <div class="min-w-0 text-left">
                <p class="font-bold text-sm text-highlighted truncate group-hover:text-primary transition-colors">
                  {{ room.name }}
                </p>
                <p class="text-[11px] font-mono text-muted">
                  {{ formatJoinedAgo(room.joinedAt) }}
                </p>
              </div>
            </ULink>

            <UBadge
              :color="room.role === 'host' ? 'primary' : 'neutral'"
              variant="subtle"
              size="xs"
              class="rounded-none font-mono uppercase"
            >
              {{ room.role === 'host' ? 'Host' : 'Member' }}
            </UBadge>
          </div>

          <div class="flex items-center justify-between pt-3 border-t border-default">
            <span class="text-[11px] font-mono text-muted uppercase">
              {{ room.accessMode === 'approval' ? 'Approval Required' : 'Open Link' }}
            </span>

            <div class="flex items-center gap-1">
              <UButton
                :icon="copied && copiedRoomId === room.id ? 'i-heroicons-check' : 'i-heroicons-link'"
                color="neutral"
                variant="ghost"
                size="xs"
                class="rounded-none"
                :aria-label="`Copy invite link for ${room.name}`"
                @click="copyRoomInvite(room.id)"
              />
              <UButton
                :to="`/room/${room.id}`"
                color="primary"
                variant="soft"
                size="xs"
                class="rounded-none font-mono"
              >
                Open
              </UButton>
            </div>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>
