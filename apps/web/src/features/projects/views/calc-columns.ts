/**
 * The List's columns as a calculation sees them (D-457 F8, D-542): what each offers in its menu, what it says where the view
 * keeps nothing, what it says now and how an item's value in it is read. One model for a built-in column and a project's field,
 * so the foot, its menu and a group's head treat them alike. Pure.
 *
 * - **A field** says its kind's default where the view keeps none: a currency's sum, else nothing.
 * - **Status, Assignee and Due** keep words of their own at the foot (share done, people, late), which are no calculation of
 *   the contract's: `own` is those words, chosen by keeping nothing.
 * - **The estimate** says its sum in words of its own, as before, so its sum is kept by keeping nothing and is not said a
 *   second time beside a group's "estimated".
 */
import {
  CALC_COLUMNS,
  COUNT_FIELD_CALCS,
  FIELD_CALCS,
  NUMBER_FIELD_CALCS,
  calcFitsColumn,
  calcFitsKind,
  defaultCalcOf,
  labelsWorn,
  type CalcColumn,
  type FieldCalc,
  type ProjectField,
  type ProjectLabel,
  type SavedCalcs,
  type SnapshotFieldValue,
  type SnapshotItem,
} from '@purlay/types';
import type { FieldColumns } from '../fields/field-cell';
import { atEnd, optionsOf } from '../fields/field-text';
import { placeKey } from '../fields/field-values';
import { inKeyOrder } from './calcs-address';
import type { CalcReader, CountedColumn } from './calc-tally';
import { columnOf } from './list-columns';

/** A choice of a column's menu: a calculation of the contract's, or the column's own words. */
export type CalcChoice = FieldCalc | 'own';

export interface CalcColumnModel extends CountedColumn {
  /** The project's field the column is; none for a built-in column. */
  readonly field?: ProjectField;
  /** Numbers, drawn against the column's end edge. */
  readonly end: boolean;
  readonly offered: readonly CalcChoice[];
  /** What the column says where the view keeps nothing for it. */
  readonly fallback: CalcChoice;
  readonly chosen: CalcChoice;
}

/** The built-in columns whose foot says something of its own. */
export type OwnWordsColumn = 'status' | 'assignee' | 'due';

export const isOwnWordsColumn = (key: string): key is OwnWordsColumn =>
  key === 'status' || key === 'assignee' || key === 'due';

const isCalcColumn = (key: string): key is CalcColumn =>
  (CALC_COLUMNS as readonly string[]).includes(key);

const held = (value: unknown): true | undefined => (value === null ? undefined : true);

/** How each built-in column reads an item: `undefined` is what its cell draws empty. */
const READERS: Readonly<Record<CalcColumn, (labels: readonly ProjectLabel[]) => CalcReader>> = {
  status: () => () => true,
  assignee: () => (item) => held(item.assigneeId),
  start: () => (item) => held(item.startsOn),
  due: () => (item) => held(item.dueOn),
  priority: () => (item) => (item.priority === 'none' ? undefined : true),
  estimate: () => (item) => item.estimateMinutes ?? undefined,
  labels: (labels) => (item) => (labelsWorn(item, labels).length === 0 ? undefined : true),
  createdBy: () => (item) => held(item.createdBy),
  editedBy: () => (item) => held(item.updatedBy),
  edited: () => () => true,
};

/** Whether a field's value is one the cell draws: a select's or a multi-select's options deleted since are none. */
const fieldHolds = (field: ProjectField, value: SnapshotFieldValue): boolean => {
  if (field.kind === 'select' || field.kind === 'multi_select')
    return optionsOf(field, value).length > 0;
  if (field.kind === 'checkbox') return value === true;
  return typeof value === 'string' && value !== '';
};

const fieldReader = (field: ProjectField, place: number): CalcReader => {
  const at = placeKey(place);
  return (item: SnapshotItem) => {
    const value = item.values?.[at];
    if (value === undefined) return undefined;
    if (field.kind === 'number') return typeof value === 'number' ? value : undefined;
    return fieldHolds(field, value) ? true : undefined;
  };
};

const builtInColumn = (
  key: CalcColumn,
  labels: readonly ProjectLabel[],
  kept: FieldCalc | undefined,
): CalcColumnModel => {
  const own = isOwnWordsColumn(key);
  const made: readonly FieldCalc[] = FIELD_CALCS.filter((calc) => calcFitsColumn(key, calc));
  const fallback: CalcChoice = own ? 'own' : key === 'estimate' ? 'sum' : 'none';
  const chosen = kept !== undefined && calcFitsColumn(key, kept) ? kept : fallback;
  return {
    key,
    end: columnOf(key)?.end === true,
    offered: own ? ['own', ...made] : made,
    fallback,
    chosen,
    counted: chosen === 'none' || chosen === 'own' || chosen === fallback ? null : chosen,
    read: READERS[key](labels),
    from: key === 'labels' ? labels : key,
  };
};

const fieldColumn = (
  key: string,
  fields: FieldColumns,
  { field, place }: { readonly field: ProjectField; readonly place: number },
  kept: FieldCalc | undefined,
): CalcColumnModel => {
  const fallback = defaultCalcOf(field);
  const chosen = kept !== undefined && calcFitsKind(field.kind, kept) ? kept : fallback;
  return {
    key,
    field,
    end: atEnd(field),
    offered: ['none', ...(field.kind === 'number' ? NUMBER_FIELD_CALCS : COUNT_FIELD_CALCS)],
    fallback,
    chosen,
    counted: chosen === 'none' ? null : chosen,
    read: fieldReader(field, place),
    // A field's values are by place, and the fields' columns are one object until the project's fields change.
    from: fields,
  };
};

/** The columns drawn that a calculation stands under, in their order: every one but Item and the box. */
export const calcColumnsOf = (
  drawn: readonly string[],
  work: { readonly fields: FieldColumns; readonly labels: readonly ProjectLabel[] },
  calcs: SavedCalcs | undefined,
): readonly CalcColumnModel[] => {
  const kept = new Map<string, FieldCalc>(Object.entries(calcs ?? {}));
  return drawn.flatMap((key) => {
    const field = work.fields.get(key);
    if (field !== undefined) return [fieldColumn(key, work.fields, field, kept.get(key))];
    return isCalcColumn(key) ? [builtInColumn(key, work.labels, kept.get(key))] : [];
  });
};

/**
 * The view's calculations with one column's choice made: its entry left out where the choice is its default, so a view keeps
 * only what differs from it; `undefined` where none is left.
 */
export const calcsWith = (
  calcs: SavedCalcs | undefined,
  column: Pick<CalcColumnModel, 'key' | 'fallback'>,
  choice: CalcChoice,
): SavedCalcs | undefined => {
  const rest = Object.entries(calcs ?? {}).filter(([key]) => key !== column.key);
  const next =
    choice === column.fallback || choice === 'own'
      ? rest
      : [...rest, [column.key, choice] as const];
  return next.length === 0 ? undefined : Object.fromEntries(inKeyOrder(next));
};
