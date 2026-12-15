/**
 * A phone's own long press, the one measure every held row in the app keeps: the chat sidebar's row menu (D-165) and the
 * project List's chosen row (D-415) both open after the same half second, and both give up at the same drift.
 */

/** How long a finger holds still before the press is a long press. */
export const LONG_PRESS_MS = 500;

/**
 * How far a held finger may drift, in CSS pixels, before it is a scroll and not a press: a gesture's slop, not a length of
 * the layout, so it is no token of the scale.
 */
const LONG_PRESS_DRIFT = 10;

/** Whether a pointer that went down at `from` has drifted far enough by `to` to be a scroll. */
export const driftedPastPress = (
  from: { readonly x: number; readonly y: number },
  to: { readonly clientX: number; readonly clientY: number },
): boolean => Math.hypot(to.clientX - from.x, to.clientY - from.y) > LONG_PRESS_DRIFT;
