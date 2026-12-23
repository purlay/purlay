import { describe, expect, test } from 'bun:test';
import type { SnapshotItem, TreeSort } from '@purlay/types';
import type { KeyPress } from '../keys';
import {
  inListOrder,
  listDrag,
  placeAfter,
  reorderKeyFrom,
  stepRefusal,
  stepTarget,
} from './manual-order';

const item = (id: string, rank: string, parentId: string | null = 'stage'): SnapshotItem => ({
  id,
  rank,
  number: 1,
  priority: 'none',
  commentCount: 0,
  parentId,
  depth: parentId === null ? 1 : 2,
  typeId: 'task',
  title: id,
  state: 'open',
  statusId: 'status',
  assigneeId: null,
  startsOn: null,
  dueOn: null,
  estimateMinutes: null,
  remainingMinutes: null,
  completedAt: null,
  updatedAt: '2026-12-01T09:00:00.000Z',
  updatedBy: null,
  createdBy: null,
});

// Under one stage, in manual order: a (G), b (V), c (k); another stage's d, and the stage at the top.
const A = item('a', 'G');
const B = item('b', 'V');
const C = item('c', 'k');
const ITEMS = [C, item('stage', 'V', null), A, item('d', 'V', 'other'), B];

describe('Move up and Move down among siblings (design §6.28)', () => {
  test('down: after the next sibling, a key between it and the one after', () => {
    const target = stepTarget(ITEMS, A, 'down');
    expect(target?.after).toBe('b');
    expect(target !== null && target.rank !== null && target.rank > 'V' && target.rank < 'k').toBe(
      true,
    );
  });

  test('down to the last place: after the last, a key after it', () => {
    const target = stepTarget(ITEMS, B, 'down');
    expect(target?.after).toBe('c');
    expect(target !== null && target.rank !== null && target.rank > 'k').toBe(true);
  });

  test('up: after the sibling two above, or first', () => {
    expect(stepTarget(ITEMS, C, 'up')?.after).toBe('a');
    const first = stepTarget(ITEMS, B, 'up');
    expect(first?.after).toBeNull();
    expect(first !== null && first.rank !== null && first.rank < 'G').toBe(true);
  });

  test('at the edge there is nowhere to go', () => {
    expect(stepTarget(ITEMS, A, 'up')).toBeNull();
    expect(stepTarget(ITEMS, C, 'down')).toBeNull();
    expect(stepTarget(ITEMS, item('d', 'V', 'other'), 'down')).toBeNull();
  });

  test('two siblings of one key: the place is asked, the key left to the server', () => {
    const tied = [item('x', 'V'), item('y', 'V'), item('z', 'V')];
    const target = stepTarget(tied, tied[0] ?? A, 'down');
    expect(target).toEqual({ after: 'y', rank: null });
  });
});

describe('Alt with an arrow on a row', () => {
  const press = (over: Partial<KeyPress>): KeyPress => ({
    key: 'ArrowDown',
    metaKey: false,
    ctrlKey: false,
    altKey: true,
    shiftKey: false,
    isComposing: false,
    defaultPrevented: false,
    repeat: false,
    ...over,
  });

  test('Alt+↓ and Alt+↑ on a row move it; anywhere else, or without Alt, or with another modifier, nothing', () => {
    expect(reorderKeyFrom(press({}), 'row')).toBe('down');
    expect(reorderKeyFrom(press({ key: 'ArrowUp' }), 'row')).toBe('up');
    expect(reorderKeyFrom(press({}), 'card')).toBeNull();
    expect(reorderKeyFrom(press({}), 'screen')).toBeNull();
    expect(reorderKeyFrom(press({ altKey: false }), 'row')).toBeNull();
    expect(reorderKeyFrom(press({ shiftKey: true }), 'row')).toBeNull();
    expect(reorderKeyFrom(press({ metaKey: true }), 'row')).toBeNull();
    expect(reorderKeyFrom(press({ defaultPrevented: true }), 'row')).toBeNull();
  });
});

describe('dragging a List row (addendum A4)', () => {
  test('is offered only in Manual order, ungrouped, with nothing narrowing the List, to one who may change it', () => {
    const ready = { sort: [], grouping: null, narrowed: false, edit: true } as const;
    expect(listDrag(ready)).toBe('ready');
    expect(listDrag({ ...ready, sort: [{ key: 'due', dir: 'asc' }] })).toBe('sort');
    expect(listDrag({ ...ready, grouping: 'status' })).toBe('narrowed');
    expect(listDrag({ ...ready, narrowed: true })).toBe('narrowed');
    expect(listDrag({ ...ready, edit: false })).toBe('none');
    // Another sort is said first: Manual order is the first thing to choose.
    expect(listDrag({ ...ready, sort: [{ key: 'title', dir: 'asc' }], grouping: 'status' })).toBe(
      'sort',
    );
  });

  test('a drop is placed after its new sibling, with the key between it and the next', () => {
    expect(placeAfter(ITEMS, C.id, 'stage', null)).toMatchObject({ after: null });
    const between = placeAfter(ITEMS, C.id, 'stage', 'a');
    expect(between.after).toBe('a');
    expect(between.rank !== null && between.rank > 'G' && between.rank < 'V').toBe(true);
  });
});

describe('items of many parents in the order the List draws them (#2411)', () => {
  test('stages where they were put, by their number under a sort; the items under each by rank, sub-items after theirs', () => {
    const isStage = (each: SnapshotItem): boolean => each.typeId === 'stage';
    const stage = (id: string, number: number, rank: string): SnapshotItem => ({
      ...item(id, rank, null),
      typeId: 'stage',
      number,
    });
    const all = [
      // The second stage of the plan was put first by hand.
      stage('a-second', 2, 'B'),
      stage('z-first', 1, 'K'),
      item('late', 'k', 'z-first'),
      item('early', 'G', 'z-first'),
      item('other', 'B', 'a-second'),
      item('sub', 'B', 'early'),
    ];
    const chosen = all.filter((each) => !isStage(each));
    const ordered = (sort: TreeSort): string[] =>
      inListOrder(all, chosen, sort, isStage).map((each) => each.id);
    expect(ordered([])).toEqual(['other', 'early', 'sub', 'late']);
    expect(ordered([{ key: 'title', dir: 'asc' }])).toEqual(['early', 'sub', 'late', 'other']);
  });
});

describe('a step’s refusal (G9.6 W2)', () => {
  test('a step is refused, with its reason, wherever a drag is: sorted, or grouped or narrowed; never in the manual order', () => {
    expect(stepRefusal('ready')).toBeNull();
    expect(stepRefusal('none')).toBeNull();
    expect(stepRefusal('sort')).toBe('projects.menu.moveSort');
    expect(stepRefusal('narrowed')).toBe('projects.menu.moveNarrowed');
  });
});
