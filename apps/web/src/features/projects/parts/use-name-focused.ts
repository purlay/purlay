/** The focus in a window whose list gives way to one of its rows, opened in the same place, and comes back to that row (D-516, D-521). */
import { useEffect, useRef } from 'react';

/** The last button of a row of the window `inside` is part of: its menu's, where it has one. */
export const rowButton = (inside: Element | null, rowId: string): HTMLElement | undefined =>
  [
    ...(inside
      ?.closest('[role="dialog"]')
      ?.querySelectorAll<HTMLElement>(`[data-window-row="${rowId}"] button`) ?? []),
  ].at(-1);

/**
 * The window's name, focused where one view gives way to the other: it says which it is now. The list comes back to the last button of
 * the row it was left for, or to its name where that row has gone. A row says its id in `data-window-row`.
 */
export const useNameFocused = (
  openId: string | null,
): React.RefObject<HTMLHeadingElement | null> => {
  const title = useRef<HTMLHeadingElement>(null);
  const shown = useRef(openId);
  useEffect(() => {
    const left = shown.current;
    if (left === openId) return;
    shown.current = openId;
    const row = left === null ? undefined : rowButton(title.current, left);
    (row ?? title.current)?.focus();
  }, [openId]);
  return title;
};
