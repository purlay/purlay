/**
 * A sideways scroller goes on by itself while a carried thing is held by one of its edges, so what stands past the edge can
 * be reached without letting go (#2245). A pointer held still sends no event, so the pace is the frames'.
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

/** Where the carried thing's pointer is, and where across it was picked up. */
export interface Carried {
  readonly x: number;
  readonly y: number;
  readonly fromX: number;
}

/** How hard a pointer at `x` pulls a scroller from `left` to `right`: -1 (back) to 1 (on), 0 away from both edges. */
export const edgePull = (x: number, left: number, right: number): number => {
  const depth = (into: number): number => Math.min(1, Math.max(0, into / EDGE_PX));
  return depth(x - (right - EDGE_PX)) - depth(left + EDGE_PX - x);
};

/** `carried` is null while nothing is carried. `startInset`: what is pinned over the scroller's start, its edge past it. */
export const useEdgeScroll = (
  scroller: React.RefObject<HTMLElement | null>,
  carried: Carried | null,
  onScrolled: () => void,
  startInset = 0,
): void => {
  const latest = useRef({ carried, onScrolled, startInset });
  /** The furthest the pointer has been each way since the thing was picked up. */
  const reach = useRef<{ low: number; high: number } | null>(null);
  useLayoutEffect(() => {
    latest.current = { carried, onScrolled, startInset };
    if (carried === null) {
      reach.current = null;
      return;
    }
    const { low, high } = reach.current ?? { low: carried.fromX, high: carried.fromX };
    reach.current = { low: Math.min(low, carried.x), high: Math.max(high, carried.x) };
  });
  const carrying = carried !== null;
  useEffect(() => {
    if (!carrying) return;
    let before: number | null = null;
    // A scroller keeps whole pixels: what a slow pull has not yet moved is kept for the next frame.
    let owed = 0;
    const pullOn = (element: HTMLElement): number => {
      const { carried: at, startInset: inset } = latest.current;
      const far = reach.current;
      // Nothing stands past the edges of one whose content fits.
      if (at === null || far === null || element.scrollWidth <= element.clientWidth) return 0;
      const box = element.getBoundingClientRect();
      // Above or below it, the pointer is at none of its edges.
      if (at.y < box.top || at.y > box.bottom) return 0;
      const left = box.left + inset;
      const pull = edgePull(at.x, left, box.right);
      const came = pull > 0 ? at.x - far.low : far.high - at.x;
      const within = pull > 0 ? at.fromX > box.right - EDGE_PX : at.fromX < left + EDGE_PX;
      return came >= (within ? TOWARD_FROM_WITHIN_PX : TOWARD_PX) ? pull : 0;
    };
    const step = (now: number): void => {
      const element = scroller.current;
      const elapsed = before === null ? 0 : Math.min(now - before, FRAME_MS_MAX);
      before = now;
      if (element !== null) {
        const pull = pullOn(element);
        owed = pull === 0 ? 0 : owed + (pull * PX_PER_SECOND * elapsed) / 1000;
        const by = Math.trunc(owed);
        if (by !== 0) {
          owed -= by;
          const was = element.scrollLeft;
          element.scrollLeft = was + by;
          if (element.scrollLeft !== was) latest.current.onScrolled();
        }
      }
      frame = requestAnimationFrame(step);
    };
    let frame = requestAnimationFrame(step);
    return (): void => {
      cancelAnimationFrame(frame);
    };
  }, [carrying, scroller]);
};
