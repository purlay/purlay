/**
 * The client Administration → Server's cards call through, and the one query they read: provided so a
 * test answers with its own, and the page asks the platform's `fetch` otherwise.
 */
import { createContext, useContext, useMemo } from 'react';
import { usePersonalFetch } from '../../data/person';
import { createServerClient, type CreatorsChoice, type ServerClient } from './server-client';
import { keys } from '../../data/keys';

export type { CreatorsChoice };

const ServerClientContext = createContext<ServerClient | null>(null);

export const ServerClientProvider = ServerClientContext.Provider;

export const useServerClient = (): ServerClient => {
  const given = useContext(ServerClientContext);
  const fetchFn = usePersonalFetch();
  return useMemo(() => given ?? createServerClient(fetchFn), [given, fetchFn]);
};

/** The page's one query: read again after any change, never polled. */
export const SERVER_SETTINGS_KEY = keys.serverSettings;
