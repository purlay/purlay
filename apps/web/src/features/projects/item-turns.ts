/**
 * A person's writes of one item, one after the other, each guarded by what their earlier ones left (D-366): a write queued
 * behind another of theirs is sent against that one's answer, not refused as stale by their own.
 */
interface ItemTurns {
  /** Run at once when nothing of the item's is in flight, so a request leaves in the turn of the click; else after it. */
  readonly inTurn: <T>(itemId: string, run: () => Promise<T>) => Promise<T>;
  /** The `updatedAt` to send against: what the person saw, carried on by their own writes since. */
  readonly expectedAt: (itemId: string, seen: string) => string;
  /** A guarded write answered: it turned `against` into `at`. A save that changed nothing keeps its time: no step. */
  readonly wrote: (itemId: string, against: string, at: string) => void;
}

export const itemTurns = (): ItemTurns => {
  const queues = new Map<string, Promise<unknown>>();
  const ownWrites = new Map<string, Map<string, string>>();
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
    wrote: (itemId: string, against: string, at: string): void => {
      if (against === at) return;
      const writes = ownWrites.get(itemId) ?? new Map<string, string>();
      writes.set(against, at);
      ownWrites.set(itemId, writes);
    },
  };
};
