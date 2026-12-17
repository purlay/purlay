/**
 * A field the on-screen keyboard would cover is brought to the middle of what is left. The keyboard takes its room from the
 * visual viewport, and a browser that only pans to the caret leaves the sentence and the button under the field hidden.
 */
import { useEffect } from 'react';

/** A viewport this much shorter than the window is a keyboard's doing, not a toolbar's. */
const KEYBOARD_SHARE = 0.8;

export const useFieldInView = (): void => {
  useEffect(() => {
    const viewport = window.visualViewport;
    const bring = (): void => {
      if (viewport === null) return;
      const field = document.activeElement;
      if (!(field instanceof HTMLInputElement)) return;
      if (viewport.height < window.innerHeight * KEYBOARD_SHARE) {
        field.scrollIntoView({ block: 'center' });
      }
    };
    viewport?.addEventListener('resize', bring);
    return (): void => {
      viewport?.removeEventListener('resize', bring);
    };
  }, []);
};
