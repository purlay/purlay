/**
 * A layout move by FLIP (`UX.md` §9, D-366): measure the boxes first, change the layout, measure them last, and animate the
 * difference on `transform` alone with the Web Animations API — the compositor's property, so a thousand rows never animate
 * their layout, and nothing is written to the element's style, so nothing is left on it once the move is done. A move that is
 * interrupted is cancelled, and the next starts from where the element is drawn at that moment (its box as measured, which a
 * running transform is part of). Under reduced motion nothing is animated (`ui/reduced-motion.ts`).
 *
 * Measuring and animating are separate calls so a caller reads every box in one frame and writes in the next: no layout is
 * forced between two writes. Only what is in the window is measured (`ui/windowed-rows.tsx` keeps the rest unmounted).
 */

/** How a move plays: its length (the `duration-layout` token's) and curve, and whether the person asked for less motion. */
export interface FlipMotion {
  readonly duration: number;
  readonly easing: string;
  readonly reduced: boolean;
}

/**
 * The layout move's length and curve as the page resolves its tokens (`duration-layout`, `easing-spring`): the Web Animations
 * API takes no `var()`, so the values are read off the root, where reduced motion has already made the length 0. `read` is the
 * page's computed style; a test hands one in.
 */
export const layoutMotion = (
  reduced: boolean,
  read: (name: string) => string = (name) =>
    getComputedStyle(document.documentElement).getPropertyValue(name),
): FlipMotion => {
  const duration = Number.parseFloat(read('--duration-layout'));
  const easing = read('--easing-spring').trim();
  return {
    duration: Number.isFinite(duration) ? duration : 0,
    easing: easing === '' ? 'linear' : easing,
    reduced,
  };
};

/** The box each element is drawn at now, read before the layout changes. */
export type Boxes = ReadonlyMap<HTMLElement, DOMRect>;

const running = new WeakMap<HTMLElement, Animation>();

/** Reads the boxes of the elements that may move, all in one go. */
export const captureBoxes = (elements: Iterable<HTMLElement>): Boxes =>
  new Map([...elements].map((element) => [element, element.getBoundingClientRect()]));

/**
 * Plays each element from the box it had to the one it has now, after the layout changed; an element that did not move, or
 * every element under reduced motion, is left as it is. Answers the moves it started.
 */
export const playFlip = (first: Boxes, motion: FlipMotion): Animation[] => {
  if (motion.reduced) return [];
  const played: Animation[] = [];
  for (const [element, before] of first) {
    // Its running move is cancelled before the last box is read, so the box is the layout's own and not mid-flight.
    running.get(element)?.cancel();
    running.delete(element);
    const after = element.getBoundingClientRect();
    const dx = before.left - after.left;
    const dy = before.top - after.top;
    if (dx === 0 && dy === 0) continue;
    const animation = element.animate(
      [{ transform: `translate(${String(dx)}px, ${String(dy)}px)` }, { transform: 'none' }],
      { duration: motion.duration, easing: motion.easing },
    );
    running.set(element, animation);
    played.push(animation);
  }
  return played;
};
