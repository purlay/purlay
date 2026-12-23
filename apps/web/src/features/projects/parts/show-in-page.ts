/**
 * A page that scrolls (`WorkPage`'s `floored`) holds its view in a box that may stand past the window's foot, while the view
 * scrolls only within that box (#1875, D-492): what the keys, a drag or a choice reaches is brought into the page first.
 */

/** On the scroller of a page that scrolls: `{...SCROLLING_PAGE}`. */
export const SCROLLING_PAGE = { 'data-page-scrolls': '' } as const;

/** Brings `element` into a page that scrolls. A page that clips has no way back, so there nothing moves. */
export const showInPage = (element: Element | null | undefined): void => {
  if (element?.closest('[data-page-scrolls]') != null) element.scrollIntoView({ block: 'nearest' });
};
