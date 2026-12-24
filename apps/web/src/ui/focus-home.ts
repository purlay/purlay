/**
 * Who has the focus while something is still on its way: a dialog that is closing, an editor whose code has not come.
 *
 * **What comes late takes the focus only from where it was left.** A person who has gone on (pressed a button, begun to type in
 * the next window) keeps it. So a dialog that closes gives the focus back only while nothing else has taken it (`focusHome`),
 * an editor that arrives takes it only if the person is where they were when it was asked for (`lateFocus`), and so does a field
 * whose value was refused (`focusStays`).
 */
import { MAIN_ID, pageKeepsFocus } from './main';

/** Where each open dialog sends the focus as it closes, for the dialog it hands on to. */
const homes = new WeakMap<Element, () => boolean>();

/** Nothing on the page has the focus: what had it has gone or was disabled (a busy button), or nothing had. */
export const isNowhere = (active: Element | null = document.activeElement): boolean =>
  active === null || active === document.body || !active.isConnected;

/** Asked as something is sent or begins to load; answers, once it is back, whether the person has not gone on since. */
export const focusStays = (): (() => boolean) => {
  const from = document.activeElement;
  return () => isNowhere() || document.activeElement === from;
};

/**
 * Where focus goes back to when a dialog closes: what opened it — or, for an item of a menu, the
 * menu's own button. A menu item is gone by the time the dialog closes (the menu closed as it
 * opened the dialog), and focus sent to a node that is gone falls to the page (`expectFocusOn`
 * caught it, #506). Radix labels a menu by its trigger, so the button is found from the menu.
 */
export const openerOf = (active: Element | null): HTMLElement | null => {
  if (!(active instanceof HTMLElement) || active === document.body) return null;
  const trigger = active.closest('[role="menu"]')?.getAttribute('aria-labelledby');
  const button = trigger == null ? null : document.getElementById(trigger);
  // A submenu's button is an item of the menu over it, and goes with it: the button of that one, then.
  if (button !== null) return openerOf(button);
  return active.isConnected ? active : null;
};

/**
 * Gives the focus back once what opened over `active` closes; made as it is drawn, called as it closes. To `active` itself if it
 * still takes it (an item of a menu that stayed open, where the arrow keys go on), else to its opener; to neither where the focus
 * has gone on by itself. Opened from a dialog that is closing, it goes where that dialog would have sent it: what was pressed
 * there goes with it. Says whether the focus is somewhere.
 */
export const focusHome = (active: Element | null): (() => boolean) => {
  const closing = active?.closest('[role="dialog"][data-state="closed"]') ?? null;
  const handedOn = closing === null ? undefined : homes.get(closing);
  if (handedOn !== undefined) return handedOn;
  const opener = openerOf(active);
  return () => {
    if (!isNowhere()) return true;
    if (opener === null || !(active instanceof HTMLElement)) return false;
    return [active, opener].some((home) => {
      // A menu on its way out is still drawn while it fades.
      if (home.closest('[role="menu"][data-state="closed"]') !== null) return false;
      // One that has gone, is hidden or inert ignores the call.
      home.focus();
      return home.contains(document.activeElement);
    });
  };
};

/** Remembers where `dialog` sends the focus as it closes, for one it hands on to: that one is drawn as this one begins to close. */
export const rememberHome = (dialog: Element, goHome: () => boolean): void => {
  homes.set(dialog, goHome);
};

/**
 * Asked as something that will want the focus begins to load; answers, once it is there, whether it may have it: the focus is
 * where it was, nowhere, or on the page itself, where a navigation puts it meanwhile. Not where that navigation gave the page the
 * focus over its fields, as on a phone.
 */
export const lateFocus = (): (() => boolean) => {
  const stays = focusStays();
  return () => {
    if (pageKeepsFocus()) return false;
    return stays() || document.activeElement?.id === MAIN_ID;
  };
};
