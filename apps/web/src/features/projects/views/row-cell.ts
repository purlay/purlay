/** What a cell of an item's row is drawn from (`list-cells.tsx`, `list-title-cell.tsx`): the row, its item now, and its editors. */
import { labelsWorn, type ProjectLabel, type SnapshotItem } from '@purlay/types';
import type { useI18n } from '../../../i18n/i18n-provider';
import { CELL_ATTRIBUTE } from '../../../ui/grid-focus';
import { isChosenKind } from '../fields/field-text';
import type { ChoiceEditorProps } from './cell-choice-editors';
import { editsOnClick, isChosenColumn, type EditableColumn } from './cell-edit';
import type { TitleEditor } from './cell-editor';
import type { Note } from './project-views';
import type { RowContext } from './row-context';
import type { Line } from './tree-lines';

/** An item's row as the List gives it: its line, its state, and what every row shares. */
export interface RowBodyProps {
  readonly line: Line & { kind: 'item' };
  /** The items directly under it, as the tree holds them: the same list until one of them changes. */
  readonly under: readonly SnapshotItem[];
  readonly noted: Note | undefined;
  readonly movingBack: boolean;
  readonly opened: boolean;
  readonly isChosen: boolean;
  readonly stop: 0 | -1;
  /** The column whose cell holds the grid's tab stop (D-446): only ever on the row with the stop, else none. */
  readonly stopCell: string | null;
  /** The column whose cell is being edited in place (D-448): only ever on the row edited, else none. */
  readonly editing: EditableColumn | null;
  /** How many open items block it (0: not blocked), and the first of them as a line names it (plan G2.6). */
  readonly blockedCount: number;
  readonly firstBlocker: string;
  /** How many open items it holds back. */
  readonly blocksCount: number;
  readonly ctx: RowContext;
}

/** How many of the items under a row are done: with how many there are, all the row draws of them (its "2/5"). */
export const doneAmong = (under: readonly SnapshotItem[]): number =>
  under.filter((child) => child.state === 'done').length;

type Words = Pick<ReturnType<typeof useI18n>, 't' | 'locale' | 'format'>;

/** What a cell the keys walk carries (`walked`). */
interface WalkedCell {
  readonly [CELL_ATTRIBUTE]?: string;
  readonly 'data-edits'?: 'typed' | 'chosen';
  readonly 'data-editing'?: string;
  readonly 'aria-readonly'?: true;
  readonly tabIndex?: 0;
}

export interface RowCell extends Words {
  readonly row: RowBodyProps;
  /** The row's item as the held snapshot has it now. */
  readonly item: SnapshotItem;
  readonly itemKey: string;
  /** Its labels the project still has, in their order. */
  readonly worn: readonly ProjectLabel[];
  /** A cell's place among the columns drawn, for a screen reader; none where the row is no table of columns. */
  readonly at: (column: string) => number | undefined;
  /**
   * What a cell the keys walk carries (D-446): its column, and the tab stop while it holds it. Only the cell with the stop is
   * focusable, so a press on the row focuses the row, as it did; none where the row is no table of columns. A cell this person
   * edits in place says so under the pointer (`data-edits`) and while its editor is open (`data-editing`); one nobody may
   * change here is read-only to a screen reader (D-448).
   */
  readonly walked: (column: string) => WalkedCell;
  /** Whether this person edits the column's cells in place here (a desk's row, with the right to). */
  readonly editsHere: (column: EditableColumn) => boolean;
  /** An editor of this row's cell: its item, its key, and the List's side of it for the column it edits. */
  readonly choiceOf: (column: EditableColumn) => ChoiceEditorProps;
  /** The same for an editor typed into, whose text may be dropped. */
  readonly editorOf: (column: EditableColumn) => React.ComponentProps<typeof TitleEditor>;
}

/** The columns whose cells nobody edits: who made and last changed an item, and when. */
const NEVER_EDITED: ReadonlySet<string> = new Set(['createdBy', 'editedBy', 'edited']);

/** Made once for a drawing of the row, and given to each of its cells. */
export const rowCellOf = (
  row: RowBodyProps,
  item: SnapshotItem,
  { t, locale, format }: Words,
): RowCell => {
  const { ctx, editing, stopCell } = row;
  const { work, columns } = ctx;
  const itemKey = ctx.keyOf(item);
  const choiceOf = (column: EditableColumn): ChoiceEditorProps => ({
    item,
    itemKey,
    onSave: (save, seen): void => {
      ctx.cellEdit.save(item, save, seen);
    },
    onEnd: (how): void => {
      ctx.cellEdit.end(item, column, how);
    },
  });
  return {
    t,
    locale,
    format,
    row,
    item,
    itemKey,
    worn: labelsWorn(item, work.labels),
    at: (column) => (columns === null ? undefined : columns.indexOf(column) + 1),
    walked: (column): WalkedCell => {
      if (columns === null) return {};
      const edits = ctx.editable.find((each) => each === column && editsOnClick(each));
      const fieldKind = ctx.fieldColumns.get(column)?.field.kind;
      const chosen =
        edits !== undefined &&
        (fieldKind === undefined ? isChosenColumn(edits) : isChosenKind(fieldKind));
      return {
        [CELL_ATTRIBUTE]: column,
        // A cell chosen from takes the pointer's hand, one typed into its text cursor (spec §4.5).
        ...(edits === undefined ? {} : { 'data-edits': chosen ? 'chosen' : 'typed' }),
        ...(editing === column ? { 'data-editing': column } : {}),
        ...(!work.rights.edit || NEVER_EDITED.has(column) ? { 'aria-readonly': true } : {}),
        ...(stopCell === column ? { tabIndex: 0 as const } : {}),
      };
    },
    editsHere: (column) => ctx.editable.includes(column),
    choiceOf,
    editorOf: (column) => ({
      ...choiceOf(column),
      onDropped: (): void => {
        ctx.cellEdit.dropped(item, column);
      },
    }),
  };
};
