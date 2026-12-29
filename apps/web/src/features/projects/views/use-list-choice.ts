/**
 * The List's chosen rows (D-416): a box, Space, a range by Shift, every row shown, and on a phone a held row (D-415). What a
 * range is made of is `parts/row-choice.ts`'s, which the Board and My work share.
 */
import { useMemo, useRef } from 'react';
import type { WindowedRowsHandle } from '../../../ui/windowed-rows';
import { useRowChoice, type RowChoice } from '../parts/row-choice';
import { itemRowBeside } from './list-moves';
import { useRowHold, type RowHold } from './row-hold';
import type { ListLines } from './use-list-lines';

export interface ListChoice extends Pick<RowChoice, 'choose' | 'chooseOnly' | 'clear' | 'letGo'> {
  /** The chosen items, by id, kept only while they are still shown. */
  readonly selected: ReadonlySet<string>;
  /** Whether the List is choosing: some row is chosen, by one who may change items. */
  readonly choosing: boolean;
  /** Whether every row shown is chosen: the head's box is checked. */
  readonly allChosen: boolean;
  /** Every row shown chosen (Ctrl or ⌘ A on a row, the head's box). */
  readonly chooseAll: () => void;
  /** Shift+↑ / Shift+↓ on a row: the focus to the next row of an item that way, the range grown to it. Whether it took the key. */
  readonly extendByKey: (event: React.KeyboardEvent, itemId: string) => boolean;
  /** A finger held on a phone's row chooses it. */
  readonly hold: RowHold;
  /** Says which row the focus was last on. */
  readonly focusedOn: (itemId: string) => void;
  /** Where Clear or Escape on the bar gives the focus back: the chosen row it was last on, else the first row. */
  readonly backTo: () => string | undefined;
}

export const useListChoice = ({
  list: { lines, index, tree },
  handle,
  edit,
  phone,
}: {
  readonly list: ListLines;
  readonly handle: React.RefObject<WindowedRowsHandle | null>;
  readonly edit: boolean;
  readonly phone: boolean;
}): ListChoice => {
  /** The rows shown, by item: what Ctrl or ⌘ A and the head's box choose. */
  const shownItemIds = (): string[] =>
    lines.flatMap((line) => (line.kind === 'item' ? [line.item.id] : []));
  const { chosen, choose, extend, chooseOnly, clear, letGo } = useRowChoice(() => shownItemIds());
  // Read through the tree's map of the shown items, so a change of one item does not set apart five thousand ids again.
  const selected = useMemo(
    () => new Set([...chosen].filter((id) => tree.byId.has(id))),
    [chosen, tree],
  );
  // On a phone a held row is chosen, and while any is, a tap chooses another (D-415): the column of boxes costs a title's
  // room there (D-383), so it is drawn only while rows are chosen (`data-choosing`, `list-cells.tsx`).
  const choosing = selected.size > 0 && edit;
  // The List holds one hold for all its rows, so a row whose item left under the finger (moved or removed by someone else) is
  // not chosen half a second later: the tree is asked when the half second ends.
  const hold = useRowHold(phone && edit, (id) => {
    if (tree.byId.has(id)) choose(id);
  });
  const lastFocused = useRef<string | null>(null);
  return {
    choose,
    chooseOnly,
    clear,
    letGo,
    selected,
    choosing,
    // Walked only while something is chosen: a status change at five thousand rows does not pay for the head's box.
    allChosen: selected.size > 0 && shownItemIds().every((id) => selected.has(id)),
    chooseAll: (): void => {
      chooseOnly(shownItemIds());
    },
    extendByKey: (event, itemId): boolean => {
      if (!event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return false;
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return false;
      const at = index.get(itemId);
      if (at === undefined) return false;
      const next = itemRowBeside(lines, at, event.key === 'ArrowUp' ? -1 : 1);
      event.preventDefault();
      event.stopPropagation();
      if (next === null) return true;
      extend(itemId, next.itemId);
      handle.current?.focusRow(next.at);
      return true;
    },
    hold,
    focusedOn: (itemId): void => {
      lastFocused.current = itemId;
    },
    backTo: (): string | undefined =>
      lastFocused.current !== null && selected.has(lastFocused.current)
        ? lastFocused.current
        : shownItemIds()[0],
  };
};
