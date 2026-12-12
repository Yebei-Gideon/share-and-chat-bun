// app/composables/use-notification-prefs.ts
import { useLocalStorage, usePermission, useToggle, useWebNotification } from '@vueuse/core';

export function useNotificationPrefs() {
  const isGlobalMuted = useLocalStorage<boolean>('p2p_notifications_muted', false);
  const toggleGlobalMuted = useToggle(isGlobalMuted);
  const mutedChannels = useLocalStorage<string[]>('p2p_muted_channels', []);
  const permission = usePermission('notifications');

  const {
    isSupported,
    show: showNative,
    ensurePermissions,
    onClick,
  } = useWebNotification({
    requestPermissions: false,
  });

  onClick(() => {
    if (import.meta.client) {
      window.focus();
    }
  });

  function isChannelMuted(roomId: string): boolean {
    return mutedChannels.value.includes(roomId);
  }

  function toggleChannelMuted(roomId: string): boolean {
    const exists = mutedChannels.value.includes(roomId);
    mutedChannels.value = exists
      ? mutedChannels.value.filter(id => id !== roomId)
      : [...mutedChannels.value, roomId];
    return !exists;
  }

  function unmuteAllChannels() {
    isGlobalMuted.value = false;
    mutedChannels.value = [];
  }

  async function showDesktopAlert(title: string, body: string, tag?: string) {
    if (!isSupported.value || permission.value !== 'granted')
      return;
    await showNative({
      title,
      body: body.slice(0, 140),
      tag,
      silent: true,
    });
  }

  return {
    isGlobalMuted,
    toggleGlobalMuted,
    mutedChannels,
    permission,
    isSupported,
    ensurePermissions,
    isChannelMuted,
    toggleChannelMuted,
    unmuteAllChannels,
    showDesktopAlert,
  };
}
