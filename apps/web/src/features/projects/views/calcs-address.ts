/**
 * The List's calculations under its columns (F8, D-542) as a view's state writes them (`view-state.ts`): `calc=` in the
 * address, each a column's key and its calculation (`calc=estimate.average,f:<id>.none`), in the keys' order, so the same
 * choice is the same address. A pair this build cannot read (a later word, a mistyped link, a sum of a column that holds no
 * number) is dropped, never guessed.
 */
import { Value } from '@sinclair/typebox/value';
import { CALC_COLUMNS, SavedCalcs, calcFitsColumn, type FieldCalc } from '@purlay/types';

const PAIR = '.';
const LIST = ',';

/** Pairs in their keys' order: one choice is one address and one definition, whatever order it was made in. */
export const inKeyOrder = <T>(pairs: readonly (readonly [string, T])[]): (readonly [string, T])[] =>
  pairs.toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

/** The calculations as a state keeps them: left out where there are none. */
export const calcsPart = (calcs: SavedCalcs | undefined): { readonly calcs?: SavedCalcs } =>
  calcs === undefined || Object.keys(calcs).length === 0 ? {} : { calcs };

/** A pair a definition can keep: its shape, and for a built-in column a calculation the column makes. */
const keeps = (key: string, calc: string): boolean => {
  if (!Value.Check(SavedCalcs, Object.fromEntries([[key, calc]]))) return false;
  const builtIn = CALC_COLUMNS.find((column) => column === key);
  return builtIn === undefined || calcFitsColumn(builtIn, calc as FieldCalc);
};

/** The calculations as the address writes them, or none. */
export const calcsAddress = (calcs: SavedCalcs | undefined): string | null => {
  const pairs = inKeyOrder(Object.entries(calcs ?? {}));
  return pairs.length === 0 ? null : pairs.map(([key, calc]) => `${key}${PAIR}${calc}`).join(LIST);
};

/** The calculations an address names (`calc=`): the pairs a definition can keep, the rest dropped; a column named twice, its last. */
export const calcsIn = (search: string): { readonly calcs?: SavedCalcs } => {
  const written = new URLSearchParams(search).get('calc') ?? '';
  const pairs = written.split(LIST).flatMap((pair) => {
    const at = pair.lastIndexOf(PAIR);
    const one = [pair.slice(0, at), pair.slice(at + 1)] as const;
    return keeps(...one) ? [one] : [];
  });
  const calcs = Object.fromEntries(inKeyOrder(pairs));
  // Each pair was checked alone; none left is no clause, which the shape (`minProperties`) refuses as well.
  return Value.Check(SavedCalcs, calcs) ? { calcs } : {};
};
