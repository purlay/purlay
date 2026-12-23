/**
 * A row of tabs wider than a phone (a project's views, a Chat list's parts): it slides sideways, the chosen tab is brought to its
 * middle, and an edge fades while more waits past it (`view-strip`). Each tab keeps its whole words.
 */
import { useCallback, useLayoutEffect } from 'react';

/** How near its end a scrolled strip counts as at its end, so a rounding pixel draws no fade. */
const EDGE_PX = 2;

/**
 * Keeps `strip` so, for its `chosen` tab (a selector) and for the `tabs` in it, and again as the strip's room or
 * that tab's width changes (a window turned, a typeface that came late); the answer goes on the strip's `onScroll`. A strip
 * with room for all its tabs is left as it is.
 */
export const useSlidingStrip = (
  strip: React.RefObject<HTMLElement | null>,
  chosen: string,
  tabs: unknown,
): (() => void) => {
  const edges = useCallback((): void => {
    const row = strip.current;
    if (row === null) return;
    const more = row.scrollWidth - row.clientWidth;
    row.toggleAttribute('data-more-start', more > 0 && row.scrollLeft > EDGE_PX);
    row.toggleAttribute('data-more-end', more > 0 && row.scrollLeft < more - EDGE_PX);
  }, [strip]);
  useLayoutEffect(() => {
    const row = strip.current;
    if (row === null) return;
    const tab = row.querySelector<HTMLElement>(chosen);
    const centre = (): void => {
      if (tab !== null && row.scrollWidth > row.clientWidth)
        row.scrollLeft = tab.offsetLeft - (row.clientWidth - tab.offsetWidth) / 2;
      edges();
    };
    centre();
    const observer = new ResizeObserver(centre);
    observer.observe(row);
    if (tab !== null) observer.observe(tab);
    return (): void => {
      observer.disconnect();
    };
  }, [strip, chosen, edges, tabs]);
  return edges;
};
