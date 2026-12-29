/**
 * The List's cells edited in place (D-448): which cell is open, what its save sends and says, and where the focus goes as it
 * closes. What a column's save is made of is `cell-saves.ts`'s, where Tab goes `cell-edit.ts`'s.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isFieldRef, itemKeyOf, type SnapshotItem, type User } from '@purlay/types';
import { codeOf, failureKey } from '../../../data/failure';
import { useI18n } from '../../../i18n/i18n-provider';
import { CELL_ATTRIBUTE } from '../../../ui/grid-focus';
import type { FieldColumns } from '../fields/field-cell';
import { fieldColumnOf } from '../fields/field-text';
import { placeKey } from '../fields/field-values';
import { claimsGoneOption, stayedAt, useRecoverGoneOption } from '../fields/gone-option';
import { useWorkToast } from '../parts/work-toast';
import { usePutBack } from '../put-back';
import { useAssigneeMove } from './assignee-move';
import {
  editableColumnsOf,
  isChosenColumn,
  itemLineFrom,
  tabStep,
  type CellSave,
  type EditableColumn,
  type EditEnd,
} from './cell-edit';
import { fieldSave, isValueSave, valueSave } from './cell-saves';
import type { ChangeEnd, ProjectWork, WorkActions } from './project-views';
import type { CellEdits } from './row-context';
import { fadeSaved } from './saved-fade';
import { useCellConflict, type CellConflict, type SaidHere } from './use-cell-conflict';
import type { FocusBack } from './use-focus-back';
import type { ListLines } from './use-list-lines';
import type { InnerBoxes } from './use-row-motion';

/** The cell being edited, by its item and column. */
interface EditedCell {
  readonly itemId: string;
  readonly column: EditableColumn;
}

type SaveCell = (
  item: SnapshotItem,
  save: CellSave,
  /** The item as the editor saw it when it opened: what the save is guarded against (#1980). */
  seen: SnapshotItem,
  /** Try again's: the item is read first, so a save already taken is said as saved, once (spec §7.8). */
  retry?: boolean,
) => void;

/** Fades a cell once the server takes its save, where its row is drawn. */
type FadeWhenTaken = (itemId: string, column: EditableColumn) => (end: ChangeEnd) => void;

export interface CellEditing {
  /** The columns drawn whose cells this person edits in place. */
  readonly editable: readonly EditableColumn[];
  readonly editing: EditedCell | null;
  /** Opens a cell's editor where this person edits that column in place. */
  readonly startEdit: (itemId: string, column: EditableColumn) => void;
  /** Ticks a checkbox field's cell, or takes its tick off; false for a column that is no checkbox field. */
  readonly toggleTick: (itemId: string, column: string) => boolean;
  /** The List's side of a cell's editor: one object, so a row redraws only when its own edit changes (D-448). */
  readonly cellEdit: CellEdits;
  readonly fadeWhenTaken: FadeWhenTaken;
  readonly conflict: CellConflict;
}

/** The cell edited in place, one at a time: its row draws the editor. */
const useEditedCell = (
  index: ReadonlyMap<string, number>,
  editable: readonly EditableColumn[],
): readonly [EditedCell | null, React.Dispatch<React.SetStateAction<EditedCell | null>>] => {
  const [editing, setEditing] = useState<EditedCell | null>(null);
  // An edit whose row or column left what is drawn (a filter, a hidden column, rights taken away) is over: its editor, taken
  // away with it, saved or said what it held; it does not come back with the row.
  const editGone =
    editing !== null && (!index.has(editing.itemId) || !editable.includes(editing.column));
  useEffect(() => {
    if (editGone) setEditing(null);
  }, [editGone]);
  return [editing, setEditing];
};

/**
 * Saves an edit, shown at once and sent guarded by the item as the editor saw it when it opened (`expectedUpdatedAt`, D-366,
 * #1980: a write that landed while the person typed or chose refuses it, and is theirs). An assignee goes as every assignment
 * does (`assignee-move.ts`; a status, as every move does, from its pill's menu: `status-moves.ts`); any other field
 * taken is said with its Undo, one that never reached the server puts the cell back and is said with Try again (spec §7), and
 * any other refusal is said beside the row. Another person's write of the same field is asked under the cell (spec §7.4).
 */
const useCellSave = ({
  work,
  actions,
  list: { tree },
  people,
  itemsNow,
  fadeWhenTaken,
  saidHere,
  reopen,
}: {
  /** Opens a cell's editor, unless another is open by now. */
  readonly reopen: (cell: EditedCell) => void;
  readonly work: ProjectWork;
  readonly actions: WorkActions;
  readonly list: ListLines;
  readonly people: readonly User[];
  readonly itemsNow: () => readonly SnapshotItem[];
  readonly fadeWhenTaken: FadeWhenTaken;
  readonly saidHere: SaidHere;
}): SaveCell => {
  const { t, locale } = useI18n();
  const { show } = useWorkToast();
  const putBack = usePutBack(work.project, actions);
  const moveAssignee = useAssigneeMove(work, actions);
  const recoverGone = useRecoverGoneOption(work.project.id, work.fields);
  /** The item as the project holds it now, for a toast's action that runs later. */
  const itemNow = (itemId: string): SnapshotItem | undefined =>
    itemsNow().find((each) => each.id === itemId);
  const saveCell: SaveCell = (item, save, seen, retry = false) => {
    // As the tree holds it now: a row's line may be older than a change of it that moved nothing.
    const now = tree.byId.get(item.id) ?? item;
    if (save.column === 'assignee') {
      if (save.assigneeId === now.assigneeId) return;
      const name =
        save.assigneeId === null
          ? t('projects.items.nobody')
          : (work.members.find((member) => member.user.id === save.assigneeId)?.user.displayName ??
            t('projects.work.former'));
      moveAssignee(
        now,
        { assigneeId: save.assigneeId, name },
        fadeWhenTaken(now.id, 'assignee'),
        seen,
        saidHere(now.id, 'assignee', { assigneeId: save.assigneeId }),
      );
      return;
    }
    // Try again is measured against the item the editor saw, as the snapshot read again since may hold the value already.
    const against = retry ? seen : now;
    const field = isValueSave(save)
      ? valueSave(t, locale, against, save, work.fields, people)
      : fieldSave(t, locale, against, save, work.labels);
    if (field === null) return;
    const key = itemKeyOf(work.project.key, now.number);
    // A choice of a project's field, which the server refuses where its option was deleted unseen (#2179).
    const choice = isValueSave(save)
      ? { ...save, field: work.fields.find((each) => fieldColumnOf(each) === save.column) }
      : null;
    const optionGone = (failure: unknown): boolean =>
      choice !== null && claimsGoneOption(choice.field, choice.value, failure);
    actions.change(
      now,
      field.shown,
      field.sent,
      (end, failure) => {
        if (end === 'accepted') {
          fadeWhenTaken(now.id, save.column)(end);
          show({
            glyph: 'check',
            message: field.said(key),
            actionLabel: t('projects.board.undo'),
            onAction: (): void => {
              putBack({
                item: now,
                left: field.shown,
                back: { shown: field.back, request: field.sentBack },
              });
            },
          });
          return;
        }
        if (choice?.field !== undefined && optionGone(failure)) {
          const { column } = choice;
          void recoverGone(choice.field, choice.value, failure, {
            // Guarded as the refused write was, so what another person wrote meanwhile is asked about.
            resend: (value): void => {
              const again = itemNow(now.id);
              if (again !== undefined) latest.current(again, { column, value }, seen);
            },
            reopen: (): void => {
              reopen({ itemId: now.id, column });
            },
          });
          return;
        }
        if (failureKey(codeOf(failure)) !== 'failure.network') return;
        show({
          tone: 'error',
          message: field.unsent(key),
          actionLabel: t('projects.action.retry'),
          onAction: (): void => {
            const again = itemNow(now.id);
            if (again !== undefined) latest.current(again, save, seen, true);
          },
        });
      },
      {
        ...saidHere(now.id, save.column, field.shown, { unsent: true, reread: retry }),
        refusal: optionGone,
      },
      seen,
    );
  };
  const latest = useRef(saveCell);
  latest.current = saveCell;
  return saveCell;
};

/** An editor closed, or taken away: where the focus goes, and what is said of an edit that could not be kept. */
const useEditEnds = ({
  work,
  list: { lines, index },
  editable,
  fieldColumns,
  setEditing,
  focusBack,
}: {
  readonly work: ProjectWork;
  readonly list: ListLines;
  readonly editable: readonly EditableColumn[];
  readonly fieldColumns: FieldColumns;
  readonly setEditing: React.Dispatch<React.SetStateAction<EditedCell | null>>;
  readonly focusBack: FocusBack;
}): Pick<CellEdits, 'end' | 'dropped'> => {
  const { t } = useI18n();
  const { show } = useWorkToast();
  /**
   * By Enter or Escape the focus goes back to its cell; Tab and Shift+Tab save and open the next or the previous cell this
   * person edits, on the next or the previous item's row past the row's ends; leaving it moves nothing.
   */
  const end = (item: SnapshotItem, column: EditableColumn, how: EditEnd): void => {
    setEditing((was) => (was?.itemId === item.id && was.column === column ? null : was));
    const at = index.get(item.id);
    if (how === 'away' || at === undefined) return;
    const step =
      how === 'tab' || how === 'shift-tab' ? tabStep(editable, column, how === 'shift-tab') : null;
    // The next cell is the one the person saw beside this one; where it lands is read after the save is drawn, by its item,
    // since a List sorted by the column edited moves the rows (D-448).
    const to =
      step === null
        ? null
        : step.row === 'same'
          ? at
          : itemLineFrom(lines, at, step.row === 'previous');
    const line = to === null ? undefined : lines[to];
    if (step === null || line?.kind !== 'item') {
      focusBack({ itemId: item.id, column, then: 'focus' });
      return;
    }
    // A cell chosen from takes the focus, and Enter opens it there (spec §5): a menu is never opened by passing it.
    if (isChosenColumn(step.column)) {
      focusBack({ itemId: line.item.id, column: step.column, then: 'focus' });
      return;
    }
    setEditing({ itemId: line.item.id, column: step.column });
    focusBack({ itemId: line.item.id, column: step.column, then: 'show' });
  };
  /** An editor taken away with an edit the server would refuse (only a typed one may be): said, as nothing was saved. */
  const dropped = (item: SnapshotItem, column: EditableColumn): void => {
    const key = itemKeyOf(work.project.key, item.number);
    const own = fieldColumns.get(column);
    if (own !== undefined) {
      show({
        tone: 'error',
        message: t('projects.fields.save.dropped', { key, field: own.field.name }),
      });
      return;
    }
    if (column !== 'title' && column !== 'estimate') return;
    show({
      tone: 'error',
      message: t(
        column === 'title'
          ? 'projects.list.edit.titleDropped'
          : 'projects.list.edit.estimateDropped',
        { key },
      ),
    });
  };
  return { end, dropped };
};

export const useCellEditing = ({
  work,
  actions,
  list,
  columns,
  fieldColumns,
  people,
  inner,
  listBox,
  itemsNow,
  focusBack,
}: {
  readonly work: ProjectWork;
  readonly actions: WorkActions;
  readonly list: ListLines;
  readonly columns: readonly string[] | null;
  readonly fieldColumns: FieldColumns;
  /** Everyone a person's field may name. */
  readonly people: readonly User[];
  readonly inner: InnerBoxes;
  readonly listBox: React.RefObject<HTMLElement | null>;
  readonly itemsNow: () => readonly SnapshotItem[];
  readonly focusBack: FocusBack;
}): CellEditing => {
  const editable = useMemo(
    () => editableColumnsOf(columns, work.rights.edit),
    [columns, work.rights.edit],
  );
  const [editing, setEditing] = useEditedCell(list.index, editable);
  const conflict = useCellConflict({ work, index: list.index, inner, listBox, focusBack });
  /** Once the server takes a cell's save, the cell fades from the accent's soft fill (spec §7), where its row is drawn. */
  const fadeWhenTaken = useCallback<FadeWhenTaken>(
    (itemId, column) =>
      (end): void => {
        if (end === 'accepted')
          fadeSaved(inner.current.get(itemId)?.querySelector(`[${CELL_ATTRIBUTE}="${column}"]`));
      },
    [],
  );
  const { saidHere } = conflict;
  const saveCell = useCellSave({
    work,
    actions,
    list,
    people,
    itemsNow,
    fadeWhenTaken,
    saidHere,
    reopen: (cell) => {
      const drawn = inner.current
        .get(cell.itemId)
        ?.querySelector(`[${CELL_ATTRIBUTE}="${cell.column}"]`);
      if (stayedAt(drawn)) setEditing((was) => was ?? cell);
    },
  });
  const ends = useEditEnds({ work, list, editable, fieldColumns, setEditing, focusBack });
  const toggleTick = (itemId: string, column: string): boolean => {
    const own = fieldColumns.get(column);
    if (own?.field.kind !== 'checkbox' || !isFieldRef(column) || !editable.includes(column))
      return false;
    const item = itemsNow().find((each) => each.id === itemId);
    if (item === undefined) return true;
    const ticked = item.values?.[placeKey(own.place)] === true;
    saveCell(item, { column, value: !ticked }, item);
    return true;
  };
  const latest = useRef({ saveCell, ends });
  latest.current = { saveCell, ends };
  const cellEdit = useMemo(
    (): CellEdits => ({
      save: (item, save, seen): void => {
        latest.current.saveCell(item, save, seen);
      },
      end: (item, column, how): void => {
        latest.current.ends.end(item, column, how);
      },
      dropped: (item, column): void => {
        latest.current.ends.dropped(item, column);
      },
    }),
    [],
  );
  return {
    editable,
    editing,
    startEdit: (itemId, column): void => {
      if (!editable.includes(column)) return;
      // A tick has no editor: its cell is ticked, or its tick taken off, where it is (D-457).
      if (toggleTick(itemId, column)) return;
      setEditing({ itemId, column });
    },
    toggleTick,
    cellEdit,
    fadeWhenTaken,
    conflict,
  };
};
