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
    | 'estimate_minutes'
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
  'estimate_minutes',
  'rank',
  'updated_at',
] as const;

export interface World {
  /** Where an item is now, `undefined` for one the request did not read. */
  readonly find: (id: string) => PlacedItem | undefined;
  /** The item and every item under it, each after its parent. */
  readonly branchOf: (id: string) => readonly PlacedItem[];
  /** The items above an item, its parent first. */
  readonly above: (id: string) => readonly string[];
  /** How many items under it are open. */
  readonly openUnder: (id: string) => number;
  /** How many levels its branch spans, its own among them. */
  readonly heightOf: (id: string) => number;
  /** Puts an item where a change leaves it. */
  readonly put: (item: PlacedItem) => void;
}

/** The rows by a key of theirs, those of one key in the order given. */
export const grouped = <Row>(
  rows: Iterable<Row>,
  keyOf: (row: Row) => string,
): ReadonlyMap<string, readonly Row[]> => {
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const group = groups.get(keyOf(row));
    if (group === undefined) groups.set(keyOf(row), [row]);
    else group.push(row);
  }
  return groups;
};

/** What is under an item, counted as items come and go, so that no question about a branch walks it. */
interface Totals {
  open: number;
  /** How many items are one level under it, two, and so on. */
  readonly levels: number[];
}

export const worldOf = (items: Iterable<PlacedItem>): World => {
  const byId = new Map<string, PlacedItem>();
  const under = new Map<string, Set<string>>();
  const totals = new Map<string, Totals>();
  const above = (id: string): readonly string[] => {
    const ids: string[] = [];
    for (
      let parent = byId.get(id)?.parent_id ?? null;
      parent !== null;
      parent = byId.get(parent)?.parent_id ?? null
    )
      ids.push(parent);
    return ids;
  };
  /** Counts an item and what is under it in, or out, of everything above it. */
  const count = ({ id, state }: PlacedItem, by: 1 | -1): void => {
    const own = totals.get(id);
    const open = (own?.open ?? 0) + (state === 'open' ? 1 : 0);
    const levels = [1, ...(own?.levels ?? [])];
    for (const [distance, parent] of above(id).entries()) {
      const total = totals.get(parent) ?? { open: 0, levels: [] };
      total.open += by * open;
      for (const [level, held] of levels.entries())
        total.levels[distance + level] = (total.levels[distance + level] ?? 0) + by * held;
      totals.set(parent, total);
    }
  };
  const put = (item: PlacedItem): void => {
    const before = byId.get(item.id);
    byId.set(item.id, item);
    if (before?.parent_id === item.parent_id && before.state === item.state) return;
    if (before !== undefined) {
      byId.set(item.id, before);
      count(before, -1);
      byId.set(item.id, item);
    }
    count(item, 1);
    if (before !== undefined && before.parent_id !== null)
      under.get(before.parent_id)?.delete(item.id);
    if (item.parent_id === null) return;
    const siblings = under.get(item.parent_id) ?? new Set();
    under.set(item.parent_id, siblings.add(item.id));
  };
  for (const item of items) put(item);
  const branchOf = (id: string): readonly PlacedItem[] => {
    const item = byId.get(id);
    return item === undefined ? [] : [item, ...[...(under.get(id) ?? [])].flatMap(branchOf)];
  };
  return {
    find: (id) => byId.get(id),
    branchOf,
    above,
    openUnder: (id) => totals.get(id)?.open ?? 0,
    heightOf: (id) => (totals.get(id)?.levels.findLastIndex((held) => held > 0) ?? -1) + 2,
    put,
  };
};
