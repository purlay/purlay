/**
 * A sideways scroller goes on by itself while a carried thing is held by one of its edges, so what stands past the edge can
 * be reached without letting go (#2245). A pointer held still sends no event, so the pace is the frames'.
 */
import { useEffect, useLayoutEffect, useRef } from 'react';
import { lengthPx } from '@purlay/tokens';

/** How far in from an edge the pull begins; it grows to full at the edge and stays full beyond it. */
const EDGE_PX = lengthPx['space-12'];
const PX_PER_SECOND = 960;
/** The most one frame stands for: a tab left and returned to does not jump. */
const FRAME_MS_MAX = 50;

/** How hard a pointer at `x` pulls a scroller from `left` to `right`: -1 (back) to 1 (on), 0 away from both edges. */
export const edgePull = (x: number, left: number, right: number): number => {
  const depth = (into: number): number => Math.min(1, Math.max(0, into / EDGE_PX));
  return depth(x - (right - EDGE_PX)) - depth(left + EDGE_PX - x);
};

/** `pointerX` is where the carried thing's pointer is, null while nothing is carried. */
export const useEdgeScroll = (
  scroller: React.RefObject<HTMLElement | null>,
  pointerX: number | null,
  onScrolled: () => void,
): void => {
  const latest = useRef({ pointerX, onScrolled });
  useLayoutEffect(() => {
    latest.current = { pointerX, onScrolled };
  });
  const carrying = pointerX !== null;
  useEffect(() => {
    if (!carrying) return;
    let before: number | null = null;
    // A scroller keeps whole pixels: what a slow pull has not yet moved is kept for the next frame.
    let owed = 0;
    const step = (now: number): void => {
      const element = scroller.current;
      const { pointerX: x, onScrolled: told } = latest.current;
      const elapsed = before === null ? 0 : Math.min(now - before, FRAME_MS_MAX);
      before = now;
      // Nothing stands past the edges of one whose content fits.
      if (element !== null && x !== null && element.scrollWidth > element.clientWidth) {
        const box = element.getBoundingClientRect();
        const pull = edgePull(x, box.left, box.right);
        owed = pull === 0 ? 0 : owed + (pull * PX_PER_SECOND * elapsed) / 1000;
        const by = Math.trunc(owed);
        if (by !== 0) {
          owed -= by;
          const was = element.scrollLeft;
          element.scrollLeft = was + by;
          if (element.scrollLeft !== was) told();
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
