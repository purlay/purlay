/**
 * What a pointer does to the List's head row besides carrying a head (`column-head.tsx`): a grip pressed resizes its column
 * (D-440), and a finger's click does what lies where the finger was (#2245). The two are one because a finger's grip lies over
 * a neighbour's name: a press on it within the drag's slop is no resize but that neighbour's tap.
 */
import type { SortKey } from '@purlay/types';
import { useRef } from 'react';
import { DRAG_SLOP } from './list-drag';
import { draggedWidth, gripOf, withWidth, type ColumnWidths, type OwnWidths } from './list-columns';
import { sortKeyOfColumn } from './sort-chain';

export interface HeadGripInput {
  readonly drawn: readonly string[];
  readonly frame: number;
  readonly own: OwnWidths;
  readonly headOf: (key: string) => HTMLElement | null;
  readonly openMenu: (head: HTMLElement, key: string) => void;
  readonly onSortHead: ((key: SortKey, add: boolean) => void) | undefined;
  /** Ends a width mode under way, keeping what it says, before a drag reads the widths. */
  readonly keepWidthMode: () => void;
  readonly widthsNow: () => ColumnWidths;
  /** Writes widths to the frame alone: no row is drawn again. */
  readonly drawWidths: (widths: ColumnWidths) => void;
  /** Gives the view the width a drag ended on. */
  readonly keepWidth: (key: string, from: number, width: number) => void;
  /** Takes away the listeners of the drag under way. */
  readonly stopDrag: React.RefObject<(() => void) | null>;
  /** Set where the click that follows is no sort. */
  readonly swallowClick: React.RefObject<boolean>;
}

export interface HeadGrip {
  /** A grip pressed: the width follows the pointer on the frame alone, and is the view's once let go. */
  readonly startResize: (event: React.PointerEvent<HTMLElement>, key: string) => void;
  /** The handlers a head captures its presses and clicks with. */
  readonly capture: (key: string) => {
    readonly onPointerDownCapture: (event: React.PointerEvent<HTMLElement>) => void;
    readonly onPointerCancelCapture: () => void;
    readonly onClickCapture: (event: React.MouseEvent<HTMLElement>) => void;
  };
}

export const useHeadGrip = ({
  drawn,
  frame,
  own,
  headOf,
  openMenu,
  onSortHead,
  keepWidthMode,
  widthsNow,
  drawWidths,
  keepWidth,
  stopDrag,
  swallowClick,
}: HeadGripInput): HeadGrip => {
  /** Where a finger or a pen last pressed the head row, until its click. */
  const fingerPress = useRef<number | null>(null);

  /**
   * A browser moves a tap, its events' targets too, to what answers near it, and a column's grip lies over its neighbour: the
   * point alone is the finger's. So a click that reaches another column, a grip, or the wrong one of the menu's button and
   * the rest is stopped, and the column under the point opens its menu where the point is on its button, and else sorts.
   */
  const redirectTap = (event: React.MouseEvent, reached: string, x: number): void => {
    const covers = (element: Element | null | undefined): boolean => {
      const box = element?.getBoundingClientRect();
      return box !== undefined && x >= box.left && x < box.right;
    };
    const under = drawn.find((key) => covers(headOf(key)));
    if (under === undefined || !(event.target instanceof Element)) return;
    const head = headOf(under);
    const onButton = covers(head?.querySelector('[data-head-menu]'));
    const toButton = event.target.closest('[data-head-menu]') !== null;
    const toGrip = event.target.closest('[data-grip]') !== null;
    if (under === reached && !toGrip && toButton === onButton) return;
    event.stopPropagation();
    if (onButton) {
      if (head !== null) openMenu(head, under);
      return;
    }
    const sortKey = sortKeyOfColumn(under);
    if (sortKey !== undefined) onSortHead?.(sortKey, false);
  };

  const startResize = (event: React.PointerEvent<HTMLElement>, key: string): void => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    stopDrag.current?.();
    keepWidthMode();
    // Read once the width mode has kept its width: the drag works from the columns as they now are.
    const widths = widthsNow();
    const grip = gripOf(drawn, widths, frame, key, own);
    if (grip === null) return;
    const held = event.currentTarget;
    held.setPointerCapture(event.pointerId);
    held.setAttribute('data-resizing', '');
    const x = event.clientX;
    let width = grip.from;
    // A finger or a pen within the drag's slop is still tapping: nothing resizes, and its click is the head's.
    let slop = event.pointerType === 'touch' || event.pointerType === 'pen' ? DRAG_SLOP : 0;
    const move = (moved: PointerEvent): void => {
      if (Math.abs(moved.clientX - x) < slop) return;
      // Past it, a drag: whatever click still follows sorts nothing.
      if (slop > 0) swallowClick.current = true;
      slop = 0;
      const next = draggedWidth(grip, moved.clientX - x);
      if (next === width) return;
      width = next;
      drawWidths(withWidth(widths, key, next, own));
    };
    const stop = (): void => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', letGo);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', escape, true);
      held.removeAttribute('data-resizing');
      stopDrag.current = null;
    };
    const letGo = (): void => {
      stop();
      // Wherever the browser sends the click that ends it, the head's capture swallows it: a resize is no sort.
      if (width !== grip.from) swallowClick.current = true;
      keepWidth(key, grip.from, width);
    };
    const cancel = (): void => {
      stop();
      drawWidths(widths);
    };
    const escape = (pressed: KeyboardEvent): void => {
      if (pressed.key !== 'Escape') return;
      // Escape puts the width back and goes no further: the List's chosen rows and the panel keep theirs.
      pressed.preventDefault();
      pressed.stopPropagation();
      cancel();
    };
    stopDrag.current = cancel;
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', letGo);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', escape, true);
  };

  return {
    startResize,
    capture: (key) => ({
      onPointerDownCapture: (event: React.PointerEvent<HTMLElement>): void => {
        swallowClick.current = false;
        fingerPress.current =
          event.pointerType === 'touch' || event.pointerType === 'pen' ? event.clientX : null;
      },
      onPointerCancelCapture: (): void => {
        fingerPress.current = null;
      },
      onClickCapture: (event: React.MouseEvent<HTMLElement>): void => {
        const press = fingerPress.current;
        fingerPress.current = null;
        if (swallowClick.current) {
          swallowClick.current = false;
          event.stopPropagation();
          return;
        }
        // A key's or a program's click (no press counted) is its own head's: a press that ended with no click moves none.
        if (press !== null && event.detail > 0) redirectTap(event, key, press);
      },
    }),
  };
};
