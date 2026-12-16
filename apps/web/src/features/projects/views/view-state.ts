/**
 * What a view shows the items as (plan G1.V, views spec §2, D-377): the quick filter, More filters, the grouping, the sort, the
 * fields it hides and a Board's density (D-394).
 * One codec writes it to the address and to a saved view's definition, so a saved view opens the same address and a link with
 * parameters reproduces a changed view exactly.
 *
 * - **Over a view.** On a saved view the address holds only what differs from it: a parameter left out is the view's own value,
 *   and an explicit empty one (`status=`) clears what the view holds. A standard view is the plain state, so its addresses read
 *   as they always have.
 * - **Modified** is the canonical address of what is shown differing from the view's own; the item open in the panel and the
 *   search box are never part of a view.
 * - **The definition is versioned**: one this build cannot read (a later version, or broken) is `null`, never thrown, and the
 *   screen keeps it out of its writes.
 */
import { Value } from '@sinclair/typebox/value';
import {
  SAVED_VIEW_DENSITIES,
  SAVED_VIEW_HIDDEN_FIELDS_MAX,
  SAVED_VIEW_SORTS,
  SavedViewDefinition,
  type ItemFilter,
  type SavedViewDensity,
  type TreeGrouping,
  type TreeSort,
} from '@purlay/types';
import type { Only } from '../project-work';
import { DEFAULT_HIDDEN, canonicalHidden, sameHidden } from '../parts/view-fields';
import { filterAddress, filterIn } from './more-filters';
import { groupingIn, onlyIn, sortIn } from './project-views';
import { treeGroupingOf, treeSortOf } from './saved-sort';

export interface ViewState {
  readonly only: Only | null;
  readonly filter: ItemFilter;
  readonly grouping: TreeGrouping | null;
  readonly sort: TreeSort;
  /** The fields it hides (`parts/view-fields.ts`); left out, the default set. Read through `hiddenOf`. */
  readonly hidden?: readonly string[];
  /** How much air a Board gives its cards; left out, comfortable. Read through `densityOf`. */
  readonly density?: SavedViewDensity;
}

/** The density a view's cards stand in when nothing else is asked; a Board's own when a view says none. */
export const DEFAULT_DENSITY: SavedViewDensity = 'comfortable';

/** A state's Board density, comfortable where it says nothing. */
export const densityOf = (state: ViewState): SavedViewDensity => state.density ?? DEFAULT_DENSITY;

/** The density an address names, left out for the default or a word a definition cannot keep. */
const densityIn = (search: string): { readonly density?: SavedViewDensity } => {
  const named = new URLSearchParams(search).get('density');
  const density = SAVED_VIEW_DENSITIES.find((each) => each === named);
  return density === undefined || density === DEFAULT_DENSITY ? {} : { density };
};

/** The fields a state hides, the default set where it says nothing. */
export const hiddenOf = (state: ViewState): readonly string[] =>
  canonicalHidden(state.hidden ?? DEFAULT_HIDDEN);

/** Every field shown, as the address writes it: a field's key never is `-`. */
const NONE_HIDDEN = '-';
const FIELD_KEY = /^[a-z][A-Za-z]{0,31}$/;

/** A standard view: nothing filtered, the stage tree, manual order. */
export const PLAIN_STATE: ViewState = { only: null, filter: {}, grouping: null, sort: 'manual' };

/** The parameters a view's state is written as, each written or cleared as one. */
const STATE_PARAMS = [
  'only',
  'group',
  'sort',
  'status',
  'assignee',
  'priority',
  'type',
  'due',
  'done',
  'blocked',
  'fields',
  'density',
] as const;
type StateParam = (typeof STATE_PARAMS)[number];
/** What the screen's address takes for a state: a value, `''` for a clause cleared on purpose, `null` to leave it out. */
export type StateAddress = Readonly<Record<StateParam, string | null>>;

/** Every parameter of a view's state left out: the view's own state again. */
export const CLEARED_STATE: StateAddress = {
  only: null,
  group: null,
  sort: null,
  status: null,
  assignee: null,
  priority: null,
  type: null,
  due: null,
  done: null,
  blocked: null,
  fields: null,
  density: null,
};

/** The lists whose order says nothing: written sorted, so the same choice is the same address. */
const UNORDERED: ReadonlySet<StateParam> = new Set(['status', 'assignee', 'priority', 'type']);
const LIST = ',';

const canonical = (param: StateParam, value: string | null): string | null =>
  value === null || !UNORDERED.has(param) ? value : value.split(LIST).sort().join(LIST);

/** The hidden fields as the address writes them: nothing for the default set, `-` for none hidden. */
const fieldsAddress = (hidden: readonly string[]): string | null =>
  sameHidden(hidden, DEFAULT_HIDDEN) ? null : hidden.length === 0 ? NONE_HIDDEN : hidden.join(LIST);

/** The hidden fields an address names: left out for the default set, keys that cannot be a field's dropped. */
const fieldsIn = (search: string): { readonly hidden?: readonly string[] } => {
  const named = new URLSearchParams(search).get('fields');
  if (named === null || named === '') return {};
  if (named === NONE_HIDDEN) return { hidden: [] };
  // At most what a saved view keeps: a longer list would be a definition the server refuses on Save.
  const hidden = canonicalHidden(named.split(LIST).filter((key) => FIELD_KEY.test(key))).slice(
    0,
    SAVED_VIEW_HIDDEN_FIELDS_MAX,
  );
  return sameHidden(hidden, DEFAULT_HIDDEN) ? {} : { hidden };
};

/** A state as its parameters, `null` for each default, lists in their canonical order. */
const paramsOf = (state: ViewState): StateAddress => {
  const written: Record<StateParam, string | null> = {
    only: state.only,
    group: state.grouping,
    sort: state.sort === 'manual' ? null : state.sort,
    ...filterAddress(state.filter),
    fields: fieldsAddress(hiddenOf(state)),
    density: densityOf(state) === DEFAULT_DENSITY ? null : densityOf(state),
  };
  for (const param of STATE_PARAMS) written[param] = canonical(param, written[param]);
  return written;
};

/** What the address asks a view to show: each parameter it holds, even empty, over the view's own value. */
export const stateIn = (search: string, base: ViewState): ViewState => {
  const asked = new URLSearchParams(search);
  const own = paramsOf(base);
  const merged = new URLSearchParams();
  for (const param of STATE_PARAMS) {
    const value = asked.has(param) ? asked.get(param) : own[param];
    if (value !== null && value !== '') merged.set(param, value);
  }
  const read = `?${merged.toString()}`;
  return {
    only: onlyIn(read),
    filter: filterIn(read),
    grouping: groupingIn(read),
    sort: sortIn(read),
    ...fieldsIn(read),
    ...densityIn(read),
  };
};

/**
 * The address's changes that show `next` over the view `base`: left out where the two agree, the value where they differ, and
 * an empty value where `next` clears what `base` holds.
 */
export const addressOf = (base: ViewState, next: ViewState): StateAddress => {
  const own = paramsOf(base);
  const wanted = paramsOf(next);
  const changes: Record<StateParam, string | null> = { ...wanted };
  for (const param of STATE_PARAMS)
    changes[param] = wanted[param] === own[param] ? null : (wanted[param] ?? '');
  return changes;
};

/** Whether what is shown differs from the view's own state. */
export const isModified = (base: ViewState, state: ViewState): boolean =>
  Object.values(addressOf(base, state)).some((value) => value !== null);

const hasClauses = (filter: ItemFilter): boolean => Object.keys(filter).length > 0;

/** More filters' clauses as a definition keeps them: the same clauses, in lists of its own. */
const savedFilterOf = (filter: ItemFilter): NonNullable<SavedViewDefinition['filter']> => ({
  ...(filter.statuses === undefined ? {} : { statuses: [...filter.statuses] }),
  ...(filter.assignees === undefined ? {} : { assignees: [...filter.assignees] }),
  ...(filter.priorities === undefined ? {} : { priorities: [...filter.priorities] }),
  ...(filter.types === undefined ? {} : { types: [...filter.types] }),
  ...(filter.due === undefined ? {} : { due: filter.due }),
  ...(filter.hideFinished === undefined ? {} : { hideFinished: filter.hideFinished }),
  ...(filter.blocked === undefined ? {} : { blocked: filter.blocked }),
});

/** A state as a saved view keeps it, its defaults left out: the fields it hides only where they are not the default set. */
export const definitionOf = (state: ViewState): SavedViewDefinition => {
  const hidden = hiddenOf(state);
  // The address offers no sort a view cannot keep (`SORTS`); one that is not kept is the default.
  const sort = SAVED_VIEW_SORTS.find((each) => each === state.sort);
  return {
    v: 1,
    ...(state.only === null ? {} : { only: state.only }),
    ...(hasClauses(state.filter) ? { filter: savedFilterOf(state.filter) } : {}),
    ...(state.grouping === null ? {} : { group: state.grouping }),
    ...(sort === undefined || sort === 'manual' ? {} : { sort }),
    ...(sameHidden(hidden, DEFAULT_HIDDEN) ? {} : { fields: { hidden: [...hidden] } }),
    ...(densityOf(state) === DEFAULT_DENSITY ? {} : { density: densityOf(state) }),
  };
};

export const stateOfDefinition = (definition: SavedViewDefinition): ViewState => ({
  only: definition.only ?? null,
  filter: definition.filter ?? {},
  grouping: treeGroupingOf(definition),
  sort: treeSortOf(definition),
  ...(definition.fields === undefined || sameHidden(definition.fields.hidden, DEFAULT_HIDDEN)
    ? {}
    : { hidden: canonicalHidden(definition.fields.hidden) }),
  ...(definition.density === undefined || definition.density === DEFAULT_DENSITY
    ? {}
    : { density: definition.density }),
});

/** A definition this build reads, or `null` for one it cannot: a later version, or one that is not a definition. */
export const readDefinition = (received: unknown): SavedViewDefinition | null =>
  Value.Check(SavedViewDefinition, received) ? received : null;
