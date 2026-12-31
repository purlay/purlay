/** Cards moved between the bands of a Board cut across (D-542): carried by the pointer or the keys, or from their menu. */
import { useMemo } from 'react';
import type { SnapshotItem } from '@purlay/types';
import type { CardMenuBoard } from './board-card-menu';
import { heldOver, type HeldOver } from './held-over';
import type { BandChoice } from './move-to-bands';
import type { WorkView } from './project-views';
import { useBandCarry, type BandCarryInput } from './use-band-carry';
import { useBandsSaid } from './use-bands-said';
import type { BoardDrag } from './use-board-drag';
import type { BoardMoves } from './use-board-moves';

export interface Across {
  /** Where a carried card is held; none over its own place. */
  readonly over: HeldOver | null;
  /** The card the keys carry: drawn as ever, its focus ring whole and its words readable for as long as that takes. */
  readonly keyCarriedId: string | null;
  /** Picks a card up by the keys; whether there is anywhere to carry it. */
  readonly beginCarry: (item: SnapshotItem) => boolean;
  /** The bands as a card's menu offers them; none where the Board is not cut across. */
  readonly menu: CardMenuBoard['across'];
}

export const useAcross = ({
  drag,
  moves,
  view,
  ...input
}: Omit<BandCarryInput, 'onDrop'> & {
  readonly view: WorkView;
  readonly drag: BoardDrag | null;
  readonly moves: Pick<BoardMoves, 'crossByKeys'>;
}): Across => {
  const { work, columns, bands, crossings } = input;
  const { carry, crossing, begin } = useBandCarry({ ...input, onDrop: moves.crossByKeys });
  const dragged = useMemo(() => {
    const item = work.items.find((each) => each.id === drag?.itemId);
    return drag === null || bands === null || item === undefined
      ? null
      : crossings.crossingOf(item, { laneId: drag.over, fold: drag.band, together: drag.carried });
    // Not again for a move of the pointer over the same place.
  }, [work.items, drag?.itemId, drag?.over, drag?.band, drag?.carried, bands, crossings]);
  const over = heldOver(drag, carry, drag === null ? crossing : dragged);
  // The keys say each step as it is taken.
  useBandsSaid(
    { work, view, actions: input.actions },
    columns,
    bands,
    over === null || over.byKeys ? null : over.refusal,
  );
  return {
    over,
    keyCarriedId: carry?.itemId ?? null,
    beginCarry: begin,
    menu:
      bands === null
        ? null
        : {
            choicesOf: (card): BandChoice[] =>
              bands.bands.map((band) => {
                const to = crossings.crossingOf(card, {
                  laneId: columns.laneOf(card),
                  fold: band.line.fold,
                  together: null,
                });
                return {
                  band: crossings.bandMoveOf(band),
                  own: to === null,
                  reason: to?.refusal?.reason ?? null,
                };
              }),
            onMove: (card, band): void => {
              moves.crossByKeys(card, { lane: null, band }, null);
            },
          },
  };
};
