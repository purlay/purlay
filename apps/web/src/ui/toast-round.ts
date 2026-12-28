/**
 * Toasts beside what covers the page: a dialog or a sheet, or on a phone the item panel (r2 M3). They are drawn outside it, over
 * it, and used without leaving it (#2474): a press on a toast is not a press outside that closes the sheet, Tab goes round the
 * one that covers and through the toasts, so a toast's Undo is reached by the keyboard (G1.9), Escape in a toast puts the
 * toast away, not the sheet, and what is being written in keeps the focus through a press on a toast.
 *
 * The dialogs are the library's, each with a trap for the focus and an ear for presses outside it, both on the document. What
 * concerns a toast is stopped at the body, after the page's own handlers and before those: said here once for every dialog.
 */
import { useCallback, useRef } from 'react';
import type { StoreApi } from 'zustand/vanilla';
import { MAIN_ID } from './main';
import type { ToastState } from './toast';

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
const openDialog = (): Element | undefined =>
  [...document.querySelectorAll(OPEN_DIALOG)].findLast((dialog) => !isPicker(dialog));
/** What covers the page now: a dialog, or Projects' own panel or review session, which say it themselves. */
const covering = (): Element | null =>
  openDialog() ?? document.querySelector('[aria-modal="true"]');

const stopsIn = (holder: Element): HTMLElement[] =>
  [...holder.querySelectorAll<HTMLElement>(TAB_STOPS)].filter(
    (stop) => stop.tabIndex >= 0 && stop.getClientRects().length > 0,
  );

const stacks = (): Element[] => [...document.querySelectorAll(TOAST_STACK)];

/**
 * Moves the focus on, round the panel and the toasts, for a Tab from `from` inside either; leaves a key it does not take (not
 * Tab, or from elsewhere) to the browser. Within the panel the browser's own order is kept; within a stack it is not left to
 * it, as Safari's Tab passes buttons by, and a toast holds nothing else. Says whether it took the key.
 */
export const tabRound = (event: KeyboardEvent | React.KeyboardEvent, panel: Element): boolean => {
  const from = event.target;
  if (event.key !== 'Tab' || !(from instanceof HTMLElement)) return false;
  const holders = [panel, ...stacks()];
  const holder = holders.find((each) => each.contains(from));
  if (holder === undefined) return false;
  const round = holders.flatMap(stopsIn);
  const at = round.indexOf(from);
  const step = event.shiftKey ? -1 : 1;
  if (at === -1) {
    // A stop outside the order (the heading, tabindex -1): Shift+Tab from it goes round to the last. From there or another stop
    // that is not a control, the browser knows the next one within the panel.
    if (!event.shiftKey || holder !== panel) return false;
    const before = stopsIn(panel).findLast(
      (stop) => (from.compareDocumentPosition(stop) & Node.DOCUMENT_POSITION_PRECEDING) !== 0,
    );
    if (before !== undefined) return false;
    event.preventDefault();
    round.at(-1)?.focus();
    return true;
  }
  const next = round[(at + step + round.length) % round.length];
  const wraps = (step === 1 && at === round.length - 1) || (step === -1 && at === 0);
  if (holder === panel && next !== undefined && panel.contains(next) && !wraps) return false;
  event.preventDefault();
  next?.focus();
  return true;
};

/**
 * What a press outside a dialog does to it: it closes its own way, keeping what it keeps of what was begun, or stays while it is
 * busy. Told on the document's root, where the library listens and nothing of the page is.
 */
const closeDialogOnTop = (): void => {
  if (openDialog() === undefined) return;
  document.documentElement.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
};

interface ToastStack {
  /** The `ref` of the stack, drawn for as long as its page is. */
  readonly ref: (stack: HTMLElement | null) => (() => void) | undefined;
  /** Puts a toast away. */
  readonly leave: (id: number) => void;
  /**
   * Runs a toast's action and puts the toast away. One that goes somewhere (Open) takes the dialog over it away too, or the
   * place would open under it; an Undo leaves the dialog as it is.
   */
  readonly act: (id: number, action: () => void) => void;
}

/**
 * What makes a stack of toasts usable beside what covers the page. **A toast that goes with the focus in it sends the focus
 * back where it came from**, never to the page's body (#2367, #2499), whatever takes it away: Escape, its Close, its action,
 * whoever said it. With that place gone too, to what covers the page, or else the page's own area. `store` is the stack's, the
 * same on every render.
 */
export const useToastStack = (store: StoreApi<ToastState>): ToastStack => {
  const cameFrom = useRef<HTMLElement | null>(null);

  const leave = useCallback(
    (id: number): void => {
      store.getState().dismiss(id);
    },
    [store],
  );

  const act = (id: number, action: () => void): void => {
    const was = window.location.href;
    action();
    if (window.location.href !== was) closeDialogOnTop();
    leave(id);
  };

  const ref = useCallback(
    (stack: HTMLElement | null): (() => void) | undefined => {
      if (stack === null) return undefined;
      const isIn = (target: EventTarget | null): boolean =>
        target instanceof Node && stack.contains(target);
      const onKey = (event: KeyboardEvent): void => {
        if (event.defaultPrevented) return;
        if (event.key === 'Escape' && isIn(event.target) && event.target instanceof Element) {
          const id = event.target.closest('[data-toast]')?.getAttribute('data-toast');
          if (id == null) return;
          event.stopPropagation();
          leave(Number(id));
          return;
        }
        if (event.key !== 'Tab') return;
        const panel = covering();
        if (panel === null || !stacks().some((each) => stopsIn(each).length > 0)) return;
        if (tabRound(event, panel)) event.stopPropagation();
      };
      const onFocusIn = (event: FocusEvent): void => {
        if (!isIn(event.target)) return;
        const from = event.relatedTarget;
        if (from instanceof HTMLElement && !isIn(from)) cameFrom.current = from;
        if (openDialog() !== undefined) event.stopPropagation();
      };
      const onFocusOut = (event: FocusEvent): void => {
        if (isIn(event.relatedTarget) && openDialog() !== undefined) event.stopPropagation();
      };
      const onPress = (event: PointerEvent): void => {
        if (isIn(event.target) && openDialog() !== undefined) event.stopPropagation();
      };
      // Its buttons take the focus from nowhere, so a field being written in keeps it, in every browser. Its words are left to the
      // mouse, to be selected, but beside what covers the page: there the focus would go to the page behind it.
      const onMouseDown = (event: MouseEvent): void => {
        const onButton = event.target instanceof Element && event.target.closest('button') !== null;
        if (onButton || covering() !== null) event.preventDefault();
      };
      // Told as the store changes, before the stack is drawn without the toast: once its button is gone the focus is lost.
      const unsubscribe = store.subscribe(({ toasts }) => {
        const focused = document.activeElement?.closest('[data-toast]');
        if (focused == null || !stack.contains(focused)) return;
        if (toasts.some((toast) => String(toast.id) === focused.getAttribute('data-toast'))) return;
        const from = cameFrom.current;
        if (from?.isConnected === true) from.focus();
        // It did not take it: gone, hidden, or never known.
        if (!focused.contains(document.activeElement)) return;
        const home = covering() ?? document.getElementById(MAIN_ID);
        // A panel that takes no focus itself is entered at its first stop: `focus()` on it would leave the focus on the body.
        const target = home?.hasAttribute('tabindex') === false ? stopsIn(home)[0] : home;
        if (target instanceof HTMLElement) target.focus();
      });
      const { body } = document;
      window.addEventListener('keydown', onKey, { capture: true });
      body.addEventListener('focusin', onFocusIn);
      body.addEventListener('focusout', onFocusOut);
      body.addEventListener('pointerdown', onPress);
      stack.addEventListener('mousedown', onMouseDown);
      return (): void => {
        unsubscribe();
        window.removeEventListener('keydown', onKey, { capture: true });
        body.removeEventListener('focusin', onFocusIn);
        body.removeEventListener('focusout', onFocusOut);
        body.removeEventListener('pointerdown', onPress);
        stack.removeEventListener('mousedown', onMouseDown);
      };
    },
    [leave, store],
  );

  return { ref, leave, act };
};
