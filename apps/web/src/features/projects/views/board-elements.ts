/** What the Board has drawn, by key: what its parts measure, focus and scroll to. */
import { useMemo, useRef } from 'react';
import type { WindowedRowsHandle } from '../../../ui/windowed-rows';

export interface BoardElements {
  /** The board's sideways scroller: a card the keyboard reaches partly past its edge is brought whole into it (r5 M1). */
  readonly board: React.RefObject<HTMLDivElement | null>;
  /** Each column's outer element, a section or its strip: where a card is let go, and what slides as another column folds. */
  readonly columns: React.RefObject<Map<string, HTMLElement>>;
  /** Each card, by its item. */
  readonly cards: React.RefObject<Map<string, HTMLElement>>;
  /** The button of each band's head, by its fold (D-542). */
  readonly heads: React.RefObject<Map<string, HTMLElement>>;
  /** The window of each column long enough to be drawn in one. */
  readonly windows: React.RefObject<Map<string, WindowedRowsHandle>>;
}

export const useBoardElements = (): BoardElements => {
  const board = useRef<HTMLDivElement>(null);
  const columns = useRef(new Map<string, HTMLElement>());
  const cards = useRef(new Map<string, HTMLElement>());
  const heads = useRef(new Map<string, HTMLElement>());
  const windows = useRef(new Map<string, WindowedRowsHandle>());
  return useMemo(() => ({ board, columns, cards, heads, windows }), []);
};

/** A ref that keeps what is drawn under `key`, and lets it go with it. */
export const keptUnder =
  <Drawn>(drawn: React.RefObject<Map<string, Drawn>>, key: string) =>
  (element: Drawn | null): void => {
    if (element === null) drawn.current.delete(key);
    else drawn.current.set(key, element);
  };
