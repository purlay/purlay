/** How the Board draws one card, in a column and in a band of a Board cut across (D-542), and the cards drawn wherever it is scrolled to. */
import { useMemo, useRef } from 'react';
import type { SnapshotItem } from '@purlay/types';
import { CardSlot } from './board-card-slot';
import type { SetPlace } from './group-lines';
import type { Board } from './use-board';

export interface CardDrawing {
  readonly renderCard: (card: SnapshotItem, fixed: boolean, place?: SetPlace) => React.ReactNode;
  /** Another function only where a card's own state may be another, so a band none of it reaches is not drawn again. */
  readonly renderInBand: (card: SnapshotItem, place: SetPlace) => React.ReactNode;
  /** What has the focus, what Tab stops at, what is carried, and what is on its way to its place. */
  readonly kept: ReadonlySet<string>;
}

export const useCardDrawing = (board: Board): CardDrawing => {
  const { menu, chosen, dragging, cards, inputs, renamingId, settlingId, across } = board;
  const { selected } = chosen.choice;
  const { drag } = dragging;
  const { focus } = cards;
  const { keyCarriedId } = across;
  const latestCards = useRef(cards);
  latestCards.current = cards;
  const menuFor = menu.target?.open === true ? menu.target.subject.itemId : null;
  const renderCard = (card: SnapshotItem, fixed: boolean, place?: SetPlace): React.ReactNode => (
    <CardSlot
      key={card.id}
      card={card}
      fixed={fixed}
      {...place}
      latest={latestCards}
      inputs={inputs}
      live={focus.at(card.id)}
      picked={selected.has(card.id)}
      carried={dragging.carries(card.id)}
      stop={card.id === focus.tabStop}
      menuFor={card.id === menuFor}
      renaming={card.id === renamingId}
      settles={card.id === settlingId && drag === null}
    />
  );
  const latestRender = useRef(renderCard);
  latestRender.current = renderCard;
  const carriedId = drag?.itemId ?? null;
  const carriedList = drag?.carried ?? null;
  // Not another for a move of the pointer that carries one.
  const renderInBand = useMemo(
    () =>
      (card: SnapshotItem, place: SetPlace): React.ReactNode =>
        latestRender.current(card, false, place),
    // What `renderCard` reads of a card's own state.
    [
      inputs,
      focus.here,
      focus.tabStop,
      selected,
      carriedId,
      carriedList,
      menuFor,
      renamingId,
      settlingId,
    ],
  );
  const { focused, tabStop, wanted } = focus;
  const kept = useMemo(
    () =>
      new Set(
        [focused, tabStop, wanted, carriedId, keyCarriedId, menuFor, renamingId, settlingId].filter(
          (itemId) => itemId !== null,
        ),
      ),
    [focused, tabStop, wanted, carriedId, keyCarriedId, menuFor, renamingId, settlingId],
  );
  return { renderCard, renderInBand, kept };
};
