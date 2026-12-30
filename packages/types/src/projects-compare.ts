/** The comparisons a sort of a project's items is made of (D-432): one key at a time, a missing value last either way. */
import type { SnapshotItem } from './projects';

export type SortDirection = 'asc' | 'desc';

export type ItemCompare = (a: SnapshotItem, b: SnapshotItem) => number;

/** A key's own order, one way or the other; a missing value sorts last either way. */
export const byNullable = <Value>(
  value: (item: SnapshotItem) => Value | null,
  compare: (a: Value, b: Value) => number,
  dir: SortDirection = 'asc',
): ItemCompare => {
  const way = dir === 'asc' ? 1 : -1;
  return (a, b) => {
    const left = value(a);
    const right = value(b);
    if (left === null && right === null) return 0;
    if (left === null) return 1;
    if (right === null) return -1;
    return way * compare(left, right);
  };
};

export const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
export const byNumber = (a: number, b: number): number => a - b;
