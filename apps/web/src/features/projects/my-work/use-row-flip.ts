/** The rows move by FLIP when the data changes under them: their boxes are read before the change is drawn. */
import { useLayoutEffect, useRef } from 'react';
import { captureBoxes, layoutMotion, playFlip, type Boxes } from '../../../ui/flip';
import type { MyWorkRead } from './my-work-read';

export interface RowFlip {
  /** Each item row's moving element, by item. */
  readonly inner: React.RefObject<Map<string, HTMLElement>>;
  /** The data as it is drawn now. */
  readonly drawnData: React.RefObject<MyWorkRead>;
  /** A row that arrives from where its carried copy was let go. */
  readonly arriving: React.RefObject<{ readonly itemId: string; readonly box: DOMRect } | null>;
}

export const useRowFlip = (data: MyWorkRead, reduced: boolean): RowFlip => {
  const inner = useRef(new Map<string, HTMLElement>());
  const flip = useRef<Boxes | null>(null);
  const arriving = useRef<{ readonly itemId: string; readonly box: DOMRect } | null>(null);
  const drawnData = useRef(data);
  if (drawnData.current !== data) {
    drawnData.current = data;
    const boxes = new Map(captureBoxes(inner.current.values()));
    const from = arriving.current;
    const element = from === null ? undefined : inner.current.get(from.itemId);
    if (from !== null && element !== undefined) boxes.set(element, from.box);
    arriving.current = null;
    flip.current = boxes;
  }
  useLayoutEffect(() => {
    const boxes = flip.current;
    flip.current = null;
    if (boxes !== null) playFlip(boxes, layoutMotion(reduced));
  });
  return { inner, drawnData, arriving };
};
