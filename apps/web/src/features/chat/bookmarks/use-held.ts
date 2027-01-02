/**
 * A finger held still on something (`ui/long-press`): it asks for what can be done to it, and the tap that ends the press
 * goes nowhere. A mouse and the keyboard are the browser's own, untouched.
 */
import { useState } from 'react';
import { useLongPress } from '../../../ui/long-press';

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
  const press = useLongPress<true>('finger', () => {
    setState('open');
  });

  const handlers: HeldHandlers = {
    onPointerDown: (event) => {
      press.pointerDown(event, true);
    },
    onPointerMove: press.pointerMove,
    onPointerUp: press.letGo,
    onPointerCancel: press.letGo,
    onContextMenu: (event) => {
      if (!press.takeOver()) return;
      event.preventDefault();
      setState('open');
    },
    onClick: (event) => {
      if (press.consumeClick()) event.preventDefault();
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
