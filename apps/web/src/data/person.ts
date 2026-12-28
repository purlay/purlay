/**
 * Whom the page is for, as every change it makes says it (`PERSON_HEADER`, D-82).
 *
 * The browser's cookie is one for all its tabs, so by the time a change leaves the session may be another person's: the
 * server refuses it then. A client belongs to one person for life: whatever began on it (a run of many changes, a delete
 * waiting for its Undo, a retry) goes on naming that person after the page has become another's, whose client is another.
 *
 * The person is read from this tab's own session query and never from storage, which the tabs share and the other person's
 * sign-in has written over.
 */
import { useCallback, useContext, useMemo, useSyncExternalStore } from 'react';
import { notifyManager, QueryClientContext, type QueryClient } from '@tanstack/react-query';
import { PERSON_HEADER, type MeResponse } from '@purlay/types';
import type { FetchPort } from './http';
import { keys } from './keys';

const personOf = (client: QueryClient | undefined): string | null =>
  client?.getQueryData<MeResponse>(keys.me)?.user.id ?? null;

/** Whom the page is for now, which its clients are made for; null until the session has been read. */
export const usePagePerson = (): string | null => {
  const client = useContext(QueryClientContext);
  const subscribe = useCallback(
    (changed: () => void): (() => void) => {
      if (client === undefined) return (): void => undefined;
      // In the batch the session's gate hears it in: the screens and the client under them become the next person's at once.
      const changedInBatch = notifyManager.batchCalls(changed);
      let person = personOf(client);
      return client.getQueryCache().subscribe(() => {
        const now = personOf(client);
        if (now === person) return;
        person = now;
        changedInBatch();
      });
    },
    [client],
  );
  const read = useCallback(() => personOf(client), [client]);
  return useSyncExternalStore(subscribe, read, read);
};

/**
 * Reads the session again after `person`'s change was refused, so the page becomes whoever's it is; not while one is read, its
 * own refusal too, nor once the page is somebody else's already.
 */
export const askWhoIsSignedIn = (client: QueryClient | undefined, person: string | null): void => {
  if (client === undefined || person === null || personOf(client) !== person) return;
  if (client.isFetching({ queryKey: keys.me, exact: true }) > 0) return;
  void client.invalidateQueries({ queryKey: keys.me, exact: true });
};

/**
 * The browser's `fetch` for the clients that are not built on `Http` (the server's settings and its administration): the
 * same name on what they change. Their routes answer `404` to whoever they are not for, so that asks again too.
 */
export const usePersonalFetch = (): FetchPort => {
  const client = useContext(QueryClientContext);
  const person = usePagePerson();
  return useMemo(
    () =>
      async (input, init): Promise<Response> => {
        if (person === null || init.method === 'GET') return await fetch(input, init);
        const headers = new Headers(init.headers);
        headers.set(PERSON_HEADER, person);
        const response = await fetch(input, { ...init, headers });
        if (response.status === 401 || response.status === 404) askWhoIsSignedIn(client, person);
        return response;
      },
    [client, person],
  );
};
