/** A card that left its place, slid from the box it left to where it lands once it is drawn there. */
import { useLayoutEffect, useRef, useState } from 'react';
import { layoutMotion, playFlip } from '../../../ui/flip';
import type { BoardElements } from './board-elements';

export interface CardSettle {
  /** The card settling into its place, null once it has. */
  readonly settling: string | null;
  /** A card leaves its place: from where it was let go (`box`), or from where it stands. */
  readonly leave: (itemId: string, box?: DOMRect) => void;
  /** A card's motion ended. */
  readonly settled: (itemId: string) => void;
}

export const useCardSettle = ({ cards }: BoardElements, reduced: boolean): CardSettle => {
  const [settling, setSettling] = useState<string | null>(null);
  // The box a card left from, played to where it lands once it is drawn there.
  const from = useRef<{ readonly itemId: string; readonly box: DOMRect } | null>(null);
  useLayoutEffect(() => {
    const leaving = from.current;
    if (leaving === null) return;
    const element = cards.current.get(leaving.itemId);
    if (!element?.isConnected) return;
    from.current = null;
    playFlip(new Map([[element, leaving.box]]), layoutMotion(reduced));
  });
  return {
    settling,
    leave: (itemId, box): void => {
      const at = box ?? cards.current.get(itemId)?.getBoundingClientRect();
      if (at !== undefined) from.current = { itemId, box: at };
      setSettling(itemId);
    },
    settled: (itemId): void => {
      if (settling === itemId) setSettling(null);
    },
  };
};
