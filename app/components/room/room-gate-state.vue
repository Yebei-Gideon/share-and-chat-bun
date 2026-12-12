<!-- app/components/room/RoomGateState.vue -->
<script setup lang="ts">
import { useClipboard } from '@vueuse/core';

const props = defineProps<{
  state: 'connecting' | 'waiting-approval' | 'denied' | 'kicked';
  roomSlug: string;
  localFingerprint: string;
  denialReason: string;
}>();

const { copy, copied } = useClipboard();
</script>

<template>
  <div class="flex-1 flex items-center justify-center p-4 sm:p-6 bg-default">
    <!-- Connecting -->
    <div
      v-if="state === 'connecting'"
      role="status"
      aria-live="polite"
      class="w-full max-w-md border border-default bg-elevated/30 p-8 text-center space-y-3"
    >
      <UIcon
        name="i-heroicons-arrow-path"
        class="w-7 h-7 text-primary animate-spin mx-auto"
      />
      <h2 class="text-base font-bold text-highlighted">
        Connecting to #{{ roomSlug }}
      </h2>
      <p class="text-xs text-muted">
        Setting up browser encryption keys and peer connection...
      </p>
    </div>

    <!-- Waiting for Host Approval -->
    <div
      v-else-if="state === 'waiting-approval'"
      role="status"
      aria-live="polite"
      class="w-full max-w-md border border-default bg-default divide-y divide-default"
    >
      <div class="p-6 space-y-2">
        <div class="flex items-center gap-2 text-primary font-mono text-xs font-bold uppercase">
          <UIcon
            name="i-heroicons-hand-raised"
            class="w-4 h-4"
          />
          <span>Approval Required</span>
        </div>
        <h2 class="text-lg font-bold text-highlighted">
          Waiting for room host
        </h2>
        <p class="text-xs text-muted leading-relaxed">
          Your request to join <span class="font-semibold text-highlighted">#{{ roomSlug }}</span> has been sent. You will enter automatically once the host approves you.
        </p>
      </div>

      <div class="p-4 bg-elevated/30 flex items-center justify-between gap-3">
        <div class="min-w-0">
          <span class="block text-[10px] font-mono uppercase text-muted">Your Key Fingerprint</span>
          <span class="font-mono text-xs font-bold text-highlighted truncate block">
            {{ localFingerprint || 'Generating...' }}
          </span>
        </div>
        <UButton
          v-if="localFingerprint"
          :icon="copied ? 'i-heroicons-check' : 'i-heroicons-clipboard'"
          color="neutral"
          variant="outline"
          size="xs"
          class="rounded-none flex-shrink-0"
          aria-label="Copy key fingerprint"
          @click="copy(props.localFingerprint)"
        />
      </div>

      <div class="p-4 flex justify-end">
        <UButton
          to="/"
          color="neutral"
          variant="ghost"
          size="xs"
          class="rounded-none font-mono"
        >
          Cancel
        </UButton>
      </div>
    </div>

    <!-- Denied or Removed -->
    <div
      v-else
      role="alert"
      class="w-full max-w-md border border-default bg-default divide-y divide-default"
    >
      <div class="p-6 space-y-2">
        <div class="flex items-center gap-2 text-error font-mono text-xs font-bold uppercase">
          <UIcon
            name="i-heroicons-no-symbol"
            class="w-4 h-4"
          />
          <span>{{ state === 'kicked' ? 'Removed' : 'Access Denied' }}</span>
        </div>
        <h2 class="text-lg font-bold text-highlighted">
          {{ state === 'kicked' ? 'You were removed from this room' : 'Unable to join room' }}
        </h2>
        <p class="text-xs text-muted leading-relaxed">
          {{ denialReason }}
        </p>
      </div>

      <div class="p-4 flex justify-end bg-elevated/20">
        <UButton
          to="/"
          color="primary"
          variant="solid"
          size="sm"
          class="rounded-none font-mono"
        >
          Back to Home
        </UButton>
      </div>
    </div>
  </div>
</template>
