import { describe, expect, test } from 'bun:test';
import { SAVED_VIEW_GROUPS, SAVED_VIEW_SORTS } from '@purlay/types';
import { keepsMoreThanDrawn, treeGroupingOf, treeSortOf } from './saved-sort';

describe('a saved view’s sort and grouping as this build draws them (D-431)', () => {
  test('every stored sort key maps: one the List sorts by is itself, any other manual order', () => {
    const drawn = Object.fromEntries(
      SAVED_VIEW_SORTS.map((sort) => [sort, treeSortOf({ v: 1, sort })]),
    );
    expect(drawn).toEqual({
      manual: 'manual',
      due: 'due',
      priority: 'priority',
      start: 'start',
      title: 'title',
      created: 'created',
      status: 'manual',
      assignee: 'manual',
      estimate: 'manual',
      edited: 'manual',
      createdBy: 'manual',
    });
    expect(treeSortOf({ v: 1 })).toBe('manual');
  });

  test('a chain is drawn by its first key alone, in that key’s own direction, until the List sorts by chains', () => {
    expect(
      treeSortOf({
        v: 1,
        sorts: [
          { key: 'priority', dir: 'asc' },
          { key: 'due', dir: 'desc' },
        ],
      }),
    ).toBe('priority');
    expect(treeSortOf({ v: 1, sorts: [{ key: 'estimate', dir: 'desc' }] })).toBe('manual');
  });

  test('every stored grouping maps: one the List groups by is itself, any other the stage tree', () => {
    const drawn = Object.fromEntries(
      SAVED_VIEW_GROUPS.map((group) => [group, treeGroupingOf({ v: 1, group })]),
    );
    expect(drawn).toEqual({
      status: 'status',
      assignee: 'assignee',
      stage: 'stage',
      priority: null,
      due: null,
    });
    expect(treeGroupingOf({ v: 1 })).toBeNull();
  });

  test('a definition keeps more than this build draws when it holds a chain, columns, or a sort or grouping the List lacks', () => {
    expect(keepsMoreThanDrawn({ v: 1 })).toBe(false);
    expect(
      keepsMoreThanDrawn({ v: 1, sort: 'title', group: 'stage', fields: { hidden: ['due'] } }),
    ).toBe(false);
    expect(keepsMoreThanDrawn({ v: 1, density: 'compact', only: 'mine' })).toBe(false);
    expect(keepsMoreThanDrawn({ v: 1, sorts: [{ key: 'due', dir: 'asc' }] })).toBe(true);
    expect(keepsMoreThanDrawn({ v: 1, columns: { widths: { title: 440 } } })).toBe(true);
    expect(keepsMoreThanDrawn({ v: 1, sort: 'createdBy' })).toBe(true);
    expect(keepsMoreThanDrawn({ v: 1, group: 'priority' })).toBe(true);
  });
});
