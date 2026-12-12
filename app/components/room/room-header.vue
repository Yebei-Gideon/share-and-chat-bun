<!-- app/components/room/RoomHeader.vue -->
<script setup lang="ts">
import { useClipboard } from '@vueuse/core';

import type { User } from '~/types/chat';

const props = defineProps<{
  roomSlug: string;
  activeDmPeer: User | null;
  isHost: boolean;
  roomLocked: boolean;
  admissionState: 'connecting' | 'waiting-approval' | 'admitted' | 'denied' | 'kicked';
  connectedPeersCount: number;
  pendingKnocksCount: number;
}>();

const emit = defineEmits<{
  (e: 'exit-dm'): void;
  (e: 'open-security'): void;
  (e: 'open-mod'): void;
}>();

const toast = useToast();
const requestUrl = useRequestURL();
const { copy, copied } = useClipboard();

async function copyInviteLink() {
  const url = `${requestUrl.origin}/room/${props.roomSlug}`;
  await copy(url);
  toast.add({
    title: 'Invite link copied',
    description: url,
    icon: 'i-heroicons-clipboard-document-check',
    color: 'primary',
  });
}
</script>

<template>
  <UDashboardNavbar
    class="rounded-none border-b border-default bg-default px-3 sm:px-4 h-14"
    :ui="{
      left: 'gap-2 min-w-0',
      right: 'gap-1.5',
    }"
  >
    <template #leading>
      <UDashboardSidebarCollapse class="rounded-none" />

      <div class="flex items-center gap-2 min-w-0">
        <!-- Direct Message Header -->
        <template v-if="activeDmPeer">
          <UButton
            icon="i-heroicons-arrow-left"
            color="neutral"
            variant="ghost"
            size="xs"
            class="rounded-none"
            aria-label="Back to room chat"
            @click="emit('exit-dm')"
          />
          <UChip
            color="success"
            position="bottom-right"
            inset
          >
            <UAvatar
              :alt="activeDmPeer.username"
              :src="activeDmPeer.avatarUrl"
              size="xs"
              class="rounded-none"
            />
          </UChip>
          <span class="font-bold text-sm text-highlighted truncate">
            {{ activeDmPeer.username }}
          </span>
          <UBadge
            color="secondary"
            variant="subtle"
            size="xs"
            icon="i-heroicons-lock-closed"
            class="rounded-none font-mono"
          >
            Direct Message
          </UBadge>
        </template>

        <!-- Room Header -->
        <template v-else>
          <div class="p-1.5 border border-default bg-elevated text-primary flex-shrink-0">
            <UIcon
              :name="roomLocked ? 'i-heroicons-lock-closed' : 'i-heroicons-hashtag'"
              class="w-4 h-4"
            />
          </div>
          <span class="font-bold text-sm text-highlighted truncate">
            {{ roomSlug }}
          </span>
          <UBadge
            v-if="isHost"
            color="primary"
            variant="subtle"
            size="xs"
            class="rounded-none font-mono"
          >
            Host
          </UBadge>
          <UBadge
            v-if="roomLocked"
            color="warning"
            variant="subtle"
            size="xs"
            class="rounded-none font-mono"
          >
            Locked
          </UBadge>
        </template>
      </div>
    </template>

    <template #right>
      <div
        v-if="admissionState === 'admitted'"
        class="flex items-center gap-1.5"
      >
        <UButton
          icon="i-heroicons-finger-print"
          color="success"
          variant="soft"
          size="xs"
          class="rounded-none font-mono"
          aria-label="View encryption key fingerprints"
          @click="emit('open-security')"
        >
          <span class="hidden sm:inline">{{ connectedPeersCount }} Online</span>
        </UButton>

        <UButton
          :icon="copied ? 'i-heroicons-check' : 'i-heroicons-link'"
          color="neutral"
          variant="outline"
          size="xs"
          class="rounded-none font-mono"
          aria-label="Copy room invite link"
          @click="copyInviteLink"
        >
          <span class="hidden md:inline">{{ copied ? 'Copied' : 'Copy Link' }}</span>
        </UButton>

        <UChip
          v-if="isHost"
          :show="pendingKnocksCount > 0"
          :text="pendingKnocksCount"
          color="primary"
          size="md"
        >
          <UButton
            icon="i-heroicons-shield-exclamation"
            color="primary"
            variant="soft"
            size="xs"
            class="rounded-none font-mono"
            aria-label="Open room settings"
            @click="emit('open-mod')"
          >
            <span class="hidden md:inline">Manage</span>
          </UButton>
        </UChip>

        <USeparator
          orientation="vertical"
          class="h-5 mx-1"
        />
        <UColorModeButton class="rounded-none" />
      </div>

      <div v-else>
        <UColorModeButton class="rounded-none" />
      </div>
    </template>
  </UDashboardNavbar>
</template>
