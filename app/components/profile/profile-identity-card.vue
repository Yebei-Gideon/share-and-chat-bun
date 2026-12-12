<!-- app/components/profile/ProfileIdentityCard.vue -->
<script setup lang="ts">
import { useClipboard } from '@vueuse/core';

import {
  ACCENT_COLORS,
  AVATAR_PROVIDERS,
  buildFallbackAvatarDataUrl,
  fetchRandomUsername,
} from '~/utils/identity';

import type { User } from '~/types/chat';

const props = defineProps<{
  currentUser: User;
}>();

const emit = defineEmits<{
  (e: 'save', payload: {
    username: string;
    avatarColor: string;
    avatarUrl: string;
    updatePastLocalMessages: boolean;
  }): Promise<void> | void;
}>();

const toast = useToast();
const { copy, copied } = useClipboard();

const draftUsername = ref('');
const draftColor = ref('indigo');
const selectedProviderId = ref('dicebear-thumbs');
const avatarSeed = ref('');
const customAvatarUrl = ref('');
const useCustomUrl = ref(false);
const updatePastLocalMessages = ref(true);
const isGeneratingName = ref(false);
const avatarLoadError = ref(false);

function detectProviderFromUrl(url: string) {
  if (!url)
    return;
  if (url.includes('robohash.org')) {
    if (url.includes('set=set2'))
      selectedProviderId.value = 'robohash-monsters';
    else if (url.includes('set=set4'))
      selectedProviderId.value = 'robohash-cats';
    else
      selectedProviderId.value = 'robohash-robots';
    return;
  }
  if (url.includes('ui-avatars.com')) {
    selectedProviderId.value = 'ui-avatars';
    return;
  }
  const match = AVATAR_PROVIDERS.find(p =>
    p.category === 'DiceBear' && url.includes(`/${p.id.replace('dicebear-', '')}/`));
  if (match) {
    selectedProviderId.value = match.id;
  } else if (!url.includes('api.dicebear.com')) {
    useCustomUrl.value = true;
    customAvatarUrl.value = url;
  }
}

watch(
  () => props.currentUser,
  (profile) => {
    if (!profile?.id)
      return;
    if (!draftUsername.value) {
      draftUsername.value = profile.username;
      draftColor.value = profile.avatarColor || 'indigo';
      avatarSeed.value = profile.username;
      detectProviderFromUrl(profile.avatarUrl);
    }
  },
  { immediate: true },
);

watch([
  selectedProviderId,
  avatarSeed,
  customAvatarUrl,
  useCustomUrl,
], () => {
  avatarLoadError.value = false;
});

const activeProvider = computed(() =>
  AVATAR_PROVIDERS.find(p => p.id === selectedProviderId.value) ?? AVATAR_PROVIDERS[0]!);

const previewAvatarUrl = computed(() => {
  if (avatarLoadError.value) {
    return buildFallbackAvatarDataUrl(draftUsername.value || 'U', draftColor.value);
  }
  if (useCustomUrl.value && customAvatarUrl.value.trim()) {
    return customAvatarUrl.value.trim();
  }
  const seed = avatarSeed.value.trim() || draftUsername.value.trim() || 'seed';
  return activeProvider.value.buildUrl(seed, draftColor.value);
});

const hasUnsavedChanges = computed(() => {
  return (
    draftUsername.value.trim() !== props.currentUser.username
    || draftColor.value !== props.currentUser.avatarColor
    || previewAvatarUrl.value !== props.currentUser.avatarUrl
  );
});

async function handleGenerateRandomUsername() {
  isGeneratingName.value = true;
  try {
    const result = await fetchRandomUsername();
    draftUsername.value = result.username;
    if (!useCustomUrl.value) {
      avatarSeed.value = result.username;
    }
    toast.add({
      title: `Generated: ${result.username}`,
      description: `Source: ${result.source}`,
      icon: 'i-heroicons-sparkles',
      color: 'primary',
    });
  } finally {
    isGeneratingName.value = false;
  }
}

function handleRandomizeAvatarSeed() {
  useCustomUrl.value = false;
  avatarLoadError.value = false;
  avatarSeed.value = `${draftUsername.value || 'user'}-${Math.random().toString(36).slice(2, 8)}`;
}

function handleSave() {
  const cleanName = draftUsername.value.trim();
  if (!cleanName) {
    toast.add({
      title: 'Username required',
      description: 'Please enter a display name before saving.',
      icon: 'i-heroicons-exclamation-triangle',
      color: 'warning',
    });
    return;
  }

  emit('save', {
    username: cleanName,
    avatarColor: draftColor.value,
    avatarUrl: previewAvatarUrl.value,
    updatePastLocalMessages: updatePastLocalMessages.value,
  });
}
</script>

<template>
  <section
    aria-labelledby="profile-heading"
    class="border border-default bg-default divide-y divide-default"
  >
    <div class="px-5 py-4 bg-elevated/30 flex flex-wrap items-center justify-between gap-3">
      <div>
        <span class="text-[10px] font-mono font-bold uppercase tracking-widest text-primary block">
          Local Browser Identity
        </span>
        <h2
          id="profile-heading"
          class="text-base font-bold text-highlighted"
        >
          Customize Username &amp; Avatar
        </h2>
      </div>

      <div class="flex items-center gap-2">
        <UBadge
          v-if="hasUnsavedChanges"
          color="warning"
          variant="subtle"
          size="xs"
          class="rounded-none font-mono"
        >
          Unsaved Changes
        </UBadge>
        <UButton
          icon="i-heroicons-check"
          color="primary"
          variant="solid"
          size="sm"
          class="rounded-none font-mono"
          :disabled="!hasUnsavedChanges"
          @click="handleSave"
        >
          Save &amp; Apply Everywhere
        </UButton>
      </div>
    </div>

    <div class="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-default">
      <!-- Left: Live Identity Card -->
      <div class="lg:col-span-4 p-5 space-y-5 bg-elevated/10 flex flex-col justify-between">
        <div class="space-y-4">
          <div class="border border-default bg-default p-4 flex items-center gap-4">
            <img
              :src="previewAvatarUrl"
              :alt="draftUsername || 'Avatar preview'"
              class="w-20 h-20 object-cover border border-default bg-elevated flex-shrink-0"
              @error="avatarLoadError = true"
            >
            <div class="min-w-0 space-y-1">
              <span class="text-[10px] font-mono uppercase text-muted block">Live Preview</span>
              <p class="text-base font-extrabold text-highlighted truncate">
                {{ draftUsername || 'Anonymous' }}
              </p>
              <UBadge
                color="success"
                variant="subtle"
                size="xs"
                icon="i-heroicons-shield-check"
                class="rounded-none font-mono"
              >
                Instant P2P Sync
              </UBadge>
            </div>
          </div>

          <!-- Peer ID Box -->
          <div class="p-3 border border-default bg-default flex items-center justify-between gap-2">
            <div class="min-w-0">
              <span class="text-[10px] font-mono uppercase text-muted block">Persistent Local ID</span>
              <span class="font-mono text-xs text-highlighted truncate block">
                {{ currentUser.id || 'Initializing...' }}
              </span>
            </div>
            <UButton
              v-if="currentUser.id"
              :icon="copied ? 'i-heroicons-check' : 'i-heroicons-clipboard'"
              color="neutral"
              variant="outline"
              size="xs"
              class="rounded-none flex-shrink-0"
              aria-label="Copy user ID"
              @click="copy(currentUser.id)"
            />
          </div>

          <!-- Accent Color Selector -->
          <div class="space-y-2">
            <label class="text-xs font-mono font-bold uppercase text-muted block">
              Badge Accent Color
            </label>
            <div class="grid grid-cols-4 gap-1.5">
              <button
                v-for="color in ACCENT_COLORS"
                :key="color.id"
                type="button"
                class="px-2 py-1.5 border text-xs font-mono flex items-center gap-1.5 transition-colors"
                :class="draftColor === color.id ? 'border-primary bg-primary/10 font-bold text-highlighted' : 'border-default bg-default text-muted hover:text-highlighted'"
                @click="draftColor = color.id"
              >
                <span
                  class="w-2.5 h-2.5 flex-shrink-0"
                  :style="{ backgroundColor: color.hex }"
                />
                <span class="truncate">{{ color.label }}</span>
              </button>
            </div>
          </div>
        </div>

        <label class="flex items-center gap-2 text-xs text-muted pt-3 border-t border-default cursor-pointer">
          <input
            v-model="updatePastLocalMessages"
            type="checkbox"
            class="rounded-none border-default text-primary focus:ring-primary"
          >
          <span>Also update my name &amp; avatar on past local messages</span>
        </label>
      </div>

      <!-- Right: Username & Public Avatar Generator -->
      <div class="lg:col-span-8 p-5 space-y-6">
        <!-- Username Field -->
        <div class="space-y-2">
          <div class="flex items-center justify-between">
            <label
              for="profile-username-input"
              class="text-xs font-mono font-bold uppercase text-muted"
            >
              Display Username
            </label>
            <span class="text-[11px] font-mono text-muted">
              {{ draftUsername.length }}/32
            </span>
          </div>
          <div class="flex flex-col sm:flex-row gap-2">
            <UInput
              id="profile-username-input"
              v-model="draftUsername"
              maxlength="32"
              placeholder="Enter display name..."
              icon="i-heroicons-at-symbol"
              class="flex-1"
              :ui="{ base: 'rounded-none font-mono' }"
            />
            <UButton
              icon="i-heroicons-sparkles"
              color="secondary"
              variant="soft"
              size="sm"
              class="rounded-none font-mono flex-shrink-0"
              :loading="isGeneratingName"
              @click="handleGenerateRandomUsername"
            >
              Random Username (API)
            </UButton>
          </div>
        </div>

        <!-- Avatar Generator Controls -->
        <div class="space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="text-xs font-mono font-bold uppercase text-muted">
              Avatar Style (Public APIs)
            </span>
            <div class="flex items-center gap-1.5">
              <UButton
                icon="i-heroicons-arrow-path"
                color="primary"
                variant="soft"
                size="xs"
                class="rounded-none font-mono"
                @click="handleRandomizeAvatarSeed"
              >
                Shuffle Avatar
              </UButton>
              <UButton
                :color="useCustomUrl ? 'primary' : 'neutral'"
                :variant="useCustomUrl ? 'solid' : 'outline'"
                size="xs"
                class="rounded-none font-mono"
                @click="useCustomUrl = !useCustomUrl"
              >
                {{ useCustomUrl ? 'Using Custom URL' : 'Custom Image URL' }}
              </UButton>
            </div>
          </div>

          <!-- Custom URL Input -->
          <div
            v-if="useCustomUrl"
            class="p-3 border border-default bg-elevated/30 space-y-1.5"
          >
            <label class="text-[11px] font-mono text-muted block">
              Direct Image or SVG URL (falls back automatically if unreachable)
            </label>
            <UInput
              v-model="customAvatarUrl"
              placeholder="https://example.com/avatar.png"
              icon="i-heroicons-link"
              size="sm"
              :ui="{ base: 'rounded-none font-mono' }"
            />
          </div>

          <!-- Provider & Style Grid with Live Thumbnails -->
          <div
            v-else
            class="space-y-3"
          >
            <div class="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-2 max-h-64 overflow-y-auto pr-1">
              <button
                v-for="provider in AVATAR_PROVIDERS"
                :key="provider.id"
                type="button"
                class="p-2 border text-left flex flex-col items-center gap-1.5 transition-colors"
                :class="selectedProviderId === provider.id ? 'border-primary bg-primary/10 text-highlighted' : 'border-default bg-default hover:border-primary/60 text-muted'"
                @click="selectedProviderId = provider.id"
              >
                <img
                  :src="provider.buildUrl(avatarSeed || draftUsername || 'seed', draftColor)"
                  :alt="provider.label"
                  loading="lazy"
                  class="w-12 h-12 object-cover border border-default bg-elevated"
                >
                <span class="text-[11px] font-mono font-semibold truncate w-full text-center">
                  {{ provider.label }}
                </span>
                <span class="text-[9px] font-mono uppercase opacity-70">
                  {{ provider.category }}
                </span>
              </button>
            </div>

            <div class="flex items-center gap-2">
              <span class="text-[11px] font-mono text-muted flex-shrink-0">Avatar Seed:</span>
              <UInput
                v-model="avatarSeed"
                size="xs"
                placeholder="Type any seed text..."
                class="flex-1"
                :ui="{ base: 'rounded-none font-mono' }"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>
