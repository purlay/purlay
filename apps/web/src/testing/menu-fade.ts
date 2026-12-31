/**
 * The closing fade of a Projects menu, held for a test (#2624): the test DOM runs no animation, so the stylesheet's one is
 * named here and its end is said here.
 */
import { act } from '@testing-library/react';

const CLOSING = '[role="menu"][data-state="closed"]';

export const holdMenuFade = (): { readonly end: () => void; readonly release: () => void } => {
  const motion = document.createElement('style');
  motion.textContent = `${CLOSING} { animation-name: pop-out; }`;
  document.head.append(motion);
  return {
    end: (): void => {
      act(() => {
        for (const menu of document.querySelectorAll(CLOSING))
          menu.dispatchEvent(
            Object.assign(new Event('animationend', { bubbles: true }), {
              animationName: 'pop-out',
            }),
          );
      });
    },
    release: (): void => {
      motion.remove();
    },
  };
};
