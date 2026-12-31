/**
 * The element of a Projects menu's card (`work-menu.tsx`): the menu and its portal both hold it, and it is asked whether it
 * is on its way out.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * The card, and the `ref` it is drawn with. Its portal learns of the closing fade from the `ref` it gives its child, so the
 * portal's is joined to the menu's own: without it the menu is gone at once (#2624), as one opened as a List cell's editor is
 * to be (`cellEditor`, D-448). The card is told that no longer as it closes, so how it opened is kept.
 */
export const useCard = (
  given: React.Ref<HTMLDivElement> | undefined,
  cellEditor: boolean,
): readonly [React.RefObject<HTMLDivElement | null>, (element: HTMLDivElement | null) => void] => {
  const card = useRef<HTMLDivElement | null>(null);
  const [atOnce] = useState(cellEditor);
  const portal = atOnce ? undefined : given;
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
const muteWhileClosing =
  (card: React.RefObject<HTMLElement | null>) =>
  (event: React.KeyboardEvent): void => {
    if (card.current?.dataset['state'] !== 'closed' || event.key === 'Tab') return;
    event.preventDefault();
    event.stopPropagation();
  };

/**
 * Closed and fading, the card takes the focus from nothing outside it: Radix focuses it as the pointer leaves an item, which a
 * card pressed through is left by without a move of it, however late (#3124). Heard on the way down, so no row is told of it.
 */
const refuseFocusWhileClosing =
  (card: React.RefObject<HTMLElement | null>) =>
  (event: React.FocusEvent): void => {
    const from = event.relatedTarget;
    if (card.current?.dataset['state'] !== 'closed' || !(from instanceof HTMLElement)) return;
    if (from.closest('[role="menu"]') !== null) return;
    event.stopPropagation();
    from.focus({ preventScroll: true });
  };

interface ClosingHandlers {
  readonly onKeyDownCapture: (event: React.KeyboardEvent) => void;
  readonly onFocusCapture: (event: React.FocusEvent) => void;
  readonly onPointerDownOutside: () => void;
  readonly onCloseAutoFocus: (event: Event) => void;
}

/**
 * What the card does from its closing on: no key and no focus is taken by it, and, its fade ended, the focus goes back to its
 * button unless the person has taken it elsewhere since (#3124). The focus is not theirs where it only fell: to what holds the
 * button (a dialog, the page's main part), or to what the press that closed the menu landed on. `closed` is the menu's own word
 * on where it goes: it is told the person has gone by `defaultPrevented`, and then moves no focus of its own (#2624).
 */
export const useClosing = (
  card: React.RefObject<HTMLElement | null>,
  closed: ((event: Event) => void) | undefined,
): ClosingHandlers => {
  const button = useRef<Element | null>(null);
  const landedOn = useRef<EventTarget | null>(null);
  // The button says which card is its own only while the menu is open.
  useEffect(() => {
    button.current = document.querySelector(`[aria-controls="${card.current?.id ?? ''}"]`);
  }, [card]);
  return {
    onKeyDownCapture: muteWhileClosing(card),
    onFocusCapture: refuseFocusWhileClosing(card),
    onPointerDownOutside: (): void => {
      const press = new AbortController();
      const { signal } = press;
      const lift = (): void => {
        press.abort();
      };
      document.addEventListener(
        'focusin',
        ({ target }) => {
          landedOn.current = target;
        },
        { signal },
      );
      document.addEventListener('pointerup', lift, { signal });
      document.addEventListener('pointercancel', lift, { signal });
    },
    onCloseAutoFocus: (event): void => {
      const focused = document.activeElement;
      if (
        focused !== null &&
        focused !== document.body &&
        button.current !== null &&
        focused !== landedOn.current &&
        !focused.contains(button.current)
      )
        event.preventDefault();
      closed?.(event);
    },
  };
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
