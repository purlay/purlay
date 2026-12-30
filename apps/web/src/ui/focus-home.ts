/**
 * Who has the focus while something is still on its way: a dialog that is closing, an editor whose code has not come.
 *
 * **What comes late takes the focus only from where it was left.** A person who has gone on (pressed a button, begun to type in
 * the next window) keeps it. So a dialog that closes gives the focus back only while nothing else has taken it (`focusHome`),
 * an editor that arrives takes it only if the person is where they were when it was asked for (`lateFocus`), and so does a field
 * whose value was refused (`focusStays`).
 *
 * **A window that closes never leaves the focus on the page's body.** What opened it may have gone with what it was part of (a
 * picker the command palette took the focus from, a context menu): then it is what had the focus in the layer under it, or
 * what holds that, or that layer's name, and with all of it gone the page itself (#2543).
 */
import { forgetWaiting, giveToWaiting } from './ask-for-focus';
import { MAIN_ID, pageKeepsFocus } from './main';
import { covering, stopsIn, TOAST_STACK } from './layers';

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

/** What is a layer of its own over the page: a picker, a menu, a window, a panel, a stack of toasts. */
const LAYER = `[data-radix-popper-content-wrapper], [role="menu"], [role="dialog"], [aria-modal="true"], [data-item-panel], [data-idea-panel], ${TOAST_STACK}`;

/** Where the focus last was in one layer: that element, those round it that take the focus, up to the layer's own, then its name. */
interface Place {
  readonly layer: Element;
  readonly homes: readonly HTMLElement[];
}

/** A layer's name where that takes the focus (a panel's heading): it stays whatever becomes of what is in the layer. */
const nameOf = (layer: Element): readonly HTMLElement[] => {
  const name = document.getElementById(layer.getAttribute('aria-labelledby') ?? '');
  return name?.hasAttribute('tabindex') === true ? [name] : [];
};

const placeOf = (target: HTMLElement): Place => {
  const layer = target.closest(LAYER) ?? document.body;
  const homes: HTMLElement[] = [];
  let at: HTMLElement | null = target;
  while (at !== null && at !== document.body && layer.contains(at)) {
    homes.push(at);
    at = at.parentElement?.closest<HTMLElement>('[tabindex]') ?? null;
  }
  return { layer, homes: [...homes, ...nameOf(layer)] };
};

/**
 * One place for each layer that has had the focus, the latest last: where a window goes home when its opener has gone with what
 * it was part of. Moving about in a layer (arrows in a picker, Tab along a toolbar) takes that layer's place and no other's, so
 * however far a person walks, what is under is still there.
 */
let trail: readonly Place[] = [];

// Before anything asks: the trail is of what had the focus, and it cannot be read once that has gone. Not while prerendering.
if (typeof document !== 'undefined')
  document.addEventListener(
    'focusin',
    ({ target }) => {
      if (!(target instanceof HTMLElement)) return;
      const place = placeOf(target);
      trail = [
        ...trail.filter((each) => each.layer !== place.layer && each.layer.isConnected),
        place,
      ];
    },
    true,
  );

/** Nothing on the page has the focus: what had it has gone or was disabled (a busy button), or nothing had. */
export const isNowhere = (active: Element | null = document.activeElement): boolean =>
  active === null || active === document.body || !active.isConnected;

/**
 * A layer's focus trap gives its own box the focus when what had it is removed from the layer (Radix `FocusScope`), even while a
 * window over it is closing: a box holding somewhere the window would send it has it in nobody's name (#2602).
 */
const BOX = '[role="dialog"], [role="alertdialog"]';

const isItsTrapsBox = (places: readonly (HTMLElement | null)[]): boolean => {
  const active = document.activeElement;
  return (
    active?.matches(BOX) === true &&
    places.some((place) => place !== null && place !== active && active.contains(place))
  );
};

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
 * **Where the focus goes when its place is gone** (#2543, #2499), for a window that closes and a toast that goes alike: what
 * had it in the layers under, latest first; with all of that gone, what covers the page, or else the page itself. Never the
 * body, and nothing of the page under what covers it.
 */
const takesUnder = (homes: readonly HTMLElement[]): boolean => {
  const cover = covering();
  // A picker, a menu and the toasts are drawn over what covers the page, so are not under it.
  const above = `[data-radix-popper-content-wrapper], [role="menu"], ${TOAST_STACK}`;
  return homes
    .filter((home) => cover === null || cover.contains(home) || home.closest(above) !== null)
    .some(takes);
};

/** With nothing left to go back to: what covers the page takes the focus, or else the page itself, never its body. */
export const takesGround = (): boolean =>
  [covering(), document.getElementById(MAIN_ID)].some((ground) => {
    if (!(ground instanceof HTMLElement)) return false;
    // A panel that takes no focus itself is entered at its first stop: `focus()` on it would leave the focus on the body.
    return takes(ground.hasAttribute('tabindex') ? ground : (stopsIn(ground)[0] ?? ground));
  });

const latestFirst = (): readonly HTMLElement[] =>
  trail.toReversed().flatMap((place) => place.homes);

/** The focus was in `leaving`, which is going: to where a window would send it, its opener gone. */
export const focusUnder = (leaving: Element): void => {
  if (!takesUnder(latestFirst().filter((home) => !leaving.contains(home)))) takesGround();
};

/**
 * Gives the focus back once what opened over `active` closes; made as it is drawn, called as it closes. To `active` itself if it
 * still takes it (an item of a menu that stayed open, where the arrow keys go on), else to its opener. With nobody to give it to
 * (nothing had it, or the page itself), it goes to what came meanwhile and asked for it (`askForFocus`); where both have gone,
 * to what had the focus in the layers under, on the same page, or the page itself. To none where the focus has gone on by itself. Opened from a dialog that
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
  const hadOne = opener !== null || trail.at(-1)?.homes[0]?.isConnected === false;
  const before = hadOne ? latestFirst() : [];
  const address = window.location.pathname;
  const giveBack = (): boolean => places.some(takes);
  return ({ first, otherwise } = {}) => {
    // Where to go is asked only of one who may still be sent there: asking can have its own effects.
    const asks = isNowhere() || document.activeElement?.matches(BOX) === true;
    const told = asks ? (first?.() ?? null) : null;
    const unheld = (): boolean => isNowhere() || isItsTrapsBox([told, ...places, ...before]);
    // What has taken the focus meanwhile keeps it, the place that was opened among it.
    if (!unheld()) return true;
    // Told where to go is not yet there: a hidden or inert place ignores the call.
    if (told !== null && takes(told)) return true;
    // The page itself is nobody's place: what has come into it goes first.
    if (opener?.id !== MAIN_ID && giveBack()) {
      forgetWaiting();
      return true;
    }
    giveToWaiting();
    if (!unheld() || giveBack()) return true;
    // What it was told may find nothing to take it: then the layers under, on the same page.
    otherwise?.();
    if (!unheld() || (window.location.pathname === address && takesUnder(before))) return true;
    // All of it gone, or another page.
    return hadOne && takesGround();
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

/** Keys that do nothing by themselves: held for what is pressed with them, or a lock. */
const MODIFIERS: ReadonlySet<string> = new Set([
  'Shift',
  'Control',
  'Alt',
  'AltGraph',
  'Meta',
  'CapsLock',
]);

/**
 * Asked as something that will move the focus in a moment is begun (a closed panel's row); answers whether the person has gone
 * on since: pressed the pointer, or a key that moves or acts.
 */
export const personGoneOn = (): (() => boolean) => {
  let gone = false;
  const go = (event: Event): void => {
    if (event instanceof KeyboardEvent && MODIFIERS.has(event.key)) return;
    gone = true;
    window.removeEventListener('keydown', go, true);
    window.removeEventListener('pointerdown', go, true);
  };
  window.addEventListener('keydown', go, true);
  window.addEventListener('pointerdown', go, true);
  return () => gone;
};
