import { fetch as streamingFetch } from 'expo/fetch';
import { createContext, type ReactNode, useContext } from 'react';

import { type ApiClient, createApiClient } from './api/client';
import { deviceBiometrics } from './auth/biometrics';
import { SessionManager } from './auth/sessionManager';
import { TokenStore } from './auth/tokenStore';
import { PublicCache } from './cache/publicCache';
import { config } from './config';
import { installPushSignOutHook } from './notifications/push';
import { createFileStore, type KeyValueStore } from './storage/fileStore';

export interface Services {
  api: ApiClient;
  tokenStore: TokenStore;
  session: SessionManager;
  prefs: KeyValueStore;
}

export function createServices(): Services {
  const api = createApiClient({
    identityBaseUrl: config.identityBaseUrl,
    providerBaseUrl: config.providerBaseUrl,
    appointmentBaseUrl: config.appointmentBaseUrl,
    conciergeBaseUrl: config.conciergeBaseUrl,
    notificationBaseUrl: config.notificationBaseUrl,
    journeyBaseUrl: config.journeyBaseUrl,
    assessmentBaseUrl: config.assessmentBaseUrl,
    aiBaseUrl: config.aiBaseUrl,
    profileBaseUrl: config.profileBaseUrl,
    fetch: (input, init) => fetch(input, init),
    // expo/fetch exposes the response body as a stream (assistant SSE); global fetch does not.
    streamFetch: (input, init) => streamingFetch(input, init as never) as unknown as Promise<Response>,
    cache: new PublicCache(createFileStore('cache', 'public-directory')),
  });
  const tokenStore = new TokenStore();
  const session = new SessionManager(api.identity, tokenStore);
  installPushSignOutHook({ notifications: api.notifications, session, tokenStore });
  return { api, tokenStore, session, prefs: createFileStore('document', 'prefs') };
}

export const biometrics = deviceBiometrics;

const ServicesContext = createContext<Services | null>(null);

export function ServicesProvider({ services, children }: { services: Services; children: ReactNode }) {
  return <ServicesContext.Provider value={services}>{children}</ServicesContext.Provider>;
}

export function useServices(): Services {
  const s = useContext(ServicesContext);
  if (!s) throw new Error('useServices must be used inside ServicesProvider');
  return s;
}

export const useApi = () => useServices().api;
