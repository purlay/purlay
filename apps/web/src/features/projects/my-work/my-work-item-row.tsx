/**
 * An item's row in the assigned work: the pointer and keys that open, choose, move and drag it, around the row as it is drawn
 * (`my-work-row.tsx`).
 */
import { cssVar } from '@purlay/tokens';
import { cn } from '../../../ui/cn';
import type { RowAttributes } from '../../../ui/windowed-rows';
import type { RowHold } from '../views/row-hold';
import { onMyWorkItemKey, type ItemKeyRuns } from './my-work-item-keys';
import type { Line } from './my-work-lines';

/** How much of the carried row stays where it was taken from: its place, faint, as the List's (spec §3's 40 % on the token, D-387). */
const CARRIED_DIM = cssVar('opacity-carried');

export interface ItemRowRuns extends ItemKeyRuns {
  readonly focused: (itemId: string) => void;
  readonly contextMenu: (event: React.MouseEvent<HTMLElement>, itemId: string) => void;
  readonly pointerDown: (
    event: React.PointerEvent<HTMLElement>,
    line: Extract<Line, { kind: 'item' }>,
  ) => void;
  /** A press on the row. */
  readonly press: (line: Extract<Line, { kind: 'item' }>) => void;
  /** A finger held on a phone's row chooses it (D-415). */
  readonly hold: RowHold;
}

export const ItemRow = ({
  line,
  attributes,
  chosen,
  menuOpen,
  carried,
  phone,
  inner,
  runs,
  children,
}: {
  readonly line: Extract<Line, { kind: 'item' }>;
  readonly attributes: RowAttributes;
  readonly chosen: boolean;
  /** Its context menu is open: the row stays marked while the pointer is in the menu. */
  readonly menuOpen: boolean;
  /** Its copy is under the pointer. */
  readonly carried: boolean;
  readonly phone: boolean;
  /** Where the row's moving element is kept, by item (`use-row-flip.ts`). */
  readonly inner: React.RefObject<Map<string, HTMLElement>>;
  readonly runs: ItemRowRuns;
  readonly children: React.ReactNode;
}): React.JSX.Element => {
  const { item } = line;
  return (
    <div
      {...attributes}
      role="row"
      data-line="item"
      data-item-row=""
      data-item={item.id}
      data-section={line.section}
      data-index={line.index}
      aria-selected={chosen}
      onFocus={(event) => {
        // The list's own: the row with the tab stop.
        attributes.onFocus(event);
        if (event.target === event.currentTarget) runs.focused(item.id);
      }}
      onContextMenu={(event) => {
        runs.hold.contextMenu(event);
        runs.contextMenu(event, item.id);
      }}
      onPointerDown={(event) => {
        runs.hold.pointerDown(event, item.id);
        runs.pointerDown(event, line);
      }}
      onPointerMove={runs.hold.pointerMove}
      onPointerUp={runs.hold.letGo}
      onPointerCancel={runs.hold.letGo}
      onClick={(event) => {
        // A click in what the row opened (its menus, its picker: portaled, yet its React children) is theirs.
        if (!(event.target instanceof Node) || !event.currentTarget.contains(event.target)) return;
        runs.press(line);
      }}
      onKeyDown={(event) => {
        onMyWorkItemKey(event, item, line.section, runs);
      }}
      className={cn(
        attributes.className,
        'group focus-visible:-outline-offset-focus',
        // A held finger chooses the row on a phone: it selects no words on the way.
        phone ? 'select-none' : 'cursor-default',
        chosen ? 'bg-table-selected hover:bg-table-selected-hover' : 'hover:bg-table-hover',
        // The row whose context menu is open stays marked while the pointer is in the menu.
        menuOpen && !chosen && 'bg-table-hover',
      )}
      // The carried row's place, dimmed while its copy is under the pointer (spec §3).
      style={carried ? { ...attributes.style, opacity: CARRIED_DIM } : attributes.style}
    >
      <div
        ref={(element) => {
          if (element === null) inner.current.delete(item.id);
          else inner.current.set(item.id, element);
        }}
        className="h-full"
      >
        {children}
      </div>
    </div>
  );
};
