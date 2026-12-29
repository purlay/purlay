/**
 * A project's types or statuses changed by two people at once (#2483): the list is saved whole, so what the person did to it is
 * laid on the list as it is saved now. What they renamed, moved, added or removed is theirs; every other row is as it is saved,
 * with a row somebody else added meanwhile in it.
 */
import type { WorkItemGlyph, WorkItemState } from '@purlay/types';
import type { ListField } from '../../data/use-begun-form';

export interface ShapeRow {
  /** The kept entry's id; none for one added here. */
  readonly id?: string;
  /** A key for the list while it is edited: the id, or one made for a new row. */
  readonly key: string;
  readonly name: string;
  readonly glyph?: WorkItemGlyph;
  readonly contains?: boolean;
  readonly category?: WorkItemState;
}

type Rows = readonly ShapeRow[];

const byKey = (rows: Rows): ReadonlyMap<string, ShapeRow> =>
  new Map(rows.map((row) => [row.key, row]));

/** `keys`, with each of `others` it has not put after the one it follows among them. */
const withPlaced = (keys: readonly string[], others: readonly string[]): readonly string[] => {
  const placed = [...keys];
  others.forEach((key, at) => {
    if (placed.includes(key)) return;
    const before = others[at - 1];
    placed.splice(before === undefined ? 0 : placed.indexOf(before) + 1, 0, key);
  });
  return placed;
};

const inOrder = (rows: Rows, among: ReadonlyMap<string, ShapeRow>): string =>
  rows
    .filter((row) => among.has(row.key))
    .map((row) => row.key)
    .join();

/** The row as it is saved now, with only what the person changed of it. */
const rowOf = (over: ShapeRow, mine: ShapeRow, now: ShapeRow): ShapeRow => ({
  ...now,
  ...(mine.name === over.name ? {} : { name: mine.name }),
  ...(mine.contains === over.contains ? {} : { contains: mine.contains }),
  ...(mine.category === over.category ? {} : { category: mine.category }),
});

const lay = (over: Rows, mine: Rows, now: Rows): Rows => {
  const [was, theirs, saved] = [byKey(over), byKey(mine), byKey(now)];
  const moved = inOrder(over, theirs) !== inOrder(mine, was);
  const keys = moved
    ? withPlaced(
        mine.map((row) => row.key),
        now.map((row) => row.key),
      )
    : withPlaced(
        now.map((row) => row.key),
        mine.map((row) => row.key),
      );
  return keys.flatMap((key) => {
    const [before, wrote, is] = [was.get(key), theirs.get(key), saved.get(key)];
    if (wrote === undefined) return before === undefined && is !== undefined ? [is] : [];
    if (before === undefined) return [is ?? wrote];
    if (is !== undefined) return [rowOf(before, wrote, is)];
    // Removed by somebody else: gone, unless the person has written in it, when it is added anew with their words.
    const { id, ...row } = wrote;
    const asItWas = JSON.stringify(rowOf(before, wrote, before)) === JSON.stringify(before);
    return id !== undefined && asItWas ? [] : [row];
  });
};

/** A row added here has no id until it is saved; the answer has the rows as they were sent, in their order. */
const adopt = (mine: Rows, sent: Rows, saved: Rows): Rows => {
  const idOf = new Map(
    sent.flatMap((row, at) => {
      const made = saved[at];
      return row.id === undefined && made !== undefined ? [[row.key, made.key] as const] : [];
    }),
  );
  return mine.map(({ id, key, ...row }) => {
    const made = idOf.get(key) ?? id;
    return made === undefined ? { key, ...row } : { id: made, key: made, ...row };
  });
};

export const SHAPE_LIST: ListField<Rows> = { lay, adopt };
