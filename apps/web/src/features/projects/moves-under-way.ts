/**
 * The items on their way out of a project, moved to another (`item-move-to-project.tsx`) or deleted (`item-delete-dialog.tsx`), and
 * those that have moved: the one place that knows a change the project's own items do not show yet. The server makes it before
 * its answer is here, so a read of the items in between lacks one the person is looking at: its screen asks here before it says
 * the item is not in the project. Kept by the cache, not a component, as the panel it was asked in may be closed, or open again,
 * when the answer comes; and in the query cache itself, so sign-out forgets it with everything else it holds of a person.
 */
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useCallback, useSyncExternalStore } from 'react';
import type { SnapshotItem } from '@purlay/types';

export type ItemMove =
  /** Asked, not answered: the item is drawn from its row as it was when it was asked. */
  | { readonly state: 'moving' | 'deleting'; readonly row: SnapshotItem }
  /** Moved from here: an address that still names it here is followed to where it is. */
  | { readonly state: 'moved' };

/** Read only here and never fetched: the query cache is where it lives, not where it comes from. */
const STORE_KEY = ['projects', 'items-leaving'] as const;

type Store = ReadonlyMap<string, ItemMove>;

const NONE: Store = new Map();
const readersByClient = new WeakMap<QueryClient, Set<() => void>>();

const readersOf = (client: QueryClient): Set<() => void> => {
  const held = readersByClient.get(client) ?? new Set<() => void>();
  readersByClient.set(client, held);
  return held;
};

const storeOf = (client: QueryClient): Store => client.getQueryData<Store>(STORE_KEY) ?? NONE;

const keyOf = (projectId: string, itemId: string): string => `${projectId}/${itemId}`;

const write = (client: QueryClient, key: string, move: ItemMove | null): void => {
  const next = new Map(storeOf(client));
  if (move === null) next.delete(key);
  else next.set(key, move);
  // Held for as long as the page is this person's: nobody watches it, so it would otherwise be collected.
  client.setQueryDefaults(STORE_KEY, { gcTime: Infinity });
  client.setQueryData<Store>(STORE_KEY, next);
  for (const told of readersOf(client)) told();
};

/** What is known of an item's way out of `projectId`; none for an item nobody moved or deleted here. */
export const itemMoveOf = (
  client: QueryClient,
  projectId: string,
  itemId: string,
): ItemMove | undefined => storeOf(client).get(keyOf(projectId, itemId));

/** Says an item is asked to leave `projectId`. */
export const startItemMove = (
  client: QueryClient,
  projectId: string,
  itemId: string,
  move: Exclude<ItemMove, { readonly state: 'moved' }>,
): void => {
  write(client, keyOf(projectId, itemId), move);
};

/**
 * Says how an item's way out ended: `moved`, or `null` where it was refused or is gone. Nothing for one that is not on its way,
 * so an answer that comes after a sign-out brings nothing back.
 */
export const settleItemMove = (
  client: QueryClient,
  projectId: string,
  itemId: string,
  move: Extract<ItemMove, { readonly state: 'moved' }> | null,
): void => {
  const key = keyOf(projectId, itemId);
  if (storeOf(client).has(key)) write(client, key, move);
};

/** Whether an item is on its way out: asked, not answered. */
export const isOnItsWay = (
  move: ItemMove | undefined,
): move is Exclude<ItemMove, { readonly state: 'moved' }> =>
  move !== undefined && move.state !== 'moved';

/** The way out of the item a screen or its panel is open on, as it stands now. */
export const useItemMove = (projectId: string, itemId: string | null): ItemMove | undefined => {
  const client = useQueryClient();
  const subscribe = useCallback(
    (told: () => void): (() => void) => {
      const readers = readersOf(client);
      readers.add(told);
      return (): void => {
        readers.delete(told);
      };
    },
    [client],
  );
  return useSyncExternalStore(subscribe, () =>
    itemId === null ? undefined : itemMoveOf(client, projectId, itemId),
  );
};

/**
 * The row the panel draws its item from: the project's own, else, for one on its way out, the row as it was when that was
 * asked, as the items may be read again without it before the answer.
 */
export const useRowOrMoving = (
  projectId: string,
  items: readonly SnapshotItem[],
  itemId: string,
): SnapshotItem | undefined => {
  const move = useItemMove(projectId, itemId);
  return items.find((each) => each.id === itemId) ?? (isOnItsWay(move) ? move.row : undefined);
};
