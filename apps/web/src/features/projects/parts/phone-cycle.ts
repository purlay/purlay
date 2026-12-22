/**
 * On a phone the item panel covers the page, a dialog of its own (r2 M3): Tab and Shift+Tab go round inside it, and through the
 * Projects toasts beside it, so a toast's Undo is reached by the keyboard while the panel is open (G1.9). The toasts are drawn
 * outside the panel, at the page's foot over it; the round is panel, then toasts, then the panel again.
 */

/** What Tab stops on: enabled controls and whatever joined the order by its own `tabindex`. */
const TAB_STOPS =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * The panel while it covers the page (an item's, or an idea's in Fikirler), or Fikirler's review session, which covers it at
 * every width; none beside it.
 */
export const MODAL_PANEL =
  '[data-item-panel][aria-modal="true"], [data-idea-panel][aria-modal="true"], [data-idea-review][aria-modal="true"]';
/** The Projects toasts' stack (`work-toast.tsx`). */
export const TOAST_STACK = '[data-work-toasts]';

const stopsIn = (holder: Element | null): HTMLElement[] =>
  holder === null
    ? []
    : [...holder.querySelectorAll<HTMLElement>(TAB_STOPS)].filter(
        (stop) => stop.tabIndex >= 0 && stop.getClientRects().length > 0,
      );

/** The round Tab goes on a phone while the panel is open: the panel's stops, then the toasts'. */
const roundOf = (panel: Element): HTMLElement[] => [
  ...stopsIn(panel),
  ...stopsIn(document.querySelector(TOAST_STACK)),
];

/**
 * Moves the focus on, round the panel and the toasts, for a Tab from `from` inside either; leaves a key it does not take (not
 * Tab, or from elsewhere) to the browser. Within the panel, or within the toasts, the browser's own order is kept.
 */
export const tabRound = (event: KeyboardEvent | React.KeyboardEvent, panel: Element): void => {
  const from = event.target;
  if (event.key !== 'Tab' || !(from instanceof HTMLElement)) return;
  const round = roundOf(panel);
  const at = round.indexOf(from);
  // From the panel's heading or another stop that is not a control: the browser knows the next one within the panel.
  const inPanel = panel.contains(from);
  const toasts = document.querySelector(TOAST_STACK);
  if (!inPanel && toasts?.contains(from) !== true) return;
  const step = event.shiftKey ? -1 : 1;
  if (at === -1) {
    // A stop outside the order (the heading, tabindex -1): Shift+Tab from it goes round to the last.
    if (!event.shiftKey || !inPanel) return;
    const before = stopsIn(panel).findLast(
      (stop) => (from.compareDocumentPosition(stop) & Node.DOCUMENT_POSITION_PRECEDING) !== 0,
    );
    if (before !== undefined) return;
    event.preventDefault();
    round.at(-1)?.focus();
    return;
  }
  const next = round[(at + step + round.length) % round.length];
  // Within one holder the browser's own order is the same: only a step across, or round, is taken.
  const sameHolder =
    next !== undefined && (inPanel ? panel.contains(next) : toasts?.contains(next) === true);
  const wraps = (step === 1 && at === round.length - 1) || (step === -1 && at === 0);
  if (sameHolder && !wraps) return;
  event.preventDefault();
  next?.focus();
};
