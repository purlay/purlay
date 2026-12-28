/**
 * Who has the focus while something is still on its way: a dialog that is closing, an editor whose code has not come.
 *
 * **What comes late takes the focus only from where it was left.** A person who has gone on (pressed a button, begun to type in
 * the next window) keeps it. So a dialog that closes gives the focus back only while nothing else has taken it (`focusHome`),
 * an editor that arrives takes it only if the person is where they were when it was asked for (`lateFocus`), and so does a field
 * whose value was refused (`focusStays`).
 *
 * **A window that closes never leaves the focus on the page's body.** What opened it may have gone with what it was part of (a
 * picker the command palette took the focus from, a context menu): then it is what had the focus before that (#2543).
 */
import { forgetWaiting, giveToWaiting } from './ask-for-focus';
import { MAIN_ID, pageKeepsFocus } from './main';

/** What a window knows as it closes, over where it was opened from. */
interface Instead {
  /** Where it goes before anywhere else: an opener that has moved, or was never focused by the browser. */
  readonly first?: (() => HTMLElement | null) | undefined;
  /** Where it goes when what opened it has gone and nobody has asked for the focus. */
  readonly otherwise?: (() => void) | undefined;
}

/** Gives the focus back as a window closes; says whether it has been seen to, so nothing else is to move it. */
export type GoHome = (instead?: Instead) => boolean;

/** Where each open dialog sends the focus as it closes, for the dialog it hands on to. */
const homes = new WeakMap<Element, GoHome>();

/** Still drawn, and gone in a moment with whatever had the focus in it. */
const CLOSING_LAYER = ':is([role="menu"], [role="dialog"])[data-state="closed"]';

/** More than the layers that are ever open over one another: a row, its menu's item, a picker's field, the field of the next. */
const TRAIL_LENGTH = 8;

/** What has had the focus, the latest last: where a window goes home when its opener has gone with what it was part of. */
let trail: readonly HTMLElement[] = [];

// Before anything asks: the trail is of what had the focus, and it cannot be read once that has gone. Not while prerendering.
if (typeof document !== 'undefined')
  document.addEventListener(
    'focusin',
    ({ target }) => {
      if (target instanceof HTMLElement)
        trail = [...trail.filter((each) => each !== target), target].slice(-TRAIL_LENGTH);
    },
    true,
  );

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

/** Gives `home` the focus, unless it is on its way out, has gone, is hidden or inert. */
const takes = (home: HTMLElement): boolean => {
  // A menu or a sidebar on its way out is still drawn while it fades.
  if (home.closest(CLOSING_LAYER) !== null) return false;
  // One that has gone, is hidden or inert ignores the call.
  home.focus();
  return home.contains(document.activeElement);
};

/**
 * Gives the focus back once what opened over `active` closes; made as it is drawn, called as it closes. To `active` itself if it
 * still takes it (an item of a menu that stayed open, where the arrow keys go on), else to its opener. With nobody to give it to
 * (nothing had it, or the page itself), it goes to what came meanwhile and asked for it (`askForFocus`); where both have gone,
 * to what had the focus before them, on the same page. To none where the focus has gone on by itself. Opened from a dialog that
 * is closing, it goes where that dialog would have sent it: what was pressed there goes with it.
 */
export const focusHome = (active: Element | null): GoHome => {
  const closing = active?.closest('[role="dialog"][data-state="closed"]') ?? null;
  const handedOn = closing === null ? undefined : homes.get(closing);
  if (handedOn !== undefined) return handedOn;
  // Not for one opened from a window that is closing: it takes that one's place, and gives the focus to who waited behind it.
  if (closing === null) forgetWaiting();
  const opener = openerOf(active);
  const places = opener === null || !(active instanceof HTMLElement) ? [] : [active, opener];
  // Where nothing had the focus because the person put it down, what had it before is not where they were.
  const hadOne = opener !== null || trail.at(-1)?.isConnected === false;
  const before = hadOne ? trail.toReversed() : [];
  const address = window.location.pathname;
  const giveBack = (): boolean => places.some(takes);
  return ({ first, otherwise } = {}) => {
    // What has taken the focus meanwhile keeps it, the place that was opened among it.
    if (!isNowhere()) return true;
    const told = first?.();
    if (told?.isConnected === true) {
      told.focus();
      return true;
    }
    // The page itself is nobody's place: what has come into it goes first.
    if (opener?.id !== MAIN_ID && giveBack()) {
      forgetWaiting();
      return true;
    }
    giveToWaiting();
    if (!isNowhere() || giveBack()) return true;
    if (otherwise !== undefined) {
      otherwise();
      return true;
    }
    return window.location.pathname === address && before.some(takes);
  };
};

/** Remembers where `dialog` sends the focus as it closes, for one it hands on to: that one is drawn as this one begins to close. */
export const rememberHome = (dialog: Element, goHome: GoHome): void => {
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

/**
 * Asked as something that will move the focus in a moment is begun (a closed panel's row); answers whether the person has gone
 * on since: pressed a key or the pointer.
 */
export const personGoneOn = (): (() => boolean) => {
  let gone = false;
  const go = (): void => {
    gone = true;
    window.removeEventListener('keydown', go, true);
    window.removeEventListener('pointerdown', go, true);
  };
  window.addEventListener('keydown', go, true);
  window.addEventListener('pointerdown', go, true);
  return () => gone;
};
