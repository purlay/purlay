/**
 * How a bar gives up room, for every Projects bar that measures itself (the views bar, `view-fit.ts`; the bar for chosen rows,
 * `selection-fit.ts`): it has an order of steps, from the roomiest, and takes the first that fits. What its parts measure is read
 * from a ruler drawn out of sight, never a fixed count or a width of the window.
 */
import { useEffect } from 'react';

/** The width of parts set in a row, `gap` between two of them. */
export const rowWidth = (parts: readonly number[], gap: number): number =>
  parts.reduce((sum, part) => sum + part, 0) + gap * Math.max(0, parts.length - 1);

/** The first step no wider than `room`, from the `roomiest` through the `narrower`; the last, the narrowest, where none is. */
export const firstThatFits = <Step>(
  roomiest: Step,
  narrower: Iterable<Step>,
  widthOf: (step: Step) => number,
  room: number,
): Step => {
  let taken = roomiest;
  if (widthOf(taken) <= room) return taken;
  for (const step of narrower) {
    taken = step;
    if (widthOf(taken) <= room) break;
  }
  return taken;
};

/** Calls `onResize` as the box a bar fits in changes its size; `boxOf` finds it from the bar. Both keep their identity. */
export const useBoxResize = <Bar extends HTMLElement>(
  bar: React.RefObject<Bar | null>,
  boxOf: (bar: Bar) => Element | null,
  onResize: () => void,
): void => {
  useEffect(() => {
    const box = bar.current === null ? null : boxOf(bar.current);
    if (box === null || typeof ResizeObserver === 'undefined') return undefined;
    const watch = new ResizeObserver(() => {
      onResize();
    });
    watch.observe(box);
    return (): void => {
      watch.disconnect();
    };
  }, [bar, boxOf, onResize]);
};
