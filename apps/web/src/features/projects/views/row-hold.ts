/**
 * A press held on a List row on a phone chooses it (D-415): the app's one long press (`ui/long-press.ts`), as the chat
 * sidebar's row menu holds. A finger, a pen or a mouse's main button alike, so a narrow window with a mouse has the same way
 * in. A drift is a scroll, and lifting early is a tap, so neither chooses; the click that ends a hold is the hold's, never
 * also the row's opening. A press that starts on one of the row's own controls is that control's, and so is one on a menu
 * the row opened: a portalled menu is outside the row on the page, though React still hands its presses to the row. A
 * window that loses the focus, or a page that is hidden, drops a hold in flight.
 */
import { useEffect, useRef } from 'react';
import { LONG_PRESS_MS, driftedPastPress } from '../../../ui/long-press';

/** What a press on it belongs to, not the row's hold. */
const OWN_CONTROL = 'button, a, input, textarea, select, [role="checkbox"]';

interface Press {
  readonly x: number;
  readonly y: number;
  readonly timer: ReturnType<typeof setTimeout>;
}

export interface RowHold {
  readonly pointerDown: (event: React.PointerEvent<HTMLElement>, itemId: string) => void;
  readonly pointerMove: (event: React.PointerEvent<HTMLElement>) => void;
  /** The finger lifted, or the browser took the press for a scroll. */
  readonly letGo: () => void;
  /** Whether the click now arriving ends a hold, which it then takes: asked once per click. */
  readonly consumeClick: () => boolean;
  /** A phone's own menu on a long press (Android's) is not drawn over a hold. */
  readonly contextMenu: (event: React.MouseEvent<HTMLElement>) => void;
}

export const useRowHold = (enabled: boolean, onHold: (itemId: string) => void): RowHold => {
  const press = useRef<Press | null>(null);
  const held = useRef(false);
  const latest = useRef(onHold);
  latest.current = onHold;
  const letGo = (): void => {
    if (press.current !== null) clearTimeout(press.current.timer);
    press.current = null;
  };
  // A hold in flight ends with the window's focus or the page's sight (a call, an app switch), and with the List itself.
  useEffect(() => {
    const drop = (): void => {
      if (press.current !== null) clearTimeout(press.current.timer);
      press.current = null;
    };
    const dropWhenHidden = (): void => {
      if (document.visibilityState === 'hidden') drop();
    };
    window.addEventListener('blur', drop);
    document.addEventListener('visibilitychange', dropWhenHidden);
    return (): void => {
      window.removeEventListener('blur', drop);
      document.removeEventListener('visibilitychange', dropWhenHidden);
      drop();
    };
  }, []);
  return {
    pointerDown: (event, itemId): void => {
      held.current = false;
      letGo();
      if (!enabled || event.button !== 0) return;
      // A press on a portalled menu the row opened reaches the row through React, though it is not inside it.
      if (!(event.target instanceof Node) || !event.currentTarget.contains(event.target)) return;
      if (
        event.target instanceof Element &&
        event.target !== event.currentTarget &&
        event.target.closest(OWN_CONTROL) !== null
      )
        return;
      press.current = {
        x: event.clientX,
        y: event.clientY,
        timer: setTimeout(() => {
          press.current = null;
          held.current = true;
          latest.current(itemId);
        }, LONG_PRESS_MS),
      };
    },
    pointerMove: (event): void => {
      const at = press.current;
      if (at !== null && driftedPastPress(at, event)) letGo();
    },
    letGo,
    consumeClick: (): boolean => {
      if (!held.current) return false;
      held.current = false;
      return true;
    },
    contextMenu: (event): void => {
      if (press.current !== null || held.current) event.preventDefault();
    },
  };
};
