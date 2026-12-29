/**
 * A project's types or statuses changed by two people at once (#2483): the list is saved whole, so what the person did to it is
 * laid on the list as it is saved now (`laid-list.ts`).
 */
import type { WorkItemGlyph, WorkItemState } from '@purlay/types';
import { laidList } from '../../data/laid-list';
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

const rowOf = (over: ShapeRow, mine: ShapeRow, now: ShapeRow): ShapeRow => ({
  ...now,
  ...(mine.name === over.name ? {} : { name: mine.name }),
  ...(mine.contains === over.contains ? {} : { contains: mine.contains }),
  ...(mine.category === over.category ? {} : { category: mine.category }),
});

const lay = laidList<ShapeRow>({
  keyOf: (row) => row.key,
  rowOf,
  // Gone, unless the person has written in it, when it is added anew with their words.
  removed: (over, { id, ...mine }) => {
    const asItWas = JSON.stringify(rowOf(over, mine, over)) === JSON.stringify(over);
    return id !== undefined && asItWas ? null : mine;
  },
});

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
