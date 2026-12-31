/**
 * Where the person is on the Board: the card with the focus, the one under the pointer and the one last pressed, the one tab
 * stop, and the walk of the arrows through the open columns.
 */
import { useState } from 'react';
import type { SnapshotItem } from '@purlay/types';
import type { BoardElements } from './board-elements';
import type { BoardColumns } from './use-board-columns';

export interface BoardFocus {
  /** The card last given the focus, drawn still or not. */
  readonly focused: string | null;
  readonly setFocused: (itemId: string) => void;
  readonly setHovered: (itemId: string) => void;
  readonly setPressed: (itemId: string) => void;
  /** Whether the person is at this card: its quick buttons and pickers are drawn. */
  readonly at: (itemId: string) => boolean;
  /** The Board's one tab stop: the focused card, or the first card of the board; none with no card drawn. */
  readonly tabStop: string | null;
  /** The focus to a card drawn in an open column: where Shift+↑/↓ takes a range's end (`board-choice.tsx`). */
  readonly focusCard: (itemId: string) => void;
  /** What an arrow does from a card; nothing for any other key. */
  readonly stepOf: (key: string, from: SnapshotItem) => (() => void) | undefined;
}

export const useBoardFocus = ({
  columns: { open, cardsIn, drawn, drawnIds, laneOf },
  elements,
  reduced,
}: {
  readonly columns: BoardColumns;
  readonly elements: BoardElements;
  readonly reduced: boolean;
}): BoardFocus => {
  const [focused, setFocused] = useState<string | null>(null);
  // The card under the pointer and the one last pressed: with the focused one, the cards whose quick buttons and pickers are
  // drawn. The pressed one holds while its picker is open and the pointer crosses other cards on its way there.
  const [hovered, setHovered] = useState<string | null>(null);
  const [pressed, setPressed] = useState<string | null>(null);
  const firstCard = drawn.find((cards) => cards.length > 0)?.[0];
  // Only a drawn card holds it: one in a column folded since, or an item with no card (a stage the panel's close asked the focus
  // for, #1948), leaves it on the first card shown, so the Board is never without a stop.
  const tabStop =
    focused !== null && drawnIds.some((ids) => ids.includes(focused))
      ? focused
      : (firstCard?.id ?? null);

  const focusAt = (laneIndex: number, index: number): void => {
    const lane = open[laneIndex];
    if (lane === undefined) return;
    const column = cardsIn(lane.id);
    const card = column[Math.min(index, column.length - 1)];
    if (card === undefined) return;
    setFocused(card.id);
    const element = elements.cards.current.get(card.id);
    element?.focus({ preventScroll: true });
    // The whole card is brought into view: on a phone a focus alone left the next column's card mostly past the screen's edge,
    // its ring a sliver (r2 M7). The columns snap, so the scroller settles on the card's column.
    element?.scrollIntoView({
      block: 'nearest',
      inline: 'nearest',
      behavior: reduced ? 'instant' : 'smooth',
    });
  };

  return {
    focused,
    setFocused,
    setHovered,
    setPressed,
    at: (itemId) => itemId === hovered || itemId === pressed || itemId === focused,
    tabStop,
    focusCard: (itemId): void => {
      const laneIndex = drawnIds.findIndex((ids) => ids.includes(itemId));
      focusAt(laneIndex, drawnIds[laneIndex]?.indexOf(itemId) ?? -1);
    },
    stepOf: (key, from): (() => void) | undefined => {
      const laneIndex = open.findIndex((lane) => lane.id === laneOf(from));
      const index = cardsIn(laneOf(from)).indexOf(from);
      const steps: Readonly<Record<string, () => void>> = {
        ArrowDown: () => {
          focusAt(laneIndex, index + 1);
        },
        ArrowUp: () => {
          focusAt(laneIndex, Math.max(0, index - 1));
        },
        ArrowRight: () => {
          focusAt(laneIndex + 1, index);
        },
        ArrowLeft: () => {
          focusAt(laneIndex - 1, index);
        },
      };
      return steps[key];
    },
  };
};
