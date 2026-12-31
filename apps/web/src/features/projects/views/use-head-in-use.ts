/**
 * The column whose head has the focus, or whose menu is open, can go from under it: a field somebody else deleted (D-543). What
 * was open on it goes too, and the focus to the head that stands in its place, else to the one before, else to Item's.
 */
import { useLayoutEffect, useRef } from 'react';
import { ITEM_COLUMN } from './list-columns';

export const useHeadInUse = ({
  drawn,
  shown,
  menuOf,
  onGone,
}: {
  readonly drawn: readonly string[];
  /** The shown columns past Item, in order. */
  readonly shown: readonly string[];
  /** The column whose menu is open. */
  readonly menuOf: string | null;
  /** The column in use has gone, and which one the focus is for. */
  readonly onGone: (key: string, next: string) => void;
}): { readonly focused: (key: string) => void; readonly blurred: () => void } => {
  // A head taken off the page says no blur, so it is still named here once it has gone.
  const focus = useRef<string | null>(null);
  const usedAt = useRef(-1);
  useLayoutEffect(() => {
    const inUse = menuOf ?? focus.current;
    if (inUse === null) return;
    if (drawn.includes(inUse)) {
      usedAt.current = shown.indexOf(inUse);
      return;
    }
    focus.current = null;
    onGone(inUse, shown[usedAt.current] ?? shown[usedAt.current - 1] ?? ITEM_COLUMN);
  });
  return {
    focused: (key): void => {
      focus.current = key;
    },
    blurred: (): void => {
      focus.current = null;
    },
  };
};
