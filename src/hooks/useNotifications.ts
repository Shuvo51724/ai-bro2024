import { useState, useEffect, useCallback } from 'react';

export const useNotifications = () => {
  const [permission, setPermission] = useState<NotificationPermission>(
    typeof Notification !== 'undefined' ? Notification.permission : 'default'
  );

  const requestPermission = useCallback(async () => {
    if (typeof Notification === 'undefined') return;
    const result = await Notification.requestPermission();
    setPermission(result);
  }, []);

  useEffect(() => {
    if (permission === 'default') {
      requestPermission();
    }
  }, [permission, requestPermission]);

  const showNotification = useCallback(
    (title: string, options?: NotificationOptions & { conversationId?: string }) => {
      if (permission !== 'granted' || !document.hidden) return;

      const { conversationId, ...notifOptions } = options || {};
      const notification = new Notification(title, {
        icon: '/placeholder.svg',
        badge: '/placeholder.svg',
        ...notifOptions,
      });

      notification.onclick = () => {
        window.focus();
        notification.close();
      };

      // Auto-close after 5 seconds
      setTimeout(() => notification.close(), 5000);
    },
    [permission]
  );

  return { permission, requestPermission, showNotification };
};
