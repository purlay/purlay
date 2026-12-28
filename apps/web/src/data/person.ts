/**
 * Whom the page is for, as every change it makes says it (`PERSON_HEADER`, D-82).
 *
 * The browser's cookie is one for all its tabs, so by the time a change leaves the session may be another person's: the
 * server refuses it then. The person is read from this tab's own session query and never from storage, which the tabs share
 * and the other person's sign-in has written over.
 */
import { useContext, useMemo } from 'react';
import { QueryClientContext, type QueryClient } from '@tanstack/react-query';
import { PERSON_HEADER, type MeResponse } from '@purlay/types';
import type { FetchPort } from './http';
import { keys } from './keys';

export const personOf = (client: QueryClient | undefined): string | null =>
  client?.getQueryData<MeResponse>(keys.me)?.user.id ?? null;

/** Reads the session again after a refusal, so the page becomes whoever's it is; not while one is read, its own refusal too. */
export const askWhoIsSignedIn = (client: QueryClient | undefined): void => {
  if (client === undefined || personOf(client) === null) return;
  if (client.isFetching({ queryKey: keys.me, exact: true }) > 0) return;
  void client.invalidateQueries({ queryKey: keys.me, exact: true });
};

/**
 * The browser's `fetch` for the clients that are not built on `Http` (the server's settings and its administration): the
 * same name on what they change. Their routes answer `404` to whoever they are not for, so that asks again too.
 */
export const usePersonalFetch = (): FetchPort => {
  const client = useContext(QueryClientContext);
  return useMemo(
    () =>
      async (input, init): Promise<Response> => {
        const person = init.method === 'GET' ? null : personOf(client);
        if (person === null) return await fetch(input, init);
        const headers = new Headers(init.headers);
        headers.set(PERSON_HEADER, person);
        const response = await fetch(input, { ...init, headers });
        if (response.status === 401 || response.status === 404) askWhoIsSignedIn(client);
        return response;
      },
    [client],
  );
};
