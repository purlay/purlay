/** What the view on screen shows (`WorkView`), from its state as the address and the saved views hold it. */
import { useMemo } from 'react';
import type { TreeGrouping } from '@purlay/types';
import { isContainer } from '../project-work';
import type { ShownView } from './arrangement';
import { boardGroupingOf, boardGroupingPart, boardLanes } from './board-lanes';
import { NO_WIDTHS, columnOrder } from './list-columns';
import type { ProjectWork } from './project-views';
import type { ViewBarModel } from './use-view-bar';
import { densityOf, hiddenOf, type ViewState } from './view-state';

type Views = Pick<ViewBarModel, 'kind' | 'state' | 'currentId'>;

/**
 * The List groups by any of its groupings; the Board by person or, for anything else a view holds, by status (views gap V2).
 * The Timeline groups by nothing: its rows are the List's tree (D-398).
 */
const groupingOf = ({ kind, state }: Views): TreeGrouping | null => {
  if (kind === 'list') return state.grouping;
  return kind === 'board' ? boardGroupingPart(state.grouping) : null;
};

/** A set of keys written as one line, so the set is the same object while the choice is the same. */
const useKeySet = (line: string): ReadonlySet<string> =>
  useMemo(() => new Set(line === '' ? [] : line.split(',')), [line]);

/** The view's order, widths, lanes and calculations are the same objects while it says the same (`useViewBar`), so is this. */
export const useShownView = (views: Views, openId: string | null): ShownView => {
  const { state, currentId: id } = views;
  const { sort, order: savedOrder, lanes, calcs } = state;
  const grouping = groupingOf(views);
  // The List's and the Board's alone, as their state reads it (`stateIn`).
  const subgrouping = state.subgrouping ?? null;
  const hidden = useKeySet(hiddenOf(state).join(','));
  const density = densityOf(state);
  // The List's columns (D-433).
  const order = useMemo(() => columnOrder(savedOrder), [savedOrder]);
  const widths = state.widths ?? NO_WIDTHS;
  // The fields a Board's cards show (F7).
  const card = useKeySet(state.card?.join(',') ?? '');
  return useMemo(
    () => ({
      grouping,
      subgrouping,
      sort,
      openId,
      hidden,
      order,
      widths,
      density,
      ...(lanes === undefined ? {} : { lanes }),
      ...(calcs === undefined ? {} : { calcs }),
      ...(card.size === 0 ? {} : { card }),
      id,
    }),
    [grouping, subgrouping, sort, openId, hidden, order, widths, density, lanes, calcs, card, id],
  );
};

/**
 * How many of the Board's columns its view hides by key that its grouping draws (D-464), as its row's end counts them: the
 * toolbar says how many and brings them back, wherever the row is scrolled (#2210). The columns are the Board's own
 * (`boardLanes`, over the cards it draws: the filter's, no stage), read for their keys alone.
 */
export const useHiddenLanes = (
  kind: Views['kind'],
  lanes: ViewState['lanes'],
  grouping: TreeGrouping | null,
  work: ProjectWork | null,
): number => {
  const hiddenKeys = lanes?.hidden;
  const project = work?.project;
  const items = work?.items;
  const members = work?.members;
  const fields = work?.fields;
  const labels = work?.labels;
  return useMemo(() => {
    if (kind !== 'board' || hiddenKeys === undefined) return 0;
    if (project === undefined || items === undefined || members === undefined) return 0;
    const drawn = boardLanes({
      grouping: boardGroupingOf(grouping, fields ?? [], labels ?? []),
      statuses: project.statuses,
      cards: items.filter((item) => !isContainer(project, item)),
      members,
      me: '',
      compare: () => 0,
      // Read for the columns' keys alone, so no column needs its words.
      words: {
        nobody: '',
        former: '',
        empty: '',
        noLabel: '',
        priority: { urgent: '', high: '', medium: '', low: '', none: '' },
      },
    });
    const keys = new Set(hiddenKeys);
    return drawn.filter((lane) => keys.has(lane.id)).length;
  }, [kind, hiddenKeys, project, items, members, grouping, fields, labels]);
};
