/**
 * Keeps a person's place while cards above it grow or go (#2560): the element with the focus when it is in view (#2619),
 * otherwise the first line in view that is there to stay.
 *
 * The page does it by itself in every browser. Scroll anchoring does not look at the focus, loses its hold with a shape that the
 * messages take the place of, and WebKit's let the page go once on a busy machine, painted for the person to see (#3091).
 */
import { useEffect, useRef, type RefObject } from 'react';

/** Where a line stood in all that scrolls, which the person's scrolling does not change and what grows above the line does. */
interface Place {
  readonly at: number;
  readonly height: number;
}

/** Marks a row that only keeps room for what will come: it goes when that does, so it is no line to hold. */
export const TO_COME = 'data-to-come';

/** The box an element scrolls in; null when that is the page itself. */
export const scrollerOver = (element: Element): Element | null => {
  for (let at = element.parentElement; at !== null; at = at.parentElement)
    if (['auto', 'scroll'].includes(getComputedStyle(at).overflowY)) return at;
  return null;
};

/** For the element that holds the cards: their lines and headings, and what has the focus in them, are what is kept in place. */
export const useHeldPlace = (): RefObject<HTMLDivElement | null> => {
  const lists = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (lists.current === null || typeof ResizeObserver === 'undefined') return;
    const cards = lists.current;
    const box = scrollerOver(cards);
    if (!(box instanceof HTMLElement)) return;
    /** Every line as the last layout had it, from the first to the last. */
    let places: ReadonlyMap<Element, Place> = new Map();
    let focused: Element | null = null;
    let owed = 0;
    /** Where all that scrolls begins, the page's head with it: the head has another height once the window is narrow. */
    const beginning = (): number => box.getBoundingClientRect().top - box.scrollTop;
    const placeOf = (line: Element): Place => {
      const { top, height } = line.getBoundingClientRect();
      return { at: top - beginning(), height };
    };
    const remember = (): void => {
      const lines = [...cards.querySelectorAll(`h2, li:not([${TO_COME}])`)];
      const active = document.activeElement;
      focused = active !== null && cards.contains(active) ? active : null;
      if (focused !== null) lines.push(focused);
      places = new Map(lines.map((line) => [line, placeOf(line)]));
    };
    /**
     * What the person has before them, by the last layout under the scrolling since: told by the event of a scroll, it would be
     * the line before it, for whatever comes between the two.
     */
    const lineInView = (): Element | null => {
      const view = box.getBoundingClientRect();
      const top = beginning();
      const wasInView = (line: Element): boolean => {
        const place = places.get(line);
        if (place === undefined) return false;
        return top + place.at + place.height > view.top && top + place.at < view.bottom;
      };
      if (focused?.isConnected === true && wasInView(focused)) return focused;
      // At the very top nothing is above: what arrives there is to be seen.
      return box.scrollTop <= 0 ? null : ([...places.keys()].find(wasInView) ?? null);
    };
    const hold = (): void => {
      const line = lineInView();
      const before = line?.isConnected === true ? places.get(line) : undefined;
      if (line !== null && before !== undefined) {
        const from = box.scrollTop;
        const moved = placeOf(line).at - before.at + owed;
        if (Math.abs(moved) >= 0.5) box.scrollTop += moved;
        // A browser scrolls by whole pixels: what is left of one is kept for the next card, or they add up. More than that is an
        // end of the page, which is no debt.
        const left = moved - (box.scrollTop - from);
        owed = Math.abs(left) < 1 ? left : 0;
      }
      remember();
    };
    // Never both at once, or a card that grows would move the page twice.
    box.style.overflowAnchor = 'none';
    // What the page draws is held for at once, before anything else can scroll: a jump made between it and the next frame is
    // measured on the page as it is by then, and would be moved again by what grew before it.
    const drawn = new MutationObserver(hold);
    drawn.observe(cards, { childList: true, subtree: true, characterData: true });
    // The rest (a picture, a font, the window) is told after a layout and before it is painted, so the person never sees the
    // page moved.
    const observer = new ResizeObserver(hold);
    for (const part of box.children) observer.observe(part);
    cards.addEventListener('focusin', hold);
    return (): void => {
      drawn.disconnect();
      observer.disconnect();
      cards.removeEventListener('focusin', hold);
      box.style.overflowAnchor = '';
    };
  }, []);
  return lists;
};
