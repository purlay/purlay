/** What the Board answers whoever stands around it (`view-handle.ts`): to show a card, to step to the next, to focus one. */
import { WINDOW_ALL_BELOW } from '../../../ui/windowed-rows';
import type { BoardBand } from './board-bands';
import type { BoardElements } from './board-elements';
import type { ProjectWork, WorkActions } from './project-views';
import type { BoardBands } from './use-board-bands';
import type { BoardColumns } from './use-board-columns';
import type { BoardFocus } from './use-board-focus';
import { useI18n } from '../../../i18n/i18n-provider';
import { useViewHandle } from './view-handle';

export const useBoardHandle = ({
  work,
  latestWork,
  actions,
  columns: { drawnIds, cardsIn, laneOf, shows, collapsed },
  bands,
  elements: { cards, columns: columnElements, heads, windows },
  focus: { setFocused, reach },
}: {
  readonly work: ProjectWork;
  /** The items as the last drawing has them, for a handle called later than the drawing that gave it. */
  readonly latestWork: { readonly current: ProjectWork };
  readonly actions: WorkActions;
  readonly columns: BoardColumns;
  readonly bands: BoardBands | null;
  readonly elements: BoardElements;
  readonly focus: Pick<BoardFocus, 'setFocused' | 'reach'>;
}): void => {
  const { t } = useI18n();
  /** Brings a card of a band into sight, its band opened where it was folded; answers the band. */
  const bring = (itemId: string): BoardBand | undefined => {
    const band = bands?.bandOf(itemId);
    if (band === undefined) return undefined;
    if (!band.line.expanded) bands?.fold([band.line.fold], false);
    // Its column folded, the card is drawn nowhere: the strip stands for it.
    const item = latestWork.current.items.find((each) => each.id === itemId);
    if (item !== undefined && !collapsed.has(laneOf(item))) reach(itemId, false);
    return band;
  };
  useViewHandle(actions.view, {
    showItem: (itemId) => {
      const item = latestWork.current.items.find((each) => each.id === itemId);
      // In a column the view hides, a card is drawn nowhere, as a filtered one (D-464).
      if (item === undefined || !shows(laneOf(item))) return;
      if (bands !== null) {
        // One just made is in the band of its value, or of none, which may be far from the line it was typed in.
        const band = bring(itemId);
        if (band !== undefined)
          actions.say?.(
            t('projects.board.landedIn', { title: item.title, group: band.line.title }),
          );
        return;
      }
      const column = cardsIn(laneOf(item));
      if (column.length >= WINDOW_ALL_BELOW) {
        // A column of thousands draws a window: the card is its row there.
        windows.current.get(laneOf(item))?.showRow(column.indexOf(item));
        return;
      }
      cards.current.get(itemId)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    },
    // The next or the previous card, down a column and on into the next; across bands, a band's columns and on into the next's.
    stepItem: (itemId, by) => {
      const order = drawnIds.flat();
      const at = order.indexOf(itemId);
      return at === -1 ? null : (order[at + by] ?? null);
    },
    // A column shows its cards whole: nothing above a card is folded, and no group of them, but on a Board of bands.
    revealItem:
      bands === null
        ? null
        : (itemId): void => {
            bring(itemId);
          },
    foldGroups:
      bands === null
        ? null
        : (to): void => {
            bands.fold(
              bands.bands.map((band) => band.line.fold),
              to,
            );
          },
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
      if (bands !== null) {
        const band = bands.bandOf(itemId);
        // Its band is folded: the band's head stands for the card.
        if (band?.line.expanded === false) heads.current.get(band.line.fold)?.focus();
        else {
          setFocused(itemId);
          reach(itemId, true);
        }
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
