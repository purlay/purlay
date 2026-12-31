/**
 * A project's filter in the address (design §6.34, D-542): each clause a parameter of its own, so a view is shared as a link and
 * kept on reload. The filter itself is pure (`filterMatcher`, `packages/types/src/projects-filter.ts`); this reads it from the
 * address, writes it back, and leaves out what the project no longer holds — a status renamed away, a type removed, a person
 * gone — which the screen then says.
 *
 *   status=<id>,<id>  assignee=<id>,none  priority=urgent,high  type=<id>  label=<id>,none  maker=<id>,none
 *   due=before:YYYY-MM-DD | between:YYYY-MM-DD..YYYY-MM-DD | range:this_week | none  start= as due
 *   estimate=60~480 | 60~ | ~480 | none  done=hide  blocked=1  in=<id>,none
 *   or=status=<id>,<id>;due=range:today|assignee=none
 *
 * `none` among the labels is an item without one, among the makers an account deleted for good. `field` holds every clause on the
 * project's own fields (D-457, F6), written by `field-filters.ts`. `or` holds the "or" sets, `|` between them, each the same
 * parameters written the same way with `;` between them. A value that is not one of its clause's is dropped, never guessed. `in`,
 * the projects, is a clause of the list over every project alone (`list-filter.ts`).
 */
import {
  ESTIMATE_MAX_MINUTES,
  SAVED_VIEW_SETS_MAX,
  WORK_ITEM_PRIORITIES,
  settledFilter,
  type DayClause,
  type EstimateClause,
  type ItemFilter,
  type ProjectField,
  type WorkItemPriority,
} from '@purlay/types';
import { isDay } from '../../../ui/calendar-month';
import { fieldFilterAddress, fieldFilterIn, isDateRange } from './field-filters';
import type { ListClauses, ListFilter } from './list-filter';

/** The clauses that are lists: their order says nothing, so one choice is written in one order. */
export const FILTER_LISTS = [
  'status',
  'assignee',
  'priority',
  'type',
  'label',
  'maker',
  'in',
] as const;
/** The clauses a filter and each of its "or" sets may hold, each a parameter. */
const CLAUSE_PARAMS = [...FILTER_LISTS, 'due', 'start', 'estimate', 'field'] as const;
type ClauseParam = (typeof CLAUSE_PARAMS)[number];
/** The parameters a filter owns, each written or cleared as one. */
type FilterParam = ClauseParam | 'done' | 'blocked' | 'or';

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** Nobody, no label, no day, no estimate, as the address says it. */
const NONE = 'none';
const HIDE = 'hide';
/** Blocked only, as the address says it. */
const ON = '1';
const LIST = ',';
const BOUNDS = '~';
const SETS = '|';
const SET_CLAUSES = ';';
const SET_VALUE = '=';

/** The values of a list, each once: a saved view keeps none twice. */
const listIn = (params: URLSearchParams, name: ClauseParam): string[] => [
  ...new Set((params.get(name) ?? '').split(LIST).filter((value) => value !== '')),
];

const idsIn = (params: URLSearchParams, name: ClauseParam): string[] =>
  listIn(params, name).filter((value) => ID.test(value));

const idsOrNoneIn = (params: URLSearchParams, name: ClauseParam): (string | null)[] =>
  listIn(params, name)
    .filter((value) => value === NONE || ID.test(value))
    .map((value) => (value === NONE ? null : value));

const isPriority = (value: string): value is WorkItemPriority =>
  (WORK_ITEM_PRIORITIES as readonly string[]).includes(value);

const dayIn = (value: string | null): DayClause | undefined => {
  if (value === NONE) return { kind: 'none' };
  const [kind, days = ''] = (value ?? '').split(':');
  if (kind === 'before' && isDay(days)) return { kind: 'before', day: days };
  if (kind === 'range' && isDateRange(days)) return { kind: 'range', range: days };
  const [from = '', to = ''] = days.split('..');
  if (kind === 'between' && isDay(from) && isDay(to) && from <= to)
    return { kind: 'between', from, to };
  return undefined;
};

const dayWord = (day: DayClause): string => {
  switch (day.kind) {
    case 'none':
      return NONE;
    case 'before':
      return `before:${day.day}`;
    case 'between':
      return `between:${day.from}..${day.to}`;
    case 'range':
      return `range:${day.range}`;
  }
};

/** Whole minutes, blank for no bound; what is neither, or past an estimate's bound, is no clause. */
const ESTIMATE = /^(\d*)~(\d*)$/;

const estimateIn = (value: string | null): EstimateClause | undefined => {
  if (value === NONE) return { none: true };
  const [, least = '', most = ''] = ESTIMATE.exec(value ?? '') ?? [];
  const atLeast = Number(least);
  const atMost = Number(most);
  if (atLeast > ESTIMATE_MAX_MINUTES || atMost > ESTIMATE_MAX_MINUTES) return undefined;
  if (least === '') return most === '' ? undefined : { atMost };
  if (most === '') return { atLeast };
  return atLeast <= atMost ? { atLeast, atMost } : undefined;
};

const estimateWord = (estimate: EstimateClause): string => {
  if ('none' in estimate) return NONE;
  const least = 'atLeast' in estimate ? String(estimate.atLeast) : '';
  return `${least}${BOUNDS}${estimate.atMost === undefined ? '' : String(estimate.atMost)}`;
};

/** A clause by its name, or nothing for one that asks nothing. */
const part = <Key extends keyof ListClauses>(
  key: Key,
  value: ListClauses[Key] | undefined,
): Pick<ListClauses, Key> | Record<string, never> => {
  const silent = value === undefined || (Array.isArray(value) && value.length === 0);
  return silent ? {} : ({ [key]: value } as Pick<ListClauses, Key>);
};

/** The clauses parameters ask for: a filter's own from the address, or a set's from its own. */
const clausesIn = (params: URLSearchParams): ListClauses => ({
  ...part('projects', idsOrNoneIn(params, 'in')),
  ...part('statuses', idsIn(params, 'status')),
  ...part('assignees', idsOrNoneIn(params, 'assignee')),
  ...part('priorities', listIn(params, 'priority').filter(isPriority)),
  ...part('types', idsIn(params, 'type')),
  ...part('labels', idsOrNoneIn(params, 'label')),
  ...part('makers', idsOrNoneIn(params, 'maker')),
  ...part('due', dayIn(params.get('due'))),
  ...part('start', dayIn(params.get('start'))),
  ...part('estimate', estimateIn(params.get('estimate'))),
  ...part('fields', fieldFilterIn(params.get('field'))),
});

/** A set's words as parameters: a name that is no clause's is left out, `done`, `blocked` and `or` among them. */
const setParams = (written: string): URLSearchParams => {
  const params = new URLSearchParams();
  for (const clause of written.split(SET_CLAUSES)) {
    const at = clause.indexOf(SET_VALUE);
    params.append(clause.slice(0, Math.max(at, 0)), clause.slice(at + 1));
  }
  return params;
};

/**
 * The "or" sets an address asks for. More than a view keeps are none: the first few alone would hide what the others keep, and
 * a filter read in part shows items too many, never too few (D-542).
 */
const setsIn = (written: string | null): Pick<ListFilter, 'any'> => {
  const sets = (written ?? '')
    .split(SETS)
    .map((set) => clausesIn(setParams(set)))
    .filter((set) => Object.keys(set).length > 0);
  return sets.length === 0 || sets.length > SAVED_VIEW_SETS_MAX ? {} : { any: sets };
};

/** The filter an address asks for; a value that is not one of its clause's is not read. */
export const filterIn = (search: string): ListFilter => {
  const params = new URLSearchParams(search);
  return settledFilter({
    ...clausesIn(params),
    ...(params.get('done') === HIDE ? { hideFinished: true } : {}),
    ...(params.get('blocked') === ON ? { blocked: true } : {}),
    ...setsIn(params.get('or')),
  });
};

const joined = (values: readonly (string | null)[] | undefined): string | null =>
  values === undefined || values.length === 0
    ? null
    : values.map((value) => value ?? NONE).join(LIST);

const clauseAddress = (clauses: ListClauses): Readonly<Record<ClauseParam, string | null>> => ({
  in: joined(clauses.projects),
  status: joined(clauses.statuses),
  assignee: joined(clauses.assignees),
  priority: joined(clauses.priorities),
  type: joined(clauses.types),
  label: joined(clauses.labels),
  maker: joined(clauses.makers),
  due: clauses.due === undefined ? null : dayWord(clauses.due),
  start: clauses.start === undefined ? null : dayWord(clauses.start),
  estimate: clauses.estimate === undefined ? null : estimateWord(clauses.estimate),
  field: fieldFilterAddress(clauses.fields),
});

/** A list as the address writes it whatever order it was made in: the same choice is the same address. */
export const inOneOrder = (list: string): string => list.split(LIST).sort().join(LIST);

const LISTS: ReadonlySet<string> = new Set(FILTER_LISTS);

const setWord = (set: ListClauses): string => {
  const written = clauseAddress(set);
  return CLAUSE_PARAMS.flatMap((name) => {
    const value = written[name];
    if (value === null) return [];
    return [`${name}${SET_VALUE}${LISTS.has(name) ? inOneOrder(value) : value}`];
  }).join(SET_CLAUSES);
};

/** The address's parameters for a filter: every one it owns, `null` for a clause it does not hold. The sets keep their order. */
export const filterAddress = (
  filter: ListFilter,
): Readonly<Record<FilterParam, string | null>> => ({
  ...clauseAddress(filter),
  done: filter.hideFinished === true ? HIDE : null,
  blocked: filter.blocked === true ? ON : null,
  or: filter.any === undefined ? null : filter.any.map(setWord).join(SETS),
});

/** What the project holds now, which a filter's ids are read against; `people` is `null` until the members are read. */
export interface KnownValues {
  readonly statuses: ReadonlySet<string>;
  readonly types: ReadonlySet<string>;
  readonly people: ReadonlySet<string> | null;
  /** The project's labels (D-439), from its snapshot; `null` until it is read. */
  readonly labels: ReadonlySet<string> | null;
  /**
   * The project's own fields (D-457), from its snapshot; `null` until it is read. A view's references to them are read on their own
   * (`known-fields.ts`), as a field since deleted is passed over without a word.
   */
  readonly fields?: readonly ProjectField[] | null;
}

/** The values that are still held, none (`null`) among them; the same list where all are, or where what is held is not read yet. */
const stillHeld = <Id extends string | null>(
  values: readonly Id[] | undefined,
  held: ReadonlySet<string> | null,
): readonly Id[] | undefined =>
  held === null || values === undefined || values.every((id) => id === null || held.has(id))
    ? values
    : values.filter((id) => id === null || held.has(id));

/** A filter's own clauses, or a set's, with only what the project still holds; the same object where that is all of it. */
const knownClauses = (clauses: ItemFilter, known: KnownValues): ItemFilter => {
  const { statuses, types, assignees, labels, ...rest } = clauses;
  const held = {
    statuses: stillHeld(statuses, known.statuses),
    types: stillHeld(types, known.types),
    assignees: stillHeld(assignees, known.people),
    labels: stillHeld(labels, known.labels),
  };
  if (
    held.statuses === statuses &&
    held.types === types &&
    held.assignees === assignees &&
    held.labels === labels
  )
    return clauses;
  return {
    ...rest,
    ...part('statuses', held.statuses),
    ...part('types', held.types),
    ...part('assignees', held.assignees),
    ...part('labels', held.labels),
  };
};

/**
 * The filter with only what the project still holds, in its "or" sets too, and whether anything was left out: an address kept
 * from before a status was removed asks for nothing that can match, and the screen says so rather than showing an empty list.
 * Who made an item is not judged: what a person made stays when they have left. The fields' clauses are read on their own
 * (`known-fields.ts`).
 */
export const knownFilter = (
  filter: ItemFilter,
  known: KnownValues,
): { readonly filter: ItemFilter; readonly dropped: boolean } => {
  const own = knownClauses(filter, known);
  const sets = filter.any?.map((set) => knownClauses(set, known));
  const dropped = own !== filter || sets?.some((set, at) => set !== filter.any?.[at]) === true;
  if (!dropped) return { filter, dropped };
  return {
    filter: settledFilter({ ...own, ...(sets === undefined ? {} : { any: sets }) }),
    dropped,
  };
};
