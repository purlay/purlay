/**
 * What a view shows the items as (plan G1.V, views spec §2, D-377): the quick filter, More filters, the grouping, the sort, the
 * fields it hides, the List's column order and widths (D-433), the density of a List's rows and a Board's cards (D-394, D-436)
 * and the Board's columns it leaves out (D-464), and the List's calculations under its fields (`calc=`, F8).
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
 * - **The List writes its columns as `cols=`** (the shown columns past Item, in order) and `w=` (changed widths); every other
 *   view writes the fields it hides as `fields=`. A List still reads an old `fields=` link; an asked `cols=` wins over it. The
 *   project's own fields a List hides (`f:` and the field's id, D-457 F6) are `hide=`, apart from its own columns, as every field
 *   is shown unless hidden. The functions take `list` for the List's way: the address and the definition are the same codec, only
 *   the columns differ. More filters' clauses on the fields are `field=` (`field-filters.ts`).
 * - **A Board's `cols=`** names the project's fields its cards show, and its definition keeps them as `columns.order`
 *   (`card-fields.ts`, F7): none until shown, so a field made later is hidden on the card.
 */
import { Value } from '@sinclair/typebox/value';
import {
  MANUAL_ORDER,
  SAVED_VIEW_DEFINITION_MAX_BYTES,
  SAVED_VIEW_DENSITIES,
  SAVED_VIEW_HIDDEN_FIELDS_MAX,
  SAVED_VIEW_HIDDEN_LANES_MAX,
  SAVED_VIEW_LANE_KEY_PATTERN,
  SavedViewDefinition,
  isFieldRef,
  savedViewDefinitionBytes,
  type FieldRef,
  type ItemFilter,
  type SavedCalcs,
  type SavedViewDensity,
  type TreeGrouping,
  type TreeSort,
} from '@purlay/types';
import type { Only } from '../project-work';
import type { ViewLanes } from './board-lanes';
import { cardAddress, cardIn, cardOfDefinition, savedCardOf } from './card-fields';
import { DEFAULT_HIDDEN, canonicalHidden, sameHidden } from '../parts/view-fields';
import {
  ITEM_COLUMN,
  LIST_COLUMNS,
  STANDARD_ORDER,
  columnOrder,
  hiddenInLegacy,
  hiddenSinceSaved,
  shownOrder,
  widthsAddress,
  widthsIn,
  widthsOf,
  widthsRecord,
  withShownOrder,
  type ColumnWidths,
} from './list-columns';
import { calcsAddress, calcsIn, calcsPart, drawnCalcs } from './calcs-address';
import { filterAddress, filterIn } from './more-filters';
import { groupingIn, onlyIn, sortIn } from './project-views';
import { drawnFilterOf } from './saved-filter';
import { treeGroupingOf, treeSortOf } from './saved-sort';
import { chainAddress, definitionSort } from './sort-chain';

export interface ViewState {
  readonly only: Only | null;
  readonly filter: ItemFilter;
  readonly grouping: TreeGrouping | null;
  readonly sort: TreeSort;
  /** The fields it hides (`parts/view-fields.ts`); left out, the default set. Read through `hiddenOf`. */
  readonly hidden?: readonly string[];
  /** The List's columns past Item in the order they stand, only where it is not the standard one. Read through `orderOf`. */
  readonly order?: readonly string[];
  /** The List's widths a person changed (`list-columns.ts`), only where any are. */
  readonly widths?: ColumnWidths;
  /** How much air a List gives its rows and a Board its cards; left out, comfortable. Read through `densityOf`. */
  readonly density?: SavedViewDensity;
  /**
   * The Board's columns it leaves out (D-464); left out (or `undefined`, as a change that shows them all writes it), every
   * column. Made through `lanesOf`, so it is never empty.
   */
  readonly lanes?: ViewLanes | undefined;
  /** The List's calculations under its fields that differ from their defaults (F8, `calcs-address.ts`); left out, none. */
  readonly calcs?: SavedCalcs | undefined;
  /** The project's fields a Board's cards show (`card-fields.ts`, F7); left out, none. */
  readonly card?: readonly FieldRef[] | undefined;
}

const LANE_KEY = new RegExp(SAVED_VIEW_LANE_KEY_PATTERN);

/**
 * The lanes part of a state from hidden keys and the empty check: keys that cannot be one dropped, the rest sorted, distinct
 * and capped, and nothing where neither says anything, so a state holds a clause the server takes or none.
 */
export const lanesOf = (
  hidden: readonly string[],
  emptyHidden: boolean,
): { readonly lanes?: ViewLanes } => {
  const keys = [...new Set(hidden.filter((key) => LANE_KEY.test(key)))]
    .sort()
    .slice(0, SAVED_VIEW_HIDDEN_LANES_MAX);
  if (keys.length === 0 && !emptyHidden) return {};
  return {
    lanes: {
      ...(keys.length === 0 ? {} : { hidden: keys }),
      ...(emptyHidden ? { empty: 'hidden' as const } : {}),
    },
  };
};

/** A state's List column order past Item, the standard one where it says none. */
const orderOf = (state: ViewState): readonly string[] => columnOrder(state.order);

const sameList = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((key, at) => key === b[at]);

/** An order as a state keeps it: left out where it is the standard one. */
const orderPart = (order: readonly string[]): { readonly order?: readonly string[] } =>
  sameList(order, STANDARD_ORDER) ? {} : { order };

/** Widths as a state keeps them: left out where none changed. */
const widthsPart = (widths: ColumnWidths): { readonly widths?: ColumnWidths } =>
  widths.length === 0 ? {} : { widths };

/** Hidden fields as a state keeps them: left out where they are the default set. */
const hiddenPart = (hidden: readonly string[]): { readonly hidden?: readonly string[] } =>
  sameHidden(hidden, DEFAULT_HIDDEN) ? {} : { hidden: canonicalHidden(hidden) };

/** The density a view's rows and cards stand in when it says none. */
export const DEFAULT_DENSITY: SavedViewDensity = 'comfortable';

/** A state's density, comfortable where it says nothing. */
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
export const PLAIN_STATE: ViewState = {
  only: null,
  filter: {},
  grouping: null,
  sort: MANUAL_ORDER,
};

/** The parameters a view's state is written as, each written or cleared as one. */
const STATE_PARAMS = [
  'only',
  'group',
  'sort',
  'status',
  'assignee',
  'priority',
  'type',
  'label',
  'due',
  'done',
  'blocked',
  'field',
  'fields',
  'cols',
  'hide',
  'w',
  'density',
  'lanes',
  'empty',
  'calc',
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
  label: null,
  due: null,
  done: null,
  blocked: null,
  field: null,
  fields: null,
  cols: null,
  hide: null,
  w: null,
  density: null,
  lanes: null,
  empty: null,
  calc: null,
};

/** The lists whose order says nothing: written sorted, so the same choice is the same address. */
const UNORDERED: ReadonlySet<StateParam> = new Set([
  'status',
  'assignee',
  'priority',
  'type',
  'label',
  'lanes',
  'hide',
]);
const LIST = ',';

/** The lanes an address names (`lanes=` the hidden keys, `empty=hidden`), as `lanesOf` keeps them. */
const lanesIn = (search: string): { readonly lanes?: ViewLanes } => {
  const asked = new URLSearchParams(search);
  const named = asked.get('lanes');
  return lanesOf(named === null ? [] : named.split(LIST), asked.get('empty') === 'hidden');
};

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
  const hidden = canonicalHidden(
    named.split(LIST).filter((key) => FIELD_KEY.test(key) || isFieldRef(key)),
  ).slice(0, SAVED_VIEW_HIDDEN_FIELDS_MAX);
  return sameHidden(hidden, DEFAULT_HIDDEN) ? {} : { hidden };
};

/** The project's fields a List hides (D-457, F6), as `hide=` writes them: nothing for none, every field being shown by default. */
const hideAddress = (hidden: readonly string[]): string | null => {
  const fields = hidden.filter(isFieldRef);
  return fields.length === 0 ? null : fields.join(LIST);
};

/** The project's fields `hide=` names, each once, at most what a saved view hides. */
const hideIn = (read: string): readonly string[] =>
  canonicalHidden(
    (new URLSearchParams(read).get('hide') ?? '').split(LIST).filter((key) => isFieldRef(key)),
  ).slice(0, SAVED_VIEW_HIDDEN_FIELDS_MAX);

/** The List's shown columns as `cols=` writes them: nothing for the standard List's, `-` for none past Item. */
const colsAddress = (state: ViewState): string | null => {
  const shown = shownOrder(orderOf(state), new Set(hiddenOf(state)));
  const standard = shownOrder(STANDARD_ORDER, new Set(DEFAULT_HIDDEN));
  if (sameList(shown, standard)) return null;
  return shown.length === 0 ? NONE_HIDDEN : shown.join(LIST);
};

/**
 * The List's columns `cols=` asks over `base`: the shown ones in the order it names, each hidden column keeping its place in the
 * base's order (so a move never shuffles what is out of sight), and the base's hidden fields that are no List column kept.
 * `null` where it names no column this build has (a later build's, a mistyped link): no ask, rather than Item alone.
 */
const colsIn = (
  written: string,
  base: ViewState,
): { readonly order?: readonly string[]; readonly hidden?: readonly string[] } | null => {
  const asked =
    written === NONE_HIDDEN
      ? []
      : [...new Set(written.split(LIST))].filter(
          (key) => key !== ITEM_COLUMN && LIST_COLUMNS.has(key),
        );
  if (written !== NONE_HIDDEN && asked.length === 0) return null;
  const shown = new Set(asked);
  const order = withShownOrder(orderOf(base), asked);
  const hidden = [
    ...hiddenOf(base).filter((key) => !LIST_COLUMNS.has(key)),
    ...STANDARD_ORDER.filter((key) => !shown.has(key)),
  ];
  return { ...orderPart(order), ...hiddenPart(hidden) };
};

/** A state as its parameters, `null` for each default, lists in their canonical order. */
const paramsOf = (state: ViewState, list: boolean): StateAddress => {
  const written: Record<StateParam, string | null> = {
    only: state.only,
    group: state.grouping,
    sort: chainAddress(state.sort),
    ...filterAddress(state.filter),
    fields: list ? null : fieldsAddress(hiddenOf(state)),
    cols: list ? colsAddress(state) : cardAddress(state.card),
    hide: list ? hideAddress(hiddenOf(state)) : null,
    w: list ? widthsAddress(state.widths ?? []) : null,
    density: densityOf(state) === DEFAULT_DENSITY ? null : densityOf(state),
    lanes: state.lanes?.hidden?.join(LIST) ?? null,
    empty: state.lanes?.empty ?? null,
    calc: list ? calcsAddress(state.calcs) : null,
  };
  for (const param of STATE_PARAMS) written[param] = canonical(param, written[param]);
  return written;
};

type ColumnsPart = Pick<ViewState, 'hidden' | 'order' | 'widths'>;

/**
 * The columns and fields the address asks: the List's own by `cols=`, else an asked `fields=`, else the view's own; the project's
 * fields it hides by `hide=` alone (D-457, F6), whatever the List's own columns say.
 */
const columnsIn = (asked: URLSearchParams, read: string, base: ViewState): ColumnsPart => {
  const { hidden, ...rest } = ownColumnsIn(asked, read, base);
  const own = (hidden ?? DEFAULT_HIDDEN).filter((key) => !isFieldRef(key));
  return { ...rest, ...hiddenPart([...own, ...hideIn(read)]) };
};

/** The List's own columns the address asks: an asked `cols=`, else an asked `fields=`, else the view's own. */
const ownColumnsIn = (asked: URLSearchParams, read: string, base: ViewState): ColumnsPart => {
  const widths = { ...widthsPart(widthsIn(new URLSearchParams(read).get('w') ?? '')) };
  const cols = asked.get('cols');
  const fromCols = cols === null || cols === '' ? null : colsIn(cols, base);
  if (fromCols !== null) return { ...fromCols, ...widths };
  if (asked.has('fields'))
    return {
      ...orderPart(orderOf(base)),
      ...hiddenPart(hiddenInLegacy(fieldsIn(read).hidden ?? DEFAULT_HIDDEN)),
      ...widths,
    };
  if (cols === '') return widths;
  return { ...orderPart(orderOf(base)), ...hiddenPart(hiddenOf(base)), ...widths };
};

/** What the address asks a view to show: each parameter it holds, even empty, over the view's own value. */
export const stateIn = (search: string, base: ViewState, list = false): ViewState => {
  const asked = new URLSearchParams(search);
  const own = paramsOf(base, list);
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
    ...(list ? columnsIn(asked, read, base) : { ...fieldsIn(read), ...cardIn(read) }),
    ...densityIn(read),
    ...lanesIn(read),
    ...(list ? calcsIn(read) : {}),
  };
};

/**
 * The address's changes that show `next` over the view `base`: left out where the two agree, the value where they differ, and
 * an empty value where `next` clears what `base` holds.
 */
export const addressOf = (base: ViewState, next: ViewState, list = false): StateAddress => {
  const own = paramsOf(base, list);
  const wanted = paramsOf(next, list);
  const changes: Record<StateParam, string | null> = { ...wanted };
  for (const param of STATE_PARAMS)
    changes[param] = wanted[param] === own[param] ? null : (wanted[param] ?? '');
  return changes;
};

/** Whether what is shown differs from the view's own state. */
export const isModified = (base: ViewState, state: ViewState, list = false): boolean =>
  Object.values(addressOf(base, state, list)).some((value) => value !== null);

const hasClauses = (filter: ItemFilter): boolean => Object.keys(filter).length > 0;

/** More filters' clauses as a definition keeps them: the same clauses, in lists of its own. */
const savedFilterOf = (filter: ItemFilter): NonNullable<SavedViewDefinition['filter']> => ({
  ...(filter.statuses === undefined ? {} : { statuses: [...filter.statuses] }),
  ...(filter.assignees === undefined ? {} : { assignees: [...filter.assignees] }),
  ...(filter.priorities === undefined ? {} : { priorities: [...filter.priorities] }),
  ...(filter.types === undefined ? {} : { types: [...filter.types] }),
  ...(filter.labels === undefined ? {} : { labels: [...filter.labels] }),
  ...(filter.due === undefined ? {} : { due: filter.due }),
  ...(filter.hideFinished === undefined ? {} : { hideFinished: filter.hideFinished }),
  ...(filter.blocked === undefined ? {} : { blocked: filter.blocked }),
  ...(filter.fields === undefined || filter.fields.length === 0
    ? {}
    : { fields: [...filter.fields] }),
});

/**
 * The List's columns as a definition keeps them: the whole order, always, and the widths changed. Always written, so a List view
 * this build saved is never read as one saved before the model (`stateOfDefinition`), and an older build's Save guard (D-431)
 * keeps its hands off it after a rollback.
 */
const savedColumnsOf = (state: ViewState): Pick<SavedViewDefinition, 'columns'> => {
  const widths = widthsRecord(state.widths ?? []);
  return { columns: { order: [...orderOf(state)], ...(widths === undefined ? {} : { widths }) } };
};

/**
 * A state as a saved view keeps it, its defaults left out: the fields it hides only where they are not the default set, and a
 * List's columns (`list`) only where they differ from the standard List's.
 */
export const definitionOf = (state: ViewState, list = false): SavedViewDefinition => {
  const hidden = hiddenOf(state);
  return {
    v: 1,
    ...(state.only === null ? {} : { only: state.only }),
    ...(hasClauses(state.filter) ? { filter: savedFilterOf(state.filter) } : {}),
    ...(state.grouping === null ? {} : { group: state.grouping }),
    ...definitionSort(state.sort),
    ...(sameHidden(hidden, DEFAULT_HIDDEN) ? {} : { fields: { hidden: [...hidden] } }),
    ...(list ? savedColumnsOf(state) : savedCardOf(state.card)),
    ...(densityOf(state) === DEFAULT_DENSITY ? {} : { density: densityOf(state) }),
    ...(state.lanes === undefined ? {} : { lanes: savedLanesOf(state.lanes) }),
    ...(list ? calcsPart(state.calcs) : {}),
  };
};

/** A state's lanes as a definition keeps them, in lists of its own. */
const savedLanesOf = (lanes: ViewLanes): NonNullable<SavedViewDefinition['lanes']> => ({
  ...(lanes.hidden === undefined ? {} : { hidden: [...lanes.hidden] }),
  ...(lanes.empty === undefined ? {} : { empty: lanes.empty }),
});

/**
 * A saved view's state. A List view (`list`) without `columns` was saved before the model, by this build never (it always writes
 * them): it is read as the List of then, the columns added with the model hidden (D-433's merge rule). One with them keeps a
 * column added since it was saved, which its order does not name, hidden as well (`hiddenSinceSaved`: Labels, D-439). Read off
 * what the view says, never its time, so a rename, a share or a copy of it changes nothing. A Board's fields are read as kept:
 * its card's estimate is no new List column.
 */
export const stateOfDefinition = (definition: SavedViewDefinition, list = false): ViewState => {
  const kept = definition.fields?.hidden ?? DEFAULT_HIDDEN;
  const order = definition.columns?.order;
  const hidden = !list
    ? kept
    : definition.columns === undefined
      ? hiddenInLegacy(kept)
      : order === undefined
        ? kept
        : hiddenSinceSaved(kept, order);
  return {
    only: definition.only ?? null,
    filter: drawnFilterOf(definition.filter ?? {}),
    grouping: treeGroupingOf(definition),
    sort: treeSortOf(definition),
    ...hiddenPart(hidden),
    ...orderPart(columnOrder(definition.columns?.order)),
    ...widthsPart(widthsOf(definition.columns?.widths)),
    ...(definition.density === undefined || definition.density === DEFAULT_DENSITY
      ? {}
      : { density: definition.density }),
    // Read as an address's are, so one another client saved unsorted is the same state as this build's.
    ...lanesOf(definition.lanes?.hidden ?? [], definition.lanes?.empty === 'hidden'),
    ...(list ? calcsPart(drawnCalcs(definition.calcs)) : cardOfDefinition(definition)),
  };
};

/**
 * Whether a definition is within the bound the server holds it to (D-377, 4 096 octets of compact JSON). A view over it is
 * refused with its reason before it is sent, never cut to fit: a filter of many people crowds out its columns (spec §9.1).
 */
export const definitionFits = (definition: SavedViewDefinition): boolean =>
  savedViewDefinitionBytes(definition) <= SAVED_VIEW_DEFINITION_MAX_BYTES;

/** A definition this build reads, or `null` for one it cannot: a later version, or one that is not a definition. */
export const readDefinition = (received: unknown): SavedViewDefinition | null =>
  Value.Check(SavedViewDefinition, received) ? received : null;

/**
 * `now`, with every part of it that says what the same part of `was` says taken from `was`: a new view state keeps the sort,
 * the columns and the filter it did not change as the same objects, so what is memoised on them is not made again (D-445).
 */
export const sharingParts = <T extends object>(was: T, now: T): T => {
  const before = new Map<string, unknown>(Object.entries(was));
  const kept = Object.fromEntries(
    Object.entries(now).map(([part, value]: [string, unknown]) => {
      const same = before.get(part);
      return [part, JSON.stringify(same) === JSON.stringify(value) ? same : value];
    }),
  );
  return { ...now, ...kept };
};
