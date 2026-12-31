/** The Board's bands (`board-bands.ts`) as the view cuts its columns across and as this person folded them. */
import { useCallback, useMemo, useRef } from 'react';
import {
  MANUAL_ORDER,
  buildTree,
  type ItemTree,
  type SnapshotItem,
  type TreeGrouping,
} from '@purlay/types';
import { useFolds } from '../project-work';
import { bandsOf, cellsWalked, placeIn, type BoardBand, type CellPlace } from './board-bands';
import { boardGroupingPart, boardSubgrouping } from './board-lanes';
import type { BoardElements } from './board-elements';
import type { BoardPlaces } from './board-place';
import type { DrawnGroup } from './group-lines';
import type { ProjectWork, WorkView } from './project-views';
import type { BoardColumns } from './use-board-columns';
import { useGroups, useGroupWords } from './use-groups';

export interface BoardBands {
  /** What the bands stand for. */
  readonly grouping: TreeGrouping;
  /** What they were made of, which the heads' calculations are counted over. */
  readonly groups: readonly DrawnGroup[];
  readonly bands: readonly BoardBand[];
  /** Whether each column drawn is open: a folded one draws no card in any band. */
  readonly open: readonly boolean[];
  /** Where a card stands; none for one in a column not drawn. */
  readonly placeOf: (itemId: string) => CellPlace | undefined;
  /** The band an item stands in; none for one in a column not drawn. */
  readonly bandOf: (itemId: string) => BoardBand | undefined;
  readonly fold: (folds: readonly string[], folded: boolean) => void;
  /** The cards of the open cells, band by band, and the same by their items: what stands for each open column's. */
  readonly drawn: BoardColumns['drawn'];
  readonly drawnIds: BoardColumns['drawnIds'];
}

/** What only a grouping by stage reads. */
const NO_TREE: ItemTree = { byId: new Map(), roots: [], children: new Map() };

/** The bands of a Board, none where the view does not cut it across. */
export const useBoardBands = (
  work: ProjectWork,
  view: Pick<WorkView, 'grouping' | 'subgrouping' | 'sort'>,
  columns: BoardColumns,
  me: string,
): BoardBands | null => {
  const { lanes, cardsIn, collapsed, sortContext } = columns;
  const asked = view.subgrouping ?? null;
  // A field the Board makes no columns of leaves them the statuses', which the bands then cannot be.
  const first = columns.grouping.kind === 'status' ? null : boardGroupingPart(view.grouping);
  const grouping = asked !== null && boardSubgrouping(first, asked) ? asked : null;
  const inColumns = useMemo(
    () => (grouping === null ? [] : lanes.map((lane) => cardsIn(lane.id))),
    [grouping, lanes, cardsIn],
  );
  // Of the columns drawn alone: a band whose every card is in a hidden column is not drawn, as those columns are not, and the
  // Board's way back to them (`board-hidden-lanes.tsx`) speaks for its cards as for theirs.
  const items = useMemo((): readonly SnapshotItem[] => {
    const drawn = new Set(inColumns.flat());
    return work.items.filter((item) => drawn.has(item));
  }, [work.items, inColumns]);
  const tree = useMemo(
    () => (grouping === 'stage' ? buildTree(work.items, MANUAL_ORDER, sortContext) : NO_TREE),
    [grouping, work.items, sortContext],
  );
  const words = useGroupWords(work.project);
  const { project, members, labels, fields, today } = work;
  const groups = useGroups(
    { project, members, labels, fields, today, items },
    // In no order of their own: a band's cards stand in their column's.
    { grouping, subgrouping: null, sort: null },
    tree,
    sortContext,
    words,
    me,
  );
  const { folded, fold } = useFolds(me, project.id, `board:${grouping ?? ''}`);
  const last = useRef<readonly BoardBand[]>([]);
  const bands = useMemo(() => {
    last.current = groups === null ? [] : bandsOf(groups, inColumns, folded, last.current);
    return last.current;
  }, [groups, inColumns, folded]);
  const placeOf = useCallback((itemId: string) => placeIn(bands, itemId), [bands]);
  const bandOf = useCallback(
    (itemId: string) => bands[placeOf(itemId)?.band ?? -1],
    [bands, placeOf],
  );
  const open = useMemo(() => lanes.map((lane) => !collapsed.has(lane.id)), [lanes, collapsed]);
  return useMemo(() => {
    if (groups === null || grouping === null) return null;
    const drawn = cellsWalked(bands, open);
    const drawnIds = drawn.map((cards) => cards.map((card) => card.id));
    return { grouping, groups, bands, open, placeOf, bandOf, fold, drawn, drawnIds };
  }, [grouping, groups, bands, open, placeOf, bandOf, fold]);
};

/** The columns with their cards walked band by band: what is chosen in, stepped through and kept a place among. */
export const inBands = (columns: BoardColumns, bands: BoardBands | null): BoardColumns =>
  bands === null ? columns : { ...columns, drawn: bands.drawn, drawnIds: bands.drawnIds };

/** Where a carried card is read: over a column, and on a Board cut across the band under the pointer, among the cards there (D-542). */
export const dragPlaces = (
  elements: BoardElements,
  columns: BoardColumns,
  bands: BoardBands | null,
): BoardPlaces => ({
  board: elements.board,
  places: elements.columns,
  cards: elements.cards,
  cardsIn: (laneId, fold): readonly SnapshotItem[] => {
    if (bands === null) return columns.cardsIn(laneId);
    const column = columns.lanes.findIndex((lane) => lane.id === laneId);
    return bands.bands.find((band) => band.line.fold === fold)?.cells[column] ?? [];
  },
  bands:
    bands === null
      ? null
      : {
          drawn: () =>
            bands.bands.flatMap(({ line }) => {
              const head = elements.heads.current.get(line.fold);
              const band = head?.closest<HTMLElement>('[data-board-band]');
              return band == null ? [] : [[line.fold, band] as const];
            }),
          held: () => elements.board.current?.querySelector('[data-board-heads]') ?? null,
        },
});
