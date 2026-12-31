/**
 * A head of the List carried among the others (D-440): past a few pixels it follows the pointer, a line stands where it would
 * land, and it lands there when let go; Escape puts it back. Everything read while it is carried is read of the columns as they
 * are then, since a column can go meanwhile (a field somebody else deleted): the carried one gone, nothing is carried on; another
 * gone, the line stands anew.
 */
import { useEffect, useRef, useState } from 'react';
import { DRAG_SLOP } from './list-drag';
import { edgePull, useEdgeScroll, type Carried } from './use-edge-scroll';

/** A head being carried: its column and the gap among the shown columns past Item it would land in (`0`: before the first). */
export interface Carry extends Carried {
  readonly key: string;
  readonly gap: number;
}

export interface HeadCarryInput {
  /** The shown columns past Item, in order, as last drawn. */
  readonly shown: readonly string[];
  /** How much of the grid's start edge the pinned columns stand over: what lies under them is scrolled to from there. */
  readonly pinnedWidth: number;
  readonly headOf: (key: string) => HTMLElement | null;
  /** Puts the column at a place among the shown ones past Item, counted without it. */
  readonly place: (key: string, at: number) => void;
  /** Takes away the listeners of the drag under way. */
  readonly stopDrag: React.RefObject<(() => void) | null>;
  /** Set where the click that follows is no sort. */
  readonly swallowClick: React.RefObject<boolean>;
}

export const useHeadCarry = (
  input: HeadCarryInput,
): {
  readonly carry: Carry | null;
  /** A head pressed. */
  readonly startCarry: (event: React.PointerEvent<HTMLElement>, key: string) => void;
} => {
  const { shown, stopDrag, swallowClick } = input;
  const [carry, setCarry] = useState<Carry | null>(null);
  // Read by a drag's listeners, which outlive the render that set them up.
  const latest = useRef(input);
  latest.current = input;
  /** The grid, which scrolls sideways under a head held by one of its edges. */
  const grid = useRef<HTMLElement | null>(null);
  /** Where the pointer was last, drawn or not: a frame's scroll asked of the state would put back the place before it. */
  const pointer = useRef({ x: 0, y: 0 });

  /** The gap among the shown columns past Item that `x` is nearest: before the first head whose middle is past it. */
  const gapAt = (x: number): number => {
    const { shown: columns, headOf } = latest.current;
    const at = columns.findIndex((key) => {
      const box = headOf(key)?.getBoundingClientRect();
      return box !== undefined && x < box.left + box.width / 2;
    });
    return at === -1 ? columns.length : at;
  };
  const pullsAt = (x: number): boolean => {
    const box = grid.current?.getBoundingClientRect();
    return box !== undefined && edgePull(x, box.left + latest.current.pinnedWidth, box.right) !== 0;
  };
  /** Drawn again only where the line moves or an edge pulls: most of a pointer's moves change neither. */
  const follow = (): void => {
    const at = pointer.current;
    const gap = gapAt(at.x);
    const pulls = pullsAt(at.x);
    setCarry((was) =>
      was === null || (was.gap === gap && !pulls && !pullsAt(was.x)) ? was : { ...was, ...at, gap },
    );
  };
  useEdgeScroll(grid, carry, follow, { startInset: input.pinnedWidth });
  // The columns changed under a carried head: let go where it is gone, its line drawn anew where another is.
  const columns = shown.join();
  useEffect(() => {
    if (carry === null) return;
    if (shown.includes(carry.key)) follow();
    else stopDrag.current?.();
  }, [columns]);

  const startCarry = (event: React.PointerEvent<HTMLElement>, key: string): void => {
    if (event.button !== 0 || event.pointerType === 'touch') return;
    if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return;
    if (!shown.includes(key)) return;
    stopDrag.current?.();
    const head = event.currentTarget;
    const { pointerId, clientX: fromX, clientY: fromY } = event;
    let carried = false;
    const move = (moved: PointerEvent): void => {
      const { clientX: x, clientY: y } = moved;
      pointer.current = { x, y };
      if (carried) {
        follow();
        return;
      }
      if (Math.hypot(x - fromX, y - fromY) < DRAG_SLOP) return;
      carried = true;
      head.setPointerCapture(pointerId);
      grid.current = head.closest<HTMLElement>('[role="treegrid"]');
      setCarry({ key, x, y, fromX, fromY, gap: gapAt(x) });
    };
    const stop = (): void => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', letGo);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', escape, true);
      stopDrag.current = null;
      setCarry(null);
    };
    const letGo = (ended: PointerEvent): void => {
      // Where the pointer is now, which the last move may not have told (#1952).
      pointer.current = { x: ended.clientX, y: ended.clientY };
      stop();
      if (!carried) return;
      swallowClick.current = true;
      const from = latest.current.shown.indexOf(key);
      if (from === -1) return;
      const gap = gapAt(pointer.current.x);
      latest.current.place(key, gap > from ? gap - 1 : gap);
    };
    const cancel = (): void => {
      if (carried) swallowClick.current = true;
      stop();
    };
    const escape = (pressed: KeyboardEvent): void => {
      if (pressed.key !== 'Escape' || !carried) return;
      pressed.preventDefault();
      pressed.stopPropagation();
      cancel();
    };
    stopDrag.current = stop;
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', letGo);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', escape, true);
  };

  return { carry, startCarry };
};
