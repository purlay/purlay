/**
 * What an arrow key does to the focused bar (D-407, from the owner's review in D-397): Left and Right move it a day, Shift a week, and Alt
 * moves only its due day, which is how a bar is made longer or shorter from the keyboard. `null` is a key that moves nothing.
 */
import type { SnapshotItem } from '@purlay/types';
import { movedDays } from './calendar-model';
import { dayName, dayNumber } from './timeline-model';

const DAYS_IN_WEEK = 7;

export interface KeyedDays {
  readonly startsOn: string | null;
  readonly dueOn: string | null;
}

export const daysAfterKey = (
  item: Pick<SnapshotItem, 'startsOn' | 'dueOn'>,
  key: string,
  modifiers: { readonly shift: boolean; readonly alt: boolean },
): KeyedDays | null => {
  if (key !== 'ArrowLeft' && key !== 'ArrowRight') return null;
  const count = (key === 'ArrowLeft' ? -1 : 1) * (modifiers.shift ? DAYS_IN_WEEK : 1);
  if (!modifiers.alt) {
    const moved = movedDays(item, count);
    return moved.startsOn === null && moved.dueOn === null ? null : moved;
  }
  // The due day alone: an item with none has no end to move.
  if (item.dueOn === null) return null;
  return { startsOn: item.startsOn, dueOn: dayName(dayNumber(item.dueOn) + count) };
};
