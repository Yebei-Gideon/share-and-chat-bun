// app/composables/p2p/use-shared-signaling-socket.ts
import { useEventListener, useIntervalFn, useTimeoutFn } from '@vueuse/core';

import { p2pLog } from './utils';

import type { IncomingSignalMessage, OutgoingSignalMessage } from './types';
import type { EffectScope } from 'vue';

interface RoomRegistration {
  onOpen: () => void;
  onMessage: (msg: IncomingSignalMessage) => void | Promise<void>;
}

const HEARTBEAT_INTERVAL_MS = 20_000;
const PONG_TIMEOUT_MS = 7_000;
const FOREGROUND_PING_TIMEOUT_MS = 3_000;
const BASE_RECONNECT_MS = 600;
const MAX_RECONNECT_MS = 8_000;

const registrations = new Map<string, RoomRegistration>();
const pendingQueue: OutgoingSignalMessage[] = [];
const isSocketConnected = ref(false);

let sharedWs: WebSocket | null = null;
let sharedScope: EffectScope | null = null;
let reconnectAttempt = 0;
let explicitShutdown = false;
let lockReleaseResolver: (() => void) | null = null;

function acquireBackgroundTabLock() {
  if (import.meta.server || lockReleaseResolver || !('locks' in navigator))
    return;

  navigator.locks.request('ciphershare-active-ws', { mode: 'exclusive' }, () => {
    return new Promise<void>((resolve) => {
      lockReleaseResolver = resolve;
    });
  }).catch(() => {
    // Ignore if unsupported in restricted iframe/webview
  });
}

function releaseBackgroundTabLock() {
  if (lockReleaseResolver) {
    lockReleaseResolver();
    lockReleaseResolver = null;
  }
}

export function useSharedSignalingSocket() {
  const config = useRuntimeConfig();

  function getSignalingUrl(): string {
    const wsProtocol = window.location.protocol === 'https:'
      ? 'wss:'
      : 'ws:';
    return config.public.signalingUrl || `${wsProtocol}//${window.location.host}/ws`;
  }

  function flushPendingQueue() {
    if (!sharedWs || sharedWs.readyState !== WebSocket.OPEN)
      return;
    while (pendingQueue.length > 0) {
      const next = pendingQueue.shift()!;
      sharedWs.send(JSON.stringify(next));
    }
  }

  function send(payload: OutgoingSignalMessage) {
    if (import.meta.server)
      return;

    ensureInitialized();

    if (sharedWs && sharedWs.readyState === WebSocket.OPEN) {
      if (payload.type !== 'ping') {
        p2pLog('Signal:TX', `Sending '${payload.type}'`, 'roomId' in payload
          ? { roomId: payload.roomId }
          : undefined);
      }
      sharedWs.send(JSON.stringify(payload));
      return;
    }

    // Queue non-ephemeral room signals so nothing is dropped during brief mobile wakeups
    if (payload.type !== 'ping' && payload.type !== 'ice-candidate') {
      pendingQueue.push(payload);
      if (pendingQueue.length > 50) {
        pendingQueue.shift();
      }
    }

    if (!sharedWs || sharedWs.readyState === WebSocket.CLOSED || sharedWs.readyState === WebSocket.CLOSING) {
      openSocket();
    }
  }

  let pongTimerStop: (() => void) | null = null;
  let reconnectTimerStop: (() => void) | null = null;

  function clearPongWatchdog() {
    if (pongTimerStop) {
      pongTimerStop();
      pongTimerStop = null;
    }
  }

  function armPongWatchdog(timeoutMs: number) {
    clearPongWatchdog();
    const { start, stop } = useTimeoutFn(() => {
      p2pLog('Signal:WS', 'Pong timeout - forcing stale socket recycle');
      if (sharedWs) {
        try {
          sharedWs.close();
        } catch {}
        sharedWs = null;
      }
      isSocketConnected.value = false;
      scheduleReconnect();
    }, timeoutMs, { immediate: false });
    pongTimerStop = stop;
    start();
  }

  function scheduleReconnect() {
    if (import.meta.server || explicitShutdown || registrations.size === 0)
      return;
    if (reconnectTimerStop)
      return;

    const expDelay = Math.min(MAX_RECONNECT_MS, BASE_RECONNECT_MS * (2 ** reconnectAttempt));
    const jitter = Math.floor(Math.random() * 400);
    const delay = expDelay + jitter;
    reconnectAttempt = Math.min(reconnectAttempt + 1, 6);

    p2pLog('Signal:WS', `Scheduling reconnect in ${delay}ms (attempt ${reconnectAttempt})`);
    const { start, stop } = useTimeoutFn(() => {
      reconnectTimerStop = null;
      openSocket();
    }, delay, { immediate: false });
    reconnectTimerStop = stop;
    start();
  }

  function sendPing(watchdogTimeoutMs = PONG_TIMEOUT_MS) {
    if (!sharedWs || sharedWs.readyState !== WebSocket.OPEN)
      return;
    try {
      sharedWs.send(JSON.stringify({
        type: 'ping',
        ts: Date.now(),
      }));
      armPongWatchdog(watchdogTimeoutMs);
    } catch {
      scheduleReconnect();
    }
  }

  function verifyOrReconnectNow() {
    if (import.meta.server || explicitShutdown || registrations.size === 0)
      return;

    if (!sharedWs || sharedWs.readyState === WebSocket.CLOSED || sharedWs.readyState === WebSocket.CLOSING) {
      if (reconnectTimerStop) {
        reconnectTimerStop();
        reconnectTimerStop = null;
      }
      reconnectAttempt = 0;
      openSocket();
      return;
    }

    if (sharedWs.readyState === WebSocket.OPEN) {
      sendPing(FOREGROUND_PING_TIMEOUT_MS);
    }
  }

  function openSocket() {
    if (import.meta.server || explicitShutdown)
      return;
    if (sharedWs && (sharedWs.readyState === WebSocket.OPEN || sharedWs.readyState === WebSocket.CONNECTING))
      return;

    const url = getSignalingUrl();
    p2pLog('Signal:WS', `Connecting shared socket -> ${url}`);
    const socket = new WebSocket(url);
    sharedWs = socket;

    socket.onopen = () => {
      if (sharedWs !== socket)
        return;
      reconnectAttempt = 0;
      isSocketConnected.value = true;
      clearPongWatchdog();
      acquireBackgroundTabLock();
      p2pLog('Signal:WS', `Shared socket OPEN (${registrations.size} active channel(s))`);

      for (const reg of registrations.values()) {
        reg.onOpen();
      }
      flushPendingQueue();
    };

    socket.onmessage = async (event) => {
      if (sharedWs !== socket)
        return;
      let msg: IncomingSignalMessage;
      try {
        msg = JSON.parse(event.data as string) as IncomingSignalMessage;
      } catch {
        return;
      }

      if (msg.type === 'pong') {
        clearPongWatchdog();
        return;
      }

      const targetRoomId = 'roomId' in msg
        ? msg.roomId
        : undefined;
      if (targetRoomId) {
        const reg = registrations.get(targetRoomId);
        if (reg) {
          await reg.onMessage(msg);
        }
      } else {
        for (const reg of registrations.values()) {
          await reg.onMessage(msg);
        }
      }
    };

    socket.onerror = () => {
      if (sharedWs !== socket)
        return;
      p2pLog('Signal:WS', 'Shared socket error');
    };

    socket.onclose = (ev) => {
      if (sharedWs !== socket)
        return;
      sharedWs = null;
      isSocketConnected.value = false;
      clearPongWatchdog();
      p2pLog('Signal:WS', `Shared socket closed (code=${ev.code})`);

      if (!explicitShutdown && registrations.size > 0) {
        scheduleReconnect();
      } else {
        releaseBackgroundTabLock();
      }
    };
  }

  function ensureInitialized() {
    if (import.meta.server || sharedScope)
      return;

    sharedScope = effectScope(true);
    sharedScope.run(() => {
      useIntervalFn(() => {
        if (registrations.size === 0)
          return;
        if (!sharedWs || sharedWs.readyState === WebSocket.CLOSED) {
          openSocket();
        } else if (sharedWs.readyState === WebSocket.OPEN) {
          sendPing(PONG_TIMEOUT_MS);
        }
      }, HEARTBEAT_INTERVAL_MS);

      useEventListener(document, 'visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          verifyOrReconnectNow();
        }
      });

      useEventListener(window, 'focus', () => {
        verifyOrReconnectNow();
      });

      useEventListener(window, 'online', () => {
        p2pLog('Signal:WS', 'Browser network online - verifying socket');
        verifyOrReconnectNow();
      });

      useEventListener(window, 'pagehide', () => {
        explicitShutdown = true;
        releaseBackgroundTabLock();
        if (sharedWs) {
          try {
            sharedWs.close(1000, 'pagehide');
          } catch {}
          sharedWs = null;
        }
      });
    });
  }

  function registerRoom(roomId: string, registration: RoomRegistration) {
    explicitShutdown = false;
    ensureInitialized();
    registrations.set(roomId, registration);
    acquireBackgroundTabLock();

    if (!sharedWs || sharedWs.readyState === WebSocket.CLOSED || sharedWs.readyState === WebSocket.CLOSING) {
      openSocket();
    } else if (sharedWs.readyState === WebSocket.OPEN) {
      registration.onOpen();
    }
  }

  function unregisterRoom(roomId: string, notifyServer = true) {
    const existed = registrations.delete(roomId);
    if (existed && notifyServer && sharedWs && sharedWs.readyState === WebSocket.OPEN) {
      send({ type: 'leave-room', roomId });
    }
    if (registrations.size === 0) {
      releaseBackgroundTabLock();
    }
  }

  return {
    isSocketConnected,
    send,
    registerRoom,
    unregisterRoom,
    verifyOrReconnectNow,
  };
}
