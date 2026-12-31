/**
 * What the list of every project shows (#2386, D-547, D-550): its filter, quick filter and order, as the address and a
 * workspace's saved view hold them. The address holds only what differs from the view, by the project screens' own parameters
 * (`more-filters.ts`); a parameter left empty clears what the view holds. Pure.
 */
import type {
  WorkspaceFilter,
  WorkspaceViewDefinition,
  WorkspaceView,
  AllItemsQuery,
} from '@purlay/types';
import type { AddressChanges } from '../screen-address';
import type { ListClauses, ListFilter } from '../views/list-filter';
import { filterAddress, filterIn, inOneOrder } from '../views/more-filters';

export type ListOnly = NonNullable<WorkspaceViewDefinition['only']>;
export type ListSort = NonNullable<WorkspaceViewDefinition['sort']>;

export interface ListState {
  readonly filter: ListFilter;
  readonly only: ListOnly | null;
  readonly sort: ListSort;
}

/** The view shown where none is chosen: the open work, the soonest due first (the approved picture). */
export const OPEN_VIEW: ListState = { filter: { hideFinished: true }, only: null, sort: 'due' };

/** The address's names for the saved view shown, the quick filter and the order. */
export const ITEM_VIEW_PARAM = 'itemview';
const ONLY_PARAM = 'only';
const SORT_PARAM = 'sort';

/** The parameters the filter owns, `in` among them; `field`, `status` and the rest a list over all cannot hold are cleared. */
const FILTER_PARAMS = Object.keys(filterAddress({}));
/** Every parameter a view's state is written in: cleared as the view or the screen is left. */
export const STATE_PARAMS: readonly string[] = [...FILTER_PARAMS, ONLY_PARAM, SORT_PARAM];
/** Every parameter this list writes, the open item aside: cleared as another view of the Overview is chosen. */
export const ITEMS_PARAMS: readonly string[] = [...STATE_PARAMS, ITEM_VIEW_PARAM];
const LISTS: ReadonlySet<string> = new Set(['assignee', 'priority', 'maker', 'in']);

/** The clauses every project shares, out of whatever a filter holds: what a view keeps and the server reads. */
const sharedClauses = (clauses: ListClauses): ListClauses => ({
  ...(clauses.projects === undefined ? {} : { projects: clauses.projects }),
  ...(clauses.assignees === undefined ? {} : { assignees: clauses.assignees }),
  ...(clauses.makers === undefined ? {} : { makers: clauses.makers }),
  ...(clauses.priorities === undefined ? {} : { priorities: clauses.priorities }),
  ...(clauses.due === undefined ? {} : { due: clauses.due }),
  ...(clauses.start === undefined ? {} : { start: clauses.start }),
  ...(clauses.estimate === undefined ? {} : { estimate: clauses.estimate }),
});

const sharedFilter = ({ any, hideFinished, ...own }: ListFilter): ListFilter => {
  const sets = (any ?? []).map(sharedClauses).filter((set) => Object.keys(set).length > 0);
  return {
    ...sharedClauses(own),
    ...(hideFinished === true ? { hideFinished } : {}),
    ...(sets.length === 0 ? {} : { any: sets }),
  };
};

export const stateIn = (search: string, base: ListState): ListState => {
  const asked = new URLSearchParams(search);
  const merged = new URLSearchParams();
  for (const [name, value] of Object.entries(filterAddress(base.filter)))
    if (value !== null) merged.set(name, value);
  for (const name of FILTER_PARAMS) {
    const value = asked.get(name);
    if (value !== null) merged.set(name, value);
  }
  const only = asked.get(ONLY_PARAM) ?? base.only;
  const sort = asked.get(SORT_PARAM) ?? base.sort;
  return {
    filter: sharedFilter(filterIn(merged.toString())),
    only: only === 'mine' || only === 'overdue' ? only : null,
    sort: sort === 'created' ? 'created' : 'due',
  };
};

const written = (state: ListState): Readonly<Record<string, string | null>> => ({
  ...filterAddress(sharedFilter(state.filter)),
  [ONLY_PARAM]: state.only,
  [SORT_PARAM]: state.sort,
});

const comparable = (name: string, value: string | null): string | null =>
  value !== null && LISTS.has(name) ? inOneOrder(value) : value;

/** What the address is to hold for `next` to be shown over the view `base`: `null` where the view's own value serves. */
export const changesTo = (base: ListState, next: ListState): AddressChanges => {
  const was = written(base);
  return Object.fromEntries(
    Object.entries(written(next)).map(([name, value]) => [
      name,
      comparable(name, value) === comparable(name, was[name] ?? null) ? null : (value ?? ''),
    ]),
  );
};

export const isModified = (base: ListState, state: ListState): boolean =>
  Object.values(changesTo(base, state)).some((value) => value !== null);

/** What `GET all-items` is asked: the filter as JSON text, left out where it asks nothing. */
export const requestOf = ({
  filter,
  only,
  sort,
}: ListState): Pick<AllItemsQuery, 'filter' | 'only' | 'sort'> => {
  const asked = keptFilter(filter);
  return {
    ...(Object.keys(asked).length === 0 ? {} : { filter: JSON.stringify(asked) }),
    ...(only === null ? {} : { only }),
    sort,
  };
};

/** The filter as the server takes it, asked or kept: an "or" of one set written twice, which the contract takes (D-542). */
const keptFilter = (filter: ListFilter): WorkspaceFilter => {
  const shared = sharedFilter(filter);
  const sets = shared.any ?? [];
  return {
    ...(shared.hideFinished === true ? { hideFinished: true } : {}),
    ...(sharedClauses(shared) as WorkspaceFilter),
    ...(sets.length === 0
      ? {}
      : {
          any: (sets.length === 1 ? [...sets, ...sets] : sets) as NonNullable<
            WorkspaceFilter['any']
          >,
        }),
  };
};

/** `held` is the view saved over: what of it the list has no control for, its density and columns, stays. */
export const definitionOf = (
  { filter, only, sort }: ListState,
  held?: WorkspaceViewDefinition,
): WorkspaceViewDefinition => {
  const kept = keptFilter(filter);
  const others: WorkspaceViewDefinition = { ...held, v: 1 };
  // Said anew below, or left off: what the list shows is what is kept of these.
  delete others.filter;
  delete others.only;
  delete others.sort;
  return {
    ...others,
    ...(Object.keys(kept).length === 0 ? {} : { filter: kept }),
    ...(only === null ? {} : { only }),
    sort,
  };
};

export const stateOfDefinition = (definition: WorkspaceView['definition']): ListState => {
  const { filter = {}, only = null, sort = 'due' } = definition;
  const sets = filter.any?.map((set) => JSON.stringify(set));
  // The one set written twice settles back to one.
  const any = filter.any?.filter((_, at) => sets?.indexOf(sets[at] ?? '') === at);
  return {
    filter: { ...filter, ...(any === undefined ? {} : { any }) },
    only,
    sort,
  };
};
