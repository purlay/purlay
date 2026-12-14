/**
 * A drag of a Timeline bar to other days (D-408), by the pointer: the bar follows it a whole day at a time and the drop says how
 * many days it moved. Written against the page and not the React tree, so a move of the pointer is not a draw: the bar's own
 * margin is the offset and `data-dragging` marks it. Escape gives the drag up. A press that did not move 4px is a click, and
 * is left to the click; one that did is not, or the bar would open its panel as it is let go.
 */
import { lengthPx } from '@purlay/tokens';

/** How far the pointer goes before a press is a drag. */
const DRAG_FROM_PX = lengthPx['space-1'];

/** The whole days a pointer moved `distance` px is: the bar sits on a day, never between two. */
export const daysDragged = (distance: number, dayWidth: number): number => {
  const days = Math.round(distance / dayWidth);
  // `Math.round` of a small negative is -0.
  return days === 0 ? 0 : days;
};

export interface BarDrag {
  /** The bar held: it moves where it is, and the days are written only once it is let go. */
  readonly element: HTMLElement;
  readonly event: PointerEvent;
  /** The width of a day as the bar is drawn. */
  readonly dayWidth: number;
  /** The press became a drag. */
  readonly onStart: () => void;
  /** The pointer let go on other days than it was pressed on: how many days, before (negative) or after. Not called for a drag put back. */
  readonly onDrop: (days: number) => void;
}

/** Starts a drag; the returned function ends it where it stands, as an unmount does. */
export const startBarDrag = ({
  element,
  event,
  dayWidth,
  onStart,
  onDrop,
}: BarDrag): (() => void) => {
  const from = event.clientX;
  let dragging = false;
  let days = 0;

  const show = (count: number): void => {
    element.style.marginLeft = count === 0 ? '' : `${String(count * dayWidth)}px`;
  };
  const move = (next: PointerEvent): void => {
    const distance = next.clientX - from;
    if (!dragging) {
      if (Math.abs(distance) < DRAG_FROM_PX) return;
      dragging = true;
      element.setAttribute('data-dragging', '');
      // A drag across the rows would select the words it passes.
      document.body.style.userSelect = 'none';
      onStart();
    }
    days = daysDragged(distance, dayWidth);
    show(days);
  };
  const end = (drop: boolean): void => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', cancel);
    window.removeEventListener('keydown', key, true);
    if (!dragging) return;
    show(0);
    element.removeAttribute('data-dragging');
    document.body.style.userSelect = '';
    // The click that follows a let-go over the same bar is not a press on it.
    const swallow = (click: Event): void => {
      click.stopPropagation();
    };
    window.addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => {
      window.removeEventListener('click', swallow, true);
    }, 0);
    if (drop && days !== 0) onDrop(days);
  };
  const up = (): void => {
    end(true);
  };
  const cancel = (): void => {
    end(false);
  };
  const key = (pressed: KeyboardEvent): void => {
    if (pressed.key !== 'Escape' || !dragging) return;
    pressed.preventDefault();
    pressed.stopPropagation();
    end(false);
  };

  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', cancel);
  window.addEventListener('keydown', key, true);
  return (): void => {
    end(false);
  };
};
