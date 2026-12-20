/**
 * A click on the view's empty space closes the item panel beside it (as Asana's and Linear's do), and only there: a row or a
 * card opens its own item in the panel instead, a control does its own thing, and a menu, a list or a dialog — in a layer of
 * its own, outside the view — keeps the panel. A click while a field outside the panel is being typed in (a view's add line)
 * is that field's: it ends the typing, and the next click on the space closes the panel. One click never does both.
 */
import { useEffect, useRef } from 'react';
import { DRAFT_ROW } from '../../ui/grid-focus';
import { typingAt } from './keys';

/**
 * What a click lands on that is an item's own, not the view's space: an item's row or card, a sub-item's line. A stage's
 * heading row (`data-stage-row`) is the view's space away from its controls: a click there does nothing else (audit F5), and
 * so does a row that is no item (the List's head row, a spacer).
 */
const ITEM_PLACES = '[data-item-row], [data-item-id], [data-board-card], [data-sub-item]';
const SPACE_ROWS = '[data-stage-row], [role="row"]:has([role="columnheader"])';

/** What answers a click by itself. */
const CONTROLS =
  'a, button, input, textarea, select, label, summary, [role="button"], [role="link"], [role="checkbox"], [role="menuitem"], [role="option"], [role="tab"], [contenteditable="true"]';

/** A layer open over the page that takes a click outside it as its own dismissal. */
const OPEN_LAYERS = '[role="menu"], [role="listbox"], [data-radix-popper-content-wrapper]';

/** Whether a press on `target` is on the project view's empty space, outside `panel`. */
const onEmptySpace = (target: EventTarget | null, panel: Element): boolean => {
  if (!(target instanceof Element) || panel.contains(target)) return false;
  if (target.closest('[data-screen="project"]') === null) return false;
  const place = target.closest(ITEM_PLACES);
  const itemPlace = place !== null && !place.matches(SPACE_ROWS);
  return !itemPlace && target.closest(CONTROLS) === null;
};

/**
 * A view's add line is open (the List's draft row marks its form `data-draft-row`), or another field outside the panel is
 * being typed in: the press commits or ends that, not the panel.
 */
const busyOutside = (panel: Element): boolean => {
  if (document.querySelector(`[${DRAFT_ROW}]`) !== null) return true;
  const held = document.activeElement;
  return held !== null && !panel.contains(held) && typingAt(held);
};

/**
 * Closes the panel on a click on the view's empty space. Decided as the press begins, before it moves the focus (a field it
 * ends is still the focused one then), and done on its click, so a press dragged off to somewhere else closes nothing.
 */
export const useCloseOnEmptySpace = (
  panel: React.RefObject<HTMLElement | null>,
  enabled: boolean,
  close: () => void,
): void => {
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    if (!enabled) return;
    let pressed: EventTarget | null = null;
    const onPointerDown = (event: PointerEvent): void => {
      const element = panel.current;
      pressed =
        element !== null &&
        event.button === 0 &&
        onEmptySpace(event.target, element) &&
        !busyOutside(element) &&
        document.querySelector(OPEN_LAYERS) === null
          ? event.target
          : null;
    };
    const onClick = (event: MouseEvent): void => {
      const element = panel.current;
      const ours = pressed !== null && event.target === pressed;
      pressed = null;
      if (ours && element !== null && onEmptySpace(event.target, element)) latest.current();
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('click', onClick);
    return (): void => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('click', onClick);
    };
  }, [panel, enabled]);
};
