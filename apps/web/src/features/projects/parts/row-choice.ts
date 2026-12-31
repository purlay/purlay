/**
 * The rows a person chooses for the bar at the foot (`selection-bar.tsx`), one rule for the List and My work: a box or Space
 * chooses one row and makes it the anchor; Shift with a box or Space chooses every row from the anchor to it; Shift+↑/↓ grows a
 * range from the row the keys started on; Ctrl or ⌘ A chooses a set of rows (the List's shown rows, My work's section, a Board
 * column).
 *
 * The order is asked for only when a range needs it, so choosing one row of five thousand never walks them all. It is asked with
 * the row the range goes to: the Board's ranges stay in that card's column, so an anchor in another column chooses it alone.
 */
import { useCallback, useRef, useState } from 'react';

const NONE: ReadonlySet<string> = new Set();

/** The set with `id` chosen, or let go when it was. */
export const toggled = (chosen: ReadonlySet<string>, id: string): ReadonlySet<string> => {
  const next = new Set(chosen);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
};

/** Every row from `anchor` to `to` in `order`, either way, added to what is chosen; `to` alone without a drawn anchor. */
export const ranged = (
  chosen: ReadonlySet<string>,
  order: readonly string[],
  anchor: string | null,
  to: string,
): ReadonlySet<string> => {
  const from = anchor === null ? -1 : order.indexOf(anchor);
  const at = order.indexOf(to);
  if (from === -1 || at === -1) return new Set([...chosen, to]);
  return new Set([...chosen, ...order.slice(Math.min(from, at), Math.max(from, at) + 1)]);
};

/**
 * Shift+↑/↓ from `from` to `to`: both chosen, with every row between the range's start and `to`. A row not chosen starts a new
 * range there, what was chosen before kept.
 */
export const extended = (
  chosen: ReadonlySet<string>,
  anchor: string | null,
  order: readonly string[],
  from: string,
  to: string,
): { readonly chosen: ReadonlySet<string>; readonly anchor: string } => {
  const start = anchor !== null && chosen.has(from) ? anchor : from;
  return { chosen: ranged(new Set([...chosen, from]), order, start, to), anchor: start };
};

/** What is chosen among the rows drawn, in their order: a row searched or folded away is not acted on. */
export const chosenShown = (
  chosen: ReadonlySet<string>,
  order: readonly string[],
): ReadonlySet<string> =>
  chosen.size === 0 ? chosen : new Set(order.filter((id) => chosen.has(id)));

export type RangePress = Pick<
  React.KeyboardEvent,
  'key' | 'shiftKey' | 'altKey' | 'ctrlKey' | 'metaKey'
>;

/** Shift+↑ (`-1`) or Shift+↓ (`1`) with nothing else held: the way a range grows; `null` for any other press. */
export const rangeStepOf = (press: RangePress): 1 | -1 | null => {
  if (!press.shiftKey || press.altKey || press.ctrlKey || press.metaKey) return null;
  if (press.key === 'ArrowUp') return -1;
  return press.key === 'ArrowDown' ? 1 : null;
};

/** Ctrl or ⌘ A with nothing else held. With Shift it is the browser's own (Chrome's tab search, Firefox's add-ons). */
export const isChooseAll = (press: RangePress): boolean =>
  press.key.toLowerCase() === 'a' &&
  (press.ctrlKey || press.metaKey) &&
  !press.altKey &&
  !press.shiftKey;

/**
 * Escape on a row's box, where a click leaves the focus: the chosen rows let go, and the focus to the row, as the box fades with
 * nothing chosen. Whether the press was taken.
 */
export const letGoFromBox = (
  event: React.KeyboardEvent<HTMLElement>,
  /** Lets the chosen rows go; false where none was. */
  letAllGo: () => boolean,
): boolean => {
  if (
    event.key !== 'Escape' ||
    !(event.target instanceof HTMLElement) ||
    event.target.getAttribute('role') !== 'checkbox' ||
    !event.currentTarget.contains(event.target) ||
    !letAllGo()
  )
    return false;
  event.preventDefault();
  event.currentTarget.focus();
  return true;
};

/** Where Clear or Escape on the bar gives the focus back: the chosen row it was last on, else the first row shown. */
export const rowToReturnTo = (
  lastFocused: string | null,
  chosen: ReadonlySet<string>,
  firstShown: () => string | undefined,
): string | undefined =>
  lastFocused !== null && chosen.has(lastFocused) ? lastFocused : firstShown();

export interface RowReturn {
  /** Says which row the focus was last on. */
  readonly focusedOn: (id: string) => void;
  readonly backTo: () => string | undefined;
}

export const useRowReturn = (
  chosen: ReadonlySet<string>,
  firstShown: () => string | undefined,
): RowReturn => {
  const lastFocused = useRef<string | null>(null);
  return {
    focusedOn: (id): void => {
      lastFocused.current = id;
    },
    backTo: (): string | undefined => rowToReturnTo(lastFocused.current, chosen, firstShown),
  };
};

export interface RowChoice {
  readonly chosen: ReadonlySet<string>;
  /** A box or Space: one row, or with `range` (Shift) every row from the anchor to it. */
  readonly choose: (id: string, range?: boolean) => void;
  /** Shift+↑/↓: the range grown from the row left to the row reached. */
  readonly extend: (from: string, to: string) => void;
  /** Exactly these rows (Ctrl or ⌘ A, a head's box), or none. */
  readonly chooseOnly: (ids: Iterable<string>) => void;
  readonly clear: () => void;
  /** These rows let go, the rest kept (a change ended: the rows it changed). */
  readonly letGo: (ids: Iterable<string>) => void;
}

/** The chosen rows' state; `orderOf` gives the rows drawn a range to `to` runs through, in order, read only when one needs it. */
export const useRowChoice = (orderOf: (to: string) => readonly string[]): RowChoice => {
  const [chosen, setChosen] = useState<ReadonlySet<string>>(NONE);
  const anchor = useRef<string | null>(null);
  const order = useRef(orderOf);
  order.current = orderOf;
  const choose = useCallback((id: string, range = false): void => {
    if (range) {
      const from = anchor.current;
      setChosen((was) => ranged(was, order.current(id), from, id));
      return;
    }
    anchor.current = id;
    setChosen((was) => toggled(was, id));
  }, []);
  const extend = useCallback((from: string, to: string): void => {
    setChosen((was) => {
      const next = extended(was, anchor.current, order.current(to), from, to);
      anchor.current = next.anchor;
      return next.chosen;
    });
  }, []);
  const chooseOnly = useCallback((ids: Iterable<string>): void => {
    setChosen(new Set(ids));
  }, []);
  const clear = useCallback((): void => {
    setChosen(NONE);
  }, []);
  const letGo = useCallback((ids: Iterable<string>): void => {
    const gone = new Set(ids);
    setChosen((was) => new Set([...was].filter((id) => !gone.has(id))));
  }, []);
  return { chosen, choose, extend, chooseOnly, clear, letGo };
};
