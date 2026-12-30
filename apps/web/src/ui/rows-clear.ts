/**
 * Keeps the row or the card the keyboard is on out from under what stands at the window's foot (WCAG 2.4.11): the bar for the
 * chosen rows and the toasts that wait. Where they stand is theirs (`window-foot.ts`); the rows are scrolled up from under them,
 * and one with nothing under it to scroll by is given that much room for as long as they stand.
 *
 * Answered as the keys move the focus, and as a bar or a toast comes over the row they are on; never the person's own scroll.
 */
import { useEffect } from 'react';
import { prefersReducedMotion } from './reduced-motion';
import { CLEAR_PX, onBarsChange, topOfFoot } from './window-foot';

/** On what scrolls rows or cards: `{...SCROLLS_ROWS}`. */
export const SCROLLS_ROWS = { 'data-scrolls-rows': '' } as const;
const SCROLLER = '[data-scrolls-rows]';
/** An item where it is drawn, or a heading among a list's rows. The head and the foot of a list stay put however it scrolls. */
const ROW = '[data-item-id], [data-item], [data-rows] [role="row"]';

const focusedRow = (): HTMLElement | null => {
  const focused = document.activeElement;
  // A press leaves the row under the pointer, where the click lands.
  if (!(focused instanceof HTMLElement) || !focused.matches(':focus-visible')) return null;
  return focused.closest<HTMLElement>(ROW);
};

/** What scrolls the row: the nearest that has something to scroll, or, with all of it in sight, the nearest there is. */
const scrollerOf = (row: Element): HTMLElement | null => {
  const nearest = row.closest<HTMLElement>(SCROLLER);
  for (let at = nearest; at !== null; at = at.parentElement?.closest<HTMLElement>(SCROLLER) ?? null)
    if (at.scrollHeight > at.clientHeight) return at;
  return nearest;
};

/** The scrollers that were given room under their rows: how much, in px, over the padding of their own. */
const given = new Map<HTMLElement, { readonly own: number; readonly room: number }>();
const takeRoomBack = (): void => {
  for (const scroller of given.keys()) scroller.style.removeProperty('padding-bottom');
  given.clear();
};
/** Gives a scroller the room to scroll `to`, where it has not that much. */
const giveRoom = (scroller: HTMLElement, to: number): void => {
  if (to <= scroller.scrollHeight - scroller.clientHeight) return;
  const own =
    given.get(scroller)?.own ?? (Number.parseFloat(getComputedStyle(scroller).paddingBottom) || 0);
  // How tall its rows are shows once they overflow: until then the padding fills what stands empty under them.
  const plenty = document.documentElement.clientHeight + to;
  scroller.style.paddingBottom = `${String(own + plenty)}px`;
  const rows = scroller.scrollHeight - plenty;
  const room = Math.max(0, to + scroller.clientHeight - rows);
  given.set(scroller, { own, room });
  scroller.style.paddingBottom = `${String(own + room)}px`;
};

const keepRowClear = (moved: boolean): void => {
  const top = topOfFoot();
  if (top === null) {
    takeRoomBack();
    return;
  }
  const row = focusedRow();
  const scroller = row === null ? null : scrollerOf(row);
  if (row === null || scroller === null) return;
  const box = row.getBoundingClientRect();
  const frame = scroller.getBoundingClientRect();
  // Scrolled away from by hand: a toast does not bring the page back to it.
  if (!moved && (box.bottom <= frame.top || box.top >= frame.bottom)) return;
  // One taller than the room over them keeps its start in view.
  const by = Math.min(
    Math.ceil(box.bottom + CLEAR_PX - top),
    Math.max(0, Math.floor(box.top - frame.top - CLEAR_PX)),
  );
  if (by <= 0) return;
  const to = scroller.scrollTop + by;
  // What it was given it keeps while any stands, or the rows would jump as one of several toasts goes.
  giveRoom(scroller, to);
  // A card is brought into view with a glide (`board-view.tsx`), which this one takes over.
  const glides = row.dataset['boardCard'] !== undefined && !prefersReducedMotion();
  scroller.scrollTo({ top: to, behavior: glides ? 'smooth' : 'instant' });
};

let asked = 0;
/** At the next frame: the view has scrolled the row in, and a toast or a bar stands where it was just told to. */
const keepRowClearSoon = (moved: boolean): void => {
  cancelAnimationFrame(asked);
  asked = requestAnimationFrame(() => {
    keepRowClear(moved);
  });
};

/** Keeps the page's rows clear for as long as its toasts' stack is drawn: `live` stand in it, `leaving` still sink away. */
export const useRowsClear = (live: unknown, leaving: unknown): void => {
  useEffect(() => {
    keepRowClearSoon(false);
  }, [live, leaving]);
  useEffect(() => {
    const onFocusIn = (): void => {
      keepRowClearSoon(true);
    };
    document.addEventListener('focusin', onFocusIn);
    const stop = onBarsChange(() => {
      keepRowClearSoon(false);
    });
    return (): void => {
      document.removeEventListener('focusin', onFocusIn);
      stop();
      cancelAnimationFrame(asked);
      takeRoomBack();
    };
  }, []);
};
