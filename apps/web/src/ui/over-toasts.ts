/**
 * What opens where the toasts stand covers them while it is open (D-502): they go under it (`toasts-layer`, index.css), and their
 * clocks stand still, or an Undo would be gone before anyone could see it.
 *
 * Two names say it, of one layer and one rule. `over-toasts` is what the bar for chosen rows opens, just over the toasts, and
 * the bar knows its own menus by it; `covers-toasts` is every other menu and picker of Projects, a row's among them (#2749).
 */
import { useEffect } from 'react';
import { browserSchedule, type Schedule } from '../lib/schedule';

/** The page's layer for what a toast must not cover: on a menu's or a picker's card, for as long as it is drawn. */
export const OVER_TOASTS = 'over-toasts';

/** A menu left open keeps no toast for ever: after this long the clocks run again, under it or not. */
export const COVERED_AT_MOST_MS = 60_000;

const COVERING = `.${OVER_TOASTS}, .covers-toasts`;

/** Holds a stack's clocks (`ToastState.hold`) while such a card is on the page: the same condition its layer goes down by. */
export const useHeldWhileCovered = (
  hold: (held: boolean) => void,
  schedule: Schedule = browserSchedule,
): void => {
  useEffect(() => {
    let covered = false;
    let cancel = (): void => undefined;
    const read = (): void => {
      const now = document.querySelector(COVERING) !== null;
      if (now === covered) return;
      covered = now;
      cancel();
      hold(now);
      if (now)
        cancel = schedule(() => {
          hold(false);
        }, COVERED_AT_MOST_MS);
    };
    read();
    // Every such card is drawn in a portal, a child of the page's body.
    const cards = new MutationObserver(read);
    cards.observe(document.body, { childList: true });
    return (): void => {
      cards.disconnect();
      cancel();
      hold(false);
    };
  }, [hold, schedule]);
};
