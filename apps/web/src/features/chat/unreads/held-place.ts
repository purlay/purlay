/**
 * Keeps the line a person reads where it is while a card above it grows or goes (#2560). A browser with scroll anchoring does
 * this by itself and is left to it; not every browser the client supports (D-113) has it: by MDN's data Safari does since 27.
 */
import { useEffect, useRef, type RefObject } from 'react';

interface Held {
  readonly line: Element;
  /** From the top of what scrolls, so the person's own scrolling does not change it. */
  readonly at: number;
}

const anchorsByItself = (): boolean => CSS.supports('overflow-anchor', 'auto');

/** The box an element scrolls in; null when that is the page itself. */
export const scrollerOver = (element: Element): Element | null => {
  for (let at = element.parentElement; at !== null; at = at.parentElement)
    if (['auto', 'scroll'].includes(getComputedStyle(at).overflowY)) return at;
  return null;
};

/** For the element that holds the cards: their lines and headings are what is kept in place. */
export const useHeldPlace = (): RefObject<HTMLDivElement | null> => {
  const lists = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (lists.current === null || typeof ResizeObserver === 'undefined' || anchorsByItself())
      return;
    const cards = lists.current;
    const box = scrollerOver(cards);
    if (box === null) return;
    let held: Held | null = null;
    const placeOf = (line: Element): number => line.getBoundingClientRect().top + box.scrollTop;
    const firstInView = (): Held | null => {
      // At the very top nothing is above: what arrives there is to be seen.
      if (box.scrollTop <= 0) return null;
      const top = box.getBoundingClientRect().top;
      for (const line of cards.querySelectorAll('h2, li'))
        if (line.getBoundingClientRect().bottom > top) return { line, at: placeOf(line) };
      return null;
    };
    const hold = (): void => {
      if (held?.line.isConnected === true) {
        const moved = placeOf(held.line) - held.at;
        if (Math.abs(moved) >= 0.5) box.scrollTop += moved;
      }
      held = firstInView();
    };
    const observer = new ResizeObserver(hold);
    observer.observe(cards);
    box.addEventListener('scroll', hold, { passive: true });
    return (): void => {
      observer.disconnect();
      box.removeEventListener('scroll', hold);
    };
  }, []);
  return lists;
};
