/**
 * The items on their way from a project to another, and those that have gone (`item-move-to-project.tsx`): the one place that
 * knows a move the project's own items do not show yet. The server makes a move before its answer is here, so a read of the
 * items in between lacks one the person is looking at: its screen asks here before it says the item is not in the project.
 * Kept by the cache, not a component, as the panel the move was asked in may be closed, or open again, when the answer comes.
 */
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useCallback, useSyncExternalStore } from 'react';
import type { SnapshotItem } from '@purlay/types';

export type ItemMove =
  /** Asked, not answered: the item is drawn from its row as it was when it was asked. */
  | { readonly state: 'moving'; readonly row: SnapshotItem }
  /** Moved from here: an address that still names it here is followed to where it is. */
  | { readonly state: 'moved' };

interface Moves {
  readonly byItem: Map<string, ItemMove>;
  readonly readers: Set<() => void>;
}

const movesByClient = new WeakMap<QueryClient, Moves>();
const movesOf = (client: QueryClient): Moves => {
  const held = movesByClient.get(client) ?? { byItem: new Map(), readers: new Set() };
  movesByClient.set(client, held);
  return held;
};

const keyOf = (projectId: string, itemId: string): string => `${projectId}/${itemId}`;

/** What is known of an item's move out of `projectId`; none for an item nobody moved here. */
export const itemMoveOf = (
  client: QueryClient,
  projectId: string,
  itemId: string,
): ItemMove | undefined => movesOf(client).byItem.get(keyOf(projectId, itemId));

/** Says where an item's move out of `projectId` stands; `null` when it was refused, and the item is where it was. */
export const setItemMove = (
  client: QueryClient,
  projectId: string,
  itemId: string,
  move: ItemMove | null,
): void => {
  const { byItem, readers } = movesOf(client);
  if (move === null) byItem.delete(keyOf(projectId, itemId));
  else byItem.set(keyOf(projectId, itemId), move);
  for (const told of readers) told();
};

/** The move of the item a screen or its panel is open on, as it stands now. */
export const useItemMove = (projectId: string, itemId: string | null): ItemMove | undefined => {
  const client = useQueryClient();
  const subscribe = useCallback(
    (told: () => void): (() => void) => {
      const { readers } = movesOf(client);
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
 * The row the panel draws its item from: the project's own, else, for one on its way to another project, the row as it was when
 * the move was asked, as the items may be read again without it before the move is answered.
 */
export const useRowOrMoving = (
  projectId: string,
  items: readonly SnapshotItem[],
  itemId: string,
): SnapshotItem | undefined => {
  const move = useItemMove(projectId, itemId);
  return (
    items.find((each) => each.id === itemId) ?? (move?.state === 'moving' ? move.row : undefined)
  );
};
