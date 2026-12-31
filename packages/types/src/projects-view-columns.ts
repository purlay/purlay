/**
 * The columns of a table a saved view draws (D-431): which fields it hides, and its columns' order and widths. One shape for a
 * project's view, whose columns may be the project's own fields, and a workspace's (D-547), whose may not: `columnClauses` is
 * told what may name a column.
 */
import {
  Type,
  type TArray,
  type TInteger,
  type TObject,
  type TOptional,
  type TRecord,
  type TString,
} from '@sinclair/typebox';
import { FromClient } from './models';

/** The most fields one definition hides. */
export const SAVED_VIEW_HIDDEN_FIELDS_MAX = 32;
/** The most columns a view orders or sizes: as many as it may hide. */
export const SAVED_VIEW_COLUMNS_MAX = 32;
/** A column's width a view keeps, in pixels: from the narrowest a head can be to the widest, on the grid's 4 px step. */
export const SAVED_VIEW_COLUMN_WIDTH_MIN = 32;
export const SAVED_VIEW_COLUMN_WIDTH_MAX = 720;
export const SAVED_VIEW_COLUMN_WIDTH_STEP = 4;

/**
 * The List table's columns (D-431): `order`, the columns in the order they stand, only when it differs from the standard one;
 * `widths`, a column's width only where it was changed. Each says something when present, so neither is ever empty.
 */
const savedColumns = (
  key: TString,
): TObject<{
  order: TOptional<TArray<TString>>;
  widths: TOptional<TRecord<TString, TInteger>>;
}> =>
  FromClient(
    {
      order: Type.Optional(
        Type.Array(key, {
          minItems: 1,
          maxItems: SAVED_VIEW_COLUMNS_MAX,
          uniqueItems: true,
        }),
      ),
      widths: Type.Optional(
        Type.Record(
          key,
          Type.Integer({
            minimum: SAVED_VIEW_COLUMN_WIDTH_MIN,
            maximum: SAVED_VIEW_COLUMN_WIDTH_MAX,
          }),
          // A record keyed by a pattern does not refuse other keys by itself. Its number and the step are the fault's
          // (`savedViewDefinitionFault`): the client generator's vocabulary has no `maxProperties` or `multipleOf`.
          {
            additionalProperties: false,
            minProperties: 1,
            description: `Each width is a multiple of ${String(SAVED_VIEW_COLUMN_WIDTH_STEP)} px, and at most ${String(SAVED_VIEW_COLUMNS_MAX)} columns are sized; more, or off the step, is 400 VALIDATION_FAILED on definition.`,
          },
        ),
      ),
    },
    { minProperties: 1 },
  );

/** Which columns a view's table shows: the fields it hides, and its columns' order and widths. `key` is what may name one. */
export const columnClauses = (
  key: TString,
): {
  fields: TOptional<TObject<{ hidden: TArray<TString> }>>;
  columns: TOptional<ReturnType<typeof savedColumns>>;
} => ({
  fields: Type.Optional(
    FromClient({
      hidden: Type.Array(key, {
        maxItems: SAVED_VIEW_HIDDEN_FIELDS_MAX,
        uniqueItems: true,
      }),
    }),
  ),
  columns: Type.Optional(savedColumns(key)),
});
