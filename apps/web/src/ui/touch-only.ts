/**
 * The one rule for where a key is not offered: a phone, or a tablet with nothing attached, whose
 * primary pointer is coarse and cannot hover. The stylesheet's `touch-only:` variant is this query
 * (`index.css`), so what a script leaves out and what a style hides agree.
 */
export const TOUCH_ONLY_QUERY = '(pointer: coarse) and (hover: none)';

export const isTouchOnly = (): boolean =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia(TOUCH_ONLY_QUERY).matches;
