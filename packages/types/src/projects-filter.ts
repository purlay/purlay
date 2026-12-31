/**
 * What a project's filter keeps, and the one rule that says whether an item passes it (design §6.34, D-542): the clauses of the
 * filter's own, every one at once, and where there are "or" sets, one of them whole. Pure, over the project's snapshot, so
 * every view, the count on the Filter button and a saved view read a filter the same way.
 */
import type { ProjectLabel, SnapshotItem, WorkItemPriority } from './projects';
import { daysOfRange, isWithin } from './projects-date-ranges';
import { fieldRules, fieldsMatcher } from './projects-field-views';
import type { ProjectField } from './projects-fields';
import type { DateRange, FieldClause, SavedFilter } from './projects-views';

/** The day an item is due or starts: before a day, between two (both kept), none, or in a range read on today. */
export type DayClause =
  | { readonly kind: 'before'; readonly day: string }
  | { readonly kind: 'between'; readonly from: string; readonly to: string }
  | { readonly kind: 'none' }
  | { readonly kind: 'range'; readonly range: DateRange };

/** An item's estimate, in minutes: at least, at most or both, or none. An item without one is in no range. */
export type EstimateClause =
  | { readonly atLeast: number; readonly atMost?: number }
  | { readonly atMost: number }
  | { readonly none: true };

/** Clauses that all hold at once, each any of its values. A clause absent, or a list left empty, keeps every item. */
export interface ItemClauses {
  readonly statuses?: readonly string[];
  /** `null` is an item given to nobody. */
  readonly assignees?: readonly (string | null)[];
  readonly priorities?: readonly WorkItemPriority[];
  readonly types?: readonly string[];
  readonly due?: DayClause;
  readonly start?: DayClause;
  /** The project's labels an item wears any of (D-439), by id; `null` is an item that wears none. */
  readonly labels?: readonly (string | null)[];
  /** Who made the item; `null` is an account deleted for good. An erased one keeps its id (D-256), so it is not `null`. */
  readonly makers?: readonly (string | null)[];
  readonly estimate?: EstimateClause;
  /** Clauses on the project's own fields (D-457, F6), each one field's. One on a field since deleted is no clause. */
  readonly fields?: readonly FieldClause[];
}

/** A filter: its own clauses, what holds for every item it keeps, and the "or" sets, one of which an item passes. */
export interface ItemFilter extends ItemClauses {
  readonly hideFinished?: boolean;
  /** Only the items that wait on open work (plan G2.6). */
  readonly blocked?: boolean;
  readonly any?: readonly ItemClauses[];
}

/** What a filter is read against besides the items. */
export interface FilterFacts {
  /** The day the ranges are read on. */
  readonly today: string;
  /** The project's labels in its order, which the items' `labelRefs` count into. */
  readonly labels?: readonly Pick<ProjectLabel, 'id'>[];
  /** The project's own fields in its order, which the items' `values` are keyed into. */
  readonly fields?: readonly ProjectField[];
  /** The items that wait on open work (`blockedIds`). */
  readonly blocked?: { readonly has: (id: string) => boolean };
}

type Test = (item: SnapshotItem) => boolean;

/** A test that a value is any of a list's; none for a list that asks nothing. */
const listTest = <Value>(
  values: readonly Value[] | undefined,
  read: (item: SnapshotItem) => Value,
): Test[] => {
  if (values === undefined || values.length === 0) return [];
  const asked = new Set(values);
  return [(item): boolean => asked.has(read(item))];
};

const dayTest = (
  clause: DayClause | undefined,
  read: (item: SnapshotItem) => string | null,
  today: string,
): Test[] => {
  if (clause === undefined) return [];
  if (clause.kind === 'none') return [(item): boolean => read(item) === null];
  if (clause.kind === 'before') {
    const { day: end } = clause;
    return [
      (item): boolean => {
        const day = read(item);
        return day !== null && day < end;
      },
    ];
  }
  const span = clause.kind === 'between' ? clause : daysOfRange(clause.range, today);
  return [
    (item): boolean => {
      const day = read(item);
      return day !== null && isWithin(day, span);
    },
  ];
};

const estimateTest = (clause: EstimateClause | undefined): Test[] => {
  if (clause === undefined) return [];
  if ('none' in clause) return [(item): boolean => item.estimateMinutes === null];
  const least = 'atLeast' in clause ? clause.atLeast : 0;
  const most = clause.atMost ?? Number.POSITIVE_INFINITY;
  return [
    ({ estimateMinutes: minutes }): boolean =>
      minutes !== null && minutes >= least && minutes <= most,
  ];
};

/** The labels are read into their places once: an id the project no longer holds has no place, and nothing wears it. */
const labelsTest = (
  ids: readonly (string | null)[] | undefined,
  labels: readonly Pick<ProjectLabel, 'id'>[],
): Test[] => {
  if (ids === undefined || ids.length === 0) return [];
  const asked = new Set(ids);
  const places = new Set(labels.flatMap((label, at) => (asked.has(label.id) ? [at] : [])));
  const none = asked.has(null);
  return [
    ({ labelRefs = [] }): boolean =>
      labelRefs.length === 0 ? none : labelRefs.some((place) => places.has(place)),
  ];
};

const passes = (tests: readonly Test[], item: SnapshotItem): boolean =>
  tests.every((test) => test(item));

/** What the clauses ask of an item, each clause read once; empty where they ask nothing. */
const testsOf = (
  clauses: ItemClauses,
  { today, labels = [], fields = [] }: FilterFacts,
): Test[] => {
  const ownFields = fieldsMatcher(clauses.fields ?? [], fields, today);
  return [
    ...listTest(clauses.statuses, (item) => item.statusId),
    ...listTest(clauses.assignees, (item) => item.assigneeId),
    ...listTest(clauses.priorities, (item) => item.priority),
    ...listTest(clauses.types, (item) => item.typeId),
    ...listTest(clauses.makers, (item) => item.createdBy),
    ...dayTest(clauses.due, (item) => item.dueOn, today),
    ...dayTest(clauses.start, (item) => item.startsOn, today),
    ...estimateTest(clauses.estimate),
    ...labelsTest(clauses.labels, labels),
    ...(ownFields === null ? [] : [ownFields]),
  ];
};

/**
 * Whether an item passes a filter, built once for a pass over the items. A set that asks nothing, every clause of it on a field
 * since deleted, falls out of the "or" rather than pass every item; with no set left there is no "or".
 */
export const filterMatcher = (filter: ItemFilter, facts: FilterFacts): Test => {
  // The cheapest first and the sets last, which most items then never reach.
  const tests: Test[] = [
    ...(filter.hideFinished === true
      ? [(item: SnapshotItem): boolean => item.state !== 'done']
      : []),
    ...(filter.blocked === true
      ? [(item: SnapshotItem): boolean => facts.blocked?.has(item.id) === true]
      : []),
    ...testsOf(filter, facts),
  ];
  const sets = (filter.any ?? []).map((set) => testsOf(set, facts)).filter((set) => set.length > 0);
  if (sets.length > 0) tests.push((item) => sets.some((set) => passes(set, item)));
  return (item) => passes(tests, item);
};

/** Every group of clauses a filter holds: its own, then each "or" set's. */
export const clauseGroups = (filter: ItemFilter): readonly ItemClauses[] => [
  filter,
  ...(filter.any ?? []),
];

const asks = (clause: unknown): boolean =>
  clause !== undefined && !(Array.isArray(clause) && clause.length === 0);

/** A clause of the item's own facts counts once; on the project's fields every rule does (`fieldRules`, the approved prototype). */
const clauseCount = ({ fields = [], ...facts }: ItemClauses): number =>
  Object.values(facts).filter(asks).length + fieldRules(fields);

/** How many clauses a filter holds, those of its "or" sets among them: what the Filter button counts. */
export const filterClauses = ({ hideFinished, blocked, any = [], ...own }: ItemFilter): number =>
  [hideFinished, blocked].filter((on) => on === true).length +
  [own, ...any].reduce((count, clauses) => count + clauseCount(clauses), 0);

/** A set without the empty lists, which ask nothing and which the contract refuses in a set; the same one where it has none. */
const askingSet = (set: ItemClauses): ItemClauses =>
  Object.values(set).every(asks)
    ? set
    : Object.fromEntries(Object.entries(set).filter(([, clause]) => asks(clause)));

/**
 * A filter whose "or" says something: a set that asks nothing and a set said twice taken out, and one set left alone written as
 * the filter's own clauses (D-542). Where the filter asks the same thing already (its own assignees and the set's), both hold,
 * and one clause cannot say both: the "or" then stays, of that one set. The same object where nothing changes.
 */
export const settledFilter = (filter: ItemFilter): ItemFilter => {
  const { any: given, ...own } = filter;
  if (given === undefined) return filter;
  const said = new Set<string>();
  const sets = given.map(askingSet).filter((set) => {
    const words = JSON.stringify(set);
    if (words === '{}' || said.has(words)) return false;
    said.add(words);
    return true;
  });
  const [only] = sets;
  if (only === undefined) return own;
  const held = new Map(Object.entries(own));
  if (sets.length === 1 && Object.keys(only).every((clause) => !asks(held.get(clause))))
    return { ...own, ...only };
  const same = sets.length === given.length && sets.every((set, at) => set === given[at]);
  return same ? filter : { ...own, any: sets };
};

type SavedClauses = NonNullable<SavedFilter['any']>[number];

const savedClausesOf = (clauses: ItemClauses): SavedClauses => ({
  ...(clauses.statuses === undefined ? {} : { statuses: [...clauses.statuses] }),
  ...(clauses.assignees === undefined ? {} : { assignees: [...clauses.assignees] }),
  ...(clauses.priorities === undefined ? {} : { priorities: [...clauses.priorities] }),
  ...(clauses.types === undefined ? {} : { types: [...clauses.types] }),
  ...(clauses.labels === undefined ? {} : { labels: [...clauses.labels] }),
  ...(clauses.makers === undefined ? {} : { makers: [...clauses.makers] }),
  ...(clauses.due === undefined ? {} : { due: clauses.due }),
  ...(clauses.start === undefined ? {} : { start: clauses.start }),
  ...(clauses.estimate === undefined ? {} : { estimate: clauses.estimate }),
  ...(clauses.fields === undefined || clauses.fields.length === 0
    ? {}
    : { fields: [...clauses.fields] }),
});

/**
 * A settled filter as a saved view keeps it: the same clauses, in lists of its own. The contract takes an "or" of two sets or
 * more, so the one `settledFilter` leaves alone is written twice, which keeps the same items and settles back to one.
 */
export const savedFilterOf = (filter: ItemFilter): SavedFilter => {
  const sets = (filter.any ?? []).map(savedClausesOf);
  return {
    ...savedClausesOf(filter),
    ...(filter.hideFinished === undefined ? {} : { hideFinished: filter.hideFinished }),
    ...(filter.blocked === undefined ? {} : { blocked: filter.blocked }),
    ...(sets.length === 0 ? {} : { any: sets.length === 1 ? [...sets, ...sets] : sets }),
  };
};
