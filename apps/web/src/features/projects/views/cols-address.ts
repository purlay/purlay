/**
 * The List's columns as a view's state writes them (`view-state.ts`): `cols=` in the address, the shown columns past Item in the
 * order they stand (D-433), and every field of the project the view places among them (`f:` and its id, #2273). A field is named
 * hidden or not, `hide=` alone saying which (D-457, F6), so it comes back where it stood; one not named stands after the columns
 * (`withFields`), as in every address from before fields had places. Whether the project still has a field is `known-fields.ts`'s
 * to read. A Board's `cols=` names the fields its cards show, and is `card-fields.ts`'s.
 */
import { isFieldRef } from '@purlay/types';
import { DEFAULT_HIDDEN, canonicalHidden } from '../parts/view-fields';
import {
  ITEM_COLUMN,
  LIST_COLUMNS,
  STANDARD_ORDER,
  columnOrder,
  isColumnKey,
  shownOrder,
  withShownOrder,
} from './list-columns';
import type { ViewState } from './view-state';

const LIST = ',';
/** Nothing in a list, as the address writes it: no column shown, no field hidden. A key never is `-`. */
export const NONE = '-';

type ColumnsOf = Pick<ViewState, 'hidden' | 'order'>;

const hiddenIn = (state: ColumnsOf): readonly string[] =>
  canonicalHidden(state.hidden ?? DEFAULT_HIDDEN);

const sameOrder = (a: readonly string[], b: readonly string[]): boolean => a.join() === b.join();

/** The List's shown columns and placed fields as `cols=` writes them: nothing for the standard List's, `-` for none past Item. */
export const colsAddress = (state: ColumnsOf): string | null => {
  const hidden = new Set(hiddenIn(state).filter((key) => !isFieldRef(key)));
  const named = shownOrder(columnOrder(state.order), hidden);
  const standard = shownOrder(STANDARD_ORDER, new Set(DEFAULT_HIDDEN));
  if (sameOrder(named, standard)) return null;
  return named.length === 0 ? NONE : named.join(LIST);
};

/**
 * The List's columns `cols=` asks over `base`: the shown ones in the order it names, each hidden column keeping its place in the
 * base's order (so a move never shuffles what is out of sight), and the base's hidden fields that are no List column kept. The
 * fields it names stand where it names them, and no other field has a place, whatever the base says.
 * `null` where it names no column this build has (a later build's, a mistyped link): no ask, rather than Item alone.
 */
export const colsIn = (written: string, base: ColumnsOf): ColumnsOf | null => {
  const asked =
    written === NONE
      ? []
      : [...new Set(written.split(LIST))].filter((key) => key !== ITEM_COLUMN && isColumnKey(key));
  if (written !== NONE && asked.length === 0) return null;
  const shown = new Set(asked);
  // The List's own first, as every address before fields had places is read; then each field after the one it is named after.
  const isOwn = (key: string): boolean => !isFieldRef(key);
  const order = [...withShownOrder(columnOrder(base.order).filter(isOwn), asked.filter(isOwn))];
  for (const [at, key] of asked.entries())
    if (isFieldRef(key)) order.splice(order.indexOf(asked[at - 1] ?? '') + 1, 0, key);
  return {
    ...(sameOrder(order, STANDARD_ORDER) ? {} : { order }),
    hidden: [
      ...hiddenIn(base).filter((key) => !LIST_COLUMNS.has(key)),
      ...STANDARD_ORDER.filter((key) => !shown.has(key)),
    ],
  };
};
