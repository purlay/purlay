/**
 * The second grouping of a List and of a Board (D-542, #2286) as the address, a saved view and the project's fields hold it: never
 * the first again, on a List never without a first, and never written on a view of another kind.
 */
import { describe, expect, test } from 'bun:test';
import type { ProjectField, SavedViewDefinition } from '@purlay/types';
import { STANDARD_ORDER } from './list-columns';
import { knownFields } from './known-fields';
import {
  CLEARED_STATE,
  PLAIN_STATE,
  addressOf,
  definitionOf,
  isModified,
  stateIn,
  stateOfDefinition,
  type ViewState,
} from './view-state';

const FIELD_ID = '0199155c-8100-7b7f-8c11-2a4d3f9e1b07';
const FIELD = `f:${FIELD_ID}` as const;
const columns = { order: [...STANDARD_ORDER] };
const TWO: SavedViewDefinition = { v: 1, group: 'status', subgroup: 'assignee', columns };
const BASE = stateOfDefinition(TWO, 'list');

describe('a sub-group in the address', () => {
  test('is read beside its group, one of the product’s or a project’s field', () => {
    expect(stateIn('?group=status&subgroup=assignee', PLAIN_STATE, 'list')).toEqual({
      ...PLAIN_STATE,
      grouping: 'status',
      subgrouping: 'assignee',
    });
    expect(stateIn(`?group=due&subgroup=${FIELD}`, PLAIN_STATE, 'list').subgrouping).toBe(FIELD);
  });

  test('is dropped without a group, where it is the group again, and where it names nothing', () => {
    for (const search of [
      '?subgroup=assignee',
      '?group=assignee&subgroup=assignee',
      `?group=${FIELD}&subgroup=${FIELD}`,
      '?group=status&subgroup=weekday',
      '?group=weekday&subgroup=status',
    ])
      expect({ search, state: stateIn(search, PLAIN_STATE, 'list') }).not.toHaveProperty(
        'state.subgrouping',
      );
  });

  test('is a List’s and a Board’s: a Timeline and a Calendar read and write none', () => {
    for (const kind of ['timeline', 'calendar'] as const) {
      expect(stateIn('?group=status&subgroup=assignee', PLAIN_STATE, kind)).toEqual({
        ...PLAIN_STATE,
        grouping: 'status',
      });
      expect(addressOf(PLAIN_STATE, BASE, kind).subgroup).toBeNull();
    }
  });

  test('cuts a Board’s columns across, those by status needing no group; never by a day or by the columns again', () => {
    const across: ViewState = { ...PLAIN_STATE, subgrouping: 'assignee' };
    expect(stateIn('?subgroup=assignee', PLAIN_STATE, 'board')).toEqual(across);
    expect(stateIn('?group=status&subgroup=assignee', PLAIN_STATE, 'board')).toEqual(across);
    expect(addressOf(PLAIN_STATE, across, 'board')).toEqual({
      ...CLEARED_STATE,
      subgroup: 'assignee',
    });
    for (const search of [
      '?subgroup=status',
      '?subgroup=due',
      '?group=assignee&subgroup=assignee',
      '?group=assignee&subgroup=due',
    ])
      expect({ search, state: stateIn(search, PLAIN_STATE, 'board') }).not.toHaveProperty(
        'state.subgrouping',
      );
  });

  test('is written as chosen, and cleared as one over a view that keeps one', () => {
    const chosen: ViewState = { ...PLAIN_STATE, grouping: 'status', subgrouping: 'assignee' };
    expect(addressOf(PLAIN_STATE, chosen, 'list')).toEqual({
      ...CLEARED_STATE,
      group: 'status',
      subgroup: 'assignee',
    });
    const { subgrouping, ...one } = BASE;
    expect(subgrouping).toBeDefined();
    expect(addressOf(BASE, one, 'list')).toEqual({ ...CLEARED_STATE, subgroup: '' });
    expect(stateIn('?subgroup=', BASE, 'list')).toEqual(one);
    expect(isModified(BASE, one, 'list')).toBe(true);
    expect(isModified(BASE, stateIn('', BASE, 'list'), 'list')).toBe(false);
  });

  test('another group keeps it; the one it cuts by, or none, lets it go', () => {
    const regrouped = (grouping: ViewState['grouping']): ViewState => {
      const address = addressOf(BASE, { ...BASE, grouping }, 'list');
      const params = new URLSearchParams();
      for (const [name, value] of Object.entries(address))
        if (value !== null) params.set(name, value);
      return stateIn(`?${params.toString()}`, BASE, 'list');
    };
    expect(regrouped('priority').subgrouping).toBe('assignee');
    expect(regrouped('assignee')).toEqual({ ...PLAIN_STATE, grouping: 'assignee' });
    expect(regrouped(null)).toEqual(PLAIN_STATE);
    // Said as let go, not left for the view's own to fill in again under the next grouping.
    expect(addressOf(BASE, { ...BASE, grouping: 'assignee' }, 'list').subgroup).toBe('');
  });
});

describe('a sub-group in a saved view', () => {
  test('opens with the view, and Save writes it again', () => {
    expect(BASE).toEqual({ ...PLAIN_STATE, grouping: 'status', subgrouping: 'assignee' });
    expect(definitionOf(BASE, 'list')).toMatchObject(TWO);
  });

  test('a view that keeps its group twice opens by one level, and is not changed by it', () => {
    const twice = stateOfDefinition({ v: 1, group: 'status', subgroup: 'status', columns }, 'list');
    expect(twice).toEqual({ ...PLAIN_STATE, grouping: 'status' });
    expect(isModified(twice, stateIn('', twice, 'list'), 'list')).toBe(false);
  });

  test('a state that repeats its group is never written so: the server refuses it', () => {
    const twice: ViewState = { ...PLAIN_STATE, grouping: 'status', subgrouping: 'status' };
    expect(definitionOf(twice, 'list')).not.toHaveProperty('subgroup');
    expect(definitionOf({ ...BASE, grouping: null }, 'list')).not.toHaveProperty('subgroup');
  });

  test('a Board keeps both levels, its status columns named where they are cut: the server takes no second alone', () => {
    const across: ViewState = { ...PLAIN_STATE, subgrouping: 'assignee' };
    expect(stateOfDefinition(TWO, 'board')).toEqual(across);
    expect(definitionOf(across, 'board')).toMatchObject({ group: 'status', subgroup: 'assignee' });
    expect(definitionOf(PLAIN_STATE, 'board')).not.toHaveProperty('group');
  });

  test('a Timeline made from the List’s view keeps the first level alone: it draws no second', () => {
    const made = definitionOf(BASE, 'timeline');
    expect(made.group).toBe('status');
    expect(made).not.toHaveProperty('subgroup');
  });
});

describe('a sub-group by a field of the project', () => {
  const field = { id: FIELD_ID, name: 'Yüklenici', kind: 'select', options: [] } as ProjectField;
  const number = {
    id: FIELD_ID,
    name: 'Bütçe',
    kind: 'number',
    number: { style: 'plain', decimals: 0 },
  } as ProjectField;
  const byField: ViewState = { ...PLAIN_STATE, grouping: 'status', subgrouping: FIELD };

  test('stays while the project has the field', () => {
    expect(knownFields(byField, [field])).toBe(byField);
  });

  test('goes with the field, or where the List does not group by its kind', () => {
    const one: ViewState = { ...PLAIN_STATE, grouping: 'status' };
    expect(knownFields(byField, [])).toEqual(one);
    expect(knownFields(byField, [number])).toEqual(one);
  });

  test('a group’s field gone takes the sub-group with it', () => {
    const under: ViewState = { ...PLAIN_STATE, grouping: FIELD, subgrouping: 'status' };
    expect(knownFields(under, [])).toEqual(PLAIN_STATE);
  });
});
