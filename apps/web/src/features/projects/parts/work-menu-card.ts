/**
 * The element of a Projects menu's card (`work-menu.tsx`): the menu and its portal both hold it, and it is asked whether it
 * is on its way out.
 */
import { useCallback, useRef } from 'react';

/**
 * The card, and the `ref` it is drawn with. Its portal learns of the closing fade from the `ref` it gives its child, so the
 * portal's is joined to the menu's own: without it the menu is gone at once (#2624).
 */
export const useCard = (
  portal: React.Ref<HTMLDivElement> | undefined,
): readonly [React.RefObject<HTMLDivElement | null>, (element: HTMLDivElement | null) => void] => {
  const card = useRef<HTMLDivElement | null>(null);
  const attach = useCallback(
    (element: HTMLDivElement | null): void => {
      card.current = element;
      if (typeof portal === 'function') portal(element);
      else if (portal) portal.current = element;
    },
    [portal],
  );
  return [card, attach];
};

/**
 * Closed and fading, the card is still drawn and may still hold the focus: no key chooses in it any more, a submenu's
 * included. Heard on the way down, before the item's own.
 */
export const muteWhileClosing =
  (card: React.RefObject<HTMLElement | null>) =>
  (event: React.KeyboardEvent): void => {
    if (card.current?.dataset['state'] !== 'closed' || event.key === 'Tab') return;
    event.preventDefault();
    event.stopPropagation();
  };

/**
 * A List cell's menu opens on the choice the item has, so ↓ and ↑ step from it (#2025): Radix would put the focus on the card,
 * or on its first item when a key opened it. A menu with nothing chosen keeps Radix's.
 */
export const focusChosen = (card: HTMLElement | null, event: Event): void => {
  const chosen = card?.querySelector<HTMLElement>('[role^="menuitem"][aria-checked="true"]');
  if (chosen === null || chosen === undefined) return;
  event.preventDefault();
  chosen.focus({ preventScroll: true });
};
