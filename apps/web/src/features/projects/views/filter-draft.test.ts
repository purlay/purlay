/** The filter as the card edits it (D-542): what it reads from a view's filter, what each change makes of it, and the focus after. */
import { describe, expect, test } from 'bun:test';
import type { ItemFilter } from '@purlay/types';
import {
  draftOf,
  filterOf,
  focusAfterRemoving,
  mayAddGroup,
  withAsked,
  withClauseAt,
  withCondition,
  withNewGroup,
  withoutCondition,
  withoutConditions,
  type FilterDraft,
} from './filter-draft';

const said = (draft: FilterDraft): ItemFilter => filterOf(draft, {});
const ons = (draft: FilterDraft): readonly (readonly string[])[] =>
  draft.groups.map(({ conditions }) => conditions.map(({ on }) => on));
const at = (draft: FilterDraft, group: number): FilterDraft['groups'][number] => {
  const found = draft.groups[group];
  if (found === undefined) throw new Error(`no group ${String(group)}`);
  return found;
};
const conditionAt = (draft: FilterDraft, group: number, place: number): number => {
  const found = at(draft, group).conditions[place];
  if (found === undefined) throw new Error(`no condition ${String(place)}`);
  return found.id;
};

const BUDGET = { field: 'f1', atLeast: 3 };
const EITHER: ItemFilter = {
  any: [{ statuses: ['a'], due: { kind: 'range', range: 'today' } }, { priorities: ['high'] }],
};

describe('what the card reads from a filter, and says back', () => {
  const cases: readonly (readonly [string, ItemFilter])[] = [
    ['a plain view', {}],
    ['one group', { statuses: ['a'], estimate: { atMost: 60 }, fields: [BUDGET] }],
    ['“or” groups', EITHER],
    ['conditions beside “or” groups', { ...EITHER, assignees: ['me'], fields: [BUDGET] }],
  ];
  for (const [name, filter] of cases)
    test(`${name} comes back as it was`, () => {
      expect(said(draftOf(filter))).toEqual(filter);
    });

  test('a filter of one group has nothing that holds in every one; one beside “or” groups has', () => {
    expect(draftOf({ statuses: ['a'] }).every.conditions).toEqual([]);
    expect(ons(draftOf({ statuses: ['a'] }))).toEqual([['statuses']]);
    const both = draftOf({ ...EITHER, assignees: ['me'] });
    expect(both.every.conditions.map(({ on }) => on)).toEqual(['assignees']);
    expect(ons(both)).toEqual([['statuses', 'due'], ['priorities']]);
  });

  test('the finished hidden and Blocked only are said beside the conditions', () => {
    expect(filterOf(draftOf(EITHER), { hideFinished: true, blocked: true })).toEqual({
      ...EITHER,
      hideFinished: true,
      blocked: true,
    });
  });

  test('every id is its own, in the groups and after each addition', () => {
    let draft = draftOf({ ...EITHER, assignees: ['me'], fields: [BUDGET] });
    draft = withNewGroup(withCondition(draft, at(draft, 0).id, 'labels'), 'types');
    const ids = [draft.every, ...draft.groups].flatMap(({ id, conditions }) => [
      id,
      ...conditions.map((each) => each.id),
    ]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(Math.max(...ids)).toBeLessThan(draft.nextId);
  });
});

describe('the changes', () => {
  test('a condition that asks nothing yet says nothing, and one turned to another field asks nothing again', () => {
    const plain = draftOf({ statuses: ['a'] });
    const added = withCondition(plain, at(plain, 0).id, 'due');
    expect(said(added)).toEqual({ statuses: ['a'] });
    const turned = withAsked(added, at(added, 0).id, conditionAt(added, 0, 0), {
      on: 'types',
      asks: {},
    });
    expect(ons(turned)).toEqual([['types', 'due']]);
    expect(said(turned)).toEqual({});
  });

  test('the last condition of an “or” group takes the group with it, and leaves the others as they were', () => {
    const draft = draftOf(EITHER);
    const left = withoutCondition(draft, at(draft, 1).id, conditionAt(draft, 1, 0));
    expect(ons(left)).toEqual([['statuses', 'due']]);
    expect(said(left)).toEqual({ statuses: ['a'], due: { kind: 'range', range: 'today' } });
  });

  test('the only group stays, empty, for a condition to be added to', () => {
    const draft = draftOf({ statuses: ['a'] });
    const left = withoutCondition(draft, at(draft, 0).id, conditionAt(draft, 0, 0));
    expect(ons(left)).toEqual([[]]);
    expect(said(left)).toEqual({});
  });

  test('five groups at most', () => {
    let draft = draftOf({ statuses: ['a'] });
    for (let groups = 1; groups < 5; groups += 1) {
      expect(mayAddGroup(draft)).toBe(true);
      draft = withNewGroup(draft, 'due');
    }
    expect(draft.groups).toHaveLength(5);
    expect(mayAddGroup(draft)).toBe(false);
  });

  test('cleared: one empty group, nothing that holds in every one', () => {
    const cleared = withoutConditions(draftOf({ ...EITHER, assignees: ['me'] }));
    expect(cleared.every.conditions).toEqual([]);
    expect(ons(cleared)).toEqual([[]]);
    expect(said(cleared)).toEqual({});
  });
});

describe('where the focus goes once a condition is taken away', () => {
  const draft = draftOf({
    any: [{ statuses: ['a'], priorities: ['high'] }, { types: ['t'] }, { labels: ['l'] }],
  });
  const after = (group: number, place: number): ReturnType<typeof focusAfterRemoving> =>
    focusAfterRemoving(draft, at(draft, group).id, conditionAt(draft, group, place));

  test('to the one that takes its place, or the one before it', () => {
    expect(after(0, 0)).toEqual({ kind: 'remove', condition: conditionAt(draft, 0, 1) });
    expect(after(0, 1)).toEqual({ kind: 'remove', condition: conditionAt(draft, 0, 0) });
  });

  test('to Add condition of the group before the one that went, or of the first left', () => {
    expect(after(2, 0)).toEqual({ kind: 'add', group: at(draft, 1).id });
    const first = draftOf({ any: [{ types: ['t'] }, { labels: ['l'] }] });
    expect(focusAfterRemoving(first, at(first, 0).id, conditionAt(first, 0, 0))).toEqual({
      kind: 'add',
      group: at(first, 1).id,
    });
  });

  test('to the group’s own where it is the only one', () => {
    const one = draftOf({ statuses: ['a'] });
    expect(focusAfterRemoving(one, at(one, 0).id, conditionAt(one, 0, 0))).toEqual({
      kind: 'add',
      group: at(one, 0).id,
    });
  });
});

describe('a condition asked for from a column’s head (#2273)', () => {
  test('is the one the only group holds, or a new one in it', () => {
    const draft = draftOf({ statuses: ['a'] });
    expect(withClauseAt(draft, 'statuses')).toEqual({ draft, condition: conditionAt(draft, 0, 0) });
    const added = withClauseAt(draft, 'due');
    expect(ons(added.draft)).toEqual([['statuses', 'due']]);
    expect(added.condition).toBe(conditionAt(added.draft, 0, 1));
  });

  test('beside “or” groups it holds in every one, so it narrows all they let through', () => {
    const { draft, condition } = withClauseAt(draftOf(EITHER), 'statuses');
    expect(draft.every.conditions).toEqual([{ id: condition, on: 'statuses', asks: {} }]);
    expect(ons(draft)).toEqual([['statuses', 'due'], ['priorities']]);
  });
});
