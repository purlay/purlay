/**
 * Writes a screen holds back while their Undo is offered (G9.6 V2: a saved view's delete), per query client. The session is the
 * browser's cookie, so a held write sent after the person signs out would be refused (D-82): each is sent before the person
 * changes, and waited on for a bounded time; what is left is no longer waited on, and nothing sends it later. Where the page
 * learns that another person has signed in already, nothing held is sent: a write of the new person's would wait on it. A
 * failure here is said to nobody, as when the page is left: the next person at the screen is not the one it belongs to.
 */
import type { QueryClient } from '@tanstack/react-query';
import { browserSchedule, type Schedule } from '../lib/schedule';

export interface HeldWrite {
  /** Sends it now; its failure is not said. */
  readonly send: () => Promise<void>;
  /** Gives it up: nothing sends it afterwards. */
  readonly drop: () => void;
}

/** How long a change of person waits on its held writes: a stuck request never keeps the person signed in. */
export const HELD_WRITES_WAIT_MS = 3_000;

const heldByClient = new WeakMap<QueryClient, Set<HeldWrite>>();

/** Holds a write until it is settled; the returned function lets it go once it is sent, undone or given up. */
export const holdWrite = (client: QueryClient, write: HeldWrite): (() => void) => {
  const held = heldByClient.get(client) ?? new Set<HeldWrite>();
  heldByClient.set(client, held);
  held.add(write);
  return (): void => {
    held.delete(write);
  };
};

/** Gives up every held write: the page is another person's by now, so the server would refuse what is sent for the one before. */
export const dropHeldWrites = (client: QueryClient): void => {
  const held = heldByClient.get(client);
  if (held === undefined) return;
  for (const write of [...held]) write.drop();
  held.clear();
};

/** Sends every held write and waits on them, at most `waitMs`; then drops whatever is still held, sent or not. */
export const settleHeldWrites = async (
  client: QueryClient,
  schedule: Schedule = browserSchedule,
  waitMs: number = HELD_WRITES_WAIT_MS,
): Promise<void> => {
  const held = heldByClient.get(client);
  if (held === undefined || held.size === 0) return;
  // Whichever comes first ends the wait: every write settled (the timer is then stopped), or the time is up.
  await new Promise<void>((resolve) => {
    const stopWaiting = schedule(resolve, waitMs);
    void Promise.allSettled([...held].map((write) => write.send())).then(() => {
      stopWaiting();
      resolve();
    });
  });
  dropHeldWrites(client);
};
