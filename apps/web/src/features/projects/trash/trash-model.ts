/** What the Trash page works out of what the server says, apart from the drawing of it. */
import type { TrashEntry } from '@purlay/types';
import { daysFrom, type DayOfInstant } from '../health-words';

/** Whole days before a deletion goes for good, by the workspace's calendar; none on its last day and once that is past. */
export const daysLeft = (
  { purgeAt }: Pick<TrashEntry, 'purgeAt'>,
  now: Date,
  dayOf: DayOfInstant,
): number => Math.max(0, daysFrom(dayOf(now.toISOString()), dayOf(purgeAt)));

/** The acts a row offers, in the order they are drawn. */
export type TrashAct = 'restore' | 'purge';

/**
 * Who takes the focus of a row that has left: the rows that were after it, then those before it, the nearest first, of those still
 * there.
 */
export const besideGone = (
  before: readonly string[],
  now: readonly string[],
  gone: string,
): readonly string[] => {
  const at = before.indexOf(gone);
  if (at === -1) return [];
  const there = new Set(now);
  return [...before.slice(at + 1), ...before.slice(0, at).toReversed()].filter((id) =>
    there.has(id),
  );
};
