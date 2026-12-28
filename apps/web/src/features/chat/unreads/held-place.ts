/**
 * Keeps a person's place while cards above it grow or go (#2560): the element with the focus when it is in view (#2619),
 * otherwise the first line in view that is there to stay. A browser with scroll anchoring holds that line by itself and is left
 * to it, but it does not look at the focus, and it loses its hold with a shape that the messages take the place of; not every
 * browser the client supports (D-113) has it: by MDN's data Safari does since 27.
 */
import { useEffect, useRef, type RefObject } from 'react';

interface Held {
  readonly line: Element;
  /** From the top of what scrolls, so the person's own scrolling does not change it. */
  readonly at: number;
}

/** Marks a row that only keeps room for what will come: it goes when that does, so it is no line to hold. */
export const TO_COME = 'data-to-come';

const anchorsByItself = (): boolean => CSS.supports('overflow-anchor', 'auto');

/** The box an element scrolls in; null when that is the page itself. */
export const scrollerOver = (element: Element): Element | null => {
  for (let at = element.parentElement; at !== null; at = at.parentElement)
    if (['auto', 'scroll'].includes(getComputedStyle(at).overflowY)) return at;
  return null;
};

/** Whether any of `line` would be seen in `box` with its top at `top`. */
const isInView = (line: Element, box: Element, top: number): boolean => {
  const view = box.getBoundingClientRect();
  return top + line.getBoundingClientRect().height > view.top && top < view.bottom;
};

/** What has the focus among the cards, if any of it is in view. */
const focusInView = (cards: Element, box: Element): Element | null => {
  const focused = document.activeElement;
  if (focused === null || !cards.contains(focused)) return null;
  return isInView(focused, box, focused.getBoundingClientRect().top) ? focused : null;
};

/** For the element that holds the cards: their lines and headings, and what has the focus in them, are what is kept in place. */
export const useHeldPlace = (): RefObject<HTMLDivElement | null> => {
  const lists = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (lists.current === null || typeof ResizeObserver === 'undefined') return;
    const cards = lists.current;
    const box = scrollerOver(cards);
    if (!(box instanceof HTMLElement)) return;
    const browserHolds = anchorsByItself();
    let held: Held | null = null;
    const placeOf = (line: Element): number => line.getBoundingClientRect().top + box.scrollTop;
    const firstInView = (): Element | null => {
      // At the very top nothing is above: what arrives there is to be seen.
      if (box.scrollTop <= 0) return null;
      const top = box.getBoundingClientRect().top;
      let isCut = false;
      for (const line of cards.querySelectorAll('h2, li')) {
        if (line.getBoundingClientRect().bottom <= top) continue;
        if (!line.hasAttribute(TO_COME)) return browserHolds && !isCut ? null : line;
        isCut = true;
      }
      return null;
    };
    const hold = (): void => {
      // Where it stood, under the person's scrolling since: a jump that left it behind is not undone, nor added to.
      const isHere =
        held?.line.isConnected === true && isInView(held.line, box, held.at - box.scrollTop);
      const before = isHere ? held : null;
      let left = 0;
      if (before !== null) {
        const from = box.scrollTop;
        const moved = placeOf(before.line) - before.at;
        if (Math.abs(moved) >= 0.5) box.scrollTop += moved;
        left = moved - (box.scrollTop - from);
      }
      const line = focusInView(cards, box) ?? firstInView();
      // Never both at once, or a card that grows would move the page twice.
      box.style.overflowAnchor = line === null ? '' : 'none';
      // A browser scrolls by whole pixels: what is left of one is kept for the next card, or they add up. More than that is an
      // end of the page, which is no debt.
      const owed = line === before?.line && Math.abs(left) < 1 ? left : 0;
      held = line === null ? null : { line, at: placeOf(line) - owed };
    };
    const observer = new ResizeObserver(hold);
    observer.observe(cards);
    box.addEventListener('scroll', hold, { passive: true });
    cards.addEventListener('focusin', hold);
    return (): void => {
      observer.disconnect();
      box.removeEventListener('scroll', hold);
      cards.removeEventListener('focusin', hold);
      box.style.overflowAnchor = '';
    };
  }, []);
  return lists;
};
