/**
 * The List's columns as a view's state writes them (`view-state.ts`): `cols=` in the address, the shown columns past Item in the
 * order they stand (D-433). A Board's `cols=` names the fields its cards show, and is `card-fields.ts`'s.
 */
import { DEFAULT_HIDDEN, canonicalHidden } from '../parts/view-fields';
import {
  ITEM_COLUMN,
  LIST_COLUMNS,
  STANDARD_ORDER,
  columnOrder,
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

/** The List's shown columns as `cols=` writes them: nothing for the standard List's, `-` for none past Item. */
export const colsAddress = (state: ColumnsOf): string | null => {
  const shown = shownOrder(columnOrder(state.order), new Set(hiddenIn(state)));
  const standard = shownOrder(STANDARD_ORDER, new Set(DEFAULT_HIDDEN));
  if (sameOrder(shown, standard)) return null;
  return shown.length === 0 ? NONE : shown.join(LIST);
};

/**
 * The List's columns `cols=` asks over `base`: the shown ones in the order it names, each hidden column keeping its place in the
 * base's order (so a move never shuffles what is out of sight), and the base's hidden fields that are no List column kept.
 * `null` where it names no column this build has (a later build's, a mistyped link): no ask, rather than Item alone.
 */
export const colsIn = (written: string, base: ColumnsOf): ColumnsOf | null => {
  const asked =
    written === NONE
      ? []
      : [...new Set(written.split(LIST))].filter(
          (key) => key !== ITEM_COLUMN && LIST_COLUMNS.has(key),
        );
  if (written !== NONE && asked.length === 0) return null;
  const shown = new Set(asked);
  const order = withShownOrder(columnOrder(base.order), asked);
  return {
    ...(sameOrder(order, STANDARD_ORDER) ? {} : { order }),
    hidden: [
      ...hiddenIn(base).filter((key) => !LIST_COLUMNS.has(key)),
      ...STANDARD_ORDER.filter((key) => !shown.has(key)),
    ],
  };
};
