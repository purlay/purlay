/**
 * Every reference chip on the screen asks for its item through one batch (D-391): what is asked in one turn of the event loop
 * is sent together, each id once, in requests of at most `ITEM_REFERENCES_RESOLVE_MAX` ids, so a page of fifty messages
 * is one request and not fifty. It holds no answers: what an id is lives in the query cache, which a sign-out forgets; the
 * batch only joins what is in flight.
 */
import { ITEM_REFERENCES_RESOLVE_MAX, type ReferencedItem } from '@purlay/types';

/** Asks the server what these ids are for this reader; an id it leaves out is one the reader may not see. */
export type ResolveReferences = (
  workspaceId: string,
  ids: readonly string[],
) => Promise<readonly ReferencedItem[]>;

export interface ReferenceBatch {
  /** The item, or null for an id the reader may not see (deleted, of another workspace, never an item: one answer). */
  readonly load: (workspaceId: string, id: string) => Promise<ReferencedItem | null>;
}

interface Waiter {
  readonly resolve: (item: ReferencedItem | null) => void;
  readonly reject: (error: unknown) => void;
}

const chunksOf = <T>(values: readonly T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(values.length / size) }, (_, at) =>
    values.slice(at * size, at * size + size),
  );

const send = (
  resolve: ResolveReferences,
  workspaceId: string,
  waiting: ReadonlyMap<string, readonly Waiter[]>,
): void => {
  for (const ids of chunksOf([...waiting.keys()], ITEM_REFERENCES_RESOLVE_MAX)) {
    resolve(workspaceId, ids).then(
      (items) => {
        const byId = new Map(items.map((item) => [item.id, item]));
        for (const id of ids)
          for (const waiter of waiting.get(id) ?? []) waiter.resolve(byId.get(id) ?? null);
      },
      (error: unknown) => {
        for (const id of ids) for (const waiter of waiting.get(id) ?? []) waiter.reject(error);
      },
    );
  }
};

export const referenceBatch = (resolve: ResolveReferences): ReferenceBatch => {
  // By workspace, then by id in the order first asked: a Map keeps insertion order.
  let pending = new Map<string, Map<string, Waiter[]>>();
  const flush = (): void => {
    const asked = pending;
    pending = new Map();
    for (const [workspaceId, waiting] of asked) send(resolve, workspaceId, waiting);
  };
  return {
    load: (workspaceId, id) =>
      new Promise((resolveItem, reject) => {
        if (pending.size === 0) setTimeout(flush, 0);
        const waiting = pending.get(workspaceId) ?? new Map<string, Waiter[]>();
        pending.set(workspaceId, waiting);
        const waiters = waiting.get(id) ?? [];
        waiting.set(id, [...waiters, { resolve: resolveItem, reject }]);
      }),
  };
};
