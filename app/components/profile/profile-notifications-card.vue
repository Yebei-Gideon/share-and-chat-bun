<!-- app/components/profile/ProfileNotificationsCard.vue -->
<script setup lang="ts">
import { playNotificationSound, unlockNotificationAudio } from '~/utils/notifications';

import type { SavedRoom } from '~/types/chat';

defineProps<{
  username: string;
  savedRooms: SavedRoom[];
}>();

const toast = useToast();
const {
  isGlobalMuted,
  mutedChannels,
  permission,
  isSupported,
  ensurePermissions,
  isChannelMuted,
  toggleChannelMuted,
  unmuteAllChannels,
} = useNotificationPrefs();

async function handleRequestBrowserNotifPermission() {
  unlockNotificationAudio();
  const granted = await ensurePermissions();
  if (granted || permission.value === 'granted') {
    playNotificationSound('mention-user');
    toast.add({
      title: 'Browser notifications enabled',
      description: 'You will receive desktop popups and sound chimes for @mentions and replies.',
      icon: 'i-heroicons-bell-alert',
      color: 'success',
    });
  } else if (permission.value === 'denied') {
    toast.add({
      title: 'Notifications blocked by browser',
      description: 'Allow notifications in your browser address bar site settings and reload.',
      icon: 'i-heroicons-exclamation-triangle',
      color: 'warning',
    });
  }
}

function handleToggleGlobalMute(muted: boolean) {
  isGlobalMuted.value = muted;
  if (!muted) {
    unlockNotificationAudio();
    playNotificationSound('mention-user');
  }
  toast.add({
    title: muted ? 'All channel notifications muted' : 'Notifications enabled across channels',
    icon: muted ? 'i-heroicons-bell-slash' : 'i-heroicons-bell',
    color: 'neutral',
  });
}

function handleToggleSpecificChannel(roomId: string) {
  const nextMuted = toggleChannelMuted(roomId);
  if (!nextMuted && !isGlobalMuted.value) {
    unlockNotificationAudio();
  }
}

function handleEnableAllSpecificChannels() {
  unmuteAllChannels();
  unlockNotificationAudio();
  playNotificationSound('mention-all');
  toast.add({
    title: 'Notifications enabled for all channels',
    icon: 'i-heroicons-bell-alert',
    color: 'success',
  });
}

function handleTestSound() {
  unlockNotificationAudio();
  playNotificationSound('mention-all');
}
</script>

<template>
  <section
    aria-labelledby="notifications-heading"
    class="border border-default bg-default divide-y divide-default"
  >
    <div class="px-5 py-4 bg-elevated/30 flex flex-wrap items-center justify-between gap-3">
      <div>
        <span class="text-[10px] font-mono font-bold uppercase tracking-widest text-warning block">
          @all • @{{ username }} • Replies • DMs
        </span>
        <h2
          id="notifications-heading"
          class="text-base font-bold text-highlighted"
        >
          Channel Notification Preferences
        </h2>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <UButton
          icon="i-heroicons-speaker-wave"
          color="neutral"
          variant="outline"
          size="xs"
          class="rounded-none font-mono"
          :disabled="isGlobalMuted"
          @click="handleTestSound"
        >
          Test Chime
        </UButton>

        <UButton
          v-if="isSupported && permission !== 'granted'"
          icon="i-heroicons-bell-alert"
          color="primary"
          variant="solid"
          size="xs"
          class="rounded-none font-mono"
          @click="handleRequestBrowserNotifPermission"
        >
          Allow Desktop Popups
        </UButton>

        <UBadge
          v-else-if="isSupported && permission === 'granted'"
          color="success"
          variant="subtle"
          size="xs"
          icon="i-heroicons-check-circle"
          class="rounded-none font-mono"
        >
          Desktop Popups Allowed
        </UBadge>
      </div>
    </div>

    <div class="p-5 space-y-5">
      <!-- Global All-Channels Master Toggle -->
      <div class="p-4 border border-default bg-elevated/20 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div class="space-y-1">
          <p class="text-sm font-bold text-highlighted">
            All Channels Notifications
          </p>
          <p class="text-xs text-muted">
            Play chimes and show alerts when someone mentions <span class="font-mono text-highlighted">@all</span>, <span class="font-mono text-highlighted">@{{ username }}</span>, replies to your messages, or sends a DM.
          </p>
        </div>

        <div class="flex items-center gap-2 flex-shrink-0">
          <UButton
            size="xs"
            :color="!isGlobalMuted ? 'primary' : 'neutral'"
            :variant="!isGlobalMuted ? 'solid' : 'outline'"
            icon="i-heroicons-bell"
            class="rounded-none font-mono"
            @click="handleToggleGlobalMute(false)"
          >
            Enabled
          </UButton>
          <UButton
            size="xs"
            :color="isGlobalMuted ? 'error' : 'neutral'"
            :variant="isGlobalMuted ? 'solid' : 'outline'"
            icon="i-heroicons-bell-slash"
            class="rounded-none font-mono"
            @click="handleToggleGlobalMute(true)"
          >
            Mute All
          </UButton>
        </div>
      </div>

      <!-- Per-Channel Notification Overrides -->
      <div class="space-y-3">
        <div class="flex items-center justify-between">
          <span class="text-xs font-mono font-bold uppercase tracking-wider text-muted">
            Specific Channel Rules ({{ savedRooms.length }})
          </span>
          <UButton
            v-if="mutedChannels.length > 0 || isGlobalMuted"
            size="xs"
            color="primary"
            variant="ghost"
            class="rounded-none font-mono"
            @click="handleEnableAllSpecificChannels"
          >
            Unmute All Channels
          </UButton>
        </div>

        <div
          v-if="savedRooms.length === 0"
          class="p-4 border border-dashed border-default text-xs text-muted text-center"
        >
          No saved channels yet. Join or create a channel to customize per-channel alerts.
        </div>

        <div
          v-else
          class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5"
        >
          <div
            v-for="room in savedRooms"
            :key="room.id"
            class="p-3 border border-default bg-default flex items-center justify-between gap-3"
          >
            <div class="min-w-0">
              <p class="font-mono text-xs font-bold text-highlighted truncate">
                #{{ room.name }}
              </p>
              <p class="text-[11px] font-mono text-muted">
                {{ isGlobalMuted || isChannelMuted(room.id) ? 'Muted' : 'Alerts Active' }}
              </p>
            </div>

            <UButton
              size="xs"
              :color="isGlobalMuted || isChannelMuted(room.id) ? 'neutral' : 'primary'"
              :variant="isGlobalMuted || isChannelMuted(room.id) ? 'outline' : 'soft'"
              :icon="isGlobalMuted || isChannelMuted(room.id) ? 'i-heroicons-bell-slash' : 'i-heroicons-bell'"
              class="rounded-none font-mono flex-shrink-0"
              :disabled="isGlobalMuted"
              @click="handleToggleSpecificChannel(room.id)"
            >
              {{ isChannelMuted(room.id) ? 'Unmute' : 'Active' }}
            </UButton>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>
