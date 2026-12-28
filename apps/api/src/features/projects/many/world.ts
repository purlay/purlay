/**
 * The items a request of many changes judges them against, as its transaction holds them and then as the changes accepted so far
 * leave them: pure, in memory, so that no item costs a statement of its own.
 */
import type { ItemRow, Place } from '../item-row';

/** An item where it is: all that is asked of one the request does not name. */
export interface PlacedItem extends Place {
  readonly id: string;
}

/** An item the request holds, with everything a change of many may set on it; its words stay in the database, but for its title. */
export type HeldItem = Place &
  Pick<
    ItemRow,
    | 'id'
    | 'number'
    | 'title'
    | 'priority'
    | 'assignee_id'
    | 'starts_on'
    | 'due_on'
    | 'rank'
    | 'updated_at'
  >;

export const HELD_COLUMNS = [
  'id',
  'project_id',
  'type_id',
  'status_id',
  'parent_id',
  'depth',
  'state',
  'number',
  'title',
  'priority',
  'assignee_id',
  'starts_on',
  'due_on',
  'rank',
  'updated_at',
] as const;

export interface World {
  /** Where an item is now, `undefined` for one the request did not read. */
  readonly find: (id: string) => PlacedItem | undefined;
  /** The item and every item under it, each after its parent. */
  readonly branchOf: (id: string) => readonly PlacedItem[];
  /** Puts an item where a change leaves it. */
  readonly put: (item: PlacedItem) => void;
}

export const worldOf = (items: Iterable<PlacedItem>): World => {
  const byId = new Map<string, PlacedItem>();
  const under = new Map<string, Set<string>>();
  const put = (item: PlacedItem): void => {
    const before = byId.get(item.id)?.parent_id ?? null;
    if (before !== null) under.get(before)?.delete(item.id);
    if (item.parent_id !== null) {
      const siblings = under.get(item.parent_id) ?? new Set();
      under.set(item.parent_id, siblings.add(item.id));
    }
    byId.set(item.id, item);
  };
  for (const item of items) put(item);
  const branchOf = (id: string): readonly PlacedItem[] => {
    const item = byId.get(id);
    return item === undefined ? [] : [item, ...[...(under.get(id) ?? [])].flatMap(branchOf)];
  };
  return { find: (id) => byId.get(id), branchOf, put };
};
