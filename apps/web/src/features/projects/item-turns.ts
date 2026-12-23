/**
 * A person's writes of one item, one after the other, each guarded by what their earlier ones left (D-366): a write queued
 * behind another of theirs is sent against that one's answer, not refused as stale by their own.
 */
import type { ChangedWorkItem, UpdateWorkItemRequest } from '@purlay/types';

/** A change before its guard: the guard is put on here alone, so what is recorded as the person's own went out guarded. */
export type UnguardedRequest = Omit<UpdateWorkItemRequest, 'expectedUpdatedAt'>;

export interface ItemTurns {
  /** Run at once when nothing of the item's is in flight, so a request leaves in the turn of the click; else after it. */
  readonly inTurn: <T>(itemId: string, run: () => Promise<T>) => Promise<T>;
  /** The `updatedAt` to send against: what the person saw, carried on by their own writes since. */
  readonly expectedAt: (itemId: string, seen: string) => string;
  /**
   * Sends a change, guarded by `against` where given. Only a guarded one the server accepted turned `against` into its
   * answer's time for certain: an unguarded one may have landed over somebody else's write, and is carried on by nothing.
   */
  readonly send: (
    itemId: string,
    change: UnguardedRequest,
    against: string | undefined,
  ) => Promise<ChangedWorkItem>;
}

export const itemTurns = (
  put: (itemId: string, request: UpdateWorkItemRequest) => Promise<ChangedWorkItem>,
): ItemTurns => {
  const queues = new Map<string, Promise<unknown>>();
  const ownWrites = new Map<string, Map<string, string>>();
  /** A save that changed nothing keeps its time: no step. */
  const wrote = (itemId: string, against: string, at: string): void => {
    if (against === at) return;
    const writes = ownWrites.get(itemId) ?? new Map<string, string>();
    writes.set(against, at);
    ownWrites.set(itemId, writes);
  };
  return {
    inTurn: <T>(itemId: string, run: () => Promise<T>): Promise<T> => {
      const previous = queues.get(itemId);
      const queued = previous === undefined ? run() : previous.then(run, run);
      const over = (): void => {
        if (queues.get(itemId) === queued) queues.delete(itemId);
      };
      queues.set(itemId, queued);
      void queued.then(over, over);
      return queued;
    },
    expectedAt: (itemId: string, seen: string): string => {
      const writes = ownWrites.get(itemId);
      let at = seen;
      for (let next = writes?.get(at); next !== undefined; next = writes?.get(at)) at = next;
      return at;
    },
    send: async (itemId, change, against): Promise<ChangedWorkItem> => {
      if (against === undefined) return await put(itemId, change);
      const item = await put(itemId, { ...change, expectedUpdatedAt: against });
      wrote(itemId, against, item.updatedAt);
      return item;
    },
  };
};
