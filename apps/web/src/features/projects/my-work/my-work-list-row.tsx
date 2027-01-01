/** One row of the items made or followed (D-532): My work's row, opened, chosen and asked of by its pointer and keys. */
import type { WorkItem } from '@purlay/types';
import { cn } from '../../../ui/cn';
import type { RowAttributes } from '../../../ui/windowed-rows';
import { letGoFromBox } from '../parts/row-choice';
import { rowKeyTaken, type RowKeyRuns } from '../parts/row-keys';
import type { RowHold } from '../views/row-hold';

/** What the row's pointer and keys do. */
export interface ListRowRuns extends RowKeyRuns {
  /** A press on a phone: the row's sheet, or with rows chosen one more of them. */
  readonly press: (item: WorkItem) => void;
  readonly contextMenu: (event: React.MouseEvent<HTMLElement>, item: WorkItem) => void;
  readonly pointerDown: (event: React.PointerEvent<HTMLElement>) => void;
  readonly focused: (itemId: string) => void;
  /** A finger held on a phone's row chooses it (D-415). */
  readonly hold: RowHold;
}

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
      runs.hold.contextMenu(event);
      runs.contextMenu(event, item);
    }}
    onPointerDown={(event) => {
      runs.hold.pointerDown(event, item.id);
      runs.pointerDown(event);
    }}
    onPointerMove={runs.hold.pointerMove}
    onPointerUp={runs.hold.letGo}
    onPointerCancel={runs.hold.letGo}
    onClick={(event) => {
      // A click in what the row opened (its picker: portaled, yet its React child) is theirs.
      if (event.target instanceof Node && event.currentTarget.contains(event.target))
        runs.press(item);
    }}
    onKeyDown={(event) => {
      if (event.nativeEvent.isComposing || letGoFromBox(event, runs.letAllGo)) return;
      if (event.target !== event.currentTarget) return;
      if (rowKeyTaken(event, item, runs)) event.preventDefault();
    }}
    className={cn(
      attributes.className,
      // A held finger chooses the row on a phone: it selects no words on the way.
      'group cursor-default focus-visible:-outline-offset-focus max-phone:select-none',
      chosen
        ? 'bg-table-selected hover:bg-table-selected-hover'
        : cn('hover:bg-table-hover', menuOpen && 'bg-table-hover'),
    )}
  >
    {children}
  </div>
);
