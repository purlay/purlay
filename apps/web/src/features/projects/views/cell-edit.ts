/**
 * What edits in place in the List's cells (D-448, spec §7), as pure steps: which columns a person may edit there, where Tab goes
 * from an editor, and what a typed title or estimate reads as. The editors (`cell-editor.tsx`) and the List (`tree-view.tsx`)
 * ask these; a column whose editor comes later (status, people, days: plan PR 9) joins `EDITS_IN_PLACE` and nothing else moves.
 */
import { readEstimate } from '../estimate';
import { titleProblem } from '../work-item-text';
import type { Line } from './tree-lines';

/** The columns whose cells edit in place in this release, in no order of their own (the view's columns order them). */
const EDITS_IN_PLACE = ['title', 'estimate'] as const;

export type EditableColumn = (typeof EDITS_IN_PLACE)[number];

export const isEditableColumn = (column: string | null): column is EditableColumn =>
  column !== null && (EDITS_IN_PLACE as readonly string[]).includes(column);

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
