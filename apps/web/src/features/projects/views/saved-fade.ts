/**
 * A List cell whose save the server took fades from the accent's soft fill behind its new value (the table spec §7, D-448).
 * The fade is a CSS animation the attribute starts (`index.css`, over `duration-save-fade`), so no row is drawn again for it:
 * the List calls this once the change is accepted, off the path that draws the save.
 */
import { prefersReducedMotion } from '../../../ui/reduced-motion';

/** The attribute that fades a saved cell (`index.css`). */
const SAVED = 'data-saved';
/** The animation it starts, told apart from one of the cell's own (a pill's) as it ends. */
const SAVED_ANIMATION = 'cell-saved';
/** How each cell fading now learns its fade is over, so a second save can drop it before it starts the fade again. */
const OVER = new WeakMap<HTMLElement, (event: AnimationEvent) => void>();

const stopListening = (cell: HTMLElement, over: (event: AnimationEvent) => void): void => {
  cell.removeEventListener('animationend', over);
  cell.removeEventListener('animationcancel', over);
  OVER.delete(cell);
};

/**
 * Fades `cell`, or starts its fade over when a second save is taken while it still fades. The attribute goes when the fade
 * ends, or is cut off (its row hidden), so a row drawn or shown again later does not play it twice.
 *
 * Under reduced motion nothing is marked: the token is 0ms there, and a fade of no length was seen in Chromium to end with no
 * event at times, which would leave the mark on.
 */
export const fadeSaved = (cell: Element | null | undefined): void => {
  if (!(cell instanceof HTMLElement) || prefersReducedMotion()) return;
  const running = OVER.get(cell);
  if (running !== undefined) {
    stopListening(cell, running);
    cell.removeAttribute(SAVED);
    // Taken away and the layout read once before it is set again, so the browser starts the fade anew rather than keep the
    // one running.
    cell.getBoundingClientRect();
  }
  cell.setAttribute(SAVED, '');
  const over = (event: AnimationEvent): void => {
    if (event.target !== cell || event.animationName !== SAVED_ANIMATION) return;
    stopListening(cell, over);
    cell.removeAttribute(SAVED);
  };
  cell.addEventListener('animationend', over);
  cell.addEventListener('animationcancel', over);
  OVER.set(cell, over);
};
