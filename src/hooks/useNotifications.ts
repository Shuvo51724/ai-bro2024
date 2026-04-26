import { useState, useCallback } from 'react';

type ShowOptions = NotificationOptions & {
  /** Show even if the tab is currently visible (e.g. for mentions). */
  force?: boolean;
  /** Called when the user clicks the notification. */
  onClick?: () => void;
};

export const useNotifications = () => {
  const [permission, setPermission] = useState<NotificationPermission>(
    typeof Notification !== 'undefined' ? Notification.permission : 'default'
  );

  const requestPermission = useCallback(async () => {
    if (typeof Notification === 'undefined') return 'denied' as NotificationPermission;
    const result = await Notification.requestPermission();
    setPermission(result);
    return result;
  }, []);

  const showNotification = useCallback(
    (title: string, options?: ShowOptions) => {
      if (typeof Notification === 'undefined') return;
      if (permission !== 'granted') return;

      const { force, onClick, ...notifOptions } = options || {};
      // By default only fire when the tab is not focused, unless force is set.
      if (!force && !document.hidden) return;

      try {
        const notification = new Notification(title, {
          icon: '/placeholder.svg',
          badge: '/placeholder.svg',
          ...notifOptions,
        });

        notification.onclick = () => {
          window.focus();
          onClick?.();
          notification.close();
        };

        setTimeout(() => notification.close(), 5000);
      } catch {
        /* some browsers throw on backgrounded contexts */
      }
    },
    [permission]
  );

  return { permission, requestPermission, showNotification };
};
