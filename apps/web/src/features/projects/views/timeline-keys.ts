/**
 * What an arrow key does to the focused bar (D-407, from the owner's review in D-397): Left and Right move it a day, Shift a week, and Alt
 * moves only its due day, Ctrl or ⌘ only its start (D-412), which is how a bar is made longer or shorter from the keyboard. `null` is a
 * key that moves nothing.
 */
import type { SnapshotItem } from '@purlay/types';
import { movedDays } from './calendar-model';
import { dayName, dayNumber } from './timeline-model';

const DAYS_IN_WEEK = 7;

export interface KeyedDays {
  readonly startsOn: string | null;
  readonly dueOn: string | null;
}

/** A bar's two ends: the start day on the left, the due day on the right. */
export type BarEdge = 'start' | 'end';

type ItemDays = Pick<SnapshotItem, 'startsOn' | 'dueOn'>;

/**
 * One end of an item moved `count` days and the other kept (D-412): the start stops on the due day and the due day on the start, so
 * the bar is never shorter than a day. An end the item has no day for is not moved, and a move that comes to nothing is `null`.
 */
export const resizedDays = (item: ItemDays, edge: BarEdge, count: number): KeyedDays | null => {
  if (edge === 'start') {
    if (item.startsOn === null) return null;
    const was = dayNumber(item.startsOn);
    const start = item.dueOn === null ? was + count : Math.min(was + count, dayNumber(item.dueOn));
    return start === was ? null : { startsOn: dayName(start), dueOn: item.dueOn };
  }
  if (item.dueOn === null) return null;
  const was = dayNumber(item.dueOn);
  const due =
    item.startsOn === null ? was + count : Math.max(was + count, dayNumber(item.startsOn));
  return due === was ? null : { startsOn: item.startsOn, dueOn: dayName(due) };
};

export const daysAfterKey = (
  item: ItemDays,
  key: string,
  modifiers: { readonly shift: boolean; readonly alt: boolean; readonly mod: boolean },
): KeyedDays | null => {
  if (key !== 'ArrowLeft' && key !== 'ArrowRight') return null;
  // Ctrl or ⌘ with Alt is the browser's (⌘⌥ arrows change tabs): it is left to it.
  if (modifiers.mod && modifiers.alt) return null;
  const count = (key === 'ArrowLeft' ? -1 : 1) * (modifiers.shift ? DAYS_IN_WEEK : 1);
  if (modifiers.mod) return resizedDays(item, 'start', count);
  if (modifiers.alt) return resizedDays(item, 'end', count);
  const moved = movedDays(item, count);
  return moved.startsOn === null && moved.dueOn === null ? null : moved;
};
