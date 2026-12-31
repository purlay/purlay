/**
 * The Board's columns and the cards in each: by status, by person (views gap V2), by priority, by label or by a single-select
 * field (F7), as the view groups them, without those it hides (D-464) and with those this person folded (addendum Q5).
 */
import { useCallback, useMemo } from 'react';
import type { SnapshotItem, SortContext } from '@purlay/types';
import { itemOrder } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { isContainer } from '../project-work';
import {
  boardGroupingOf,
  boardLanes,
  laneIdOf,
  laneTakesCards,
  shownLanes,
  statusLanes,
  type BoardGrouping,
  type BoardLane,
} from './board-lanes';
import { useCollapsedColumns } from './collapsed-columns';
import type { ProjectWork, WorkView } from './project-views';
import { useSortContext } from './sort-context';

/** No cards, one array for every drawing that has none. */
const NO_CARDS: readonly SnapshotItem[] = [];

/** Cards by due day, the undated last, then in the order they were made. */
const byDue = (a: SnapshotItem, b: SnapshotItem): number => {
  if (a.dueOn !== b.dueOn) {
    if (a.dueOn === null) return 1;
    if (b.dueOn === null) return -1;
    return a.dueOn < b.dueOn ? -1 : 1;
  }
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
};

export interface BoardColumns {
  readonly grouping: BoardGrouping;
  /** The key of the column an item's card stands in: every column lookup goes through it. */
  readonly laneOf: (item: SnapshotItem) => string;
  /** Every column of the grouping, before the view leaves any out (D-464). */
  readonly allLanes: readonly BoardLane[];
  /** The columns the view draws. */
  readonly lanes: readonly BoardLane[];
  readonly hiddenKeys: ReadonlySet<string>;
  readonly emptyHidden: boolean;
  /** Whether the view draws the column of this key, folded or not. */
  readonly shows: (laneId: string) => boolean;
  readonly collapsed: ReadonlySet<string>;
  readonly setCollapsed: (laneId: string, to: boolean) => void;
  /** The columns whose cards are drawn: what the arrows, J and K and the first tab stop walk; a folded one is passed by. */
  readonly open: readonly BoardLane[];
  /** A column's cards in the view's order, a hidden column's too: a lookup, never drawn as such (`lanes` is what is drawn). */
  readonly cardsIn: (laneId: string) => readonly SnapshotItem[];
  /** The cards of each open column. */
  readonly drawn: readonly (readonly SnapshotItem[])[];
  /** The same by their items. */
  readonly drawnIds: readonly (readonly string[])[];
  /** What a card's menu and the digits move it to, and the key of the one it is in. */
  readonly targets: readonly BoardLane[];
  readonly targetOf: (item: SnapshotItem) => string;
  readonly sortContext: SortContext;
}

interface Asked {
  readonly work: ProjectWork;
  readonly view: WorkView;
  readonly me: string;
}

/** Every column of the grouping, and the items that have a card: a stage is the List's grouping, closed at its gate. */
const useAllLanes = (
  { work, me }: Asked,
  grouping: BoardGrouping,
  collator: Intl.Collator,
): { readonly allLanes: readonly BoardLane[]; readonly cardItems: readonly SnapshotItem[] } => {
  const { t } = useI18n();
  const { statuses } = work.project;
  const cardItems = useMemo(
    () => work.items.filter((item) => !isContainer(work.project, item)),
    [work.items, work.project],
  );
  const allLanes = useMemo(
    () =>
      boardLanes({
        grouping,
        statuses,
        cards: cardItems,
        members: work.members,
        me,
        compare: collator.compare,
        words: {
          nobody: t('projects.items.nobody'),
          former: t('projects.board.formerMember'),
          empty: t('projects.board.emptyOption'),
          noLabel: t('projects.work.group.noLabel'),
          priority: {
            urgent: t('projects.priority.urgent'),
            high: t('projects.priority.high'),
            medium: t('projects.priority.medium'),
            low: t('projects.priority.low'),
            none: t('projects.priority.none'),
          },
        },
      }),
    [grouping, statuses, cardItems, work.members, me, collator, t],
  );
  return { allLanes, cardItems };
};

export const useBoardColumns = (asked: Asked): BoardColumns => {
  const { work, view, me } = asked;
  const { locale } = useI18n();
  const collator = useMemo(() => new Intl.Collator(locale), [locale]);
  const sortContext = useSortContext(collator, work.project.statuses, work.members, work.fields);
  const grouping = useMemo(
    () => boardGroupingOf(view.grouping, work.fields, work.labels),
    [view.grouping, work.fields, work.labels],
  );
  const laneOf = useCallback((item: SnapshotItem): string => laneIdOf(grouping, item), [grouping]);
  const { statuses } = work.project;
  const { collapsed, setCollapsed } = useCollapsedColumns(me, work.project.id);
  const { allLanes, cardItems } = useAllLanes(asked, grouping, collator);
  // One the view hides too. By person the statuses, as each person has a card's own picker and the columns change with the
  // cards, so a digit would mean another person from one press to the next.
  const targets = useMemo(
    () =>
      grouping.kind === 'person'
        ? statusLanes(statuses)
        : allLanes.filter((lane) => laneTakesCards(lane)),
    [grouping, statuses, allLanes],
  );
  const columns = useMemo(() => {
    const by = new Map<string, SnapshotItem[]>(allLanes.map((lane) => [lane.id, []]));
    for (const item of cardItems) by.get(laneOf(item))?.push(item);
    // In the List's chosen order (design §6.28), manual by default, by its first key alone (D-432: a card's column is already
    // one key's group); by due date, the undated last, as the Board always was.
    const first = view.sort.slice(0, 1);
    const order =
      first[0]?.key === 'due' && first[0].dir === 'asc'
        ? byDue
        : itemOrder(work.items, first, sortContext);
    for (const cards of by.values()) cards.sort(order);
    return by;
  }, [work.items, cardItems, allLanes, laneOf, view.sort, sortContext]);
  // Without those the view hides by key and, where it hides empty ones, those the filter leaves no card (D-464). A card in a
  // column not drawn is drawn nowhere, as a filtered one is; such a column takes no drop, having no body.
  const hiddenKeys = useMemo(() => new Set(view.lanes?.hidden ?? []), [view.lanes]);
  const emptyHidden = view.lanes?.empty === 'hidden';
  const lanes = useMemo(
    () =>
      shownLanes(allLanes, hiddenKeys, emptyHidden, (laneId) => columns.get(laneId)?.length ?? 0),
    [allLanes, hiddenKeys, emptyHidden, columns],
  );
  const shownIds = useMemo(() => new Set(lanes.map((lane) => lane.id)), [lanes]);
  const open = useMemo(() => lanes.filter((lane) => !collapsed.has(lane.id)), [lanes, collapsed]);
  const drawn = useMemo(
    () => open.map((lane) => columns.get(lane.id) ?? NO_CARDS),
    [open, columns],
  );
  const cardsIn = useCallback(
    (laneId: string): readonly SnapshotItem[] => columns.get(laneId) ?? NO_CARDS,
    [columns],
  );
  const drawnIds = useMemo(() => drawn.map((cards) => cards.map((card) => card.id)), [drawn]);
  return {
    grouping,
    laneOf,
    allLanes,
    lanes,
    hiddenKeys,
    emptyHidden,
    shows: (laneId) => shownIds.has(laneId),
    collapsed,
    setCollapsed,
    open,
    cardsIn,
    drawn,
    drawnIds,
    targets,
    targetOf: (item) => (grouping.kind === 'person' ? item.statusId : laneOf(item)),
    sortContext,
  };
};
