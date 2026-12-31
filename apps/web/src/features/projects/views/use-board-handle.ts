/** What the Board answers whoever stands around it (`view-handle.ts`): to show a card, to step to the next, to focus one. */
import { WINDOW_ALL_BELOW } from '../../../ui/windowed-rows';
import type { BoardElements } from './board-elements';
import type { ProjectWork, WorkActions } from './project-views';
import type { BoardColumns } from './use-board-columns';
import { useViewHandle } from './view-handle';

export const useBoardHandle = ({
  work,
  latestWork,
  actions,
  columns: { open, cardsIn, laneOf, shows, collapsed },
  elements: { cards, columns: columnElements, windows },
  setFocused,
}: {
  readonly work: ProjectWork;
  /** The items as the last drawing has them, for a handle called later than the drawing that gave it. */
  readonly latestWork: { readonly current: ProjectWork };
  readonly actions: WorkActions;
  readonly columns: BoardColumns;
  readonly elements: BoardElements;
  readonly setFocused: (itemId: string) => void;
}): void => {
  useViewHandle(actions.view, {
    showItem: (itemId) => {
      const item = latestWork.current.items.find((each) => each.id === itemId);
      // In a column the view hides, a card is drawn nowhere, as a filtered one (D-464).
      if (item === undefined || !shows(laneOf(item))) return;
      const column = cardsIn(laneOf(item));
      if (column.length >= WINDOW_ALL_BELOW) {
        // A column of thousands draws a window: the card is its row there.
        windows.current.get(laneOf(item))?.showRow(column.indexOf(item));
        return;
      }
      cards.current.get(itemId)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    },
    // The next or the previous card, down a column and on into the next.
    stepItem: (itemId, by) => {
      const order = open.flatMap((lane) => cardsIn(lane.id));
      const at = order.findIndex((card) => card.id === itemId);
      return at === -1 ? null : (order[at + by]?.id ?? null);
    },
    // A column shows its cards whole: nothing above a card is folded, and no group of them.
    revealItem: null,
    foldGroups: null,
    focusItem: (itemId) => {
      const item = work.items.find((each) => each.id === itemId);
      if (item === undefined) return;
      const laneId = laneOf(item);
      if (!shows(laneId)) return;
      if (collapsed.has(laneId)) {
        // Its column is folded: the strip stands for the card.
        columnElements.current.get(laneId)?.focus();
        return;
      }
      const column = cardsIn(laneId);
      if (column.length >= WINDOW_ALL_BELOW) {
        windows.current.get(laneId)?.focusRow(column.indexOf(item));
        return;
      }
      setFocused(itemId);
      cards.current.get(itemId)?.focus();
    },
  });
};
