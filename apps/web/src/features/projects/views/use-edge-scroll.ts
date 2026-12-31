/**
 * A sideways scroller, and one that goes down too (a Board cut across, D-542), goes on by itself while a carried thing is held by
 * one of its edges, so what stands past the edge can be reached without letting go (#2245). A pointer held still sends no event, so the pace is the frames'.
 *
 * An edge pulls only a pointer that has moved toward it: a thing picked up by an edge and carried down scrolls nothing.
 * The pull stays under reduced motion: it is a scroll the person asks for and ends, not an animation.
 */
import { useEffect, useLayoutEffect, useRef } from 'react';
import { lengthPx } from '@purlay/tokens';

/** How far in from an edge the pull begins; it grows to full at the edge and stays full beyond it. */
const EDGE_PX = lengthPx['space-12'];
/** How far the pointer must have come toward an edge for it to pull: more than a hand's waver on the way down. */
const TOWARD_PX = lengthPx['space-2'];
/** The same for a thing picked up within that edge's zone, where a hand drifts while it only means to carry it down. */
const TOWARD_FROM_WITHIN_PX = lengthPx['space-6'];
const PX_PER_SECOND = 960;
/** The most one frame stands for: a tab left and returned to does not jump. */
const FRAME_MS_MAX = 50;

/** Where the carried thing's pointer is, and where it was picked up. */
export interface Carried {
  readonly x: number;
  readonly y: number;
  readonly fromX: number;
  readonly fromY: number;
}

/** How hard a pointer at `x` pulls a scroller from `left` to `right`: -1 (back) to 1 (on), 0 away from both edges. */
export const edgePull = (x: number, left: number, right: number): number => {
  const depth = (into: number): number => Math.min(1, Math.max(0, into / EDGE_PX));
  return depth(x - (right - EDGE_PX)) - depth(left + EDGE_PX - x);
};

/** One way a scroller goes: where the carried thing is and was picked up along it, and the scroller's own box. */
interface Way {
  readonly at: number;
  readonly from: number;
  readonly low: number;
  readonly high: number;
  readonly start: number;
  readonly end: number;
}

/** How hard the pointer pulls along one way: nothing until it has moved toward that edge. */
const pullAlong = ({ at, from, low, high, start, end }: Way): number => {
  const pull = edgePull(at, start, end);
  const came = pull > 0 ? at - low : high - at;
  const within = pull > 0 ? from > end - EDGE_PX : from < start + EDGE_PX;
  return came >= (within ? TOWARD_FROM_WITHIN_PX : TOWARD_PX) ? pull : 0;
};

/** The furthest the pointer has been since the thing was picked up. */
interface Reach {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

const reached = (was: Reach | null, { x, y, fromX, fromY }: Carried): Reach => ({
  left: Math.min(was?.left ?? fromX, x),
  right: Math.max(was?.right ?? fromX, x),
  top: Math.min(was?.top ?? fromY, y),
  bottom: Math.max(was?.bottom ?? fromY, y),
});

export interface EdgeScrollOptions {
  /** What is pinned over the scroller's start, its edge past it. */
  readonly startInset?: number;
  /** For a scroller that goes down too: how tall what is held over its top is. */
  readonly down?: () => number;
}

/** How hard the pointer pulls the scroller each way; nothing stands past the edges of one whose content fits. */
const pullsOf = (
  element: HTMLElement,
  at: Carried,
  far: Reach,
  { startInset = 0, down }: EdgeScrollOptions,
): { readonly across: number; readonly down: number } => {
  const box = element.getBoundingClientRect();
  const across =
    element.scrollWidth <= element.clientWidth ||
    // Above or below it, the pointer is at none of its sides.
    at.y < box.top ||
    at.y > box.bottom
      ? 0
      : pullAlong({
          at: at.x,
          from: at.fromX,
          low: far.left,
          high: far.right,
          start: box.left + startInset,
          end: box.right,
        });
  const along =
    down === undefined ||
    element.scrollHeight <= element.clientHeight ||
    at.x < box.left ||
    at.x > box.right
      ? 0
      : pullAlong({
          at: at.y,
          from: at.fromY,
          low: far.top,
          high: far.bottom,
          start: box.top + down(),
          end: box.bottom,
        });
  return { across, down: along };
};

/** Where a scroller stands. */
const placeOf = (element: HTMLElement | null): string =>
  element === null ? '' : `${String(element.scrollLeft)} ${String(element.scrollTop)}`;

/**
 * `carried` is null while nothing is carried. `onScrolled` is called for each frame that finds the scroller elsewhere, whoever
 * scrolled it: a wheel does, and a browser that brings a pointer held outside the window into sight (WebKit). It is called once more at
 * rest, as what was drawn for the last place may have moved what stands under the pointer.
 */
export const useEdgeScroll = (
  scroller: React.RefObject<HTMLElement | null>,
  carried: Carried | null,
  onScrolled: () => void,
  options: EdgeScrollOptions = {},
): void => {
  const latest = useRef({ carried, onScrolled, options });
  const reach = useRef<Reach | null>(null);
  useLayoutEffect(() => {
    latest.current = { carried, onScrolled, options };
    reach.current = carried === null ? null : reached(reach.current, carried);
  });
  const carrying = carried !== null;
  useEffect(() => {
    if (!carrying) return;
    let before: number | null = null;
    let place = placeOf(scroller.current);
    let scrolling = false;
    // A scroller keeps whole pixels: what a slow pull has not yet moved is kept for the next frame.
    const owed = { across: 0, down: 0 };
    const due = (way: 'across' | 'down', pull: number, elapsed: number): number => {
      const all = pull === 0 ? 0 : owed[way] + (pull * PX_PER_SECOND * elapsed) / 1000;
      const by = Math.trunc(all);
      owed[way] = all - by;
      return by;
    };
    const step = (now: number): void => {
      const element = scroller.current;
      const elapsed = before === null ? 0 : Math.min(now - before, FRAME_MS_MAX);
      before = now;
      const { carried: at, options: asked } = latest.current;
      if (element !== null && at !== null && reach.current !== null) {
        const pulls = pullsOf(element, at, reach.current, asked);
        const across = due('across', pulls.across, elapsed);
        const down = due('down', pulls.down, elapsed);
        if (across !== 0) element.scrollLeft += across;
        if (down !== 0) element.scrollTop += down;
        const stands = placeOf(element);
        const scrolled = stands !== place;
        place = stands;
        if (scrolled || scrolling) latest.current.onScrolled();
        scrolling = scrolled;
      }
      frame = requestAnimationFrame(step);
    };
    let frame = requestAnimationFrame(step);
    return (): void => {
      cancelAnimationFrame(frame);
    };
  }, [carrying, scroller]);
};
