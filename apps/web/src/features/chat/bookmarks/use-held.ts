/**
 * A finger held still on something (`ui/long-press`): it asks for what can be done to it, and the tap that ends the press
 * goes nowhere. A mouse and the keyboard are the browser's own, untouched.
 */
import { useEffect, useRef, useState } from 'react';
import { LONG_PRESS_MS, driftedPastPress } from '../../../ui/long-press';

interface HeldHandlers {
  readonly onPointerDown: (event: React.PointerEvent<HTMLElement>) => void;
  readonly onPointerMove: (event: React.PointerEvent<HTMLElement>) => void;
  readonly onPointerUp: () => void;
  readonly onPointerCancel: () => void;
  /** Some phones say a long press is a right click, and would draw their own menu. */
  readonly onContextMenu: (event: React.MouseEvent<HTMLElement>) => void;
  readonly onClick: (event: React.MouseEvent<HTMLElement>) => void;
}

interface Held {
  /** Null where there is nothing to ask for. */
  readonly handlers: HeldHandlers | null;
  /** Asked for, and not yet gone from the page. */
  readonly asked: boolean;
  readonly open: boolean;
  readonly close: () => void;
  readonly closed: () => void;
}

export const useHeld = (enabled: boolean): Held => {
  const [state, setState] = useState<'idle' | 'open' | 'closing'>('idle');
  const press = useRef<{ x: number; y: number; timer: number } | null>(null);
  const finger = useRef(false);
  // The click that ends a long press is the press's, not the link's.
  const held = useRef(false);

  const letGo = (): void => {
    if (press.current !== null) window.clearTimeout(press.current.timer);
    press.current = null;
  };
  useEffect(
    () => (): void => {
      if (press.current !== null) window.clearTimeout(press.current.timer);
    },
    [],
  );

  const ask = (): void => {
    letGo();
    held.current = true;
    setState('open');
  };

  const handlers: HeldHandlers = {
    onPointerDown: (event) => {
      held.current = false;
      finger.current = event.pointerType === 'touch';
      if (!finger.current) return;
      const { clientX: x, clientY: y } = event;
      letGo();
      press.current = { x, y, timer: window.setTimeout(ask, LONG_PRESS_MS) };
    },
    onPointerMove: (event) => {
      if (press.current !== null && driftedPastPress(press.current, event)) letGo();
    },
    onPointerUp: letGo,
    onPointerCancel: letGo,
    onContextMenu: (event) => {
      if (!finger.current) return;
      event.preventDefault();
      ask();
    },
    onClick: (event) => {
      if (!held.current) return;
      held.current = false;
      event.preventDefault();
    },
  };

  return {
    handlers: enabled ? handlers : null,
    asked: state !== 'idle',
    open: state === 'open',
    close: (): void => {
      setState('closing');
    },
    closed: (): void => {
      setState('idle');
    },
  };
};
