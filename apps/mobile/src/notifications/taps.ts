/**
 * Opens the right screen when the user taps a push notification, including the tap that cold-starts
 * the app. The payload is notification-service's `data`: either `url` (a healuxa.ae link) or
 * `entity_type` + `entity_id` (same fields as the in-app inbox).
 */
import * as Notifications from 'expo-notifications';
import { useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';

import { config } from '../config';
import { entityPath, resolveLink } from '../linking/resolve';

export function pathForPush(data: Record<string, unknown> | null | undefined): string | null {
  if (!data) return null;
  if (typeof data.url === 'string') {
    const { path } = resolveLink(data.url, config.linkDomain);
    return path === '/' ? null : path;
  }
  return entityPath(data.entity_type, data.entity_id);
}

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

/** Mount once the navigator is ready (`enabled` false while booting or locked). */
export function usePushTaps(enabled: boolean) {
  const router = useRouter();
  const handled = useRef(new Set<string>());
  useEffect(() => {
    if (!enabled) return;
    const open = (response: Notifications.NotificationResponse | null) => {
      if (!response) return;
      const id = response.notification.request.identifier;
      if (handled.current.has(id)) return;
      handled.current.add(id);
      const path = pathForPush(response.notification.request.content.data as Record<string, unknown>);
      if (path) router.push(path as never);
    };
    Notifications.getLastNotificationResponseAsync().then(open).catch(() => undefined);
    const sub = Notifications.addNotificationResponseReceivedListener(open);
    return () => sub.remove();
  }, [enabled, router]);
}
