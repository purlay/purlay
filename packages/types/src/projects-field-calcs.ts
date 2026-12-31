/**
 * What the List's bottom row says under a column (D-457, F8; a built-in column since D-542): a calculation over the items the view
 * shows, one a column, kept by a saved view as `calcs`. A number is summed, averaged or its least or greatest value shown; every
 * other kind counts the items that hold a value of it or none. Additive on the v1 definition: a view saved without it reads as
 * before.
 *
 * - **A field's default** is the web's (`defaultCalcOf`): a currency's sum, nothing for every other field. A view keeps only the
 *   fields whose calculation differs from it, so `none` is kept for a currency whose sum is turned off.
 * - **The server knows no field's kind** (as with a column or a sort, D-457 point 11): it holds the shape alone. A calculation
 *   that does not fit its field's kind, or that names a field deleted since, is read as the field's default. A built-in column's
 *   kind never changes, so there a calculation that does not fit is refused (`calcFitsColumn`, `savedViewDefinitionFault`).
 */
import { Type, type Static } from '@sinclair/typebox';
import { FIELD_ID_TEXT, type FieldKind, type FieldNumberFormat } from './projects-fields';
import type { FieldRef } from './projects-views';

/** What a number field's column may say: the sum, the average, the least or the greatest of the values shown. */
export const NUMBER_FIELD_CALCS = ['sum', 'average', 'min', 'max'] as const;
/** What every other field's column may say: how many of the items shown hold a value of it, or none. */
export const COUNT_FIELD_CALCS = ['filled', 'empty'] as const;
/** Every calculation a view keeps, `none` saying nothing where the field's default would say something. */
export const FIELD_CALCS = ['none', ...NUMBER_FIELD_CALCS, ...COUNT_FIELD_CALCS] as const;
export type FieldCalc = (typeof FIELD_CALCS)[number];

/** The List's built-in columns a calculation stands under: every one past Item, whose foot says how many items are shown. */
export const CALC_COLUMNS = [
  'status',
  'assignee',
  'start',
  'due',
  'priority',
  'estimate',
  'labels',
  'createdBy',
  'editedBy',
  'edited',
] as const;
export type CalcColumn = (typeof CALC_COLUMNS)[number];
/** The built-in column that holds a number. */
type NumberColumn = Extract<CalcColumn, 'estimate'>;
type CountCalc = 'none' | (typeof COUNT_FIELD_CALCS)[number];

const isCountCalc = (calc: FieldCalc): calc is CountCalc =>
  calc === 'none' || (COUNT_FIELD_CALCS as readonly FieldCalc[]).includes(calc);

/** Whether a calculation is one a built-in column makes: every one for the estimate, the counts and none for the rest. */
export const calcFitsColumn = (column: CalcColumn, calc: FieldCalc): boolean =>
  column === 'estimate' || isCountCalc(calc);

/**
 * The calculations a view keeps, by column key: a built-in column's, or `f:` and a field's id. At most one a column, as a record
 * has one value a key; how many is bounded by the definition's size (`SAVED_VIEW_DEFINITION_MAX_BYTES`), as the fields a view
 * hides. The type says which calculation a built-in column takes; a record's shape cannot, so the fault does (`calc-unfit`).
 */
export const SavedCalcs = /* @__PURE__ */ Type.Unsafe<
  Partial<Record<Exclude<CalcColumn, NumberColumn>, CountCalc>> &
    Partial<Record<NumberColumn, FieldCalc>> &
    Record<FieldRef, FieldCalc>
>(
  /* @__PURE__ */ Type.Record(
    /* @__PURE__ */ Type.String({ pattern: `^(?:${CALC_COLUMNS.join('|')}|f:${FIELD_ID_TEXT})$` }),
    /* @__PURE__ */ Type.Union(FIELD_CALCS.map((calc) => /* @__PURE__ */ Type.Literal(calc))),
    {
      additionalProperties: false,
      minProperties: 1,
      description:
        'A built-in column but the estimate takes none, filled or empty; another is 400 VALIDATION_FAILED on definition.',
    },
  ),
);
export type SavedCalcs = Static<typeof SavedCalcs>;

/**
 * Whether a calculation is one a field of `kind` makes, as its menu offers them (the owner's screens, F8): a number's four for a
 * number, the two counts for every other kind, none for all.
 */
export const calcFitsKind = (kind: FieldKind, calc: FieldCalc): boolean =>
  calc === 'none' ||
  ((kind === 'number' ? NUMBER_FIELD_CALCS : COUNT_FIELD_CALCS) as readonly FieldCalc[]).includes(
    calc,
  );

/** A field's calculation where a view keeps none for it: a currency's sum (the owner's screens, F8), else none. */
export const defaultCalcOf = (field: {
  readonly kind: FieldKind;
  readonly number?: FieldNumberFormat;
}): FieldCalc => (field.kind === 'number' && field.number?.style === 'currency' ? 'sum' : 'none');
