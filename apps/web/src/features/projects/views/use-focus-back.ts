/**
 * Where an edit's end sends the focus in the List, settled once the save is drawn: the item's row as it stands then, since a List
 * sorted by the column edited moves the rows (D-448). A person who has taken the focus elsewhere by then keeps it (#3124).
 */
import { useCallback, useLayoutEffect, useRef } from 'react';
import { CELL_EDITOR } from '../../../ui/grid-focus';
import type { WindowedRowsHandle } from '../../../ui/windowed-rows';
import { stayedAt } from '../fields/gone-option';
import type { EditableColumn } from './cell-edit';

/** The cell to focus or bring into sight; or the item's row itself, where the line answered from is gone. */
type FocusPlace =
  | {
      readonly itemId: string;
      readonly column: EditableColumn;
      readonly then: 'focus' | 'show';
    }
  | { readonly itemId: string; readonly then: 'row' };

export type FocusBack = (place: FocusPlace) => void;

/** Where the focus is as an edit ends: the whole editor, or the one element, or nowhere. */
const heldNow = (): Element | null => {
  const focused = document.activeElement;
  if (focused === document.body) return null;
  return focused?.closest(`[${CELL_EDITOR}]`) ?? focused;
};

export const useFocusBack = (
  index: ReadonlyMap<string, number>,
  handle: React.RefObject<WindowedRowsHandle | null>,
): FocusBack => {
  const pending = useRef<{ readonly place: FocusPlace; readonly from: Element | null } | null>(
    null,
  );
  useLayoutEffect(() => {
    if (pending.current === null) return;
    const { place, from } = pending.current;
    pending.current = null;
    const at = index.get(place.itemId);
    if (at === undefined) return;
    if (place.then === 'show') handle.current?.showRow(at);
    else if (!stayedAt(from)) return;
    else if (place.then === 'row') handle.current?.focusRow(at);
    else handle.current?.focusCell(at, place.column);
  });
  return useCallback((place: FocusPlace): void => {
    pending.current = { place, from: heldNow() };
  }, []);
};
