/**
 * A view that keeps what D-542 let it, as the state reads it: every clause of its filter, its second level and the calculations
 * under its columns applied, and saved again as they were.
 */
import { describe, expect, test } from 'bun:test';
import type { SavedFilter, SavedViewDefinition } from '@purlay/types';
import { PLAIN_STATE, definitionOf, stateIn, stateOfDefinition } from './view-state';

const ADA = '0199155c-8100-7b7f-8c11-2a4d3f9e1b04';
const LABEL = '0199155c-8100-7b7f-8c11-2a4d3f9e1b05';
const REVIEW = '0199155c-8100-7b7f-8c11-2a4d3f9e1b06';
const BUDGET = 'f:0199155c-8100-7b7f-8c11-2a4d3f9e1b07';

describe('a view with a wider filter (D-542)', () => {
  test('opens with every clause, and is saved again with each of them', () => {
    for (const filter of [
      { any: [{ makers: [null] }, { priorities: ['urgent'] }] },
      { start: { kind: 'before', day: '2026-12-31' } },
      { makers: [ADA] },
      { estimate: { atLeast: 60 } },
      { due: { kind: 'range', range: 'this_week' } },
      { labels: [LABEL, null] },
      { fields: [{ field: REVIEW, dates: ['past', 'today'] }] },
      { statuses: [], hideFinished: true },
    ] satisfies SavedFilter[]) {
      const state = stateOfDefinition({ v: 1, filter });
      expect(state.filter).toBe(filter);
      expect(definitionOf(state).filter).toEqual(filter);
    }
  });

  test('a set that asks nothing never opens as every item', () => {
    const state = stateOfDefinition({
      v: 1,
      filter: { any: [{ statuses: [] }, { makers: [ADA] }] },
    });
    expect(state.filter).toEqual({ makers: [ADA] });
  });
});

describe('the rest of what a view may keep (D-542)', () => {
  test('groups by both levels, and keeps the calculations under built-in columns and fields', () => {
    const wide: SavedViewDefinition = {
      v: 1,
      group: 'status',
      subgroup: 'assignee',
      calcs: { estimate: 'average', [BUDGET]: 'max' },
    };
    const state = stateOfDefinition(wide, 'list');
    expect(state).toMatchObject({ grouping: 'status', subgrouping: 'assignee' });
    expect(state.calcs).toEqual({ estimate: 'average', [BUDGET]: 'max' });
    expect(definitionOf(state, 'list')).toMatchObject(wide);
  });

  test('an address asks for no calculation a column cannot show', () => {
    // A sum of a column that holds no number, and a column the List has not.
    expect(stateIn('?calc=status.sum,title.filled', PLAIN_STATE, 'list')).toEqual(PLAIN_STATE);
  });
});
