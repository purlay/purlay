/**
 * Whether the page is still the person's who did something on it. They are **here** while the identity read names them; **away**
 * once their session has ended by itself, which refuses that read, and back when they sign in again; and **gone** for good when
 * they signed out, or another person signed in.
 */
import type { QueryClient } from '@tanstack/react-query';
import type { MeResponse } from '@purlay/types';
import { watchAccessChanges } from './access-revision';
import { isApiError } from './errors';
import { keys } from './keys';

export const isPersonHere = (client: QueryClient, userId: string): boolean => {
  const me = client.getQueryState<MeResponse>(keys.me);
  if (me?.data?.user.id !== userId) return false;
  return !(me.status === 'error' && isApiError(me.error) && me.error.status === 401);
};

const lastPerson = (client: QueryClient): string | undefined =>
  client.getQueryData<MeResponse>(keys.me)?.user.id;

/** Whether the person here, or the last one who was, is this one: their session may have ended, but they did not sign out. */
export const isPersonLast = (client: QueryClient, userId: string): boolean =>
  lastPerson(client) === userId;

/** Tells of each change of whether the person is here, until they are gone; the returned function stops it. */
export const watchPerson = (
  client: QueryClient,
  userId: string,
  {
    away,
    back,
    gone,
  }: { readonly away?: () => void; readonly back?: () => void; readonly gone: () => void },
): (() => void) => {
  let here = isPersonHere(client, userId);
  let watching = true;
  const stop = (): void => {
    watching = false;
    stopReads();
    stopAccess();
  };
  const leave = (): void => {
    if (!watching) return;
    stop();
    gone();
  };
  const stopReads = client.getQueryCache().subscribe(() => {
    const last = lastPerson(client);
    if (last !== undefined && last !== userId) {
      leave();
      return;
    }
    const now = isPersonHere(client, userId);
    if (now === here) return;
    here = now;
    if (now) back?.();
    else away?.();
  });
  // A sign-out forgets who was here and says so. An identity missing without that was only dropped from the cache, unread for a
  // while on the sign-in screen, and says nothing of who comes next.
  const stopAccess = watchAccessChanges(client, () => {
    if (lastPerson(client) === undefined) leave();
  });
  return stop;
};
