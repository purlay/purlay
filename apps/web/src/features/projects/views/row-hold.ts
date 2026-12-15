/**
 * A press held on a List row on a phone chooses it (D-413): a phone's own long press, half a second as the chat sidebar's row
 * menu holds. A finger, a pen or a mouse's main button alike, so a narrow window with a mouse has the same way in. A drift past
 * a small step is a scroll, and lifting early is a tap, so neither chooses; the click that ends a hold is the hold's, never
 * also the row's opening. A press that starts on one of the row's own controls is that control's.
 */
import { useEffect, useRef } from 'react';
import { lengthPx } from '@purlay/tokens';

/** How long a finger holds a row before it is chosen. */
export const HOLD_MS = 500;
/** How far a finger may drift and still be holding, not scrolling. */
const DRIFT_PX = lengthPx['space-3'];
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
  // A row that leaves under a finger (its item moved by someone else) must not be chosen half a second later.
  useEffect(
    () => (): void => {
      if (press.current !== null) clearTimeout(press.current.timer);
    },
    [],
  );
  return {
    pointerDown: (event, itemId): void => {
      held.current = false;
      letGo();
      if (!enabled || event.button !== 0) return;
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
        }, HOLD_MS),
      };
    },
    pointerMove: (event): void => {
      const at = press.current;
      if (at !== null && Math.hypot(event.clientX - at.x, event.clientY - at.y) > DRIFT_PX) letGo();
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
