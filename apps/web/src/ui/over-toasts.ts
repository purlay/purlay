/**
 * What opens where the toasts stand covers them while it is open (D-502): they go under it (`toasts-layer`, index.css), and their
 * clocks stand still, or an Undo would be gone before anyone could see it.
 */
import { useEffect } from 'react';

/** The page's layer for what a toast must not cover: on a menu's or a picker's card, for as long as it is drawn. */
export const OVER_TOASTS = 'over-toasts';

/** Holds a stack's clocks (`ToastState.hold`) while such a card is on the page: the same condition its layer goes down by. */
export const useHeldWhileCovered = (hold: (held: boolean) => void): void => {
  useEffect(() => {
    const read = (): void => {
      hold(document.querySelector(`.${OVER_TOASTS}`) !== null);
    };
    read();
    // Every such card is drawn in a portal, a child of the page's body.
    const cards = new MutationObserver(read);
    cards.observe(document.body, { childList: true });
    return (): void => {
      cards.disconnect();
      hold(false);
    };
  }, [hold]);
};
