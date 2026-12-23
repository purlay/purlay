/**
 * Where an edit's end sends the focus in the List, settled once the save is drawn: the item's row as it stands then, since a List
 * sorted by the column edited moves the rows (D-448).
 */
import { useCallback, useLayoutEffect, useRef } from 'react';
import type { WindowedRowsHandle } from '../../../ui/windowed-rows';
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

export const useFocusBack = (
  index: ReadonlyMap<string, number>,
  handle: React.RefObject<WindowedRowsHandle | null>,
): FocusBack => {
  const pending = useRef<FocusPlace | null>(null);
  useLayoutEffect(() => {
    const place = pending.current;
    if (place === null) return;
    pending.current = null;
    const at = index.get(place.itemId);
    if (at === undefined) return;
    if (place.then === 'row') handle.current?.focusRow(at);
    else if (place.then === 'focus') handle.current?.focusCell(at, place.column);
    else handle.current?.showRow(at);
  });
  return useCallback((place: FocusPlace): void => {
    pending.current = place;
  }, []);
};
