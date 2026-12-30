/** A dialog's own foot, pinned while the dialog scrolls under it: what the keyboard reaches is kept clear of it. */
import { pointerDrives } from './input-modality';
import { CLEAR_PX } from './window-foot';

/**
 * The `ref` of a dialog's foot that stays in reach while the dialog scrolls under it: the browser scrolls what the keyboard
 * reaches clear of the foot, by as much as the foot is high now, and not under it (WCAG 2.4.11). A focus that was moved without
 * scrolling, as a dialog does when it opens and when Tab goes round, is scrolled to here.
 */
export const roomOverFoot = (foot: HTMLElement | null): (() => void) | undefined => {
  const dialog = foot?.closest<HTMLElement>('[role="dialog"]') ?? null;
  if (foot === null || dialog === null) return undefined;
  const measure = (): void => {
    const pinned = getComputedStyle(foot).position === 'sticky';
    dialog.style.scrollPaddingBottom = pinned ? `${String(foot.offsetHeight + CLEAR_PX)}px` : '';
  };
  let pressed = false;
  const press = (): void => {
    pressed = true;
  };
  const release = (): void => {
    pressed = false;
  };
  const uncover = (): void => {
    const focused = document.activeElement;
    // What a pointer pressed is not moved from under it: a text field is `:focus-visible` then too.
    if (pressed || pointerDrives()) return;
    if (focused === null || !dialog.contains(focused) || !focused.matches(':focus-visible')) return;
    if (foot.contains(focused) || dialog.style.scrollPaddingBottom === '') return;
    if (focused.getBoundingClientRect().bottom > foot.getBoundingClientRect().top)
      focused.scrollIntoView({ block: 'nearest' });
  };
  const read = (): void => {
    measure();
    uncover();
  };
  measure();
  const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(read);
  observer?.observe(foot);
  window.addEventListener('resize', read);
  dialog.addEventListener('focusin', uncover);
  document.addEventListener('pointerdown', press, true);
  document.addEventListener('pointerup', release, true);
  document.addEventListener('pointercancel', release, true);
  return (): void => {
    observer?.disconnect();
    window.removeEventListener('resize', read);
    dialog.removeEventListener('focusin', uncover);
    document.removeEventListener('pointerdown', press, true);
    document.removeEventListener('pointerup', release, true);
    document.removeEventListener('pointercancel', release, true);
  };
};
