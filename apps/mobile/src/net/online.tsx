/**
 * Offline awareness and reconnection. The OS network state (expo-network) drives a small banner and
 * a `reconnects` counter; screens pass `useReconnect(reload)` to refetch once the device is back
 * online instead of leaving stale errors on screen.
 */
import * as Network from 'expo-network';
import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { useI18n } from '@/i18n';
import { useTheme } from '@/theme';
import { AppText } from '@/ui/primitives';

interface OnlineValue {
  online: boolean;
  /** increments each time the device goes from offline to online */
  reconnects: number;
}

const OnlineContext = createContext<OnlineValue>({ online: true, reconnects: 0 });

/** `isInternetReachable` can be null while unknown; only a definite false counts as offline. */
export function isOnline(state: Pick<Network.NetworkState, 'isConnected' | 'isInternetReachable'>): boolean {
  if (state.isConnected === false) return false;
  return state.isInternetReachable !== false;
}

export function OnlineProvider({ children }: { children: ReactNode }) {
  const [value, setValue] = useState<OnlineValue>({ online: true, reconnects: 0 });
  useEffect(() => {
    let alive = true;
    const apply = (state: Network.NetworkState) => {
      if (!alive) return;
      const online = isOnline(state);
      setValue((cur) => (cur.online === online ? cur : { online, reconnects: online ? cur.reconnects + 1 : cur.reconnects }));
    };
    Network.getNetworkStateAsync().then(apply).catch(() => undefined);
    const sub = Network.addNetworkStateListener(apply);
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);
  return <OnlineContext.Provider value={value}>{children}</OnlineContext.Provider>;
}

export const useOnline = () => useContext(OnlineContext);

/** Calls `reload` after each reconnection (not on mount). */
export function useReconnect(reload: () => void) {
  const { reconnects } = useOnline();
  const first = useRef(reconnects);
  const fn = useRef(reload);
  useEffect(() => {
    fn.current = reload;
  });
  useEffect(() => {
    if (reconnects !== first.current) fn.current();
  }, [reconnects]);
}

/** App-wide strip shown while the device is offline (announced to screen readers). */
export function OfflineStrip() {
  const { online } = useOnline();
  const { t } = useI18n();
  const theme = useTheme();
  if (online) return null;
  return (
    <View
      testID="offline-strip"
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      style={{ backgroundColor: theme.color.surfaceAlt, paddingVertical: theme.space(2), paddingHorizontal: theme.space(4) }}
    >
      <AppText variant="small">{t('offline.banner')}</AppText>
    </View>
  );
}
