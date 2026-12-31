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
  // Read first: so much padding makes the box itself the taller, and room for that height would leave it so, its foot under
  // the window's, where the view takes a row for one in sight and does not scroll to it (#2990).
  const height = scroller.clientHeight;
  // How tall its rows are shows once they overflow: until then the padding fills what stands empty under them.
  const plenty = document.documentElement.clientHeight + to;
  scroller.style.paddingBottom = `${String(own + plenty)}px`;
  const rows = scroller.scrollHeight - plenty;
  const room = Math.max(0, to + height - rows);
  given.set(scroller, { own, room });
  scroller.style.paddingBottom = `${String(own + room)}px`;
};

/**
 * How far the row is past what shows of its scroller, in px: under 0 while any of it is in sight. A scroller given room may reach
 * below the window's foot, where nothing is seen.
 */
const outOfSight = (row: Element, scroller: Element): number => {
  const box = row.getBoundingClientRect();
  const frame = scroller.getBoundingClientRect();
  const foot = Math.min(frame.bottom, document.documentElement.clientHeight);
  return Math.max(frame.top - box.bottom, box.top - foot);
};
/** A card is brought into view with a glide (`use-board-focus.ts`). */
const glides = (row: HTMLElement): boolean =>
  row.dataset['boardCard'] !== undefined && !prefersReducedMotion();

/** Where the row and its scroller stood once the view had answered the focus: what moves after it is the person's scroll. */
interface Stood {
  readonly scroller: HTMLElement;
  readonly top: number;
  readonly out: number;
}
const standing = (): Stood | null => {
  const row = focusedRow();
  const scroller = row === null ? null : scrollerOf(row);
  return row === null || scroller === null
    ? null
    : { scroller, top: scroller.scrollTop, out: outOfSight(row, scroller) };
};
/** Whether the person has scrolled since. A glide scrolls too, but only ever brings its card nearer. */
const scrolledSince = (row: HTMLElement, { scroller, top, out }: Stood): boolean =>
  glides(row) ? outOfSight(row, scroller) >= out + 1 : Math.abs(scroller.scrollTop - top) >= 1;

/** `stood`: how things stood as the focus came, where it is the focus that is answered. */
const keepRowClear = (stood: Stood | null): void => {
  const top = topOfFoot();
  if (top === null) {
    takeRoomBack();
    return;
  }
  const row = focusedRow();
  const scroller = row === null ? null : scrollerOf(row);
  if (row === null || scroller === null) return;
  // The hand is on the scroll: the row stays where it was left, under a toast too (#2990).
  if (stood?.scroller === scroller && scrolledSince(row, stood)) return;
  // Scrolled away from by hand: neither a toast nor the focus brings the page back to it. A card gliding is on its way in.
  if (outOfSight(row, scroller) >= 0 && (stood === null || !glides(row))) return;
  const box = row.getBoundingClientRect();
  const frame = scroller.getBoundingClientRect();
  // One taller than the room over them keeps its start in view.
  const by = Math.min(
    Math.ceil(box.bottom + CLEAR_PX - top),
    Math.max(0, Math.floor(box.top - frame.top - CLEAR_PX)),
  );
  if (by <= 0) return;
  const to = scroller.scrollTop + by;
  // What it was given it keeps while any stands, or the rows would jump as one of several toasts goes.
  giveRoom(scroller, to);
  // A card's own glide is taken over by this one.
  scroller.scrollTo({ top: to, behavior: glides(row) ? 'smooth' : 'instant' });
};

let frame = 0;
/** The last focus to answer, by its number: one that came after it, or the end of it all, leaves nothing of an older one to do. */
let lastFocus = 0;
/** Whether a focus is still to be answered: a toast that comes meanwhile is measured with it. */
let isFocusAsked = false;
/** At the next frame: a toast or a bar stands where it was just told to. */
const atNextFrame = (stood: Stood | null): void => {
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(() => {
    isFocusAsked = false;
    keepRowClear(stood);
  });
};
const answerFoot = (): void => {
  if (!isFocusAsked) atNextFrame(null);
};
/**
 * The view, or the browser, scrolls the row in within the task that moves the focus, some of it after the focus is told; a
 * person's scroll comes in a task or a frame of its own. So where things stand is read in the task after.
 */
const answerFocus = (): void => {
  isFocusAsked = true;
  cancelAnimationFrame(frame);
  lastFocus += 1;
  const mine = lastFocus;
  setTimeout(() => {
    if (mine === lastFocus) atNextFrame(standing());
  });
};

/** Keeps the page's rows clear for as long as its toasts' stack is drawn: `live` stand in it, `leaving` still sink away. */
export const useRowsClear = (live: unknown, leaving: unknown): void => {
  useEffect(answerFoot, [live, leaving]);
  useEffect(() => {
    document.addEventListener('focusin', answerFocus);
    const stop = onBarsChange(answerFoot);
    return (): void => {
      document.removeEventListener('focusin', answerFocus);
      stop();
      cancelAnimationFrame(frame);
      lastFocus += 1;
      isFocusAsked = false;
      takeRoomBack();
    };
  }, []);
};
