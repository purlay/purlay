/**
 * A control the keyboard reaches inside a sideways scroller, brought whole into view with its ring (WCAG 2.4.11, the owner's
 * "nothing clipped"). A browser leaves a control that is already partly in view where it is, so a focused chip or tab could sit
 * cut at the scroller's edge; this scrolls just far enough. A pointer's focus is left alone: the person sees where they clicked.
 */

/** How far the scroller must move so `control`, its ring included, lies inside `edge`; 0 when it already does. */
export const overshoot = (
  edge: { readonly left: number; readonly right: number },
  box: { readonly left: number; readonly right: number },
  ring: number,
): number => {
  if (box.right + ring > edge.right) return box.right + ring - edge.right;
  if (box.left - ring < edge.left) return box.left - ring - edge.left;
  return 0;
};

/**
 * Scrolls `scroller` so the focused `control` shows whole. `fadeRight` is the width of a fade over the scroller's right end, in
 * px: a control under it is dimmed, so it counts as out of view. At once under reduced motion.
 */
export const revealFocused = (
  scroller: HTMLElement,
  control: EventTarget,
  { fadeRight = 0 }: { readonly fadeRight?: number } = {},
): void => {
  if (!(control instanceof HTMLElement) || !control.matches(':focus-visible')) return;
  const look = getComputedStyle(control);
  const ring = Math.max(0, parseFloat(look.outlineWidth) + parseFloat(look.outlineOffset) || 0);
  const edge = scroller.getBoundingClientRect();
  const past = overshoot(
    { left: edge.left, right: edge.right - fadeRight },
    control.getBoundingClientRect(),
    ring,
  );
  if (past === 0) return;
  const reduced =
    typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  scroller.scrollBy({
    left: past > 0 ? Math.ceil(past) : Math.floor(past),
    behavior: reduced ? 'auto' : 'smooth',
  });
};
