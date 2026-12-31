/** A column folded to its strip or opened again: the others slide into the space, and the focus goes to what stands for it. */
import { useLayoutEffect, useRef } from 'react';
import { captureBoxes, layoutMotion, playFlip, type Boxes } from '../../../ui/flip';
import type { BoardElements } from './board-elements';
import type { BoardColumns } from './use-board-columns';

export const useBoardFold = (
  { columns }: BoardElements,
  setCollapsed: BoardColumns['setCollapsed'],
  reduced: boolean,
): ((laneId: string, to: boolean) => void) => {
  const folding = useRef<{ readonly boxes: Boxes; readonly laneId: string } | null>(null);
  useLayoutEffect(() => {
    const done = folding.current;
    if (done === null) return;
    folding.current = null;
    playFlip(
      new Map([...done.boxes].filter(([element]) => element.isConnected)),
      layoutMotion(reduced),
    );
    // The focus goes to what now stands for the column: its strip, or its head's menu, which folds it again (D-418).
    const column = columns.current.get(done.laneId);
    const target = column?.matches('[data-board-strip]')
      ? column
      : column?.querySelector<HTMLElement>('[data-column-menu]');
    target?.focus({ preventScroll: true });
    // Brought whole into the board's view: on a phone the columns snap, and a strip left past the edge has its ring cut.
    target?.scrollIntoView({
      block: 'nearest',
      inline: 'nearest',
      behavior: reduced ? 'instant' : 'smooth',
    });
  });
  return (laneId, to): void => {
    folding.current = { boxes: captureBoxes(columns.current.values()), laneId };
    setCollapsed(laneId, to);
  };
};
