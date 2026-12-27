/**
 * An Escape is for what is open, never for what is on its way out (#2599).
 *
 * Radix gives the Escape to the newest layer, and a tip, a menu, a popover or a window stays one until its closing fade is over:
 * pressed within those 100 ms, the key was taken by the layer that was leaving, and the one under it stayed. So an Escape ends
 * those fades first, before Radix hears it, and Radix itself then finds the newest layer that is open.
 */
import { useEffect } from 'react';
import { flushSync } from 'react-dom';

/** Radix's own layers alone: what it places beside a control, and its windows. Much else on a page has a `data-state`. */
const CLOSING = [
  '[data-radix-popper-content-wrapper] > [data-state="closed"]',
  '[role="dialog"][data-state="closed"]',
  '[role="alertdialog"][data-state="closed"]',
].join(', ');

/**
 * Radix takes a closing layer away when it hears that the layer's animation ended. It is told so here: `Animation.finish()` would
 * have the browser say it, but only with the next frame, after this press has been given to the layer that was leaving. The event
 * does not bubble, so nobody else takes it for the end of an animation of theirs.
 */
const endClosingFades = ({ key }: KeyboardEvent): void => {
  if (key !== 'Escape') return;
  const closing = document.querySelectorAll(CLOSING);
  if (closing.length === 0) return;
  // At once, effects and all: the newest of the layers left begins to listen as the others go, in time for this press.
  flushSync(() => {
    for (const layer of closing) {
      const [animationName = ''] = getComputedStyle(layer).animationName.split(', ');
      layer.dispatchEvent(new AnimationEvent('animationend', { animationName }));
    }
  });
};

/** Mounted once, for every screen. On the window: Radix listens on the document, which hears a key later. */
export const useEscapeForWhatIsOpen = (): void => {
  useEffect(() => {
    window.addEventListener('keydown', endClosingFades, { capture: true });
    return (): void => {
      window.removeEventListener('keydown', endClosingFades, { capture: true });
    };
  }, []);
};
