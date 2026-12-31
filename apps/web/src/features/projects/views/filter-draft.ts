/**
 * A filter as the card edits it (D-542): groups of conditions, any one of which an item passes, and, where the filter has "or"
 * groups and conditions of its own beside them, the group that holds in every one. A condition just added asks nothing until a
 * value is chosen, and a filter cannot say one that asks nothing, so what the card shows is kept here and the filter is read
 * from it at each change. Pure: the card draws it and writes what it says.
 */
import {
  SAVED_VIEW_SETS_MAX,
  clauseGroups,
  settledFilter,
  type FieldClause,
  type FieldRef,
  type ItemFilter,
} from '@purlay/types';
import { fieldColumnOf } from '../fields/field-text';
import type { ListClauses } from './list-filter';

/** The item's own facts a condition may be on, in the order the card offers them; `projects` in the list over all alone. */
export const FACTS = [
  'projects',
  'statuses',
  'assignees',
  'due',
  'start',
  'priorities',
  'labels',
  'types',
  'estimate',
  'makers',
] as const satisfies readonly (keyof ListClauses)[];
export type Fact = (typeof FACTS)[number];

/** What a condition is on: a fact, or one of the project's own fields (`f:<field id>`). A group holds one condition on each. */
export type ClauseKey = Fact | FieldRef;

export interface Condition {
  readonly id: number;
  readonly on: ClauseKey;
  /** What it asks, in the filter's words; nothing until a value is chosen. */
  readonly asks: ListClauses;
}

export interface ConditionGroup {
  readonly id: number;
  readonly conditions: readonly Condition[];
}

export interface FilterDraft {
  /** The conditions that hold in every group; empty where the filter is one group. */
  readonly every: ConditionGroup;
  /** One or more: the last one left stays, empty, for a condition to be added to. */
  readonly groups: readonly ConditionGroup[];
  /** The next condition's or group's id: ids are never used again while the card is open. */
  readonly nextId: number;
}

const isAsking = (value: unknown): boolean =>
  value !== undefined && !(Array.isArray(value) && value.length === 0);

/** A group of a filter's clauses as the conditions the card draws, its facts first and the project's fields after them. */
const conditionsOf = (clauses: ListClauses, from: number): readonly Condition[] => [
  ...FACTS.filter((fact) => isAsking(clauses[fact])).map((fact, at) => ({
    id: from + at,
    on: fact,
    asks: { [fact]: clauses[fact] },
  })),
  ...(clauses.fields ?? []).map((clause, at) => ({
    id: from + FACTS.length + at,
    on: fieldColumnOf({ id: clause.field }),
    asks: { fields: [clause] },
  })),
];

export const draftOf = (filter: ItemFilter): FilterDraft => {
  let nextId = 0;
  const groupOf = (clauses: ListClauses): ConditionGroup => {
    const id = nextId;
    const conditions = conditionsOf(clauses, id + 1);
    nextId = Math.max(id, ...conditions.map((condition) => condition.id)) + 1;
    return { id, conditions };
  };
  const [own = {}, ...sets] = clauseGroups(filter);
  const every = groupOf(sets.length === 0 ? {} : own);
  const groups = (sets.length === 0 ? [own] : sets).map(groupOf);
  return { every, groups, nextId };
};

const clausesOf = ({ conditions }: ConditionGroup): ListClauses => {
  const facts = Object.assign({}, ...conditions.map(({ asks }) => asks)) as ListClauses;
  const fields = conditions.flatMap(({ asks }): readonly FieldClause[] => asks.fields ?? []);
  return fields.length === 0 ? facts : { ...facts, fields };
};

/** What the draft asks, beside what holds whatever the groups say (the finished hidden, Blocked only). */
export const filterOf = (
  { every, groups }: FilterDraft,
  { hideFinished, blocked }: Pick<ItemFilter, 'hideFinished' | 'blocked'>,
): ItemFilter =>
  settledFilter({
    ...clausesOf(every),
    ...(hideFinished === undefined ? {} : { hideFinished }),
    ...(blocked === undefined ? {} : { blocked }),
    any: groups.map(clausesOf),
  });

/** The filter with Blocked only chosen, or without it: left out rather than `false`, so a plain view's state stays plain. */
export const withBlocked = (filter: ItemFilter, blocked: boolean): ItemFilter => {
  const rest = Object.fromEntries(Object.entries(filter).filter(([name]) => name !== 'blocked'));
  return blocked ? { ...rest, blocked } : rest;
};

const isEvery = (draft: FilterDraft, group: number): boolean => draft.every.id === group;

const withGroup = (
  draft: FilterDraft,
  group: number,
  change: (conditions: readonly Condition[]) => readonly Condition[],
): FilterDraft => {
  const changed = (each: ConditionGroup): ConditionGroup =>
    each.id === group ? { ...each, conditions: change(each.conditions) } : each;
  return { ...draft, every: changed(draft.every), groups: draft.groups.map(changed) };
};

/** A condition added at a group's end, asking nothing yet; its id is the draft's `nextId` before. */
export const withCondition = (draft: FilterDraft, group: number, on: ClauseKey): FilterDraft => ({
  ...withGroup(draft, group, (conditions) => [...conditions, { id: draft.nextId, on, asks: {} }]),
  nextId: draft.nextId + 1,
});

/** An "or" group added with its first condition, whose id is the draft's `nextId` before: a group is never made empty. */
export const withNewGroup = (draft: FilterDraft, on: ClauseKey): FilterDraft => ({
  ...draft,
  groups: [
    ...draft.groups,
    { id: draft.nextId + 1, conditions: [{ id: draft.nextId, on, asks: {} }] },
  ],
  nextId: draft.nextId + 2,
});

export const mayAddGroup = ({ groups }: FilterDraft): boolean =>
  groups.length < SAVED_VIEW_SETS_MAX;

/** What a condition asks set anew, or what it is on, which asks nothing until a value of the new one is chosen. */
export const withAsked = (
  draft: FilterDraft,
  group: number,
  condition: number,
  change: Partial<Pick<Condition, 'on' | 'asks'>>,
): FilterDraft =>
  withGroup(draft, group, (conditions) =>
    conditions.map((each) => (each.id === condition ? { ...each, ...change } : each)),
  );

/** A condition taken away; a group's last takes its group with it, unless no other group is left. */
export const withoutCondition = (
  draft: FilterDraft,
  group: number,
  condition: number,
): FilterDraft => {
  const left = withGroup(draft, group, (conditions) =>
    conditions.filter((each) => each.id !== condition),
  );
  if (isEvery(draft, group)) return left;
  const groups = left.groups.filter((each) => each.id !== group || each.conditions.length > 0);
  return groups.length === 0 ? left : { ...left, groups };
};

/** Every condition taken away: one empty group is left. */
export const withoutConditions = (draft: FilterDraft): FilterDraft => ({
  ...draft,
  every: { ...draft.every, conditions: [] },
  groups: draft.groups.slice(0, 1).map((group) => ({ ...group, conditions: [] })),
});

/** Where the focus goes once a condition is taken away. */
export type FocusAfter =
  | { readonly kind: 'remove'; readonly condition: number }
  | { readonly kind: 'add'; readonly group: number };

/**
 * After a condition goes: the Remove of the one that stands in its place, else of the one before it, else, its group gone or
 * empty, Add condition of the group before it or of the first.
 */
export const focusAfterRemoving = (
  draft: FilterDraft,
  group: number,
  condition: number,
): FocusAfter => {
  const drawn = [draft.every, ...draft.groups];
  const at = drawn.findIndex((each) => each.id === group);
  const conditions = drawn[at]?.conditions ?? [];
  const place = conditions.findIndex((each) => each.id === condition);
  const beside = conditions[place + 1] ?? conditions[place - 1];
  if (beside !== undefined) return { kind: 'remove', condition: beside.id };
  const others = draft.groups.filter((each) => each.id !== group);
  const before = others[Math.max(0, draft.groups.findIndex((each) => each.id === group) - 1)];
  return { kind: 'add', group: before?.id ?? group };
};

/**
 * The draft with a condition on what was asked for from outside the card (a column's head, #2273), and which it is: the one a
 * lone group or every group holds, else one added there, so that it narrows whatever the "or" groups let through.
 */
export const withClauseAt = (
  draft: FilterDraft,
  on: ClauseKey,
): { readonly draft: FilterDraft; readonly condition: number } => {
  const [only] = draft.groups;
  const group = draft.groups.length === 1 && only !== undefined ? only : draft.every;
  const held = [...draft.every.conditions, ...group.conditions].find((each) => each.on === on);
  return held === undefined
    ? { draft: withCondition(draft, group.id, on), condition: draft.nextId }
    : { draft, condition: held.id };
};
