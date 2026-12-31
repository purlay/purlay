/**
 * What moves a card to another column, and where the focus goes with it: carried and let go (`drop`), from its menu or a digit
 * (`moveByKeys`), or given to someone where the columns are people. The change itself is `lane-move.tsx`'s.
 */
import { useLayoutEffect, useRef } from 'react';
import type { SnapshotItem, User } from '@purlay/types';
import type { BoardElements } from './board-elements';
import { laneIdOf, laneTakesCards, type BoardLane } from './board-lanes';
import { useLaneMove } from './lane-move';
import type { CarriedTo } from './board-choice';
import type { ChangeEnd, ProjectWork, WorkActions } from './project-views';
import { useAcrossMove } from './use-across-move';
import type { BoardBands } from './use-board-bands';
import type { BoardColumns } from './use-board-columns';
import type { BoardDrop } from './use-board-drag';
import type { CardSettle } from './use-card-settle';
import type { Crossing, Crossings } from './use-crossing';

export interface BoardMoves {
  /** A card let go: into the column under it, the chosen cards with it, or back into its place. */
  readonly drop: (drop: BoardDrop) => void;
  /** A card moved from its menu or a digit: it is drawn anew in its column, and the focus goes with it. */
  readonly moveByKeys: (item: SnapshotItem, to: BoardLane) => void;
  /** A card moved by the keys or its menu on a Board cut across (D-542): to another band, column or both, the focus with it. */
  readonly crossByKeys: (
    item: SnapshotItem,
    to: Pick<Crossing, 'lane' | 'band'>,
    together: readonly SnapshotItem[] | null,
  ) => void;
  /** By person, a card given to someone moves to their column: the focus goes with it, as with a move from its menu. */
  readonly followIfMoved: (item: SnapshotItem, assigneeId: string | null) => void;
}

/** The keys of a place: its column, and on a Board cut across (D-542) its band. */
interface PlaceKeys {
  readonly laneId: string;
  readonly fold: string | null;
}

const sameKeys = (a: PlaceKeys, b: PlaceKeys): boolean =>
  a.laneId === b.laneId && a.fold === b.fold;

/** A card moved from the keyboard, and the place it is awaited in; in whichever band, where none is named. */
interface Following extends PlaceKeys {
  readonly itemId: string;
}

/**
 * A card moved from the keyboard is drawn anew in its new column: the focus follows it there, so the keys carry on from it.
 * Held until a render draws it in that column: one drawn before the move reaches the board must not spend it.
 */
const useFollowing = (
  { hiddenKeys, collapsed, cardsIn }: BoardColumns,
  bands: BoardBands | null,
  elements: BoardElements,
  actions: WorkActions,
): React.RefObject<Following | null> => {
  const following = useRef<Following | null>(null);
  useLayoutEffect(() => {
    const moved = following.current;
    if (moved === null) return;
    if (hiddenKeys.has(moved.laneId)) {
      // Into a column the view hides: the card is drawn nowhere, as a filtered one, and the kept place puts the focus beside
      // where it was (`useKeptPlace`). Not held, or showing the column later would take the focus to it (D-464).
      following.current = null;
      return;
    }
    if (collapsed.has(moved.laneId)) {
      // Into a folded column: the card is not drawn there, so the focus stays with the strip that stands for it.
      following.current = null;
      elements.columns.current.get(moved.laneId)?.focus();
      return;
    }
    if (!cardsIn(moved.laneId).some((card) => card.id === moved.itemId)) return;
    if (moved.fold !== null && bands?.bandOf(moved.itemId)?.line.fold !== moved.fold) return;
    following.current = null;
    actions.view.current?.focusItem(moved.itemId);
  });
  return following;
};

export const useBoardMoves = ({
  work,
  latestWork,
  actions,
  people,
  columns,
  bands,
  crossings,
  elements,
  settle,
  carryMany,
}: {
  readonly work: ProjectWork;
  /** The items as the last drawing has them, for an answer that comes later than the drawing that asked. */
  readonly latestWork: { readonly current: ProjectWork };
  readonly actions: WorkActions;
  readonly people: readonly User[];
  readonly columns: BoardColumns;
  readonly bands: BoardBands | null;
  readonly crossings: Crossings;
  readonly elements: BoardElements;
  readonly settle: CardSettle;
  readonly carryMany: (cards: readonly SnapshotItem[], to: CarriedTo) => void;
}): BoardMoves => {
  const { grouping, lanes, laneOf } = columns;
  const { cards } = elements;
  const cardOf = (itemId: string): HTMLElement | undefined => cards.current.get(itemId);
  const moveToLane = useLaneMove(work, actions, people, cardOf);
  const moveAcross = useAcrossMove(work, actions, people, cardOf);
  const following = useFollowing(columns, bands, elements, actions);
  // As the last drawing has them, for an answer that comes later.
  const latestBands = useRef(bands);
  latestBands.current = bands;
  const placeOf = (item: SnapshotItem): PlaceKeys => ({
    laneId: laneOf(item),
    fold: latestBands.current?.bandOf(item.id)?.line.fold ?? null,
  });
  /** The card last moved from the keys, until its move is answered: a refusal takes the focus back with it. */
  const keyed = useRef<string | null>(null);

  /** A card leaves its place by a move `send` makes, carried there (`box`, where it was let go) or not. */
  const move = (
    item: SnapshotItem,
    send: (then: (end: ChangeEnd) => void) => void,
    box?: DOMRect,
  ): void => {
    const from = placeOf(item);
    settle.leave(item.id, box);
    send((end) => {
      const fromKeys = keyed.current === item.id;
      if (fromKeys) keyed.current = null;
      if (end !== 'refused') return;
      // Refused: the card is back where it was. One moved from the keys, whose focus went with it and has not gone elsewhere
      // since, takes it back there, so the keys carry on from it (a card drawn anew leaves the focus on the page); any other
      // keeps the focus where the person has it.
      const active = document.activeElement;
      const lost =
        active === null ||
        active === document.body ||
        (cards.current.get(item.id)?.contains(active) ?? false);
      if (!(fromKeys && lost)) {
        if (following.current?.itemId === item.id) following.current = null;
        return;
      }
      // Already drawn back where it was: focused now; else by the render that draws it there.
      const now = latestWork.current.items.find((each) => each.id === item.id);
      if (
        now !== undefined &&
        sameKeys(placeOf(now), from) &&
        cards.current.get(item.id)?.isConnected === true
      ) {
        following.current = null;
        actions.view.current?.focusItem(item.id);
      } else following.current = { itemId: item.id, ...from };
    });
  };

  /** A card, or many together, to another place of a Board cut across: its column, its band, or both as one change. */
  const cross = (
    item: SnapshotItem,
    { lane, band }: Pick<Crossing, 'lane' | 'band'>,
    together: readonly SnapshotItem[] | null,
    box?: DOMRect,
  ): void => {
    if (together !== null) {
      settle.leave(item.id, box);
      carryMany(together, { lane, band });
      return;
    }
    move(
      item,
      (then) => {
        if (band !== null) moveAcross(item, { lane, band }, then);
        else if (lane !== null) moveToLane(item, lane, then);
      },
      box,
    );
  };

  return {
    drop: ({ item, to: laneId, band: fold, box, together }): void => {
      if (bands !== null) {
        const crossing = crossings.crossingOf(item, { laneId, fold, together });
        // Let go over its own place, off the board, or where no such card goes: it settles back.
        if (crossing?.refusal !== null) settle.leave(item.id, box);
        else cross(item, crossing, together, box);
        return;
      }
      const to = lanes.find((lane) => lane.id === laneId);
      // Let go where it came from, off the board, or on someone no longer in the workspace (nobody may be given work then):
      // it settles back into its place.
      if (to === undefined || to.id === laneOf(item) || !laneTakesCards(to)) {
        settle.leave(item.id, box);
        return;
      }
      // The chosen cards go together, said once with one Undo; the one under the pointer settles from where it was let go.
      cross(item, { lane: to, band: null }, together, box);
    },
    moveByKeys: (item, to): void => {
      // By person, a card changed in status stays in its column.
      following.current = {
        itemId: item.id,
        laneId: grouping.kind === 'person' ? laneOf(item) : to.id,
        fold: null,
      };
      keyed.current = item.id;
      move(item, (then) => {
        moveToLane(item, to, then);
      });
    },
    crossByKeys: (item, crossing, together): void => {
      // One left out where the others go stays where it is, and the focus with it: awaited nowhere.
      if (crossings.stepOf(crossing)(item).kind === 'change')
        following.current = {
          itemId: item.id,
          laneId: crossing.lane?.id ?? laneOf(item),
          fold: crossing.band?.fold ?? null,
        };
      if (together === null) keyed.current = item.id;
      cross(item, crossing, together);
    },
    followIfMoved: (item, assigneeId): void => {
      if (grouping.kind !== 'person' || assigneeId === item.assigneeId) return;
      following.current = {
        itemId: item.id,
        laneId: laneIdOf(grouping, { ...item, assigneeId }),
        fold: null,
      };
    },
  };
};
