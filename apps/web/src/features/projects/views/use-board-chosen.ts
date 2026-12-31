/**
 * The Board's chosen cards and what is done to them all (D-416): the bar's changes, a drag of them together, the item keys and a
 * digit pressed on one of them, and where the focus goes once they are deleted or let go.
 */
import type { SnapshotItem } from '@purlay/types';
import { useBoardChoice, useCarryMany, type BoardChoice } from './board-choice';
import type { BoardLane } from './board-lanes';
import { useChosenChanges, type ChosenChanges } from './chosen-changes';
import { useChosenKeys, type ChosenKeys } from './chosen-keys';
import type { ProjectWork, WorkActions } from './project-views';
import type { BoardColumns } from './use-board-columns';

export interface BoardChosen {
  readonly choice: BoardChoice;
  readonly changes: ChosenChanges;
  readonly keys: ChosenKeys;
  readonly carryMany: (cards: readonly SnapshotItem[], to: BoardLane) => void;
  /** Lets every card go: the focus back to a chosen one, this card where it is one of them. */
  readonly clear: (focused: string | null) => void;
}

export const useBoardChosen = ({
  work,
  actions,
  me,
  phone,
  columns: { drawn, laneOf, targets },
}: {
  readonly work: ProjectWork;
  readonly actions: WorkActions;
  readonly me: string;
  readonly phone: boolean;
  readonly columns: BoardColumns;
}): BoardChosen => {
  // Among those drawn: open columns only, as a folded one draws none.
  const choice = useBoardChoice({ drawn, edit: work.rights.edit, phone });
  /**
   * The focus goes to the first card left in the first chosen card's column, else the board's first: never the page's start. A
   * card under a chosen one goes with it, at any depth.
   */
  const focusAfterDelete = (): string | undefined => {
    const parents = new Map((work.allItems ?? work.items).map((item) => [item.id, item.parentId]));
    const goes = (id: string | null): boolean =>
      id !== null && (choice.selected.has(id) || goes(parents.get(id) ?? null));
    const left = drawn.flat().filter((card) => !goes(card.id));
    const first = drawn.flat().find((card) => choice.selected.has(card.id));
    return first === undefined
      ? undefined
      : (left.find((card) => laneOf(card) === laneOf(first)) ?? left[0])?.id;
  };
  // Held here, so a change asked from the context menu outlives the menu, and its Undo with it (D-417).
  const changes = useChosenChanges({ work, actions, choice, focusAfter: focusAfterDelete });
  const carryMany = useCarryMany(work, changes.change);
  // A digit on one of several chosen moves them all to the column its own menu's digit names.
  const keys = useChosenKeys({
    work,
    me,
    selected: choice.selected,
    changes,
    onDigit: (items, index) => {
      const to = targets[index];
      if (to !== undefined) carryMany(items, to);
    },
  });
  return {
    choice,
    changes,
    keys,
    carryMany,
    // The bar goes with the choice: the focus goes back to a chosen card, so the keys carry on from where the choosing was.
    clear: (focused): void => {
      const back =
        focused !== null && choice.selected.has(focused) ? focused : [...choice.selected][0];
      choice.clear();
      if (back !== undefined) actions.view.current?.focusItem(back);
    },
  };
};
