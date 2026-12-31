/**
 * A view that keeps what this build does not draw yet (D-542: "or" sets, relative days, a start, a maker, an estimate, no label,
 * a second level, a built-in column's calculation), as the state reads it: the nearest view, which never leaves out an item the
 * view itself keeps, and whose own definition holds none of what was not drawn.
 */
import { describe, expect, test } from 'bun:test';
import type { SavedFilter, SavedViewDefinition } from '@purlay/types';
import { PLAIN_STATE, definitionOf, stateIn, stateOfDefinition } from './view-state';

const ADA = '0199155c-8100-7b7f-8c11-2a4d3f9e1b04';
const LABEL = '0199155c-8100-7b7f-8c11-2a4d3f9e1b05';
const REVIEW = '0199155c-8100-7b7f-8c11-2a4d3f9e1b06';
const BUDGET = 'f:0199155c-8100-7b7f-8c11-2a4d3f9e1b07';

const drawn = (filter: SavedFilter): unknown => stateOfDefinition({ v: 1, filter }).filter;

describe('the nearest view of one this build cannot draw whole (D-542)', () => {
  test('a clause not drawn is left out whole, the others kept: too many items, never too few', () => {
    const kept: SavedFilter = { assignees: [ADA], hideFinished: true };
    for (const wider of [
      { any: [{ makers: [null] }, { priorities: ['urgent'] }] },
      { start: { kind: 'before', day: '2026-12-31' } },
      { makers: [ADA] },
      { estimate: { atLeast: 60 } },
      { due: { kind: 'range', range: 'this_week' } },
      // Drawn as this label alone, the view would hide the items that wear none, which it keeps.
      { labels: [LABEL, null] },
      { fields: [{ field: REVIEW, dates: ['past', 'today'] }] },
    ] satisfies SavedFilter[])
      expect({ wider, filter: drawn({ ...kept, ...wider }) }).toEqual({ wider, filter: kept });
  });

  test('of the clauses on fields, only the one not drawn is left out', () => {
    const past = { field: ADA, dates: ['past' as const] };
    expect(drawn({ fields: [past, { field: REVIEW, dates: ['next_week'] }] })).toEqual({
      fields: [past],
    });
  });

  test('a filter drawn whole is the view’s own', () => {
    const filter: SavedFilter = {
      statuses: [ADA],
      labels: [LABEL],
      due: { kind: 'none' },
      fields: [{ field: REVIEW, dates: ['this_month', null] }],
    };
    expect(drawn(filter)).toBe(filter);
  });

  test('groups by the first level, and calculates under the fields alone', () => {
    const wide: SavedViewDefinition = {
      v: 1,
      group: 'status',
      subgroup: 'assignee',
      calcs: { estimate: 'average', [BUDGET]: 'max' },
    };
    const state = stateOfDefinition(wide, true);
    expect(state.grouping).toBe('status');
    expect(state.calcs).toEqual({ [BUDGET]: 'max' });
    expect(stateOfDefinition({ v: 1, calcs: { status: 'none' } }, true).calcs).toBeUndefined();
    // Save as new keeps what is shown, so its definition is one a release before D-542 reads.
    const saved = definitionOf(state, true);
    expect(saved).toMatchObject({ v: 1, group: 'status', calcs: { [BUDGET]: 'max' } });
    expect(saved).not.toHaveProperty('subgroup');
  });

  test('an address asks for none of it either, so nothing this build saves needs a newer one to be read', () => {
    for (const search of [
      '?label=none',
      '?due=range:today',
      `?field=${REVIEW}.d.today`,
      `?field=${REVIEW}.d.past~next_week`,
      '?calc=status.filled,estimate.sum',
    ])
      expect({ search, state: stateIn(search, PLAIN_STATE, true) }).toEqual({
        search,
        state: PLAIN_STATE,
      });
  });
});
