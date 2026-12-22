/**
 * What the List's bottom row says under a project's own field (D-457, F8): a calculation over the items the view shows, one a
 * field, kept by a saved view as `calcs`. A number is summed, averaged or its least or greatest value shown; every other kind
 * counts the items that hold a value of it or none. Additive on the v1 definition: a view saved without it reads as before.
 *
 * - **A field's default** is the web's (`defaultCalcOf`): a currency's sum, nothing for every other field. A view keeps only the
 *   fields whose calculation differs from it, so `none` is kept for a currency whose sum is turned off.
 * - **The server knows no field's kind** (as with a column or a sort, D-457 point 11): it holds the shape alone. A calculation
 *   that does not fit its field's kind, or that names a field deleted since, is read as the field's default.
 */
import { Type, type Static } from '@sinclair/typebox';
import { FIELD_ID_TEXT, type FieldKind, type FieldNumberFormat } from './projects-fields';

/** What a number field's column may say: the sum, the average, the least or the greatest of the values shown. */
export const NUMBER_FIELD_CALCS = ['sum', 'average', 'min', 'max'] as const;
/** What every other field's column may say: how many of the items shown hold a value of it, or none. */
export const COUNT_FIELD_CALCS = ['filled', 'empty'] as const;
/** Every calculation a view keeps, `none` saying nothing where the field's default would say something. */
export const FIELD_CALCS = ['none', ...NUMBER_FIELD_CALCS, ...COUNT_FIELD_CALCS] as const;
export type FieldCalc = (typeof FIELD_CALCS)[number];

/**
 * The calculations a view keeps, by its field's column key (`f:` and the field's id). At most one a field, as a record has one
 * value a key; how many is bounded by the definition's size (`SAVED_VIEW_DEFINITION_MAX_BYTES`), as the fields a view hides.
 */
export const SavedCalcs = /* @__PURE__ */ Type.Record(
  /* @__PURE__ */ Type.String({ pattern: `^f:${FIELD_ID_TEXT}$` }),
  /* @__PURE__ */ Type.Union(FIELD_CALCS.map((calc) => /* @__PURE__ */ Type.Literal(calc))),
  { additionalProperties: false, minProperties: 1 },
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
