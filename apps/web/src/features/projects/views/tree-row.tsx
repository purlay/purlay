/** An item's row of the List (`list-item-row.tsx`): its cells, its quick actions, drawn again only when its own state changes. */
import { memo, useLayoutEffect, useRef, useState } from 'react';
import {
  WORK_ITEM_DEPTH_MAX,
  isFieldRef,
  labelsWorn,
  type FieldRef,
  type ProjectField,
  type ProjectStatus,
  type SnapshotFieldValue,
  type SnapshotItem,
  type User,
} from '@purlay/types';
import { fieldCellOf, type FieldColumns } from '../fields/field-cell';
import { FieldEditor } from '../fields/field-editors';
import { isChosenKind } from '../fields/field-text';
import { placeKey } from '../fields/field-values';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { CELL_ATTRIBUTE } from '../../../ui/grid-focus';
import { movementClass } from '../../../ui/motion';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { daysFrom, shortDay } from '../health-words';
import { useSnapshotRow } from '../project-store';
import { PriorityWord, hueOfTone, pillLook } from '../parts/pill';
import { StatusGlyph } from '../../../ui/status-glyph';
import { WorkIconButton } from '../parts/work-button';
import { WorkGlyph } from '../parts/work-glyph';
import { ITEM_MENU_TRIGGER, ItemMenu } from '../parts/item-menu';
import { BlockedChip, BlocksChip, blockedSentence, blocksSentence } from '../parts/blocked-chip';
import type { ListDrag } from './manual-order';
import type { Note, ProjectWork, WorkActions, WorkView } from './project-views';
import { Assignee, Person, StatusMenu } from './row-parts';
import type { Line } from './tree-lines';
import { timeWords } from '../estimate';
import {
  editsOnClick,
  isChosenColumn,
  type CellSave,
  type EditableColumn,
  type EditEnd,
} from './cell-edit';
import { EstimateEditor, TitleEditor } from './cell-editor';
import {
  AssigneeEditor,
  DayEditor,
  LabelsEditor,
  PriorityEditor,
  type ChoiceEditorProps,
} from './cell-choice-editors';
import { LabelMark } from '../parts/label-chip';

/** The box's column and a status pill's, as a carried row and a phone's row draw them: the desk's grid sizes its own. */
const COL = {
  check: 'w-9 shrink-0',
  status: 'w-list-status shrink-0',
} as const;
/**
 * A field's cell: its words a step under the title's, 13 px in the secondary ink (D-458), so the title is the row's first read
 * and every other column the same quieter voice.
 */
const cellClasses = 'flex h-full min-w-0 items-center px-2 text-control font-normal';
/** A column of numbers: against its end edge, with the 16 px gutter of the spec's numeric cells (review visual N4). */
const endCellClasses =
  'flex h-full min-w-0 items-center justify-end pr-4 pl-2 text-control font-normal';

/**
 * A cell with nothing in it (D-458, #2025): blank at rest, as every empty cell of the List is; where this person may fill it,
 * its hint shows under the pointer and on the cell's keyboard focus; a screen reader, which reads no blank, hears what it lacks.
 */
const Empty = ({
  hint,
  said,
}: {
  readonly hint: string | null;
  readonly said: string;
}): React.JSX.Element => (
  <>
    {hint === null ? null : (
      <span
        aria-hidden="true"
        className="truncate text-ink-tertiary opacity-0 transition-opacity duration-hover ease-standard [[data-cell]:focus-visible_&]:opacity-100 [[data-edits]:hover_&]:opacity-100"
      >
        {hint}
      </span>
    )}
    <VisuallyHidden>{said}</VisuallyHidden>
  </>
);

/**
 * A project's field's editor over its cell (D-457): it holds the item as it was when it opened, which its save is guarded
 * against (#1980), as every cell's editor does. It is drawn once, as it opened: the row drawn again for the value it saved
 * leaves the open editor as it is (a menu of options drawn again in the save's own commit held the value off the screen, D-369);
 * its ends reach the row as the row is now.
 */
const FieldCellEditor = ({
  item,
  itemKey,
  column,
  field,
  value,
  work,
  people,
  me,
  onSave,
  onEnd,
  onDropped,
}: React.ComponentProps<typeof TitleEditor> & {
  readonly column: FieldRef;
  readonly field: ProjectField;
  readonly value: SnapshotFieldValue | undefined;
  readonly work: Pick<ProjectWork, 'members' | 'project' | 'today'>;
  readonly people: readonly User[];
  readonly me: string;
}): React.JSX.Element => {
  const { t } = useI18n();
  const ends = useRef({ onSave, onEnd, onDropped });
  useLayoutEffect(() => {
    ends.current = { onSave, onEnd, onDropped };
  });
  const [editor] = useState(() => (
    <FieldEditor
      field={field}
      value={value}
      label={t('projects.fields.editor.name', { field: field.name, key: itemKey })}
      members={work.members}
      people={people}
      me={me}
      leadId={work.project.leadId}
      today={work.today}
      onChoose={(chosen) => {
        ends.current.onSave({ column, value: chosen }, item);
      }}
      onEnd={(how) => {
        ends.current.onEnd(how);
      }}
      onDropped={() => {
        ends.current.onDropped();
      }}
    />
  ));
  return editor;
};

/**
 * An item's due day as its cell and a phone's line say it (D-458): a late one in the red beside the clock, so it is not told by
 * colour alone, and to a screen reader with how many days late it is.
 */
const DueDay = ({
  due,
  late,
  today,
}: {
  readonly due: string;
  readonly late: boolean;
  readonly today: string;
}): React.JSX.Element => {
  const { t, locale } = useI18n();
  if (!late) return <span className="text-ink-secondary">{shortDay(locale, due)}</span>;
  const days = t('projects.list.daysOverdue', { count: daysFrom(due, today) });
  return (
    <span className="inline-flex items-center gap-1 font-medium text-pill-red-ink" title={days}>
      <WorkGlyph name="clock" size="xs" />
      {shortDay(locale, due)}
      <VisuallyHidden>{`, ${days}`}</VisuallyHidden>
    </span>
  );
};

/**
 * The desk's row is a grid on the frame's columns (`--cols`, `list-columns.ts`), so a width a view keeps is one CSS value and
 * draws no row again (D-433). While the columns are wider than the frame (`data-pinned` on it), the box and Item stay at its left
 * edge, on the row's own surface, Item's edge firming once the rows are scrolled sideways.
 */
export const ROW_GRID: React.CSSProperties = { gridTemplateColumns: 'var(--cols)' };
/**
 * A line of one cell spanning the columns (a stage, a group, an add line, a refusal): as wide as the frame (`--list-frame`) and
 * held at its left edge, so its words stay in sight while the columns are scrolled sideways.
 */
export const SPANNING: React.CSSProperties = {
  position: 'sticky',
  left: 0,
  width: 'var(--list-frame)',
};
export const PINNED_BOX =
  '[[data-pinned]_&]:sticky [[data-pinned]_&]:left-0 [[data-pinned]_&]:z-raised [[data-pinned]_&]:bg-inherit';
export const PINNED_ITEM =
  '[[data-pinned]_&]:sticky [[data-pinned]_&]:left-9 [[data-pinned]_&]:z-raised [[data-pinned]_&]:bg-inherit [[data-pinned]_&]:border-r-hairline [[data-pinned]_&]:border-table-divider [[data-scrolled-x]_&]:border-edge-strong';
const phoneOff = 'max-phone:hidden';
/** A phone's row is the box and the title's cell, whose line under the title holds the status and the fields (D-458). */
const PHONE_COLUMNS: readonly string[] = ['check', 'title'];
/**
 * On a phone the box's column costs a title's room (D-383), so it is drawn only while rows are chosen (`data-choosing` on the
 * List, set once a held row or Space chose one, D-415); at rest it stays out of the flow, unseen and untouched, for a screen
 * reader to reach.
 */
const phoneChooseCellClasses =
  'max-phone:pointer-events-none max-phone:absolute max-phone:opacity-0 max-phone:[[data-choosing]_&]:pointer-events-auto max-phone:[[data-choosing]_&]:static max-phone:[[data-choosing]_&]:opacity-100';

/**
 * What a row's quick actions take back from the title cell's flow (D-458): the gap before them, their fade, and their buttons of
 * 28 set 2px apart — open, copy link and more, and the quick add where the row has one. In the flow after the title they stand
 * just past its words and take none of its room, so a title is never cut sooner for actions shown only under the pointer.
 */
const quickTakesNoRoom = (addsUnder: boolean): React.CSSProperties => ({
  marginInlineStart: 'calc(var(--space-2) * -1)',
  marginInlineEnd: addsUnder
    ? 'calc((var(--size-small) * 4 + var(--space-0-5) * 3 + var(--space-6)) * -1)'
    : 'calc((var(--size-small) * 3 + var(--space-0-5) * 2 + var(--space-6)) * -1)',
});

/** What every row of the List shares, stable across scrolls so a row redraws only when its own item or state changes. */
export interface RowContext {
  /** The work as every row reads it alike: its shape, people, day and rights. */
  readonly work: ProjectWork;
  readonly actions: WorkActions;
  readonly grouping: WorkView['grouping'];
  /**
   * The workspace the rows' snapshot is held under. Given here, not read from the workspace's context, whose value is made anew
   * on every navigation and would draw every row again with it.
   */
  readonly workspaceId: string;
  readonly reduced: boolean;
  readonly me: string;
  readonly inner: { readonly current: Map<string, HTMLElement> };
  /** Chooses a row; with `range` (Shift held), every row from the last one chosen to it. */
  readonly choose: (id: string, range?: boolean) => void;
  readonly open: (line: Line & { kind: 'item' | 'stage' }, to: boolean) => void;
  readonly measure: () => void;
  readonly copyLink: (item: SnapshotItem) => void;
  readonly keyOf: (item: SnapshotItem) => string;
  /** The digits of the project's highest item number: every key is held to the width of the longest, so titles start on one edge. */
  readonly keyDigits: number;
  readonly askDelete: (id: string) => void;
  /** Moves an item under a place, said as every move is (`item-moves.ts`). */
  readonly moveUnder: (item: SnapshotItem, parent: SnapshotItem | null) => void;
  /** Opens an add line under an item, or beside it at the deepest level (the row's quick add). */
  readonly addUnder: (item: SnapshotItem) => void;
  /** Whether a row's quick add has a place to add: none under a closed stage, nor on No project's List. */
  readonly canAddUnder: (item: SnapshotItem) => boolean;
  /** Sets an item's status, said with its Undo (`status-moves.ts`); `seen` guards a cell menu's move (#1980). */
  readonly moveStatus: (item: SnapshotItem, to: ProjectStatus, seen?: SnapshotItem) => void;
  /** The project's items as they are now: the row's `work` changes only with what every row draws alike. */
  readonly itemsNow: () => readonly SnapshotItem[];
  /** Whether the List shows the manual order a step changes (`listDrag`). */
  readonly order: ListDrag;
  /** The columns the view hides (`parts/view-fields.ts`). */
  readonly hidden: ReadonlySet<string>;
  /**
   * The columns drawn, in order (`drawnColumns`), whose places the cells name (`aria-colindex`); none on a phone, whose row is
   * no table of columns.
   */
  readonly columns: readonly string[] | null;
  /** The person columns narrowed to their faces (64 px or less, spec §3.2): their cells leave the name out. */
  readonly facesOnly: ReadonlySet<string>;
  /** How many label chips the Labels cell draws before "+n" (`labelChipsFit`, from the column's width). */
  readonly labelsFit: number;
  /** The day an instant falls on in the workspace's zone (`useWorkspaceDays`), read once for every row. */
  readonly dayOf: (instant: string) => string;
  /** The columns drawn whose cells this person edits in place (`editableColumnsOf`, D-448); none on a phone or without rights. */
  readonly editable: readonly EditableColumn[];
  /** What a cell's editor does with its edit: saves it, ends (the List places the focus), or says one that could not be kept. */
  readonly cellEdit: CellEdits;
  /** The project's fields by their columns' keys (D-457): a row draws a cell for each of them that is drawn. */
  readonly fieldColumns: FieldColumns;
  /** Everyone a person's field may name: the members, and the people the project tells a guest of. */
  readonly people: readonly User[];
}

/** The List's side of a cell's editor (`use-cell-editing.ts`): stable across draws, so a row redraws only when its own edit changes. */
export interface CellEdits {
  readonly save: (
    item: SnapshotItem,
    save: CellSave,
    /** The item as the editor saw it when it opened: what the save is guarded against (#1980). */
    seen: SnapshotItem,
  ) => void;
  readonly end: (item: SnapshotItem, column: EditableColumn, how: EditEnd) => void;
  readonly dropped: (item: SnapshotItem, column: EditableColumn) => void;
}

/** The columns whose cells nobody edits: who made and last changed an item, and when. */
const NEVER_EDITED: ReadonlySet<string> = new Set(['createdBy', 'editedBy', 'edited']);

export const NO_ITEMS: readonly SnapshotItem[] = [];

interface RowBodyProps {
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
const doneAmong = (under: readonly SnapshotItem[]): number =>
  under.filter((child) => child.state === 'done').length;

/**
 * Whether the items under a row draw it the same: as many, as many of them done. A child's title or date saved leaves its
 * parent's row as drawn (D-448).
 */
export const sameUnder = (a: readonly SnapshotItem[], b: readonly SnapshotItem[]): boolean =>
  a === b || (a.length === b.length && doneAmong(a) === doneAmong(b));

/** The same row, whatever new line object a change of another item made for it. */
const sameRow = (a: RowBodyProps, b: RowBodyProps): boolean =>
  a.line.item === b.line.item &&
  a.line.level === b.line.level &&
  a.line.depth === b.line.depth &&
  a.line.last === b.line.last &&
  a.line.hasChildren === b.line.hasChildren &&
  a.line.expanded === b.line.expanded &&
  a.line.overdueBelow === b.line.overdueBelow &&
  sameUnder(a.under, b.under) &&
  a.noted === b.noted &&
  a.movingBack === b.movingBack &&
  a.opened === b.opened &&
  a.isChosen === b.isChosen &&
  a.stop === b.stop &&
  a.stopCell === b.stopCell &&
  a.editing === b.editing &&
  a.blockedCount === b.blockedCount &&
  a.firstBlocker === b.firstBlocker &&
  a.blocksCount === b.blocksCount &&
  a.ctx === b.ctx;

/**
 * A box that chooses rows — a row's, and the List head's that chooses every row shown — one look: 16 square, its press 32 over
 * the row's own padding (`.tmp/ui-rules.md`, Fitts: 32 on a desktop), the accent filled once anything it stands for is chosen;
 * it sinks a little under the press (`press-icon`) and its tick springs in (`mark-settle`, none under reduced motion).
 */
export const chooseBoxClasses = (filled: boolean): string =>
  cn(
    'press-icon relative inline-grid size-check place-items-center rounded-check border-check text-on-accent after:absolute after:-inset-2',
    filled ? 'border-check-fill bg-check-fill' : 'border-check-edge bg-table-surface',
  );

/**
 * A row's cells (memoised): drawn again when its own item, line, note, choice or opening changes, or what every row shares,
 * never because the list scrolled or another item changed (D-366 performance gate: a status change at 5 000 items).
 */
export const RowBody = memo(function RowBody({
  line,
  under: children,
  noted,
  movingBack,
  opened,
  isChosen,
  stop,
  stopCell,
  editing,
  blockedCount,
  firstBlocker,
  blocksCount,
  ctx,
}: RowBodyProps): React.JSX.Element {
  const { t, locale, format } = useI18n();
  const {
    work,
    actions,
    reduced,
    inner,
    choose,
    open,
    measure,
    keyOf,
    keyDigits,
    hidden,
    dayOf,
    columns,
  } = ctx;
  /** A cell's place among the columns drawn, for a screen reader; none where the row is no table of columns. */
  const at = (column: string): number | undefined =>
    columns === null ? undefined : columns.indexOf(column) + 1;
  /**
   * What a cell the keys walk carries (D-446): its column, and the tab stop while it holds it. Only the cell with the stop is
   * focusable, so a press on the row focuses the row, as it did; none where the row is no table of columns. A cell this person
   * edits in place says so under the pointer (`data-edits`) and while its editor is open (`data-editing`); one nobody may
   * change here is read-only to a screen reader (D-448).
   */
  const walked = (
    column: string,
  ): {
    readonly [CELL_ATTRIBUTE]?: string;
    readonly 'data-edits'?: 'typed' | 'chosen';
    readonly 'data-editing'?: string;
    readonly 'aria-readonly'?: true;
    readonly tabIndex?: 0;
  } => {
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
  };
  // The row's own item as the held snapshot has it now: a change of it is drawn here in the change's own task (D-369).
  const item = useSnapshotRow(ctx.workspaceId, work.project.id, line.item);
  const due = item.dueOn;
  const overdue = item.state === 'open' && due !== null && due < work.today;
  const done = item.state === 'done';
  const key = keyOf(item);
  const childrenDone = doneAmong(children);
  const worn = labelsWorn(item, work.labels);
  /** An editor of this row's cell: its item, its key, and the List's side of it for the column it edits. */
  const choiceOf = (column: EditableColumn): ChoiceEditorProps => ({
    item,
    itemKey: key,
    onSave: (save, seen): void => {
      ctx.cellEdit.save(item, save, seen);
    },
    onEnd: (how): void => {
      ctx.cellEdit.end(item, column, how);
    },
  });
  const editorOf = (column: EditableColumn): React.ComponentProps<typeof TitleEditor> => ({
    ...choiceOf(column),
    onDropped: (): void => {
      ctx.cellEdit.dropped(item, column);
    },
  });
  /** Whether this person edits the column's cells in place here (a desk's row, with the right to). */
  const editsHere = (column: EditableColumn): boolean => ctx.editable.includes(column);
  // Where the List shows its manual order at a desk, a row is carried from its grip, beside its box under the pointer (D-458): a press anywhere else on the row is a click (a cell edits, the title opens), never the start of a drag (D-448).
  const handled = ctx.order === 'ready' && columns !== null;
  // The row's quick add, as a stage's heading has one: in the tree only, never under a closed stage.
  const addsUnder = work.rights.edit && ctx.grouping === null && ctx.canAddUnder(item);
  /** A cell by its column's key: the box, Item, then the fields (`list-columns.ts`). */
  const cellOf = (column: string): React.JSX.Element | null => {
    switch (column) {
      case 'check':
        return (
          <div
            key="check"
            role="gridcell"
            aria-colindex={at('check')}
            data-row-ground="pinned"
            className={cn(
              COL.check,
              'relative flex h-full items-center px-2',
              phoneChooseCellClasses,
              PINNED_BOX,
            )}
          >
            {/* Where the List shows its manual order at a desk, a row is carried from its grip, in the 12 px between the box and
            Item under the pointer: the title no longer wears a glyph every row repeats (D-458), and a press anywhere else is a
            click (D-448). Not before the box: the frame clips at its edge, and the 8 px there would put the grip on the box.
            Raised over the box's own wider press, which would otherwise take a press on the grip as a choice. */}
            {handled ? (
              <span
                data-drag-handle=""
                aria-hidden="true"
                className="absolute inset-y-0 right-0 z-raised grid w-3 cursor-grab place-items-center text-ink-tertiary opacity-0 transition-opacity duration-hover ease-standard group-hover:opacity-100 active:cursor-grabbing"
              >
                <WorkGlyph name="grip" size="sm" />
              </span>
            ) : null}
            {/* Every row shows its box, the open one too (D-383: the owner's "always visible"; the design drew none on the open
            row). The open row keeps only its quick actions off. */}
            {!work.rights.edit ? null : (
              <button
                type="button"
                role="checkbox"
                tabIndex={-1}
                aria-checked={isChosen}
                aria-label={t('projects.list.select', { title: item.title })}
                onClick={(event) => {
                  event.stopPropagation();
                  choose(item.id, event.shiftKey);
                }}
                // Drawn at rest on every row (owner, after v0.10.0): a box shown only under the pointer hid that rows can be chosen.
                className={chooseBoxClasses(isChosen)}
              >
                {isChosen && (
                  <WorkGlyph
                    name="check"
                    size="xs"
                    className={movementClass('mark-settle', reduced)}
                  />
                )}
              </button>
            )}
          </div>
        );
      case 'title':
        return (
          <div
            key="title"
            role="gridcell"
            aria-colindex={at('title')}
            data-row-ground="pinned"
            {...walked('title')}
            className={cn(
              // At a desk it clips, so it is what its sticky quick actions stop at: its own end, not the List's. A phone's has
              // none, and its expand's 44 px press runs past it.
              'relative flex h-full min-w-0 flex-1 items-center gap-2 overflow-hidden pr-2 max-phone:overflow-visible',
              PINNED_ITEM,
            )}
            style={{
              paddingInlineStart: `calc(var(--space-6) * ${String(line.depth - 1)} + var(--space-1))`,
            }}
          >
            {Array.from({ length: line.depth - 1 }, (_, at) => (
              <span
                key={at}
                aria-hidden="true"
                className={cn(
                  'absolute top-0 w-hair bg-table-divider',
                  line.last && at === line.depth - 2 ? 'bottom-1/2' : 'bottom-0',
                )}
                style={{ left: `calc(var(--space-6) * ${String(at)} + var(--space-3-25))` }}
              />
            ))}
            {line.depth > 1 && (
              // From its parent's stroke to 2px short of where the row's own content starts (its 4px inset).
              <span
                aria-hidden="true"
                className="absolute top-1/2 h-hair w-3 bg-table-divider"
                style={{
                  left: `calc(var(--space-6) * ${String(line.depth - 2)} + var(--space-3-5))`,
                }}
              />
            )}
            {line.hasChildren ? (
              <button
                type="button"
                tabIndex={-1}
                aria-expanded={line.expanded}
                aria-label={t(line.expanded ? 'projects.work.collapse' : 'projects.work.expand', {
                  title: item.title,
                })}
                onClick={(event) => {
                  event.stopPropagation();
                  open(line, !line.expanded);
                }}
                className="relative inline-grid size-5 shrink-0 place-items-center rounded-check text-ink-tertiary transition-colors duration-hover ease-standard after:absolute after:-inset-1 hover:bg-tint-hover hover:text-ink max-phone:after:-inset-y-3 max-phone:after:-right-5 max-phone:after:-left-1"
              >
                <WorkGlyph
                  name="chevron"
                  size="sm"
                  turned={!line.expanded}
                  className="transition-transform duration-opening ease-standard"
                />
              </button>
            ) : (
              // A phone's card keeps a chevron's room only where some row of the List opens (`data-nested`): elsewhere its
              // title, its line and the key's place start on one edge, 16 in from the frame (D-458).
              <span
                aria-hidden="true"
                className="w-5 shrink-0 max-phone:hidden max-phone:[[data-nested]_&]:block"
              />
            )}
            {/* At a desk as wide as its words, so the quick actions after it stand just past them; on a phone, or with its field
            open, to the cell's end. A phone's card starts 12 past the box's room; where a row opens, 16 past the chevron's
            room, where the chevron's 44 px press ends, so the status pill under the title does not cover that press, nor its
            press the pill's. */}
            <span
              className={cn(
                'flex min-w-0 flex-col gap-0-5 max-phone:ml-3 max-phone:gap-1 max-phone:[[data-nested]_&]:ml-4',
                editing === 'title' ? 'flex-1' : 'flex-initial max-phone:flex-1',
              )}
            >
              {/* On a phone the title is 15/20 (`text-row-phone`); the marks beside it keep their own sizes. */}
              <span className="flex min-w-0 items-center gap-2 max-phone:flex-wrap max-phone:text-row-phone">
                {key === '' ? null : (
                  // A phone's card shows no key, as drawn (D-458); a screen reader still hears it first in the row's name.
                  // The figures a shorter number lacks are drawn unseen (tabular, so as wide as any figure), so IZM-9 and IZM-10 hold one width.
                  <span
                    data-item-key=""
                    className="min-w-key shrink-0 text-fine-loose text-ink-tertiary tabular-nums max-phone:sr-only"
                  >
                    {key}
                    {keyDigits > String(item.number).length ? (
                      <span aria-hidden="true" className="invisible">
                        {'0'.repeat(keyDigits - String(item.number).length)}
                      </span>
                    ) : null}
                  </span>
                )}
                {/* Edited, the title's field takes the title's place and what follows it, to the cell's end (spec §7). */}
                {editing === 'title' ? (
                  <TitleEditor {...editorOf('title')} />
                ) : (
                  <>
                    <span
                      className={cn(
                        // On a phone a title wraps, at two lines at most (D-458); in a windowed List, whose rows are one 64 height
                        // with the line under the title, at one (G0c UX-H2).
                        'min-w-0 truncate max-phone:flex-1 max-phone:basis-0 max-phone:whitespace-normal max-phone:line-clamp-2 max-phone:[[data-windowed]_&]:line-clamp-1',
                        // The row's first read (D-458): an open item's title the one 500 on the row; a done one steps back.
                        done ? 'text-ink-tertiary' : 'font-medium text-ink',
                      )}
                      title={item.title}
                    >
                      {item.title}
                    </span>
                    {/* At a desk the lock alone, in the red ink, beside the title (D-458): the word is the screen reader's
                    sentence and the tooltip's; the phone's line under the title keeps it. */}
                    {blockedCount > 0 ? (
                      <BlockedChip
                        itemId={item.id}
                        count={blockedCount}
                        plain
                        short
                        className={phoneOff}
                      />
                    ) : null}
                    {/* With the panel open the title keeps its room: Blocks is the quieter fact, and goes first. */}
                    {blocksCount > 0 && !opened ? (
                      <BlocksChip count={blocksCount} plain short className={phoneOff} />
                    ) : null}
                    {blockedCount > 0 ? (
                      <VisuallyHidden>
                        {blockedSentence(t, firstBlocker, blockedCount)}
                      </VisuallyHidden>
                    ) : null}
                    {blocksCount > 0 ? (
                      <VisuallyHidden>{blocksSentence(t, blocksCount)}</VisuallyHidden>
                    ) : null}
                    {children.length > 0 && (
                      <span
                        title={t('projects.list.subDone')}
                        className="inline-flex shrink-0 items-center gap-1 text-fine-loose text-ink-tertiary tabular-nums"
                      >
                        <WorkGlyph name="sub" size="xs" />
                        {`${format.number(childrenDone)}/${format.number(children.length)}`}
                      </span>
                    )}
                    {item.commentCount > 0 && (
                      <span
                        className={cn(
                          'inline-flex shrink-0 items-center gap-1 text-fine-loose text-ink-tertiary tabular-nums',
                          phoneOff,
                        )}
                      >
                        <WorkGlyph name="comment" size="xs" />
                        <span aria-hidden="true">{format.number(item.commentCount)}</span>
                        <VisuallyHidden>
                          {t('projects.list.comments', { count: item.commentCount })}
                        </VisuallyHidden>
                      </span>
                    )}
                    {/* Another person's change said meanwhile is the note line under the row, never cut here (D-458, #2026). */}
                    {noted?.refused === true &&
                    noted.blocked === undefined &&
                    noted.conflict === undefined ? (
                      <span
                        className="min-w-0 truncate text-fine-loose text-pill-red-ink"
                        title={noted.words}
                      >
                        {noted.words}
                      </span>
                    ) : (
                      !line.expanded &&
                      line.overdueBelow > 0 && (
                        // On a phone it is said on the line under the title, beside the date (G0c UX-H2): beside the title it took a
                        // line of its own, and a windowed row has room for two.
                        <span className={cn(pillLook('red', 'sm'), 'shrink-0', phoneOff)}>
                          {t('projects.work.overdueBelow', { count: line.overdueBelow })}
                        </span>
                      )
                    )}
                  </>
                )}
              </span>
              {/* A phone's line under the title (D-458): the status, then Blocked's and Blocks' words, the due day, the face,
              the priority and the first label, in the cells' 13/400 secondary voice, on one line, the label cut last. Drawn
              on a phone alone, where the row has no cells. */}
              {columns === null ? (
                // What leads keeps its width. The last fact takes only the room left (a zero basis, no wider than its words),
                // cut with an ellipsis. Where Blocked's and Blocks' words leave too little even for the rest, the priority
                // keeps its mark and drops its word whole: the word wraps under the mark when it does not fit beside it, a
                // line's height down (the bars are 12 tall, the clock 16), and the one-line box hides it there; an empty
                // 20 px lead (no width, its gap taken back) keeps the mark's own line 20 tall, so the mark stays centred (still in the row's name), so it is never cut to a letter. Clipped across
                // only, 4 px out each side: the status pill's 44 px press reaches above and below the line, and its focus
                // ring past the line's start.
                <span className="-mx-1 flex items-center gap-3 overflow-x-clip px-1 text-control text-ink-secondary tabular-nums *:shrink-0 *:data-priority:h-5 *:data-priority:min-w-4 *:data-priority:shrink *:data-priority:flex-wrap *:data-priority:gap-y-5 *:data-priority:overflow-hidden *:data-priority:before:h-5 *:data-priority:before:-mr-1-5 *:last:max-w-fit *:last:grow *:last:basis-0 *:last:not-data-priority:min-w-0">
                  {hidden.has('status') ? null : (
                    <StatusMenu
                      work={work}
                      move={ctx.moveStatus}
                      item={item}
                      tabIndex={stop}
                      // A status moves a row only where the List is grouped by status (D-366's budget, as the cell's).
                      {...(ctx.grouping === 'status' ? { onBeforeChange: measure } : {})}
                    />
                  )}
                  {blockedCount > 0 ? (
                    <BlockedChip itemId={item.id} count={blockedCount} plain />
                  ) : null}
                  {blocksCount > 0 ? <BlocksChip count={blocksCount} plain /> : null}
                  {noted === undefined && !line.expanded && line.overdueBelow > 0 ? (
                    <span className={pillLook('red', 'sm')}>
                      {t('projects.work.overdueBelow', { count: line.overdueBelow })}
                    </span>
                  ) : null}
                  {due === null ? null : <DueDay due={due} late={overdue} today={work.today} />}
                  <Assignee work={work} item={item} named={false} />
                  {hidden.has('priority') || item.priority === 'none' ? null : (
                    <PriorityWord
                      priority={item.priority}
                      label={t(`projects.priority.${item.priority}`)}
                    />
                  )}
                  {/* The first label, the one the item is grouped under, where the view shows Labels. */}
                  {hidden.has('labels') || worn[0] === undefined ? null : (
                    // Clipped by its own edge: with no room left its dot is not drawn past the line's end.
                    <span className="flex overflow-hidden">
                      <LabelMark label={worn[0]} />
                    </span>
                  )}
                </span>
              ) : null}
            </span>
            {/* A refusal beside the title has the room the quick actions would cover (G0 minor 11), and so has its field. */}
            {opened || noted?.refused === true ? null : (
              <div
                role="group"
                aria-label={t('projects.list.quick')}
                data-row-ground="quick"
                // Only the buttons take a click (G0 minor 8): the space around them is the row's, which opens the item.
                // Shown under the pointer, on the row's own focus and on a focus in them (a menu's button the focus came back
                // to), never on a cell's focus, where they would cover the cell's ring (D-446, review visual S9). While any cell is
                // edited they are hidden, not taken out (putting them back cost the save its frame, D-448): under the title's
                // field they would cover it, under another cell's editor they would cover the words of the item being changed. Inline, not
                // a floating card (D-458): just past the title's words where the cell has room for them, taking none of the
                // title's (`quickTakesNoRoom`); where it has not, stuck 4px from the cell's end (clear of its inward ring) over
                // the title's words faded into the row's fill (a sticky box stops at its scroller's content edge: -4 there is
                // 4px from the cell's own). As tall as the buttons.
                className={cn(
                  'pointer-events-none sticky -right-1 z-sticky flex shrink-0 items-center gap-0-5 pl-6 opacity-0 row-quick-fade transition-opacity duration-hover ease-standard group-hover:opacity-100 group-hover:*:pointer-events-auto group-focus:opacity-100 group-focus:*:pointer-events-auto focus-within:opacity-100 focus-within:*:pointer-events-auto max-phone:hidden',
                  editing !== null && 'hidden',
                )}
                style={quickTakesNoRoom(addsUnder)}
              >
                {/* The quick add, as a stage's heading has one (owner, after v0.10.0): under the row where something can go
                under it, beside it at the deepest level. In the tree only: a grouped List has no place under a row; and
                never under a closed stage. */}
                {addsUnder ? (
                  <WorkIconButton
                    glyph="plus"
                    size="sm"
                    tabIndex={-1}
                    label={t(
                      item.depth < WORK_ITEM_DEPTH_MAX
                        ? 'projects.list.addSub'
                        : 'projects.list.addBeside',
                    )}
                    onClick={(event) => {
                      event.stopPropagation();
                      ctx.addUnder(item);
                    }}
                    // Its press 32 over its 28 (`.tmp/ui-rules.md`, Fitts), out to the gap beside it.
                    className="relative after:absolute after:-inset-0-5"
                  />
                ) : null}
                <WorkIconButton
                  glyph="arrow-right"
                  size="sm"
                  tabIndex={-1}
                  label={t('projects.list.open')}
                  shortcut="Enter"
                  onClick={(event) => {
                    event.stopPropagation();
                    actions.open(item.id);
                  }}
                />
                <WorkIconButton
                  glyph="link"
                  size="sm"
                  tabIndex={-1}
                  label={t('projects.list.copyLink')}
                  onClick={(event) => {
                    event.stopPropagation();
                    ctx.copyLink(item);
                  }}
                />
                <ItemMenu
                  work={work}
                  actions={actions}
                  item={item}
                  place="row"
                  me={ctx.me}
                  label={t('projects.list.moreFor', { key: ctx.keyOf(item) })}
                  itemsNow={ctx.itemsNow}
                  order={ctx.order}
                  trigger={
                    <WorkIconButton
                      glyph="more"
                      size="sm"
                      tabIndex={-1}
                      {...ITEM_MENU_TRIGGER}
                      label={t('projects.list.moreFor', { key: ctx.keyOf(item) })}
                      onClick={(event) => {
                        event.stopPropagation();
                      }}
                    />
                  }
                  onCopyLink={() => {
                    ctx.copyLink(item);
                  }}
                  onMove={(parent) => {
                    ctx.moveUnder(item, parent);
                  }}
                  onDelete={() => {
                    ctx.askDelete(item.id);
                  }}
                />
              </div>
            )}
          </div>
        );
      case 'status':
        return (
          <div
            key="status"
            role="gridcell"
            aria-colindex={at('status')}
            {...walked('status')}
            className={cn(cellClasses, 'relative')}
          >
            <StatusMenu
              work={work}
              move={ctx.moveStatus}
              item={item}
              tabIndex={stop}
              // A status moves a row only where the List is grouped by status: measuring every row for a move that cannot
              // happen forces the page's layout in the change's own task (D-366's budget).
              {...(ctx.grouping === 'status' ? { onBeforeChange: measure } : {})}
              // At a desk the pill's menu is the cell's editor too (D-448): opened by the cell's keys and a click beside the
              // pill; the pill's own press opens it as it always has.
              {...(editsHere('status')
                ? { cell: { open: editing === 'status', onEnd: choiceOf('status').onEnd } }
                : {})}
            />
          </div>
        );
      case 'assignee':
        return (
          <div
            key="assignee"
            role="gridcell"
            aria-colindex={at('assignee')}
            {...walked('assignee')}
            className={cn(cellClasses, 'relative')}
          >
            {item.assigneeId === null ? (
              <Empty
                hint={editsHere('assignee') ? t('projects.list.emptyPerson') : null}
                said={t('projects.list.nobody')}
              />
            ) : (
              <Assignee work={work} item={item} named={!ctx.facesOnly.has('assignee')} />
            )}
            {editing === 'assignee' ? (
              <AssigneeEditor {...choiceOf('assignee')} work={work} me={ctx.me} />
            ) : null}
          </div>
        );
      case 'start':
        return (
          <div
            key="start"
            role="gridcell"
            aria-colindex={at('start')}
            {...walked('start')}
            className={cn(cellClasses, 'relative tabular-nums whitespace-nowrap')}
          >
            {item.startsOn === null ? (
              <Empty
                hint={editsHere('start') ? t('projects.list.emptyDay') : null}
                said={t('projects.list.noStart')}
              />
            ) : (
              <span className="text-ink-secondary">{shortDay(locale, item.startsOn)}</span>
            )}
            {editing === 'start' ? (
              <DayEditor {...choiceOf('start')} column="start" today={work.today} />
            ) : null}
          </div>
        );
      case 'due':
        return (
          <div
            key="due"
            role="gridcell"
            aria-colindex={at('due')}
            {...walked('due')}
            className={cn(cellClasses, 'relative tabular-nums whitespace-nowrap')}
          >
            {due === null ? (
              <Empty
                hint={editsHere('due') ? t('projects.list.emptyDay') : null}
                said={t('projects.list.noDue')}
              />
            ) : (
              <DueDay due={due} late={overdue} today={work.today} />
            )}
            {editing === 'due' ? (
              <DayEditor {...choiceOf('due')} column="due" today={work.today} />
            ) : null}
          </div>
        );
      case 'priority':
        return (
          <div
            key="priority"
            role="gridcell"
            aria-colindex={at('priority')}
            {...walked('priority')}
            className={cn(cellClasses, 'relative')}
          >
            {item.priority === 'none' ? (
              <Empty
                hint={editsHere('priority') ? t('projects.list.emptyPriority') : null}
                said={t('projects.priority.none')}
              />
            ) : (
              <PriorityWord
                priority={item.priority}
                label={t(`projects.priority.${item.priority}`)}
              />
            )}
            {editing === 'priority' ? <PriorityEditor {...choiceOf('priority')} /> : null}
          </div>
        );
      case 'estimate':
        return (
          <div
            key="estimate"
            role="gridcell"
            aria-colindex={at('estimate')}
            {...walked('estimate')}
            className={cn(endCellClasses, 'relative tabular-nums whitespace-nowrap')}
          >
            {item.estimateMinutes === null ? (
              <Empty
                hint={editsHere('estimate') ? t('projects.list.emptyEstimate') : null}
                said={t('projects.list.noEstimate')}
              />
            ) : (
              <span className="text-ink-secondary">{timeWords(t, item.estimateMinutes)}</span>
            )}
            {editing === 'estimate' ? <EstimateEditor {...editorOf('estimate')} /> : null}
          </div>
        );
      case 'labels': {
        // As many chips as the column's width holds, then "+n", which a screen reader hears as "and n more labels" (spec §11);
        // the pointer reads every name in the cell's title.
        const shown = worn.slice(0, ctx.labelsFit);
        const more = worn.length - shown.length;
        return (
          <div
            key="labels"
            role="gridcell"
            aria-colindex={at('labels')}
            {...walked('labels')}
            {...(worn.length === 0 ? {} : { title: worn.map((label) => label.name).join(', ') })}
            className={cn(cellClasses, 'relative gap-2 overflow-hidden')}
          >
            {worn.length === 0 ? (
              <Empty
                hint={editsHere('labels') ? t('projects.list.emptyLabels') : null}
                said={t('projects.list.noLabels')}
              />
            ) : (
              <>
                {shown.map((label) => (
                  <LabelMark key={label.id} label={label} />
                ))}
                {more > 0 ? (
                  <span className="shrink-0 text-ink-tertiary tabular-nums">
                    <span aria-hidden="true">{`+${String(more)}`}</span>
                    <VisuallyHidden>
                      {t('projects.list.moreLabels', { count: more })}
                    </VisuallyHidden>
                  </span>
                ) : null}
              </>
            )}
            {editing === 'labels' ? (
              <LabelsEditor {...choiceOf('labels')} work={work} workspaceId={ctx.workspaceId} />
            ) : null}
          </div>
        );
      }
      case 'createdBy':
        return (
          <div
            key="createdBy"
            role="gridcell"
            aria-colindex={at('createdBy')}
            {...walked('createdBy')}
            className={cellClasses}
          >
            {item.createdBy === null ? (
              <Empty hint={null} said={t('projects.list.nobody')} />
            ) : (
              <Person
                work={work}
                personId={item.createdBy}
                named={!ctx.facesOnly.has('createdBy')}
              />
            )}
          </div>
        );
      case 'editedBy':
        return (
          <div
            key="editedBy"
            role="gridcell"
            aria-colindex={at('editedBy')}
            {...walked('editedBy')}
            className={cellClasses}
          >
            {item.updatedBy === null ? (
              <Empty hint={null} said={t('projects.list.nobody')} />
            ) : (
              <Person
                work={work}
                personId={item.updatedBy}
                named={!ctx.facesOnly.has('editedBy')}
              />
            )}
          </div>
        );
      case 'edited':
        return (
          <div
            key="edited"
            role="gridcell"
            aria-colindex={at('edited')}
            {...walked('edited')}
            className={cn(cellClasses, 'text-ink-secondary tabular-nums whitespace-nowrap')}
          >
            {shortDay(locale, dayOf(item.updatedAt))}
          </div>
        );
      default: {
        const own = ctx.fieldColumns.get(column);
        if (own === undefined || !isFieldRef(column)) return null;
        const value = item.values?.[placeKey(own.place)];
        return fieldCellOf(column, {
          t,
          locale,
          field: own.field,
          value,
          colIndex: at(column),
          cell: walked(column),
          edits: editsHere(column),
          people: ctx.people,
          editor:
            editing === column ? (
              <FieldCellEditor
                {...editorOf(column)}
                column={column}
                field={own.field}
                value={value}
                work={work}
                people={ctx.people}
                me={ctx.me}
              />
            ) : null,
        });
      }
    }
  };
  return (
    <div
      ref={(element) => {
        if (element === null) inner.current.delete(item.id);
        else inner.current.set(item.id, element);
      }}
      onAnimationEnd={() => {
        if (movingBack) actions.movedBack(item.id);
      }}
      // It draws the row's keyboard ring over its own cells (`index.css`, #1944).
      data-row-box=""
      style={columns === null ? undefined : ROW_GRID}
      className={cn(
        // Its tint layer, under its words: a new row's highlight plays on it (`use-row-motion.ts`, addendum Q8).
        'relative isolate h-full items-center border-b-hairline border-table-divider text-row transition-colors duration-hover ease-standard after:pointer-events-none after:absolute after:inset-0 after:-z-10 after:bg-table-selected after:opacity-0 max-phone:items-start max-phone:py-2',
        columns === null ? 'flex' : 'grid',
        // Its fill is `--row-fill` (`index.css`), which its quick actions' fade ends in.
        opened
          ? 'row-fill-selected shadow-open-row hover:row-fill-selected-hover'
          : isChosen
            ? 'row-fill-selected hover:row-fill-selected-hover'
            : // Its own surface at rest, which the pinned box and Item take up (`bg-inherit`) over what scrolls under them.
              'row-fill-surface hover:row-fill-hover group-data-menu-for:row-fill-hover',
        movingBack && movementClass('move-back', reduced),
      )}
    >
      {(columns ?? PHONE_COLUMNS).map(cellOf)}
    </div>
  );
}, sameRow);

/**
 * The copy of a row carried under the pointer while it is dragged (addendum A4): the grip in its select column, its key and title,
 * its status; drawn on the raised surface with the card's lifted shadow.
 */
export const LiftedRow = ({
  item,
  itemKey,
  work,
}: {
  readonly item: SnapshotItem;
  readonly itemKey: string;
  readonly work: ProjectWork;
}): React.JSX.Element => {
  const status = work.project.statuses.find((each) => each.id === item.statusId);
  return (
    <div className="flex h-row-comfortable items-center rounded-row bg-table-surface text-row shadow-lift">
      <span className={cn(COL.check, 'grid place-items-center text-ink-tertiary')}>
        <WorkGlyph name="grip" size="sm" />
      </span>
      <span className="flex min-w-0 flex-1 items-center gap-2 pr-2 pl-6">
        <span className="min-w-key shrink-0 text-fine-loose text-ink-tertiary tabular-nums">
          {itemKey}
        </span>
        <span className="min-w-0 truncate font-medium text-ink">{item.title}</span>
      </span>
      {status === undefined ? null : (
        <span className={cn(COL.status, 'flex items-center px-2')}>
          <span className={pillLook(hueOfTone(status.tone), 'md')}>
            <StatusGlyph shape={status.glyph} />
            {status.name}
          </span>
        </span>
      )}
    </div>
  );
};
