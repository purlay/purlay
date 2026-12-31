/**
 * The one fresh id the tabs of a browser agree on for a message whose own id the server found too old (D-82, #2660).
 *
 * A message that waits is held by every tab opened while it did. Under one id the server keeps one message whichever tab
 * sends it (D-8); each taking a fresh id for itself would make as many messages. So the first to need one writes down which
 * id came after which, and every other tab takes that one: all of them send, so a tab that is closed leaves nothing unsent.
 *
 * - **One at a time.** Reading what is written and writing it is one step under a lock of the browser's own (Web Locks).
 *   A browser without it, one that refuses it and a lock that is not given in time all go without: the message is sent, and
 *   two tabs that ask in the same instant may then differ, as every two did before.
 * - **The newest counts.** An id taken and never sent ages too, and another is taken after it. It was refused first, so no
 *   message has it, and who still holds the oldest goes straight to the last.
 * - **Per person**, as the messages themselves are (`pending-store.ts`), and gone with them at a sign-out.
 */
import { isMessageIdShape, messageId } from '@purlay/types';
import { isClaimedBy, noteStorageFailure, type ClientStorage } from '../data/browser-storage';
import type { Schedule } from '../lib/schedule';

/** The pairs kept, the newest: four times what a person can have waiting, so a tab left alone for days still finds its own. */
const FRESH_IDS_MAX = 200;

/** How long a message waits for the lock, which is held for as long as it takes to read and write one key. */
const LOCK_WAIT_MS = 3_000;

export const freshIdsKey = (userId: string): string => `purlay.fresh.${userId}`;

export interface FreshId {
  readonly id: string;
  /** Taken now, by this tab. One that another tab took may have been sent already. */
  readonly minted: boolean;
}

interface FreshIdsOptions {
  readonly storage: ClientStorage | null;
  readonly locks: LockManager | null;
  readonly userId: string;
  readonly schedule: Schedule;
  readonly now: () => Date;
}

type Pair = readonly [old: string, fresh: string];

/** An id sorts by its time, so what came after is greater: a chain of such pairs always ends. */
const isPair = (value: unknown): value is Pair =>
  Array.isArray(value) &&
  value.length === 2 &&
  value.every((id) => typeof id === 'string' && isMessageIdShape(id)) &&
  value[0] < value[1];

/** Hands the agreed id to `then`: at once without locks, else when the lock is given; never once `signal` is aborted. */
export type AgreeOnFreshId = (
  oldId: string,
  signal: AbortSignal,
  then: (fresh: FreshId) => void,
) => void;

export const createFreshIds = (options: FreshIdsOptions): AgreeOnFreshId => {
  const { storage, locks, userId, schedule, now } = options;
  const key = freshIdsKey(userId);

  const written = (): readonly Pair[] => {
    try {
      const parsed: unknown = JSON.parse(storage?.getItem(key) ?? '[]');
      return Array.isArray(parsed) ? parsed.filter(isPair) : [];
    } catch {
      noteStorageFailure('fresh-ids-read');
      return [];
    }
  };
  const write = (pairs: readonly Pair[]): void => {
    // Somebody who signed out, or whose browser another person signed in to, leaves nothing behind.
    if (!isClaimedBy(storage, userId)) return;
    try {
      storage?.setItem(key, JSON.stringify(pairs.slice(-FRESH_IDS_MAX)));
    } catch {
      noteStorageFailure('fresh-ids-write');
    }
  };

  const taken = (oldId: string): FreshId => {
    const pairs = written();
    const after = new Map(pairs);
    let last = oldId;
    for (let next = after.get(last); next !== undefined; next = after.get(last)) last = next;
    if (last !== oldId) return { id: last, minted: false };
    const id = messageId(now());
    write([...pairs, [oldId, id]]);
    return { id, minted: true };
  };

  return (oldId, signal, then): void => {
    if (locks === null) {
      then(taken(oldId));
      return;
    }
    const waiting = new AbortController();
    const letGo = (): void => {
      waiting.abort();
    };
    const cancel = schedule(letGo, LOCK_WAIT_MS);
    signal.addEventListener('abort', letGo, { once: true });
    void locks
      .request(key, { signal: waiting.signal }, () => (signal.aborted ? undefined : taken(oldId)))
      // Refused, or not given in time.
      .catch(() => (signal.aborted ? undefined : taken(oldId)))
      .then((fresh) => {
        cancel();
        signal.removeEventListener('abort', letGo);
        if (fresh !== undefined && !signal.aborted) then(fresh);
      });
  };
};
