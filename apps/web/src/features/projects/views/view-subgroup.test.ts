/**
 * A List's second grouping (D-542, #2286) as the address, a saved view and the project's fields hold it: never without a first,
 * never the first again, and never written on a view of another kind.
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
const BASE = stateOfDefinition(TWO, true);

describe('a sub-group in the address', () => {
  test('is read beside its group, one of the product’s or a project’s field', () => {
    expect(stateIn('?group=status&subgroup=assignee', PLAIN_STATE, true)).toEqual({
      ...PLAIN_STATE,
      grouping: 'status',
      subgrouping: 'assignee',
    });
    expect(stateIn(`?group=due&subgroup=${FIELD}`, PLAIN_STATE, true).subgrouping).toBe(FIELD);
  });

  test('is dropped without a group, where it is the group again, and where it names nothing', () => {
    for (const search of [
      '?subgroup=assignee',
      '?group=assignee&subgroup=assignee',
      `?group=${FIELD}&subgroup=${FIELD}`,
      '?group=status&subgroup=weekday',
      '?group=weekday&subgroup=status',
    ])
      expect({ search, state: stateIn(search, PLAIN_STATE, true) }).not.toHaveProperty(
        'state.subgrouping',
      );
  });

  test('is the List’s alone: a Board and a Timeline read and write none', () => {
    expect(stateIn('?group=status&subgroup=assignee', PLAIN_STATE)).toEqual({
      ...PLAIN_STATE,
      grouping: 'status',
    });
    expect(addressOf(PLAIN_STATE, BASE).subgroup).toBeNull();
  });

  test('is written as chosen, and cleared as one over a view that keeps one', () => {
    const chosen: ViewState = { ...PLAIN_STATE, grouping: 'status', subgrouping: 'assignee' };
    expect(addressOf(PLAIN_STATE, chosen, true)).toEqual({
      ...CLEARED_STATE,
      group: 'status',
      subgroup: 'assignee',
    });
    const { subgrouping, ...one } = BASE;
    expect(subgrouping).toBeDefined();
    expect(addressOf(BASE, one, true)).toEqual({ ...CLEARED_STATE, subgroup: '' });
    expect(stateIn('?subgroup=', BASE, true)).toEqual(one);
    expect(isModified(BASE, one, true)).toBe(true);
    expect(isModified(BASE, stateIn('', BASE, true), true)).toBe(false);
  });

  test('another group keeps it; the one it cuts by, or none, lets it go', () => {
    const regrouped = (grouping: ViewState['grouping']): ViewState => {
      const address = addressOf(BASE, { ...BASE, grouping }, true);
      const params = new URLSearchParams();
      for (const [name, value] of Object.entries(address))
        if (value !== null) params.set(name, value);
      return stateIn(`?${params.toString()}`, BASE, true);
    };
    expect(regrouped('priority').subgrouping).toBe('assignee');
    expect(regrouped('assignee')).toEqual({ ...PLAIN_STATE, grouping: 'assignee' });
    expect(regrouped(null)).toEqual(PLAIN_STATE);
    // Said as let go, not left for the view's own to fill in again under the next grouping.
    expect(addressOf(BASE, { ...BASE, grouping: 'assignee' }, true).subgroup).toBe('');
  });
});

describe('a sub-group in a saved view', () => {
  test('opens with the view, and Save writes it again', () => {
    expect(BASE).toEqual({ ...PLAIN_STATE, grouping: 'status', subgrouping: 'assignee' });
    expect(definitionOf(BASE, true)).toMatchObject(TWO);
  });

  test('a view that keeps its group twice opens by one level, and is not changed by it', () => {
    const twice = stateOfDefinition({ v: 1, group: 'status', subgroup: 'status', columns }, true);
    expect(twice).toEqual({ ...PLAIN_STATE, grouping: 'status' });
    expect(isModified(twice, stateIn('', twice, true), true)).toBe(false);
  });

  test('a state that repeats its group is never written so: the server refuses it', () => {
    const twice: ViewState = { ...PLAIN_STATE, grouping: 'status', subgrouping: 'status' };
    expect(definitionOf(twice, true)).not.toHaveProperty('subgroup');
    expect(definitionOf({ ...BASE, grouping: null }, true)).not.toHaveProperty('subgroup');
  });

  test('a Board made from the List’s view keeps the first level alone: it draws no second', () => {
    const made = definitionOf(BASE, false);
    expect(made.group).toBe('status');
    expect(made).not.toHaveProperty('subgroup');
    expect(stateOfDefinition(TWO, false)).toEqual({ ...PLAIN_STATE, grouping: 'status' });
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
