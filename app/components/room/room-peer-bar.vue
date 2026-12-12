<!-- app/components/room/RoomPeerBar.vue -->
<script setup lang="ts">
import { useClipboard } from '@vueuse/core';

import type { ContextMenuItem } from '@nuxt/ui';
import type { User } from '~/types/chat';

const props = defineProps<{
  roomSlug: string;
  peers: User[];
  activeDmPeer: User | null;
  isHost?: boolean;
  typingUsernames?: string[];
}>();

const emit = defineEmits<{
  (e: 'select', peer: User | null): void;
  (e: 'kick-peer', userId: string): void;
}>();

const toast = useToast();
const { copy } = useClipboard();

function isPeerTyping(username: string): boolean {
  return Boolean(props.typingUsernames?.includes(username));
}

function getPeerMenuItems(peer: User): ContextMenuItem[][] {
  const groups: ContextMenuItem[][] = [
    [
      {
        label: props.activeDmPeer?.id === peer.id
          ? 'Return to Room Chat'
          : `Direct Message @${peer.username}`,
        icon: 'i-heroicons-lock-closed',
        onSelect: () => emit('select', props.activeDmPeer?.id === peer.id
          ? null
          : peer),
      },
      {
        label: 'Copy Key Fingerprint',
        icon: 'i-heroicons-finger-print',
        disabled: !peer.safetyFingerprint,
        onSelect: async () => {
          if (!peer.safetyFingerprint)
            return;
          await copy(peer.safetyFingerprint);
          toast.add({
            title: 'Key fingerprint copied',
            description: peer.safetyFingerprint,
            icon: 'i-heroicons-clipboard-document-check',
            color: 'success',
          });
        },
      },
    ],
  ];

  if (props.isHost) {
    groups.push([
      {
        label: `Remove ${peer.username}`,
        icon: 'i-heroicons-no-symbol',
        color: 'error',
        onSelect: () => emit('kick-peer', peer.id),
      },
    ]);
  }

  return groups;
}
</script>

<template>
  <nav
    v-if="peers.length > 0"
    aria-label="Connected users"
    class="px-4 sm:px-6 py-2 bg-elevated/30 border-b border-default flex items-center gap-2 overflow-x-auto flex-shrink-0"
  >
    <span class="text-[11px] font-mono font-bold uppercase tracking-wider text-muted flex-shrink-0">
      Connected:
    </span>

    <UButton
      size="xs"
      :color="!activeDmPeer ? 'primary' : 'neutral'"
      :variant="!activeDmPeer ? 'solid' : 'outline'"
      icon="i-heroicons-user-group"
      class="rounded-none font-mono flex-shrink-0"
      @click="emit('select', null)"
    >
      #{{ roomSlug }}
    </UButton>

    <UContextMenu
      v-for="peer in peers"
      :key="peer.id"
      :items="getPeerMenuItems(peer)"
      :ui="{ content: 'rounded-none' }"
    >
      <div class="inline-flex items-center flex-shrink-0">
        <UButton
          size="xs"
          :color="activeDmPeer?.id === peer.id ? 'secondary' : 'neutral'"
          :variant="activeDmPeer?.id === peer.id ? 'solid' : 'outline'"
          class="rounded-none"
          @click="emit('select', peer)"
        >
          <template #leading>
            <UAvatar
              :src="peer.avatarUrl"
              :alt="peer.username"
              size="3xs"
              class="rounded-none"
            />
          </template>
          <span>{{ peer.username }}</span>
          <span
            v-if="isPeerTyping(peer.username)"
            class="ml-1 inline-flex items-center gap-0.5"
            aria-label="Typing"
          >
            <span class="w-1 h-1 bg-current animate-bounce [animation-delay:-0.3s]" />
            <span class="w-1 h-1 bg-current animate-bounce [animation-delay:-0.15s]" />
            <span class="w-1 h-1 bg-current animate-bounce" />
          </span>
        </UButton>

        <UDropdownMenu
          :items="getPeerMenuItems(peer)"
          :ui="{ content: 'rounded-none' }"
        >
          <UButton
            icon="i-heroicons-ellipsis-vertical"
            :color="activeDmPeer?.id === peer.id ? 'secondary' : 'neutral'"
            :variant="activeDmPeer?.id === peer.id ? 'soft' : 'outline'"
            size="xs"
            class="rounded-none border-l-0 px-1"
            :aria-label="`Actions for ${peer.username}`"
          />
        </UDropdownMenu>
      </div>
    </UContextMenu>
  </nav>
</template>
