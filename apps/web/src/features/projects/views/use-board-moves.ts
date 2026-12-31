/**
 * What moves a card to another column, and where the focus goes with it: carried and let go (`drop`), from its menu or a digit
 * (`moveByKeys`), or given to someone where the columns are people. The change itself is `lane-move.tsx`'s.
 */
import { useLayoutEffect, useRef } from 'react';
import type { SnapshotItem, User } from '@purlay/types';
import type { BoardElements } from './board-elements';
import { laneIdOf, laneTakesCards, type BoardLane } from './board-lanes';
import { useLaneMove } from './lane-move';
import type { ProjectWork, WorkActions } from './project-views';
import type { BoardColumns } from './use-board-columns';
import type { BoardDrop } from './use-board-drag';
import type { CardSettle } from './use-card-settle';

export interface BoardMoves {
  /** A card let go: into the column under it, the chosen cards with it, or back into its place. */
  readonly drop: (drop: BoardDrop) => void;
  /** A card moved from its menu or a digit: it is drawn anew in its column, and the focus goes with it. */
  readonly moveByKeys: (item: SnapshotItem, to: BoardLane) => void;
  /** By person, a card given to someone moves to their column: the focus goes with it, as with a move from its menu. */
  readonly followIfMoved: (item: SnapshotItem, assigneeId: string | null) => void;
}

/** A card moved from the keyboard, and the column it is awaited in. */
interface Following {
  readonly itemId: string;
  readonly laneId: string;
}

/**
 * A card moved from the keyboard is drawn anew in its new column: the focus follows it there, so the keys carry on from it.
 * Held until a render draws it in that column: one drawn before the move reaches the board must not spend it.
 */
const useFollowing = (
  { hiddenKeys, collapsed, cardsIn }: BoardColumns,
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
  readonly elements: BoardElements;
  readonly settle: CardSettle;
  readonly carryMany: (cards: readonly SnapshotItem[], to: BoardLane) => void;
}): BoardMoves => {
  const { grouping, lanes, laneOf } = columns;
  const { cards } = elements;
  const moveToLane = useLaneMove(work, actions, people, (itemId) => cards.current.get(itemId));
  const following = useFollowing(columns, elements, actions);
  /** The card last moved from the keys, until its move is answered: a refusal takes the focus back with it. */
  const keyed = useRef<string | null>(null);

  /** A card moved to another column, carried there (`box`, where it was let go) or not. */
  const move = (item: SnapshotItem, to: BoardLane, box?: DOMRect): void => {
    settle.leave(item.id, box);
    moveToLane(item, to, (end) => {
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
        laneOf(now) === laneOf(item) &&
        cards.current.get(item.id)?.isConnected === true
      ) {
        following.current = null;
        actions.view.current?.focusItem(item.id);
      } else following.current = { itemId: item.id, laneId: laneOf(item) };
    });
  };

  return {
    drop: ({ item, to: laneId, box, together }): void => {
      const to = lanes.find((lane) => lane.id === laneId);
      // Let go where it came from, off the board, or on someone no longer in the workspace (nobody may be given work then):
      // it settles back into its place.
      if (to === undefined || to.id === laneOf(item) || !laneTakesCards(to)) {
        settle.leave(item.id, box);
        return;
      }
      if (together !== null) {
        // The chosen cards go together, said once with one Undo; the one under the pointer settles from where it was let go.
        settle.leave(item.id, box);
        carryMany(together, to);
        return;
      }
      move(item, to, box);
    },
    moveByKeys: (item, to): void => {
      // By person, a card changed in status stays in its column.
      following.current = {
        itemId: item.id,
        laneId: grouping.kind === 'person' ? laneOf(item) : to.id,
      };
      keyed.current = item.id;
      move(item, to);
    },
    followIfMoved: (item, assigneeId): void => {
      if (grouping.kind !== 'person' || assigneeId === item.assigneeId) return;
      following.current = { itemId: item.id, laneId: laneIdOf(grouping, { ...item, assigneeId }) };
    },
  };
};
