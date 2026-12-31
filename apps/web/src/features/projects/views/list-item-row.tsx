/** An item's row in the List: what its box takes of the pointer and the keys. What it shows is `tree-row.tsx`'s. */
import type { SnapshotItem } from '@purlay/types';
import { cn } from '../../../ui/cn';
import { CELL_ATTRIBUTE, ownRowOf } from '../../../ui/grid-focus';
import { blockedProps } from '../blocking';
import { editsOnClick, isEditableColumn } from './cell-edit';
import { inCellEditor } from './cell-editor';
import { chosenSubject } from './chosen-menu';
import { onItemRowKey, type RowKeyParts } from './list-row-keys';
import type { ListRowParts, RowAttributes } from './list-row-parts';
import type { Line } from './tree-lines';
import { RowBody } from './tree-row';

type ItemLine = Line & { kind: 'item' };

/** What an item's row reads of the List: what its keys do, its drag, and what its cells are drawn from. */
type ItemRowParts = RowKeyParts & Pick<ListRowParts, 'drag' | 'phone' | 'ctx'>;

const NO_ITEMS: readonly SnapshotItem[] = [];

const onRowPointerDown = (
  event: React.PointerEvent<HTMLElement>,
  { item }: ItemLine,
  { menu, drag, choice, list }: ItemRowParts,
): void => {
  menu.pointerDown(event);
  // Carried only from its grip: a press on a cell is a click, which edits it (D-448).
  if (event.target instanceof Element && event.target.closest('[data-drag-handle]') !== null)
    drag.pointerDown(event, list.tree.byId.get(item.id) ?? item);
  choice.hold.pointerDown(event, item.id);
};

const onRowClick = (
  event: React.MouseEvent<HTMLElement>,
  { item }: ItemLine,
  { drag, choice, phone, edits, actions }: ItemRowParts,
): void => {
  // A choice in the row's menus is drawn elsewhere in the page but bubbles here: not a click on the row.
  if (!event.currentTarget.contains(event.target as Node)) return;
  // The end of a drag, or of a hold that chose the row, is not a click on the row.
  if (drag.consumeClick() || choice.hold.consumeClick()) return;
  // With rows chosen, a tap on a phone chooses one more (or lets it go), as My work's does.
  if (phone && choice.choosing) {
    choice.choose(item.id);
    return;
  }
  // A plain click on a cell this person edits in place edits it; the title's opens the item, and a double click edits it
  // (spec §4.5, D-448).
  const column =
    event.target instanceof Element
      ? (event.target.closest(`[${CELL_ATTRIBUTE}]`)?.getAttribute(CELL_ATTRIBUTE) ?? null)
      : null;
  const plain = !event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey;
  if (plain && isEditableColumn(column) && editsOnClick(column) && edits.editable.includes(column))
    edits.startEdit(item.id, column);
  else actions.open(item.id);
};

export const ItemRow = ({
  line,
  attributes,
  placed,
  dropLine,
  level,
  stopCell,
  parts,
}: {
  readonly line: ItemLine;
  readonly attributes: RowAttributes;
  /** What a carried row's place wears over the row's own (`list-rows.tsx`). */
  readonly placed: React.HTMLAttributes<HTMLElement>;
  readonly dropLine: React.ReactNode;
  readonly level: number;
  /** The column of the cell with the tab stop, in the row that has it. */
  readonly stopCell: string | null;
  readonly parts: ItemRowParts;
}): React.JSX.Element => {
  const { work, view, choice, menu, edits } = parts;
  const { item } = line;
  const { hold } = choice;
  const opened = view.openId === item.id;
  const isChosen = choice.selected.has(item.id);
  return (
    <div
      {...attributes}
      role="row"
      aria-level={level}
      aria-posinset={line.posInSet}
      aria-setsize={line.setSize}
      aria-expanded={line.hasChildren ? line.expanded : undefined}
      // Selected is chosen (D-416), where rows can be chosen; the row open in the panel is the current one.
      aria-selected={work.rights.edit ? isChosen : undefined}
      aria-current={opened ? 'true' : undefined}
      onFocus={(event) => {
        // The list's own: the row with the tab stop.
        attributes.onFocus(event);
        if (ownRowOf(event.target) === event.currentTarget) choice.focusedOn(item.id);
      }}
      data-item-row=""
      data-item-id={item.id}
      // The row whose context menu is open stays marked while the pointer is in the menu (`tree-row.tsx`).
      data-menu-for={
        menu.target?.open === true && menu.target.subject.itemId === item.id ? '' : undefined
      }
      onPointerDown={(event) => {
        onRowPointerDown(event, line, parts);
      }}
      onPointerMove={hold.pointerMove}
      onPointerUp={hold.letGo}
      onPointerCancel={hold.letGo}
      onContextMenu={(event) => {
        hold.contextMenu(event);
        menu.contextMenu(event, chosenSubject(item.id, choice.selected));
      }}
      onClick={(event) => {
        onRowClick(event, line, parts);
      }}
      onDoubleClick={(event) => {
        if (!(event.target instanceof Element) || inCellEditor(event.target)) return;
        if (event.target.closest(`[${CELL_ATTRIBUTE}="title"]`) === null) return;
        if (event.target.closest('button') !== null) return;
        edits.startEdit(item.id, 'title');
      }}
      onKeyDown={(event) => {
        onItemRowKey(event, item, parts);
      }}
      className={cn(
        attributes.className,
        // A held finger chooses the row on a phone: it selects no words on the way. A row is carried from its grip alone, which
        // says so under the pointer (D-448).
        'chosen-forced group cursor-default focus-visible:-outline-offset-focus max-phone:select-none',
      )}
      {...placed}
    >
      <RowBody
        line={line}
        under={parts.list.tree.children.get(item.id) ?? NO_ITEMS}
        noted={work.notes.get(item.id)}
        movingBack={work.movingBack.has(item.id)}
        opened={opened}
        isChosen={isChosen}
        stop={attributes.tabIndex}
        stopCell={stopCell}
        editing={edits.editing?.itemId === item.id ? edits.editing.column : null}
        {...blockedProps(work, item.id)}
        ctx={parts.ctx}
      />
      {dropLine}
    </div>
  );
};
