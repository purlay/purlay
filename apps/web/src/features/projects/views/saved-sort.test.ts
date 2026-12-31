import { describe, expect, test } from 'bun:test';
import {
  SAVED_VIEW_GROUPS,
  SAVED_VIEW_SORTS,
  naturalDirection,
  type ProjectField,
  type SavedViewDefinition,
} from '@purlay/types';
import { keepsMoreThanDrawn, subgroupOf, treeGroupingOf, treeSortOf } from './saved-sort';

describe('a saved view’s sort and grouping as this build draws them (D-431, D-432)', () => {
  test('every stored sort key is drawn as itself in its natural direction; manual order is no key', () => {
    for (const sort of SAVED_VIEW_SORTS) {
      const drawn = treeSortOf({ v: 1, sort });
      if (sort === 'manual') expect(drawn).toEqual([]);
      else expect(drawn).toEqual([{ key: sort, dir: naturalDirection(sort) }]);
    }
    expect(treeSortOf({ v: 1 })).toEqual([]);
  });

  test('a chain is drawn whole, each key in the direction it keeps', () => {
    const chain = [
      { key: 'priority', dir: 'asc' },
      { key: 'due', dir: 'desc' },
      { key: 'assignee', dir: 'asc' },
    ] as const;
    expect(treeSortOf({ v: 1, sorts: [...chain] })).toEqual(chain);
  });

  test('a chain the web never writes, with manual order inside it, is drawn up to that link', () => {
    expect(
      treeSortOf({
        v: 1,
        sorts: [
          { key: 'due', dir: 'asc' },
          { key: 'manual', dir: 'asc' },
          { key: 'title', dir: 'asc' },
        ],
      }),
    ).toEqual([{ key: 'due', dir: 'asc' }]);
  });

  test('every stored grouping maps to itself, the List groups by each', () => {
    const drawn = Object.fromEntries(
      SAVED_VIEW_GROUPS.map((group) => [group, treeGroupingOf({ v: 1, group })]),
    );
    expect(drawn).toEqual({
      status: 'status',
      assignee: 'assignee',
      stage: 'stage',
      priority: 'priority',
      due: 'due',
      label: 'label',
    });
    expect(treeGroupingOf({ v: 1 })).toBeNull();
  });

  test('a definition keeps more than this build draws when its columns name one this build lacks, a grouping the List lacks, or a chain cut short', () => {
    expect(keepsMoreThanDrawn({ v: 1 })).toBe(false);
    expect(
      keepsMoreThanDrawn({ v: 1, sort: 'title', group: 'stage', fields: { hidden: ['due'] } }),
    ).toBe(false);
    expect(keepsMoreThanDrawn({ v: 1, density: 'compact', only: 'mine' })).toBe(false);
    expect(keepsMoreThanDrawn({ v: 1, sorts: [{ key: 'due', dir: 'asc' }] })).toBe(false);
    expect(keepsMoreThanDrawn({ v: 1, sort: 'createdBy' })).toBe(false);
    expect(
      keepsMoreThanDrawn({
        v: 1,
        sorts: [
          { key: 'estimate', dir: 'desc' },
          { key: 'edited', dir: 'asc' },
          { key: 'status', dir: 'asc' },
        ],
      }),
    ).toBe(false);
    expect(
      keepsMoreThanDrawn({
        v: 1,
        sorts: [
          { key: 'due', dir: 'asc' },
          { key: 'manual', dir: 'asc' },
        ],
      }),
    ).toBe(true);
    // Columns are drawn since D-433: only a column this build has no key for is kept for a later build.
    expect(keepsMoreThanDrawn({ v: 1, columns: { widths: { title: 440 } } })).toBe(false);
    expect(keepsMoreThanDrawn({ v: 1, columns: { order: ['due', 'status'] } })).toBe(false);
    expect(keepsMoreThanDrawn({ v: 1, columns: { order: ['labels', 'due'] } })).toBe(false);
    expect(keepsMoreThanDrawn({ v: 1, columns: { order: ['stickers', 'due'] } })).toBe(true);
    expect(keepsMoreThanDrawn({ v: 1, columns: { widths: { constructor: 200 } } })).toBe(true);
    // Priority and due are grouped by since D-445.
    expect(keepsMoreThanDrawn({ v: 1, group: 'priority' })).toBe(false);
    expect(keepsMoreThanDrawn({ v: 1, group: 'due' })).toBe(false);
    // The List draws labels since D-439: a view grouped or filtered by them opens and saves as any other.
    expect(keepsMoreThanDrawn({ v: 1, group: 'label' })).toBe(false);
    expect(
      keepsMoreThanDrawn({ v: 1, filter: { labels: ['0199155c-9400-7b7f-8c11-2a4d3f9e1b70'] } }),
    ).toBe(false);
    expect(keepsMoreThanDrawn({ v: 1, filter: { hideFinished: true } })).toBe(false);
  });

  test('a view that sorts, groups, filters by or hides a project’s own field (D-457, F6) opens and saves as any other', () => {
    const field = 'f:0199155c-9400-7b7f-8c11-2a4d3f9e1b70' as const;
    expect(keepsMoreThanDrawn({ v: 1, sort: field })).toBe(false);
    expect(keepsMoreThanDrawn({ v: 1, sort: 'manual' })).toBe(false);
    expect(keepsMoreThanDrawn({ v: 1, sorts: [{ key: field, dir: 'desc' }] })).toBe(false);
    expect(keepsMoreThanDrawn({ v: 1, group: field })).toBe(false);
    expect(
      keepsMoreThanDrawn({
        v: 1,
        filter: { fields: [{ field: '0199155c-9400-7b7f-8c11-2a4d3f9e1b70', ticked: true }] },
      }),
    ).toBe(false);
    expect(keepsMoreThanDrawn({ v: 1, fields: { hidden: [field] } })).toBe(false);
  });

  test('a second level is the List’s and the Board’s to draw: a view of another kind that keeps one is never saved over (D-542)', () => {
    const id = '0199155c-9400-7b7f-8c11-2a4d3f9e1b70';
    const twoLevels: SavedViewDefinition[] = [
      { v: 1, group: 'status', subgroup: 'assignee' },
      { v: 1, group: 'due', subgroup: `f:${id}` },
    ];
    for (const definition of twoLevels) {
      for (const [kind, more] of [
        ['list', false],
        ['board', false],
        ['timeline', true],
        ['calendar', true],
      ] as const)
        expect({ definition, kind, more: keepsMoreThanDrawn(definition, kind) }).toEqual({
          definition,
          kind,
          more,
        });
    }
    // A Board is not cut across by a day, nor by what its columns are made of: the view is a later build's.
    for (const definition of [
      { v: 1, group: 'status', subgroup: 'due' },
      { v: 1, group: 'due', subgroup: 'status' },
    ] as const) {
      expect(keepsMoreThanDrawn(definition, 'board')).toBe(true);
      expect(keepsMoreThanDrawn(definition, 'list')).toBe(false);
    }
    // A field a Board makes no columns of leaves them the statuses', once the project's fields say its kind.
    const approved: SavedViewDefinition = { v: 1, group: `f:${id}`, subgroup: 'status' };
    const kinds: readonly (readonly [readonly ProjectField[] | null, boolean])[] = [
      [[{ id, name: 'Onay', kind: 'checkbox' }], true],
      [[{ id, name: 'Segment', kind: 'select', options: [] }], false],
      [null, false],
    ];
    for (const [fields, more] of kinds)
      expect(keepsMoreThanDrawn(approved, 'board', fields)).toBe(more);
    expect(twoLevels.map(subgroupOf)).toEqual(['assignee', `f:${id}`]);
    expect(subgroupOf({ v: 1, group: 'status' })).toBeNull();
    // The List draws every column's calculation, a built-in one's too.
    expect(keepsMoreThanDrawn({ v: 1, calcs: { [`f:${id}`]: 'sum', estimate: 'average' } })).toBe(
      false,
    );
  });

  test('every clause of a filter is applied, so a view that keeps any opens and saves as any other (#2285, #2387)', () => {
    const id = '0199155c-9400-7b7f-8c11-2a4d3f9e1b70';
    const filter: SavedViewDefinition['filter'] = {
      start: { kind: 'none' },
      makers: [id, null],
      estimate: { none: true },
      due: { kind: 'range', range: 'today' },
      labels: [id, null],
      any: [
        { assignees: [id] },
        { fields: [{ field: id, dates: ['past', 'today', 'next_week', null] }] },
      ],
    };
    for (const kind of ['list', 'board'] as const)
      expect(keepsMoreThanDrawn({ v: 1, filter }, kind)).toBe(false);
  });

  test('a field’s place and width among the columns are the view’s, drawn as it keeps them (#2273)', () => {
    const field = 'f:0199155c-9400-7b7f-8c11-2a4d3f9e1b70' as const;
    expect(keepsMoreThanDrawn({ v: 1, columns: { order: [field, 'due'] } })).toBe(false);
    expect(keepsMoreThanDrawn({ v: 1, columns: { widths: { [field]: 200 } } })).toBe(false);
  });
});
