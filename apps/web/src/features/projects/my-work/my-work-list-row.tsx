/** One row of the items made or followed (D-532): My work's row, opened, chosen and asked of by its pointer and keys. */
import type { WorkItem } from '@purlay/types';
import { cn } from '../../../ui/cn';
import { isMenuKey } from '../../../ui/menu';
import type { RowAttributes } from '../../../ui/windowed-rows';

/** What the row's pointer and keys do. */
export interface ListRowRuns {
  readonly open: (item: WorkItem) => void;
  /** A press on a phone: the row's sheet, or with rows chosen one more of them. */
  readonly press: (item: WorkItem) => void;
  /** Space, with Shift every row from the last one chosen; none where no row is chosen. */
  readonly choose: ((itemId: string, range: boolean) => void) | null;
  readonly chooseAll: () => void;
  readonly extend: (itemId: string, step: 'up' | 'down') => void;
  /** Lets the chosen rows go; false where none was. */
  readonly letAllGo: () => boolean;
  readonly menuUnder: (element: Element, item: WorkItem) => void;
  readonly contextMenu: (event: React.MouseEvent<HTMLElement>, item: WorkItem) => void;
  readonly pointerDown: (event: React.PointerEvent<HTMLElement>) => void;
  readonly focused: (itemId: string) => void;
}

const arrowOf = (key: string): 'up' | 'down' | null =>
  key === 'ArrowUp' ? 'up' : key === 'ArrowDown' ? 'down' : null;

/** A key on the row itself: whether the row took it. */
const keyTaken = (
  event: React.KeyboardEvent<HTMLElement>,
  item: WorkItem,
  runs: ListRowRuns,
): boolean => {
  const arrow = arrowOf(event.key);
  // There is no place to move to here, and elsewhere Alt+arrow is chat's next unread: the keys stay the list's.
  if (event.altKey) return arrow !== null;
  if (event.metaKey || event.ctrlKey) {
    if (event.shiftKey || event.key.toLowerCase() !== 'a' || runs.choose === null) return false;
    runs.chooseAll();
    return true;
  }
  if (arrow !== null) {
    if (!event.shiftKey || runs.choose === null) return false;
    // Taken from the list, whose own arrows would move the focus once more.
    event.stopPropagation();
    runs.extend(item.id, arrow);
    return true;
  }
  if (isMenuKey(event)) {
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

export const ListRow = ({
  item,
  attributes,
  chosen,
  menuOpen,
  runs,
  children,
}: {
  readonly item: WorkItem;
  readonly attributes: RowAttributes;
  readonly chosen: boolean;
  /** Its context menu is open: the row stays marked while the pointer is in the menu. */
  readonly menuOpen: boolean;
  readonly runs: ListRowRuns;
  readonly children: React.ReactNode;
}): React.JSX.Element => (
  <div
    {...attributes}
    role="row"
    data-line="item"
    data-item-row=""
    data-item={item.id}
    {...(runs.choose === null ? {} : { 'aria-selected': chosen })}
    onFocus={(event) => {
      attributes.onFocus(event);
      if (event.target === event.currentTarget) runs.focused(item.id);
    }}
    onContextMenu={(event) => {
      runs.contextMenu(event, item);
    }}
    onPointerDown={runs.pointerDown}
    onClick={(event) => {
      // A click in what the row opened (its picker: portaled, yet its React child) is theirs.
      if (event.target instanceof Node && event.currentTarget.contains(event.target))
        runs.press(item);
    }}
    onKeyDown={(event) => {
      if (event.nativeEvent.isComposing || event.target !== event.currentTarget) return;
      if (keyTaken(event, item, runs)) event.preventDefault();
    }}
    className={cn(
      attributes.className,
      'group cursor-default focus-visible:-outline-offset-focus',
      chosen
        ? 'bg-table-selected hover:bg-table-selected-hover'
        : cn('hover:bg-table-hover', menuOpen && 'bg-table-hover'),
    )}
  >
    {children}
  </div>
);
