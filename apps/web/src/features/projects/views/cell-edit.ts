/**
 * What edits in place in the List's cells (D-448, spec §7), as pure steps: which columns a person may edit there, where Tab goes
 * from an editor, and what a typed title or estimate reads as. The editors (`cell-editor.tsx`, `cell-choice-editors.tsx`) and the
 * List (`use-cell-editing.ts`) ask these.
 */
import {
  isFieldRef,
  type FieldRef,
  type FieldValueInput,
  type SnapshotItem,
  type WorkItemPriority,
} from '@purlay/types';
import { readEstimate } from '../estimate';
import { titleProblem } from '../work-item-text';
import type { Line } from './tree-lines';

/** The columns typed into: a field over the title, a popover's field under the estimate. */
const TYPED = ['title', 'estimate'] as const;
/**
 * The columns chosen from: a menu (status, priority), the person picker, the day picker (spec §7, plan PR 9), the labels' picker
 * (D-439).
 */
const CHOSEN = ['status', 'assignee', 'start', 'due', 'priority', 'labels'] as const;

/** The columns whose cells edit in place, in no order of their own (the view's columns order them). */
const EDITS_IN_PLACE: readonly string[] = [...TYPED, ...CHOSEN];

type TypedColumn = (typeof TYPED)[number];
export type ChosenColumn = (typeof CHOSEN)[number];
/** A cell edited in place: one of the item's own fields, or a project's field by its column (`f:<id>`, D-457). */
export type EditableColumn = TypedColumn | ChosenColumn | FieldRef;

export const isEditableColumn = (column: string | null): column is EditableColumn =>
  column !== null && (EDITS_IN_PLACE.includes(column) || isFieldRef(column));

/**
 * Whether Tab lands on a column's cell, and Enter opens its editor there, rather than Tab opening it: every editor chosen from,
 * and every project's field, whose editor is a menu, a picker or a card by its kind (a tick has none to open).
 */
export const isChosenColumn = (column: EditableColumn): column is ChosenColumn | FieldRef =>
  (CHOSEN as readonly string[]).includes(column) || isFieldRef(column);

/** How an editor closed: by a key (the List puts the focus back on the cell, or moves on), or by leaving it. */
export type EditEnd = 'enter' | 'escape' | 'tab' | 'shift-tab' | 'away';

/**
 * What an editor saves: one field of the item, by its column. A status is moved by its pill's menu, as every status is
 * (`status-moves.ts`).
 */
export type CellSave =
  | { readonly column: 'title'; readonly title: string }
  | { readonly column: 'estimate'; readonly minutes: number | null }
  | { readonly column: 'assignee'; readonly assigneeId: string | null }
  | { readonly column: 'start' | 'due'; readonly day: string | null }
  | { readonly column: 'priority'; readonly priority: WorkItemPriority }
  /** The labels the item wears, whole and in their order (D-439). */
  | { readonly column: 'labels'; readonly labelIds: readonly string[] }
  /** A value of a project's field, as the API takes it: option and person ids, a day, a number, words; `null` clears it. */
  | { readonly column: FieldRef; readonly value: FieldValueInput };

/**
 * The days a day picker of the start or the due date may pick: the start no later than the due date, the due date no earlier
 * than the start (the server's rule); the other day of the pair is the bound, and says why the days past it are off.
 */
export const dayBoundsOf = (
  item: Pick<SnapshotItem, 'startsOn' | 'dueOn'>,
  column: 'start' | 'due',
): { readonly kind: 'none' } | { readonly kind: 'min' | 'max'; readonly day: string } => {
  const other = column === 'start' ? item.dueOn : item.startsOn;
  if (other === null) return { kind: 'none' };
  return { kind: column === 'start' ? 'max' : 'min', day: other };
};

/**
 * Whether a plain click edits the cell, and so shows it under the pointer: every column but Item, whose click opens the item in
 * the panel (its title is edited by a double click, F2 or Enter; spec §4.5).
 */
export const editsOnClick = (column: EditableColumn): boolean => column !== 'title';

/**
 * The columns drawn whose cells this person edits in place, in the order they are drawn: none without the right to change items
 * (a guest, a reader, an archived project) and none where the row is no table of columns (a phone).
 */
export const editableColumnsOf = (
  drawn: readonly string[] | null,
  edit: boolean,
): readonly EditableColumn[] => (drawn === null || !edit ? [] : drawn.filter(isEditableColumn));

/** Where Tab (or Shift+Tab, `back`) goes from an editor: a cell of the same row, the first of the next row, or the last of the previous. */
export type TabStep =
  | { readonly row: 'same'; readonly column: EditableColumn }
  | { readonly row: 'next' | 'previous'; readonly column: EditableColumn };

export const tabStep = (
  editable: readonly EditableColumn[],
  from: EditableColumn,
  back: boolean,
): TabStep | null => {
  const at = editable.indexOf(from);
  if (at === -1) return null;
  const next = at + (back ? -1 : 1);
  const same = editable[next];
  if (same !== undefined) return { row: 'same', column: same };
  const wrapped = back ? editable.at(-1) : editable[0];
  return wrapped === undefined ? null : { row: back ? 'previous' : 'next', column: wrapped };
};

/** The index of the item's line after (or before, `back`) `from` among the lines shown: a heading or an add line is passed over. */
export const itemLineFrom = (
  lines: readonly Pick<Line, 'kind'>[],
  from: number,
  back: boolean,
): number | null => {
  for (let at = from + (back ? -1 : 1); at >= 0 && at < lines.length; at += back ? -1 : 1)
    if (lines[at]?.kind === 'item') return at;
  return null;
};

/** A typed title, read as the server reads it: the words to save, or that it may not be saved (the reason is said beside it). */
export type TitleDraft =
  { readonly kind: 'title'; readonly title: string } | { readonly kind: 'invalid' };

export const readTitle = (typed: string): TitleDraft =>
  titleProblem(typed) === null ? { kind: 'title', title: typed.trim() } : { kind: 'invalid' };

/** A typed estimate: minutes (`null` clears it), or why it cannot be saved (`readEstimate`). */
export type EstimateDraft =
  | { readonly kind: 'minutes'; readonly minutes: number | null }
  | { readonly kind: 'invalid'; readonly why: 'unreadable' | 'tooLong' };

export const readEstimateDraft = (typed: string): EstimateDraft => {
  const read = readEstimate(typed);
  return read === 'unreadable' || read === 'tooLong'
    ? { kind: 'invalid', why: read }
    : { kind: 'minutes', minutes: read };
};
