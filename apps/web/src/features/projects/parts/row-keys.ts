/**
 * The keys of a row that is opened and chosen but has no cells of its own to enter: the items made or followed (D-532) and the
 * list over every project (#2386). One rule, so a key does the same on each.
 */
import type { WorkItem } from '@purlay/types';
import { isMenuKey } from '../../../ui/menu';
import { isChooseAll, rangeStepOf } from './row-choice';

/** What a row's keys do. */
export interface RowKeyRuns {
  readonly open: (item: WorkItem) => void;
  /** Space, with Shift every row from the last one chosen; none where no row is chosen. */
  readonly choose: ((itemId: string, range?: boolean) => void) | null;
  readonly chooseAll: () => void;
  readonly extend: (itemId: string, step: 1 | -1) => void;
  /** Lets the chosen rows go; false where none was. */
  readonly letAllGo: () => boolean;
  /** Its menu; none where the rows have none. */
  readonly menuUnder: ((element: Element, item: WorkItem) => void) | null;
}

/** A key on the row itself: whether the row took it. */
export const rowKeyTaken = (
  event: React.KeyboardEvent<HTMLElement>,
  item: WorkItem,
  runs: RowKeyRuns,
): boolean => {
  const arrow = event.key === 'ArrowUp' || event.key === 'ArrowDown';
  // There is no place to move to here, and elsewhere Alt+arrow is chat's next unread: the keys stay the list's.
  if (event.altKey) return arrow;
  if (event.metaKey || event.ctrlKey) {
    if (!isChooseAll(event) || runs.choose === null) return false;
    runs.chooseAll();
    return true;
  }
  if (arrow) {
    const step = rangeStepOf(event);
    if (step === null || runs.choose === null) return false;
    // Taken from the list, whose own arrows would move the focus once more.
    event.stopPropagation();
    runs.extend(item.id, step);
    return true;
  }
  if (isMenuKey(event) && runs.menuUnder !== null) {
    runs.menuUnder(event.currentTarget, item);
    return true;
  }
  switch (event.key) {
    case 'Enter':
      runs.open(item);
      return true;
    case ' ':
      runs.choose?.(item.id, event.shiftKey);
      return true;
    case 'Escape':
      return runs.letAllGo();
    default:
      return false;
  }
};
