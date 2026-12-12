<!-- app/components/AppLogo.vue -->
<script setup lang="ts">
withDefaults(defineProps<{
  size?: number | string;
  showWordmark?: boolean;
}>(), {
  size: 36,
  showWordmark: false,
});
</script>

<template>
  <div class="inline-flex items-center gap-3 select-none">
    <svg
      :width="size"
      :height="size"
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      class="flex-shrink-0"
    >
      <rect
        x="2"
        y="2"
        width="60"
        height="60"
        class="fill-zinc-950 stroke-primary"
        stroke-width="3"
      />
      <path
        d="M22 26V19C22 13.477 26.477 9 32 9C37.523 9 42 13.477 42 19V26"
        class="stroke-white"
        stroke-width="3.5"
        stroke-linecap="square"
      />
      <rect
        x="14"
        y="26"
        width="36"
        height="26"
        class="fill-zinc-900 stroke-primary"
        stroke-width="2.5"
      />
      <rect
        x="20"
        y="36"
        width="6"
        height="6"
        class="fill-primary"
      />
      <rect
        x="38"
        y="36"
        width="6"
        height="6"
        class="fill-secondary"
      />
      <path
        d="M26 39H38"
        class="stroke-white"
        stroke-width="2.5"
        stroke-dasharray="2 2"
      />
    </svg>

    <div
      v-if="showWordmark"
      class="min-w-0 text-left"
    >
      <p class="font-extrabold text-sm text-highlighted tracking-tight uppercase truncate">
        Cipher<span class="text-primary">Share</span>
      </p>
      <p class="text-[10px] font-mono text-muted truncate">
        DIRECT P2P • E2EE
      </p>
    </div>
  </div>
</template>
