import { describe, expect, test } from 'bun:test';
import {
  SAVED_VIEW_GROUPS,
  SAVED_VIEW_SORTS,
  naturalDirection,
  type SavedViewDefinition,
} from '@purlay/types';
import { keepsMoreThanDrawn, treeGroupingOf, treeSortOf } from './saved-sort';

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

  test('each clause this build does not draw yet makes a view keep more, on a List and on a Board (D-542)', () => {
    const id = '0199155c-9400-7b7f-8c11-2a4d3f9e1b70';
    const wider: SavedViewDefinition[] = [
      { v: 1, group: 'status', subgroup: 'assignee' },
      { v: 1, calcs: { estimate: 'average' } },
      { v: 1, calcs: { [`f:${id}`]: 'sum', status: 'none' } },
      { v: 1, filter: { any: [{ assignees: [id] }, { priorities: ['urgent'] }] } },
      { v: 1, filter: { start: { kind: 'none' } } },
      { v: 1, filter: { makers: [id] } },
      { v: 1, filter: { estimate: { none: true } } },
      { v: 1, filter: { due: { kind: 'range', range: 'today' } } },
      { v: 1, filter: { labels: [id, null] } },
      { v: 1, filter: { fields: [{ field: id, dates: ['past', 'next_week'] }] } },
    ];
    for (const definition of wider)
      for (const list of [true, false])
        expect({ definition, list, more: keepsMoreThanDrawn(definition, list) }).toEqual({
          definition,
          list,
          more: true,
        });
    expect(keepsMoreThanDrawn({ v: 1, calcs: { [`f:${id}`]: 'sum' } })).toBe(false);
    expect(
      keepsMoreThanDrawn({
        v: 1,
        filter: {
          due: { kind: 'before', day: '2026-12-31' },
          fields: [{ field: id, dates: ['past', 'this_week', 'this_month', null] }],
        },
      }),
    ).toBe(false);
  });

  test('a field’s place or width among the columns is not drawn per view: a view keeping one keeps more', () => {
    const field = 'f:0199155c-9400-7b7f-8c11-2a4d3f9e1b70' as const;
    expect(keepsMoreThanDrawn({ v: 1, columns: { order: [field, 'due'] } })).toBe(true);
    expect(keepsMoreThanDrawn({ v: 1, columns: { widths: { [field]: 200 } } })).toBe(true);
  });
});
