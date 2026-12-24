import { lengthPx } from '@purlay/tokens';
import { useCallback, useLayoutEffect, useRef } from 'react';
import { VIEWS_FIXED_SIDE_UNDER_PX } from '../../../ui/page-head';
import { useNarrowerThan } from '../../../ui/use-narrower-than';
import { useNarrow } from '../../shell/narrow';
import type { SidePanelName } from './side-panel';

/**
 * The width under which a wide window's head puts its buttons into the menu (D-500). Beside the views' words it is where the
 * side after them is fixed (`page-head.tsx`). Without them (a panel or a thread beside, or no views) the name has their room,
 * and only a head no button fits in gives way.
 */
const limitPx = (words: boolean): number =>
  words ? VIEWS_FIXED_SIDE_UNDER_PX : lengthPx['size-field'];

/** Whether a wide window's head has folded, by its own width, the sidebar open or not. */
export const useTightHead = (
  /** The head draws the views in words. */
  words: boolean,
): {
  /** On the head, whose own width decides. */
  readonly head: (element: HTMLElement | null) => void;
  /** No room for what the channel is for, the panels' buttons or Add people: the buttons are in the menu. */
  readonly folded: boolean;
} => {
  const narrow = useNarrow();
  const { ref, narrower } = useNarrowerThan(limitPx(words));
  // A narrow window's head has its own form.
  return { head: ref, folded: !narrow && narrower };
};

const away = (element: Element): boolean => element.closest('[data-folded]') !== null;

/**
 * A head that folds takes away what held the focus: the menu takes it over, and hands it back once that button returns. A
 * panel closed while its button was folded leaves the focus on the menu, and its button takes it from there. `menu` is the
 * box around the menu's button, beside those marked `data-folds`. Returns what gives the focus to the button that had it,
 * for a menu that closes because its own button has left.
 */
export const useFoldFocus = (
  folded: boolean,
  panel: SidePanelName | null,
  menu: React.RefObject<HTMLElement | null>,
): (() => void) => {
  const owed = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (panel === null) return;
    owed.current =
      menu.current?.parentElement?.querySelector<HTMLElement>(`[data-panel-toggle="${panel}"]`) ??
      null;
  }, [panel, menu]);
  const giveBack = useCallback((): void => {
    const back = owed.current?.isConnected === true ? owed.current : null;
    (back ?? menu.current?.parentElement?.querySelector<HTMLElement>('[data-folds]'))?.focus();
  }, [menu]);
  useLayoutEffect(() => {
    const box = menu.current;
    const held = document.activeElement;
    if (box === null) return;
    if (held instanceof HTMLElement && held.hasAttribute('data-folds') && away(held)) {
      owed.current = held;
      box.querySelector('button')?.focus();
    } else if (!folded && box.contains(held)) giveBack();
  }, [folded, menu, giveBack]);
  return giveBack;
};
