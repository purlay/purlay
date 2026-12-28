/**
 * Whether an element has come near what is in view (#2619): a list of any length asks only for what the person is about to
 * see. Once near it stays so, since what was asked for is kept.
 */
import { useEffect, useRef, useState, type RefObject } from 'react';
import { scrollerOver } from './held-place';

/** How far beyond the edges of what is in view counts as near: half its height, so a card is usually there before the person. */
const MARGIN = '50% 0px';

export const useNearView = <Target extends Element>(): {
  readonly target: RefObject<Target | null>;
  readonly near: boolean;
} => {
  const target = useRef<Target>(null);
  const [near, setNear] = useState(typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    const element = target.current;
    if (near || element === null) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setNear(true);
      },
      // The margin counts only on the box that scrolls: inside another, the page's own is cut off at that box's edge.
      { root: scrollerOver(element), rootMargin: MARGIN },
    );
    observer.observe(element);
    return (): void => {
      observer.disconnect();
    };
  }, [near]);
  return { target, near };
};
