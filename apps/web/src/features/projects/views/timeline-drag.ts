/**
 * A drag of a Timeline bar to other days (D-408), or of one of its edges to make it longer or shorter (D-412), by the pointer: the
 * bar follows it a whole day at a time and the drop says how many days it moved. Written against the page and not the React tree,
 * so a move of the pointer is not a draw: the bar's own margin is the offset, `--bar-grow` what an edge adds to its width, and
 * `data-dragging` (`data-resizing`, with the edge) marks it. Escape gives the drag up. A press that did not move 4px is a click, and is left to the click; one that
 * did is not, or the bar would open its panel as it is let go.
 */
import { lengthPx } from '@purlay/tokens';
import type { BarEdge } from './timeline-keys';

/** How far the pointer goes before a press is a drag. */
const DRAG_FROM_PX = lengthPx['space-1'];
/** How far above the bar the chip of a resize stands. */
const CHIP_GAP_PX = lengthPx['space-1'];
/** The chip that says a resize's days: the tooltip's slip, held over the edge, never in the pointer's way. */
const CHIP_CLASSES =
  'work-type pointer-events-none fixed z-popover -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-chip bg-toast-bg px-2 py-1 text-fine text-toast-ink tabular-nums';

/** The whole days a pointer moved `distance` px is: the bar sits on a day, never between two. */
export const daysDragged = (distance: number, dayWidth: number): number => {
  const days = Math.round(distance / dayWidth);
  // `Math.round` of a small negative is -0.
  return days === 0 ? 0 : days;
};

/** The days an edge is dragged, stopped a day short of the other edge: a bar is never shorter than one day. */
const edgeDays = (days: number, side: BarEdge, length: number): number =>
  side === 'start' ? Math.min(days, length - 1) : Math.max(days, 1 - length);

interface BarResize {
  readonly side: BarEdge;
  /** The bar's days, from start to due. */
  readonly length: number;
  /** What the chip over the edge says for a resize of this many days. */
  readonly describe: (days: number) => string;
  /** The part of the page the days are seen in: the chip stays inside it when the edge goes out of sight. */
  readonly lane: () => { readonly left: number; readonly right: number };
}

export interface BarDrag {
  /** The bar held: it moves where it is, and the days are written only once it is let go. */
  readonly element: HTMLElement;
  readonly event: PointerEvent;
  /** The width of a day as the bar is drawn. */
  readonly dayWidth: number;
  /** One edge is held, not the whole bar: only that end moves. */
  readonly resize?: BarResize;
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
  resize,
  onStart,
  onDrop,
}: BarDrag): (() => void) => {
  const from = event.clientX;
  let dragging = false;
  let days = 0;
  let chip: HTMLElement | null = null;

  const show = (count: number): void => {
    const shift = count * dayWidth;
    const side = resize?.side;
    element.style.marginLeft = count === 0 || side === 'end' ? '' : `${String(shift)}px`;
    if (side === undefined) return;
    if (count === 0) element.style.removeProperty('--bar-grow');
    else element.style.setProperty('--bar-grow', `${String(side === 'start' ? -shift : shift)}px`);
    if (chip === null) return;
    chip.textContent = resize?.describe(count) ?? '';
    const box = element.getBoundingClientRect();
    const lane = resize?.lane();
    const half = chip.offsetWidth / 2;
    const at = side === 'start' ? box.left : box.right;
    const x = lane === undefined ? at : Math.max(lane.left + half, Math.min(at, lane.right - half));
    chip.style.left = `${String(x)}px`;
    chip.style.top = `${String(box.top - CHIP_GAP_PX)}px`;
  };
  const move = (next: PointerEvent): void => {
    const distance = next.clientX - from;
    if (!dragging) {
      if (Math.abs(distance) < DRAG_FROM_PX) return;
      dragging = true;
      element.setAttribute(
        resize === undefined ? 'data-dragging' : 'data-resizing',
        resize?.side ?? '',
      );
      // A drag across the rows would select the words it passes; a held edge keeps its cursor off the bar too.
      document.body.style.userSelect = 'none';
      if (resize !== undefined) {
        document.body.style.cursor = 'col-resize';
        chip = document.createElement('span');
        chip.setAttribute('aria-hidden', 'true');
        chip.setAttribute('data-timeline-resize', '');
        chip.className = CHIP_CLASSES;
        document.body.append(chip);
      }
      onStart();
    }
    const dragged = daysDragged(distance, dayWidth);
    days = resize === undefined ? dragged : edgeDays(dragged, resize.side, resize.length);
    show(days);
  };
  const end = (drop: boolean): void => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', cancel);
    window.removeEventListener('keydown', key, true);
    if (!dragging) return;
    show(0);
    chip?.remove();
    element.removeAttribute(resize === undefined ? 'data-dragging' : 'data-resizing');
    document.body.style.userSelect = '';
    document.body.style.cursor = '';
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
