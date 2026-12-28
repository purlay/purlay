/**
 * What lies over the page, read from the page itself: the stacks of toasts, the library's dialogs, whatever covers the page,
 * and what Tab stops on inside any of them. One place for it, so that going round them (`toast-round.ts`) and going home from
 * them (`focus-home.ts`) mean the same things by it.
 */

/** What Tab stops on: enabled controls, a text being written, and whatever joined the order by its own `tabindex`. */
const TAB_STOPS =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [contenteditable="true"], [tabindex]:not([tabindex="-1"])';

/** Each stack of toasts, the shell's and Projects': `{...TOASTS}`. */
export const TOASTS = { 'data-toasts': '' } as const;
export const TOAST_STACK = '[data-toasts]';

/** The library's dialogs, open. A picker over one is a dialog too, but not one that covers the page. */
const OPEN_DIALOG = '[role="dialog"][data-state="open"]';
const isPicker = (dialog: Element): boolean =>
  dialog.closest('[data-radix-popper-content-wrapper]') !== null;

export const openDialog = (): Element | undefined =>
  [...document.querySelectorAll(OPEN_DIALOG)].findLast((dialog) => !isPicker(dialog));

/**
 * What covers the page now: a dialog, or Projects' own panel or review session, which say it themselves. A window on its way
 * out covers nothing any more, though it is still drawn.
 */
export const covering = (): Element | null =>
  openDialog() ?? document.querySelector('[aria-modal="true"]:not([data-state="closed"])');

export const stopsIn = (holder: Element): HTMLElement[] =>
  [...holder.querySelectorAll<HTMLElement>(TAB_STOPS)].filter(
    (stop) => stop.tabIndex >= 0 && stop.getClientRects().length > 0,
  );
