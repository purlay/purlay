/**
 * The List's columns as the view shapes them: which are drawn and in what order, how wide each is, and the grid they make in the
 * List's frame. Derived from the view and the project's fields; the arithmetic is `list-columns.ts`'s.
 */
import { useLayoutEffect, useMemo, useState } from 'react';
import type { ProjectField } from '@purlay/types';
import type { FieldColumns } from '../fields/field-cell';
import { fieldColumnOf, fieldColumnWidth } from '../fields/field-text';
import { useFieldManagement } from '../fields/field-management';
import { DEFAULT_HIDDEN_SET } from '../parts/view-fields';
import type { WorkView } from './project-views';
import {
  ADD_FIELD,
  ADD_FIELD_TRACK,
  cellColumnsOf,
  columnOrder,
  columnTemplate,
  drawnColumns,
  LABELS_COLUMN,
  labelChipsFit,
  NO_WIDTHS,
  PERSON_COLUMNS,
  widthOf,
  withFields,
  type ListColumnsState,
  type OwnWidths,
} from './list-columns';

/** The width at or under which a person's column draws the face alone (spec §3.2). */
const FACES_ONLY_WIDTH = 64;

/** The List's columns, as its head, its rows and its totals read them. */
export interface ListColumns {
  /** The columns the view hides. */
  readonly hidden: ReadonlySet<string>;
  /** Every field of the project by its column's key, hidden or not. */
  readonly fieldColumns: FieldColumns;
  /** The columns drawn, in order; none on a phone, whose row is no table of columns. */
  readonly columns: readonly string[] | null;
  /** The columns whose cells the keys walk in an item's row (D-446); none on a phone. */
  readonly cellColumns: readonly string[] | null;
  /** The columns as the heads change them (D-440). */
  readonly headColumns: ListColumnsState;
  /** The person columns narrowed to their faces. */
  readonly facesOnly: ReadonlySet<string>;
  /** How wide each multi-select field's column is: its cells show the choices that fit. */
  readonly choiceWidths: ReadonlyMap<string, number>;
  /** How many label chips a row's Labels cell draws before "+n". */
  readonly labelsFit: number;
  /** The List's frame, as wide as it is drawn. */
  readonly frame: number;
  readonly setFrame: (width: number) => void;
  /** Whether the "+" that adds a field is drawn after the last column (D-457). */
  readonly addsField: boolean;
  /** The tracks the grid draws: the columns, and the "+" after them. */
  readonly tracks: readonly string[] | null;
  /** The standard widths no List column has: a field's, by its kind and name, and the "+"'s. */
  readonly ownWidths: OwnWidths;
  /** The columns as one CSS value, and how much of them is pinned; none on a phone. */
  readonly layout: ReturnType<typeof columnTemplate> | null;
}

/**
 * The project's own fields (D-457) as columns: each where the view places it, else after the List's in the project's order. What
 * a group's head sums (D-542), on a List and over a Board's bands alike.
 */
export const useFieldColumns = (fields: readonly ProjectField[]): FieldColumns =>
  useMemo(
    () => new Map(fields.map((field, place) => [fieldColumnOf(field), { field, place }])),
    [fields],
  );

export const useListColumns = (
  view: Pick<WorkView, 'hidden' | 'order' | 'widths'>,
  fields: readonly ProjectField[],
  phone: boolean,
): ListColumns => {
  // The columns the view hides (notion-gap #1) and the order it draws the rest in (D-433): the head and every row leave the
  // hidden ones out, so the grid's count of columns and each cell's place say what is drawn (D-429). A narrower frame keeps
  // every column at its width and scrolls sideways, Item pinned (spec §3.4).
  const hidden = view.hidden ?? DEFAULT_HIDDEN_SET;
  // The view hides any of the fields it names (F6).
  const fieldColumns = useFieldColumns(fields);
  // A phone's row is a title and a line under it, no table of columns: it has no head, and its cells name no column. Its card
  // shows no field; the panel does.
  const order = useMemo(
    () => withFields(columnOrder(view.order), [...fieldColumns.keys()]),
    [view.order, fieldColumns],
  );
  const columns = useMemo(
    () => (phone ? null : drawnColumns(order, hidden)),
    [phone, hidden, order],
  );
  // The columns whose cells the keys walk in an item's row (D-446); none on a phone.
  const cellColumns = useMemo(() => (columns === null ? null : cellColumnsOf(columns)), [columns]);
  const widths = view.widths ?? NO_WIDTHS;
  // The columns as the heads change them (D-440): the same object while the view says the same.
  const headColumns = useMemo(
    (): ListColumnsState => ({ hidden: [...hidden].toSorted(), order, widths }),
    [hidden, order, widths],
  );
  // A person's column narrowed to 64 px or less shows faces alone (spec §3.2): known from the view's widths, not measured.
  const facesOnly = useMemo(
    (): ReadonlySet<string> =>
      new Set(PERSON_COLUMNS.filter((column) => widthOf(widths, column) <= FACES_ONLY_WIDTH)),
    [widths],
  );
  // How many label chips a row's Labels cell draws before "+n": known from the column's width, as the faces are.
  const labelsFit = labelChipsFit(widthOf(widths, LABELS_COLUMN));
  // The List's frame, as wide as it is drawn: the columns are pinned and capped against it (`columnTemplate`).
  const [frame, setFrame] = useState(0);
  // The "+" that adds a field is a track after the last column, for who may add one (D-457); the columns are counted with it.
  const addsField = useFieldManagement()?.canManage === true;
  // The tracks the grid draws: the columns, and the "+" after them.
  const tracks = useMemo(
    () => (columns === null ? null : addsField ? [...columns, ADD_FIELD] : columns),
    [columns, addsField],
  );
  const ownWidths = useMemo(
    (): OwnWidths =>
      new Map([
        ...[...fieldColumns].map(([key, { field }]) => [key, fieldColumnWidth(field)] as const),
        [ADD_FIELD, ADD_FIELD_TRACK],
      ]),
    [fieldColumns],
  );
  const choiceWidths = useMemo(
    () =>
      new Map(
        [...fieldColumns].flatMap(([key, { field }]) =>
          field.kind === 'multi_select'
            ? [[key, widthOf(widths, key, undefined, ownWidths)] as const]
            : [],
        ),
      ),
    [fieldColumns, widths, ownWidths],
  );
  const layout = useMemo(
    () => (tracks === null ? null : columnTemplate(tracks, widths, frame, ownWidths)),
    [tracks, widths, frame, ownWidths],
  );
  return {
    hidden,
    fieldColumns,
    columns,
    cellColumns,
    headColumns,
    facesOnly,
    choiceWidths,
    labelsFit,
    frame,
    setFrame,
    addsField,
    tracks,
    ownWidths,
    layout,
  };
};

/**
 * The List's frame measured, for its columns' arithmetic and the cue at its right edge: on a resize alone, never on a scroll;
 * the rows read the result from CSS, so none is drawn again for it (D-369). A phone's List has no columns to lay out.
 */
export const useMeasuredFrame = (
  listBox: { readonly current: HTMLElement | null },
  phone: boolean,
  setFrame: (width: number) => void,
): void => {
  useLayoutEffect((): (() => void) | undefined => {
    const box = listBox.current;
    if (box === null || phone) return;
    const grid = box.querySelector('[role="treegrid"]');
    const measure = (): void => {
      setFrame(Math.round(box.clientWidth));
      // The room the grid's scrollbars take (none where they overlay): the right-edge cue stops short of them.
      if (grid instanceof HTMLElement) {
        box.style.setProperty('--list-bar-x', `${String(grid.offsetWidth - grid.clientWidth)}px`);
        box.style.setProperty('--list-bar-y', `${String(grid.offsetHeight - grid.clientHeight)}px`);
      }
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    // A scrollbar coming or going changes the grid's content box, not its own.
    if (grid !== null) observer.observe(grid);
    return () => {
      observer.disconnect();
    };
  }, [phone]);
};
