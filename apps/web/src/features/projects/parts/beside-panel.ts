/**
 * The room the open item panel leaves the bar for chosen rows (`selection-bar.tsx`): the panel lies over the page's right side, so
 * the bar stands in what is still seen of its list. It does not go there under a mouse at rest: the press that opened the panel
 * was on a row, and a second one at the same place would be on the bar.
 */
import { useCallback, useEffect, useRef } from 'react';
import { lengthPx } from '@purlay/tokens';

/** How much of the list, from its left, the panel leaves. By the panel's width, not its box, which slides in. */
export const roomBesidePanel = (list: Element): number => {
  const panelLeft = document.documentElement.clientWidth - lengthPx['size-item-panel'];
  const listLeft = list.getBoundingClientRect().left + list.clientLeft;
  return Math.max(0, Math.min(list.clientWidth, panelLeft - listLeft));
};

interface Point {
  readonly x: number;
  readonly y: number;
}

/**
 * Where the mouse rests, for as long as the bar is drawn: `isIn` says whether that is in a box, and calls `onMoved` once when it
 * has moved from there or the keys are used instead. A finger rests nowhere.
 */
export const useRestingMouse = (
  onMoved: () => void,
): { readonly isIn: (box: DOMRect) => boolean } => {
  const rest = useRef<Point | null>(null);
  const isWaited = useRef(false);
  const latest = useRef(onMoved);
  latest.current = onMoved;
  useEffect(() => {
    const goTo = (next: Point | null): void => {
      const was = rest.current;
      rest.current = next;
      // A browser tells of a move too where only the page under the mouse has changed.
      if (!isWaited.current || (was !== null && was.x === next?.x && was.y === next.y)) return;
      isWaited.current = false;
      latest.current();
    };
    const pointed = (event: PointerEvent): void => {
      goTo(event.pointerType === 'touch' ? null : { x: event.clientX, y: event.clientY });
    };
    const keyed = (): void => {
      goTo(null);
    };
    document.addEventListener('pointermove', pointed, true);
    document.addEventListener('pointerdown', pointed, true);
    document.addEventListener('keydown', keyed, true);
    return (): void => {
      document.removeEventListener('pointermove', pointed, true);
      document.removeEventListener('pointerdown', pointed, true);
      document.removeEventListener('keydown', keyed, true);
    };
  }, []);
  const isIn = useCallback((box: DOMRect): boolean => {
    const at = rest.current;
    isWaited.current =
      at !== null && at.x >= box.left && at.x <= box.right && at.y >= box.top && at.y <= box.bottom;
    return isWaited.current;
  }, []);
  return { isIn };
};
