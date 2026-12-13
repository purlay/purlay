/**
 * A drag of a Calendar chip or a tray row onto a day (D-406), by the pointer: a copy of what is held follows it, the day under it
 * is marked, and the drop says which day that was. Written against the page and not the React tree, so a move of the pointer
 * is not a draw: the days are `[data-calendar-day="<number>"]`, and the mark is `data-drop` on the one the pointer is over.
 * Escape gives the drag up. A press that did not move 4px is a click, and is left to the click.
 */

import { lengthPx } from '@purlay/tokens';

/** How far the pointer goes before a press is a drag. */
const DRAG_FROM_PX = lengthPx['space-1'];
/** The held copy is never wider than this: a long span would cover the days it is dropped on. */
const LIFT_MAX_PX = lengthPx['size-calendar-lift'];

export const DAY_ATTRIBUTE = 'data-calendar-day';

/** The day under a point of the page, or `null` where none is. */
const dayAtPoint = (x: number, y: number): number | null => {
  // Every element under the point, nearest first: a chip drawn across several days is the nearest over the days after its own,
  // and the day under it is the one the pointer is over.
  for (const element of document.elementsFromPoint(x, y)) {
    const day = element.getAttribute(DAY_ATTRIBUTE);
    if (day !== null) return Number(day);
  }
  return null;
};

export interface DayDrag {
  /** The element held: it is copied, and stays where it is, dimmed, while the copy is carried. */
  readonly element: HTMLElement;
  readonly event: PointerEvent;
  /** The day the drag was taken from, `null` where it was taken from the tray. */
  readonly from: number | null;
  /** The pointer let go: over a day, or over none. Not called for a press that never became a drag. */
  readonly onDrop: (day: number | null, from: number | null) => void;
  readonly onCancel: () => void;
}

/** Starts a drag; the returned function ends it where it stands, as an unmount does. */
export const startDayDrag = ({ element, event, from, onDrop, onCancel }: DayDrag): (() => void) => {
  const start = { x: event.clientX, y: event.clientY };
  const pressedAt = dayAtPoint(start.x, start.y);
  const grabbed = from ?? pressedAt;
  let lift: HTMLElement | null = null;
  let marked: Element | null = null;
  const offset = { x: 0, y: 0 };

  const mark = (day: number | null): void => {
    const next =
      day === null ? null : document.querySelector(`[${DAY_ATTRIBUTE}="${String(day)}"]`);
    if (next === marked) return;
    marked?.removeAttribute('data-drop');
    next?.setAttribute('data-drop', '');
    marked = next;
  };
  const carry = (x: number, y: number): void => {
    if (lift === null) return;
    lift.style.left = `${String(x - offset.x)}px`;
    lift.style.top = `${String(y - offset.y)}px`;
  };
  const finish = (): void => {
    document.removeEventListener('pointermove', move);
    document.removeEventListener('pointerup', up);
    document.removeEventListener('pointercancel', cancel);
    document.removeEventListener('keydown', key, true);
    mark(null);
    lift?.remove();
    if (lift !== null) element.style.opacity = '';
    lift = null;
  };
  const move = (moved: PointerEvent): void => {
    if (lift === null) {
      if (Math.hypot(moved.clientX - start.x, moved.clientY - start.y) < DRAG_FROM_PX) return;
      const box = element.getBoundingClientRect();
      lift = element.cloneNode(true) as HTMLElement;
      lift.removeAttribute('id');
      // The page's tokens, written out for the compiler to find: a shadow and the popover layer.
      lift.classList.add('shadow-lift', 'z-popover');
      Object.assign(lift.style, {
        position: 'fixed',
        width: `${String(Math.min(box.width, LIFT_MAX_PX))}px`,
        left: `${String(box.left)}px`,
        top: `${String(box.top)}px`,
        pointerEvents: 'none',
        margin: '0',
        transform: 'none',
      });
      lift.setAttribute('aria-hidden', 'true');
      offset.x = Math.min(start.x - box.left, LIFT_MAX_PX / 2);
      offset.y = start.y - box.top;
      document.body.appendChild(lift);
      element.style.opacity = '0.35';
    }
    carry(moved.clientX, moved.clientY);
    mark(dayAtPoint(moved.clientX, moved.clientY));
  };
  // A drag that ends over its chip would be taken as a click on it: the one click that follows the release is let go.
  const swallowClick = (): void => {
    const stop = (click: Event): void => {
      click.stopPropagation();
      click.preventDefault();
    };
    document.addEventListener('click', stop, { capture: true, once: true });
    setTimeout(() => {
      document.removeEventListener('click', stop, { capture: true });
    }, 0);
  };
  const up = (released: PointerEvent): void => {
    const dragged = lift !== null;
    finish();
    if (!dragged) return;
    swallowClick();
    onDrop(dayAtPoint(released.clientX, released.clientY), grabbed);
  };
  const cancel = (): void => {
    const dragged = lift !== null;
    finish();
    if (dragged) onCancel();
  };
  const key = (pressed: KeyboardEvent): void => {
    if (pressed.key !== 'Escape') return;
    pressed.stopPropagation();
    cancel();
  };
  document.addEventListener('pointermove', move);
  document.addEventListener('pointerup', up);
  document.addEventListener('pointercancel', cancel);
  document.addEventListener('keydown', key, true);
  return finish;
};
