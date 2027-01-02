/**
 * A phone's own long press, the app's one way of telling it from a tap: the chat sidebar's row menu (D-165), a bookmark's
 * sheet and the held row or card of Projects (D-415) all wait the same half second and give up at the same drift.
 *
 * A press in flight ends when the pointer lifts, is cancelled (the browser took it for a scroll or a drag) or drifts, at the
 * next press, when the window loses the focus or the page is hidden (a call, an app switch), and with its owner.
 */
import { useEffect, useRef, useState } from 'react';

/** How long a finger holds still before the press is a long press. */
export const LONG_PRESS_MS = 500;

/**
 * How far a held finger may drift, in CSS pixels, before it is a scroll and not a press: a gesture's slop, not a length of
 * the layout, so it is no token of the scale.
 */
const LONG_PRESS_DRIFT = 10;

/** Which pointers hold: a finger alone, or also a pen and a mouse's main button (D-415). */
export type HoldingPointers = 'finger' | 'main-button';

export interface LongPress<Subject> {
  /** Every press on the owner. A null subject is a press that holds nothing: it only ends what went before. */
  readonly pointerDown: (
    event: React.PointerEvent<HTMLElement>,
    subject: NoInfer<Subject> | null,
  ) => void;
  readonly pointerMove: (event: React.PointerEvent<HTMLElement>) => void;
  /** The pointer lifted, or the browser took the press. */
  readonly letGo: () => void;
  /** Whether the click now arriving ends a hold, which it then takes: asked once per click. */
  readonly consumeClick: () => boolean;
  /** Whether a press is in flight, or a hold's click has not come. */
  readonly holding: () => boolean;
  /**
   * The browser told a long press itself (`contextmenu`): where the last press was one that holds, it is taken as held,
   * with no wait and its click spoken for. Whether it was.
   */
  readonly takeOver: () => boolean;
}

interface Point {
  readonly x: number;
  readonly y: number;
}

const createLongPress = <Subject>(
  pointers: HoldingPointers,
  onHold: () => (subject: Subject, at: Point) => void,
): LongPress<Subject> => {
  let press: (Point & { readonly timer: ReturnType<typeof setTimeout> }) | null = null;
  let held = false;
  let couldHold = false;

  const dropWhenHidden = (): void => {
    if (document.visibilityState === 'hidden') letGo();
  };
  // The window and the page are listened to only while a press is in flight: a list holds many owners.
  const letGo = (): void => {
    if (press === null) return;
    clearTimeout(press.timer);
    press = null;
    window.removeEventListener('blur', letGo);
    document.removeEventListener('visibilitychange', dropWhenHidden);
  };

  return {
    pointerDown: (event, subject): void => {
      held = false;
      letGo();
      couldHold = pointers === 'finger' ? event.pointerType === 'touch' : event.button === 0;
      if (!couldHold || subject === null) return;
      const at = { x: event.clientX, y: event.clientY };
      press = {
        ...at,
        timer: setTimeout(() => {
          letGo();
          held = true;
          onHold()(subject, at);
        }, LONG_PRESS_MS),
      };
      window.addEventListener('blur', letGo);
      document.addEventListener('visibilitychange', dropWhenHidden);
    },
    pointerMove: (event): void => {
      if (press === null) return;
      if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > LONG_PRESS_DRIFT) letGo();
    },
    letGo,
    consumeClick: (): boolean => {
      const was = held;
      held = false;
      return was;
    },
    holding: () => press !== null || held,
    takeOver: (): boolean => {
      if (!couldHold) return false;
      letGo();
      held = true;
      return true;
    },
  };
};

/** One long press for its owner, which may hand it to many rows: `onHold` is the latest given. */
export const useLongPress = <Subject>(
  pointers: HoldingPointers,
  onHold: (subject: Subject, at: Point) => void,
): LongPress<Subject> => {
  const latest = useRef(onHold);
  latest.current = onHold;
  const [longPress] = useState(() => createLongPress<Subject>(pointers, () => latest.current));
  // What leaves under a finger (a row read elsewhere, a screen changed) must not act half a second later.
  useEffect(() => longPress.letGo, [longPress]);
  return longPress;
};
