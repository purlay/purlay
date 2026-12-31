/** The keys of an item's row in the assigned work, in the order they are asked. */
import type { WorkItem } from '@purlay/types';
import { isMenuKey } from '../../../ui/menu';
import { isChooseAll, letGoFromBox, rangeStepOf } from '../parts/row-choice';
import type { SectionKey } from './model';

type RowPress = React.KeyboardEvent<HTMLElement>;

/** What the keys do. */
export interface ItemKeyRuns {
  readonly chooseSection: (section: SectionKey) => void;
  readonly extendFrom: (itemId: string, step: 1 | -1) => void;
  readonly stepFrom: (item: WorkItem, step: 'up' | 'down') => void;
  readonly open: (item: WorkItem) => void;
  readonly choose: (itemId: string, range: boolean) => void;
  /** Lets the chosen rows go; false where none was. */
  readonly letAllGo: () => boolean;
  /** M, where single keys are on: whether the key is the row's. */
  readonly allowed: (key: string) => boolean;
  readonly moveMenu: (item: WorkItem) => void;
  readonly rowMenu: (element: Element, item: WorkItem) => void;
}

/** Ctrl or ⌘ A and Shift+↑/↓, on the row itself. */
const chooseKey = (
  event: RowPress,
  item: WorkItem,
  section: SectionKey,
  runs: ItemKeyRuns,
): boolean => {
  if (isChooseAll(event)) {
    event.preventDefault();
    runs.chooseSection(section);
    return true;
  }
  const step = rangeStepOf(event);
  if (step === null) return false;
  // Taken from the list, whose arrows would stop on headings and add lines.
  event.preventDefault();
  event.stopPropagation();
  runs.extendFrom(item.id, step);
  return true;
};

/** Alt+↑/↓: one place, from the row or a button of it. */
const placeKey = (event: RowPress, item: WorkItem, runs: ItemKeyRuns): boolean => {
  if (!event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return false;
  if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return false;
  // Always taken here: elsewhere Alt+arrow is chat's next unread (manifest, addendum A5).
  event.preventDefault();
  // One press, one place: a held key repeats faster than the person's write budget (10 a second).
  if (!event.repeat) runs.stepFrom(item, event.key === 'ArrowUp' ? 'up' : 'down');
  return true;
};

/** The row's own keys, nothing held but Shift. */
const plainKey = (event: RowPress, item: WorkItem, runs: ItemKeyRuns): void => {
  if (event.key === 'Enter') {
    event.preventDefault();
    runs.open(item);
  } else if (event.key === ' ') {
    event.preventDefault();
    runs.choose(item.id, event.shiftKey);
  } else if (event.key === 'Escape' && runs.letAllGo()) {
    // The chosen rows go first; a second Escape is the page's again.
    event.preventDefault();
  } else if ((event.key === 'm' || event.key === 'M') && runs.allowed(event.key)) {
    event.preventDefault();
    runs.moveMenu(item);
  } else if (isMenuKey(event)) {
    event.preventDefault();
    runs.rowMenu(event.currentTarget, item);
  }
};

export const onMyWorkItemKey = (
  event: RowPress,
  item: WorkItem,
  section: SectionKey,
  runs: ItemKeyRuns,
): void => {
  if (event.nativeEvent.isComposing || letGoFromBox(event, runs.letAllGo)) return;
  const own = event.target === event.currentTarget;
  // A key on one of the row's own buttons (focus left on Due date by its picker) is still the row's move.
  const inRow =
    own ||
    (event.target instanceof HTMLButtonElement && event.currentTarget.contains(event.target));
  if (!inRow) return;
  if (own && chooseKey(event, item, section, runs)) return;
  if (placeKey(event, item, runs)) return;
  if (!own || event.metaKey || event.ctrlKey || event.altKey) return;
  plainKey(event, item, runs);
};
