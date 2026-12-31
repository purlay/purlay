/**
 * Where the person is on the Board: the card with the focus, the one under the pointer and the one last pressed, the one tab
 * stop, and the walk of the arrows through the open columns; on a Board of bands (D-542), through their heads too.
 */
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { SnapshotItem } from '@purlay/types';
import { stepFromCard, stepFromHead, type BandStop } from './board-bands';
import type { BoardElements } from './board-elements';
import type { BoardBands } from './use-board-bands';
import type { BoardColumns } from './use-board-columns';

const ARROWS: ReadonlySet<string> = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

export interface BoardFocus {
  /** The card last given the focus, drawn still or not. */
  readonly focused: string | null;
  readonly setFocused: (itemId: string) => void;
  readonly setHovered: (itemId: string) => void;
  readonly setPressed: (itemId: string) => void;
  /** Whether the person is at this card: its quick buttons and pickers are drawn. */
  readonly at: (itemId: string) => boolean;
  /** Where the person is, as one word: another where `at` answers of a card otherwise than it did. */
  readonly here: string;
  /** The Board's one tab stop: the focused card, or the first card of the board; none with no card drawn. */
  readonly tabStop: string | null;
  /** The focus to a card drawn in an open column: where Shift+↑/↓ takes a range's end (`board-choice.tsx`). */
  readonly focusCard: (itemId: string) => void;
  /** What an arrow does from a card; nothing for any other key. */
  readonly stepOf: (key: string, from: SnapshotItem) => (() => void) | undefined;
  /** The band whose head is the one tab stop, where the focus is on it or no card is drawn; none for a card. */
  readonly headStop: string | null;
  readonly setHead: (fold: string) => void;
  /** A key on a band's head: ↑ ↓ walk on, ← folds it, → opens it. */
  readonly headKey: (fold: string, event: React.KeyboardEvent<HTMLElement>) => void;
  /** The card asked for that may not be drawn yet: on a Board of bands it is drawn for being asked. */
  readonly wanted: string | null;
  /** Brings a card into sight, drawn already or not, with the focus or without. */
  readonly reach: (itemId: string, withFocus: boolean) => void;
}

/** A card asked for: shown, and given the focus, once it is drawn. */
interface Wanted {
  readonly itemId: string;
  readonly withFocus: boolean;
}

/** Shows a card that is asked for as soon as it is drawn: one out of a band's sight is drawn for being asked. */
const useReach = (
  { cards }: BoardElements,
  reduced: boolean,
): Pick<BoardFocus, 'wanted' | 'reach'> & {
  /** The person went elsewhere: a card not drawn yet is waited for no more. */
  readonly forget: () => void;
} => {
  const [wanted, setWanted] = useState<Wanted | null>(null);
  const waiting = useRef<Wanted | null>(null);
  const show = useCallback(
    ({ itemId, withFocus }: Wanted, far: boolean): boolean => {
      const element = cards.current.get(itemId);
      if (!element?.isConnected) return false;
      if (withFocus) element.focus({ preventScroll: true });
      element.scrollIntoView({
        block: 'nearest',
        inline: 'nearest',
        // One far away is gone to at once: a long glide would be stopped short by the cards measured on its way.
        behavior: reduced || far ? 'instant' : 'smooth',
      });
      return true;
    },
    [cards, reduced],
  );
  useLayoutEffect(() => {
    const asked = waiting.current;
    if (asked === null || !show(asked, true)) return;
    waiting.current = null;
    // The cards drawn round it are measured before the next frame, which may move it by what their heights were guessed wrong.
    requestAnimationFrame(() => {
      show({ ...asked, withFocus: false }, true);
    });
  });
  return {
    wanted: wanted?.itemId ?? null,
    reach: useCallback(
      (itemId, withFocus) => {
        const next = { itemId, withFocus };
        waiting.current = show(next, false) ? null : next;
        setWanted(next);
      },
      [show],
    ),
    forget: useCallback(() => {
      waiting.current = null;
    }, []),
  };
};

export const useBoardFocus = ({
  columns: { open, cardsIn, drawn, drawnIds, laneOf },
  bands,
  elements,
  reduced,
}: {
  readonly columns: BoardColumns;
  readonly bands: BoardBands | null;
  readonly elements: BoardElements;
  readonly reduced: boolean;
}): BoardFocus => {
  const [focused, setCard] = useState<string | null>(null);
  const [head, setHead] = useState<string | null>(null);
  const { wanted, reach, forget } = useReach(elements, reduced);
  const setFocused = useCallback(
    (itemId: string) => {
      forget();
      setCard(itemId);
      setHead(null);
    },
    [forget],
  );
  // The card under the pointer and the one last pressed: with the focused one, the cards whose quick buttons and pickers are
  // drawn. The pressed one holds while its picker is open and the pointer crosses other cards on its way there.
  const [hovered, setHovered] = useState<string | null>(null);
  const [pressed, setPressed] = useState<string | null>(null);
  const firstCard = drawn.find((cards) => cards.length > 0)?.[0];
  // Only a drawn card holds it: one in a column folded since, or an item with no card (a stage the panel's close asked the focus
  // for, #1948), leaves it on the first card shown, so the Board is never without a stop.
  const cardStop =
    focused !== null && drawnIds.some((ids) => ids.includes(focused))
      ? focused
      : (firstCard?.id ?? null);
  const headStop =
    bands === null
      ? null
      : (bands.bands.find((band) => band.line.fold === head)?.line.fold ??
        (cardStop === null ? (bands.bands[0]?.line.fold ?? null) : null));
  const tabStop = headStop === null ? cardStop : null;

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

  const goTo = (stop: BandStop | null): void => {
    if (stop === null) return;
    if (stop.kind === 'head') {
      elements.heads.current.get(stop.fold)?.focus();
      return;
    }
    setFocused(stop.itemId);
    reach(stop.itemId, true);
  };
  /** The column the person last stood in, which ↑ and ↓ keep past a band's head. */
  const column = useRef(0);

  return {
    focused,
    setFocused,
    setHovered,
    setPressed,
    here: [hovered, pressed, focused].join(' '),
    at: (itemId) => itemId === hovered || itemId === pressed || itemId === focused,
    tabStop,
    headStop,
    setHead,
    wanted,
    reach,
    headKey: (fold, event): void => {
      if (bands === null || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey)
        return;
      const at = bands.bands.findIndex((band) => band.line.fold === fold);
      const { key } = event;
      if (key === 'ArrowUp' || key === 'ArrowDown')
        goTo(stepFromHead(bands.bands, bands.open, at, column.current, key));
      else if (key === 'ArrowLeft' || key === 'ArrowRight') bands.fold([fold], key === 'ArrowLeft');
      else return;
      event.preventDefault();
    },
    focusCard: (itemId): void => {
      if (bands !== null) {
        goTo({ kind: 'card', itemId });
        return;
      }
      const laneIndex = drawnIds.findIndex((ids) => ids.includes(itemId));
      focusAt(laneIndex, drawnIds[laneIndex]?.indexOf(itemId) ?? -1);
    },
    stepOf: (key, from): (() => void) | undefined => {
      if (bands !== null) {
        const at = bands.placeOf(from.id);
        if (at === undefined || !ARROWS.has(key)) return undefined;
        return (): void => {
          column.current = at.column;
          goTo(stepFromCard(bands.bands, bands.open, at, key));
        };
      }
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
