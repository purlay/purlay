/**
 * The keyboard's place when the item it waits on leaves the view under it (#1812, D-417): deleted by someone else, moved out of
 * the filter or out of the project, while its menu, a picker that menu opened, a row's sheet or the bar's menu for it is open.
 * What held the focus is drawn no more, and the browser drops the focus to the page. Here it goes instead to the nearest item
 * still drawn — the next, else the one before, in the item's own column first — or else to the page's heading (`UX.md` §2), and
 * a screen reader hears, politely, that the item was removed. One rule for every view's item menus.
 *
 * - **What the focus waits on is read from the page as it moves**, not told by each menu: a menu, a picker or a sheet the focus
 *   went into from a row, a card or a bar (or a right click on one) waits on that row's item, or on the items the bar holds.
 *   The focus back on the page lets go.
 * - **What the person chooses is theirs**: an entry, an option or a button chosen (a click, or Enter or Space, which click it;
 *   Enter in a picker's search; a status's number) lets go too, so an item their own choice takes away (Delete, a status the filter hides,
 *   a move) is not said as removed by someone else. A press that opens a menu, or lands on a label or an entry that is off,
 *   does not.
 * - **The order is the one drawn before the change**, so the neighbour is the one the person saw beside the item.
 * - **A focus the person put elsewhere stays there**, a dialog's included: only a focus lost to the page, or left in the menu
 *   about to go with its item, is moved.
 */
import { useEffect, useLayoutEffect, useRef } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import type { ItemView } from '../views/view-handle';

/** What waits on an item drawn apart from its row: a menu, a picker, a sheet or a dialog. */
const LAYER =
  '[role="menu"], [role="dialog"], [role="alertdialog"], [data-radix-popper-content-wrapper]';
/**
 * The box a context menu opens from (`item-context-menu.tsx`): its trigger, which a closing dialog may give the focus back to,
 * stands for the item it opened for.
 */
const ANCHOR = '[data-context-anchor]';
/** What goes with its item: the focus left in it is about to be lost. A dialog stays, and keeps its focus. */
const GOING = `[role="menu"], [data-radix-popper-content-wrapper], ${ANCHOR}`;
const BAR = '[data-selection-bar]';
/** An item's row, card or bar (`data-item-id`), or My work's row (`data-item`). */
const ITEM = '[data-item-id], [data-item]';
/** A press here opens a menu rather than acting. */
const OPENER = '[aria-haspopup]';
/** Where a key is typed, not pressed. */
const FIELD = 'input, textarea, [contenteditable="true"]';
/** The page's heading, which takes the focus where no item is left to take it (`UX.md` §2). */
const HEADING = 'main h1[tabindex="-1"]';

/** The page's heading, which takes the focus where a view went with the last of its items. */
export const pageHeading = (): HTMLElement | null => document.querySelector<HTMLElement>(HEADING);

/**
 * The item nearest to `gone` in the order drawn before it went (`before`, by column) that is still drawn (`now`): the next in
 * its column, else the one before; else the next in the whole order, else the one before; `null` where none is left, or where
 * `gone` was never drawn.
 */
export const nearestLeft = (
  before: readonly (readonly string[])[],
  now: ReadonlySet<string>,
  gone: string,
): string | null => {
  const column = before.find((ids) => ids.includes(gone));
  if (column === undefined) return null;
  for (const order of [column, before.flat()]) {
    const at = order.indexOf(gone);
    const near =
      order.slice(at + 1).find((id) => now.has(id)) ??
      order.slice(0, at).findLast((id) => now.has(id));
    if (near !== undefined) return near;
  }
  return null;
};

/** What a press chooses: an entry, an option, a button or a link that is not off. */
const CHOICE =
  '[role^="menuitem"]:not([aria-disabled="true"]):not([data-disabled]), [role="option"]:not([aria-disabled="true"]), button:not(:disabled), a[href]';

/** Whether a press on `target` chooses something, rather than opening a menu or landing on a label. */
const chooses = (target: EventTarget | null): boolean =>
  target instanceof Element && target.closest(OPENER) === null && target.closest(CHOICE) !== null;

/**
 * Whether a key chooses something no click stands for: Enter in a picker's search (it takes the option in view, and the item
 * moved is gone from its old place a render before the view unfolds to its new one), or a status's number in a menu that has
 * that many (a status menu's keys). Enter and Space on an entry or a button click it, which `chooses` reads.
 */
const keyChooses = (event: KeyboardEvent): boolean => {
  const target = event.target;
  if (!(target instanceof Element)) return false;
  if (event.key === 'Enter')
    return target.closest(FIELD) !== null && target.closest(LAYER) !== null;
  if (!/^[1-9]$/.test(event.key)) return false;
  const menu = target.closest('[role="menu"]');
  return (
    menu !== null && menu.querySelectorAll('[role="menuitemradio"]').length >= Number(event.key)
  );
};

/** Whether the focus is lost to the page, or left in a menu or picker about to go. */
const focusLost = (): boolean => {
  const active = document.activeElement;
  return (
    active === null ||
    active === document.body ||
    !active.isConnected ||
    active.closest(GOING) !== null
  );
};

interface KeptPlaceInput extends ItemView {
  /** The items as the view draws them now, by column (the List, the Timeline and My work have one). Kept the same while unchanged. */
  readonly drawn: readonly (readonly string[])[];
  /** The items chosen, which the bar acts on. */
  readonly chosen: ReadonlySet<string>;
  /** Says a line politely: the screen's own live line. */
  readonly say: (words: string) => void;
  /** Says it as the view goes with the last of its items, where `say`'s line goes with the view; `say` where it stays. */
  readonly sayLast?: (words: string) => void;
  /** The items waited on are gone: what the view still holds for them (its context menu's subject) is let go. */
  readonly onGone: () => void;
  /**
   * What is said politely when the row the focus was on left the view and the focus is moved for it — the person's change (a
   * status the filter hides, a bulk change) or someone else's: the view's words for why, or none to say nothing (D-446).
   */
  readonly leftWords?: (itemIds: readonly string[]) => string | null;
  /**
   * The same asked as the view itself goes, with the last of its items: whether the rows in focus are what went, and the words for
   * it. None where the view goes for another reason, such as another view chosen.
   */
  readonly leftWithView?: (itemIds: readonly string[]) => LeftWithView | null;
}

/** The rows in focus went, and their view with them. */
export interface LeftWithView {
  /** What somebody else made of them; none for the person's own act, which has words of its own. */
  readonly words: string | null;
}

/** Keeps the keyboard's place in a view when the item an open menu waits on leaves it. */
export const useKeptPlace = ({
  drawn,
  chosen,
  focusItem,
  say,
  sayLast = say,
  onGone,
  leftWords,
  leftWithView,
}: KeptPlaceInput): void => {
  const { t } = useI18n();
  // What the focus was last on in the page itself: an item's row, or the bar with the items it holds.
  const source = useRef<readonly string[] | null>(null);
  // What an open menu, picker or sheet waits on, or nothing.
  const held = useRef<readonly string[] | null>(null);
  const latest = useRef({
    chosen,
    focusItem,
    say,
    sayLast,
    onGone,
    leftWords,
    leftWithView,
    t,
  });
  latest.current = { chosen, focusItem, say, sayLast, onGone, leftWords, leftWithView, t };
  const before = useRef(drawn);
  // Where the focus goes once a dialog closes (`undefined`: nowhere kept). An item that left while the focus was in a dialog
  // about it (its Delete question) leaves the focus there, and its place is kept for when the dialog closes.
  const pending = useRef<string | null | undefined>(undefined);
  // Whether the focus itself is on the page, rather than in a layer the page opened.
  const onPage = useRef(false);

  useEffect(() => {
    const itemOf = (element: Element): readonly string[] | null => {
      const holder = element.closest<HTMLElement>(ITEM);
      const itemId = holder?.dataset['itemId'] ?? holder?.dataset['item'];
      return itemId === undefined ? null : [itemId];
    };
    /** What `element`, in the page itself, is about: an item's row, the bar's items, or nothing. */
    const sourceOf = (element: Element): readonly string[] | null =>
      element.closest(BAR) !== null ? [...latest.current.chosen] : itemOf(element);
    const focused = (event: FocusEvent): void => {
      if (!(event.target instanceof Element) || event.target.closest(ANCHOR) !== null) return;
      if (event.target.closest(LAYER) !== null) {
        held.current ??= source.current;
        onPage.current = false;
        return;
      }
      onPage.current = true;
      source.current = sourceOf(event.target);
      held.current = null;
      pending.current = undefined;
    };
    // A right click, or a press on a button that keeps the focus where it is, opens a menu without moving the focus first.
    const reached = (event: MouseEvent): void => {
      if (!(event.target instanceof Element) || event.target.closest(LAYER) !== null) return;
      source.current = sourceOf(event.target);
    };
    const pressed = (event: MouseEvent): void => {
      if (chooses(event.target)) held.current = null;
    };
    const keyed = (event: KeyboardEvent): void => {
      if (keyChooses(event)) held.current = null;
    };
    document.addEventListener('focusin', focused);
    document.addEventListener('contextmenu', reached, { capture: true });
    document.addEventListener('pointerdown', reached, { capture: true });
    document.addEventListener('click', pressed, { capture: true });
    document.addEventListener('keydown', keyed, { capture: true });
    return (): void => {
      document.removeEventListener('focusin', focused);
      document.removeEventListener('contextmenu', reached, { capture: true });
      document.removeEventListener('pointerdown', reached, { capture: true });
      document.removeEventListener('click', pressed, { capture: true });
      document.removeEventListener('keydown', keyed, { capture: true });
    };
  }, []);

  // The view goes with the last of its items (an empty project draws its own screen in its place, under the same heading):
  // once that is drawn, the heading takes the focus, from an open menu or from the row itself (#2992). A view left for another
  // page (Back, a link), whose heading goes too, keeps nothing.
  useLayoutEffect(
    () => (): void => {
      const waiting = held.current;
      const focused = source.current;
      const heading = pageHeading();
      if (heading === null) return;
      queueMicrotask(() => {
        if (!heading.isConnected || !focusLost()) return;
        const { leftWithView, sayLast, t } = latest.current;
        const left =
          waiting !== null
            ? { words: t('projects.menu.itemGone', { count: waiting.length }) }
            : focused === null
              ? null
              : (leftWithView?.(focused) ?? null);
        if (left === null) return;
        heading.focus();
        if (left.words !== null) sayLast(left.words);
      });
    },
    [],
  );

  /** The focus to `near` where it is still drawn, else to the page's heading. */
  const rescue = (near: string | null): void => {
    if (near !== null && before.current.some((ids) => ids.includes(near)))
      latest.current.focusItem(near);
    else document.querySelector<HTMLElement>(HEADING)?.focus();
  };

  useLayoutEffect(() => {
    const was = before.current;
    before.current = drawn;
    if (was === drawn) return;
    // A menu, picker or sheet waiting on items is said; the row the focus was on, gone from under it after the person's own
    // choice (or one the server refused as gone, which it said), only keeps its place.
    const said = held.current !== null;
    const waiting = held.current ?? source.current;
    if (waiting === null) return;
    // Only what was drawn can leave: a chosen row folded away, or an item outside the drawn rows, has no place to keep.
    const drawnBefore = new Set(was.flat());
    if (!waiting.some((itemId) => drawnBefore.has(itemId))) return;
    const now = new Set(drawn.flat());
    const left = waiting.filter((itemId) => now.has(itemId));
    if (left.length > 0) {
      if (said) {
        held.current = left;
        return;
      }
      source.current = left;
      // The row the focus was on is still drawn, but drawn anew where the rows above it changed: it takes the focus back. A
      // menu the pointer opened, now closed, leaves the focus where it fell (My work's Move to).
      const [still] = left;
      if (still !== undefined && left.length === 1 && onPage.current && focusLost())
        latest.current.focusItem(still);
      return;
    }
    held.current = null;
    source.current = null;
    const { say, onGone, leftWords, t } = latest.current;
    onGone();
    const first = was.flat().find((itemId) => waiting.includes(itemId));
    const near = first === undefined ? null : nearestLeft(was, now, first);
    const lost = focusLost();
    if (said) say(t('projects.menu.itemGone', { count: waiting.length }));
    else if (lost) {
      // Said only where the focus is moved for it: a row left while the focus was elsewhere moves nothing.
      const words = leftWords?.(waiting) ?? null;
      if (words !== null) say(words);
    }
    if (lost) rescue(near);
    else if (document.activeElement?.closest(LAYER) !== null) pending.current = near;
  }, [drawn]);

  // The dialog that kept the focus has closed, its button gone with the item: the place kept takes the focus.
  useLayoutEffect(() => {
    if (pending.current === undefined || !focusLost()) return;
    const near = pending.current;
    pending.current = undefined;
    rescue(near);
  });
};
