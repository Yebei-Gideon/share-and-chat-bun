<!-- app/components/app-logo.vue -->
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
  <div class="group inline-flex items-center gap-3 select-none">
    <svg
      :width="size"
      :height="size"
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      class="shrink-0 transition-transform duration-300 group-hover:scale-105"
      data-logo-svg
    >
      <!-- Outer Frame -->
      <rect
        x="2"
        y="2"
        width="60"
        height="60"
        class="fill-neutral-950 stroke-primary transition-colors duration-300"
        data-logo-frame
        stroke-width="3"
        stroke-dasharray="240"
      />

      <!-- Shackle -->
      <path
        d="M22 26V19C22 13.477 26.477 9 32 9C37.523 9 42 13.477 42 19V26"
        class="stroke-white transition-transform duration-300 ease-out"
        data-logo-shackle
        stroke-width="3.5"
        stroke-linecap="square"
        stroke-dasharray="48"
      />

      <!-- Lock Body -->
      <rect
        x="14"
        y="26"
        width="36"
        height="26"
        class="fill-neutral-900 stroke-primary transition-colors duration-300"
        data-logo-body
        stroke-width="2.5"
        stroke-dasharray="124"
      />

      <!-- Left Peer Node -->
      <rect
        x="20"
        y="36"
        width="6"
        height="6"
        class="fill-primary"
        data-logo-node-left
      />

      <!-- Right Peer Node -->
      <rect
        x="38"
        y="36"
        width="6"
        height="6"
        class="fill-secondary"
        data-logo-node-right
      />

      <!-- Animated Encrypted Packet Stream -->
      <path
        d="M26 39H38"
        class="stroke-white"
        data-logo-stream
        stroke-width="2.5"
        stroke-dasharray="2 2"
      />
    </svg>

    <div
      v-if="showWordmark"
      class="min-w-0 text-left"
      data-logo-wordmark
    >
      <p
        class="font-extrabold text-sm text-highlighted tracking-tight uppercase truncate transition-all duration-300 group-hover:tracking-normal"
        data-logo-title
      >
        <span
          class="inline-block"
          data-logo-title-cipher
        >Cipher</span><span
          class="inline-block text-primary"
          data-logo-title-share
        >Share</span>
      </p>
      <p
        class="text-[10px] font-mono text-muted truncate transition-all duration-300 group-hover:text-highlighted"
        data-logo-subtitle
      >
        DIRECT P2P • E2EE
      </p>
    </div>
  </div>
</template>

<style scoped>
[data-logo-svg],
[data-logo-frame],
[data-logo-shackle],
[data-logo-body],
[data-logo-node-left],
[data-logo-node-right],
[data-logo-title-cipher],
[data-logo-title-share],
[data-logo-subtitle] {
  transform-box: fill-box;
  transform-origin: center;
}

[data-logo-svg] {
  animation: svg-float 4.8s ease-in-out infinite;
}

[data-logo-frame] {
  animation:
    frame-draw 0.8s cubic-bezier(0.22, 1, 0.36, 1) forwards,
    frame-pulse 3.2s ease-in-out infinite 0.8s;
}

[data-logo-shackle] {
  animation:
    shackle-draw 0.7s cubic-bezier(0.22, 1, 0.36, 1) forwards,
    shackle-lock-cycle 3.2s cubic-bezier(0.34, 1.56, 0.64, 1) infinite 0.7s;
}

[data-logo-body] {
  animation:
    body-draw 0.75s cubic-bezier(0.22, 1, 0.36, 1) forwards,
    body-lock-thud 3.2s ease-in-out infinite 0.75s;
}

[data-logo-node-left] {
  animation: peer-ping 1.6s ease-in-out infinite;
}

[data-logo-node-right] {
  animation: peer-ping 1.6s ease-in-out infinite 0.8s;
}

[data-logo-stream] {
  animation: packet-flow 1s linear infinite;
}

[data-logo-wordmark] {
  animation: wordmark-enter 0.65s cubic-bezier(0.22, 1, 0.36, 1) both;
}

[data-logo-title-cipher] {
  animation: word-shimmer-primary 3.6s ease-in-out infinite;
}

[data-logo-title-share] {
  animation: word-shimmer-accent 3.6s ease-in-out infinite 0.45s;
}

[data-logo-subtitle] {
  animation: subtitle-scan 3.6s ease-in-out infinite 0.9s;
}

.group:hover [data-logo-stream] {
  animation-duration: 0.45s;
}

.group:hover [data-logo-shackle] {
  animation: none;
  transform: translateY(-2.5px);
}

.group:hover [data-logo-node-left],
.group:hover [data-logo-node-right] {
  animation-duration: 0.9s;
}

@keyframes svg-float {
  0%,
  100% {
    transform: translateY(0);
  }
  50% {
    transform: translateY(-1.5px);
  }
}

@keyframes frame-draw {
  from {
    stroke-dashoffset: 240;
  }
  to {
    stroke-dashoffset: 0;
  }
}

@keyframes frame-pulse {
  0%,
  100% {
    opacity: 1;
    transform: scale(1);
    stroke-width: 3;
  }
  50% {
    opacity: 0.82;
    transform: scale(0.985);
    stroke-width: 3.5;
  }
}

@keyframes shackle-draw {
  from {
    stroke-dashoffset: 48;
  }
  to {
    stroke-dashoffset: 0;
  }
}

@keyframes shackle-lock-cycle {
  0%,
  55%,
  100% {
    transform: translateY(0);
  }
  20% {
    transform: translateY(-2px);
  }
  35% {
    transform: translateY(0.5px);
  }
}

@keyframes body-draw {
  from {
    stroke-dashoffset: 124;
  }
  to {
    stroke-dashoffset: 0;
  }
}

@keyframes body-lock-thud {
  0%,
  30%,
  50%,
  100% {
    transform: scale(1);
  }
  36% {
    transform: scale(1.035, 0.975);
  }
  44% {
    transform: scale(0.99, 1.01);
  }
}

@keyframes peer-ping {
  0%,
  100% {
    opacity: 0.6;
    transform: scale(0.9);
  }
  50% {
    opacity: 1;
    transform: scale(1.22);
  }
}

@keyframes packet-flow {
  from {
    stroke-dashoffset: 8;
  }
  to {
    stroke-dashoffset: 0;
  }
}

@keyframes wordmark-enter {
  from {
    opacity: 0;
    transform: translateX(-6px);
  }
  to {
    opacity: 1;
    transform: translateX(0);
  }
}

@keyframes word-shimmer-primary {
  0%,
  100% {
    opacity: 1;
    transform: translateY(0);
  }
  25% {
    opacity: 0.85;
    transform: translateY(-0.5px);
  }
}

@keyframes word-shimmer-accent {
  0%,
  100% {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
  30% {
    opacity: 0.85;
    transform: translateY(-0.5px) scale(1.03);
  }
}

@keyframes subtitle-scan {
  0%,
  100% {
    opacity: 0.7;
    letter-spacing: 0.02em;
  }
  50% {
    opacity: 1;
    letter-spacing: 0.06em;
  }
}

@media (prefers-reduced-motion: reduce) {
  [data-logo-svg],
  [data-logo-frame],
  [data-logo-shackle],
  [data-logo-body],
  [data-logo-node-left],
  [data-logo-node-right],
  [data-logo-stream],
  [data-logo-wordmark],
  [data-logo-title-cipher],
  [data-logo-title-share],
  [data-logo-subtitle] {
    animation: none;
    stroke-dashoffset: 0;
  }
}
</style>
