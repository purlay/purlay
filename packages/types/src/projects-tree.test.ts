import { describe, expect, test } from 'bun:test';
import type { SnapshotItem } from './projects';
import {
  blockedIds,
  buildTree,
  compareBy,
  DUE_BUCKETS,
  dueBucketOf,
  PRIORITY_GROUPS,
  filterClauses,
  firstLabelId,
  labelsWorn,
  flattenTree,
  labelPlacesOf,
  wearsAnyOf,
  matchesFilter,
  groupItems,
  overdueBelow,
  remainingOf,
  updateTree,
  type ItemFilter,
  naturalDirection,
  placedAlike,
  type SortContext,
  type SortLink,
  type SortKey,
  type TreeSort,
} from './projects-tree';
import { dayInZone } from './time-zone';

const turkishTitles = new Intl.Collator('tr').compare;
const turkish: SortContext = { compareTitles: turkishTitles };

/** A chain of one key, in the way it reads first. */
const by = (key: SortKey): TreeSort => [{ key, dir: naturalDirection(key) }];

/** An item of the snapshot; ids sort in the order the test makes them. */
const item = (n: number, over: Partial<SnapshotItem> = {}): SnapshotItem => ({
  id: `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`,
  rank: 'V',
  number: n,
  priority: 'none',
  commentCount: 0,
  parentId: null,
  depth: 1,
  typeId: 'type-task',
  title: `Item ${String(n)}`,
  state: 'open',
  statusId: 'status-to-do',
  assigneeId: null,
  startsOn: null,
  dueOn: null,
  estimateMinutes: null,
  remainingMinutes: null,
  completedAt: null,
  updatedAt: '2026-11-30T09:00:00.000Z',
  updatedBy: null,
  createdBy: null,
  ...over,
});

const id = (n: number): string => item(n).id;

/**
 * Onay Aşaması (a stage) › İş 1 › ışık testi, and İş 2 under the stage; a second stage, empty; a task at the top with a
 * sub-task; made in that order.
 */
const STAGE = item(1, { title: 'Onay Aşaması', typeId: 'type-stage', dueOn: '2026-12-20' });
const TASK = item(2, { title: 'İş 1', parentId: id(1), depth: 2, dueOn: '2026-12-10' });
const SUB = item(3, { title: 'ışık testi', parentId: id(2), depth: 3, dueOn: '2026-11-25' });
const TASK_TWO = item(4, { title: 'İş 2', parentId: id(1), depth: 2, dueOn: '2026-12-05' });
const EMPTY_STAGE = item(5, { title: 'Teslim', typeId: 'type-stage', dueOn: '2026-12-01' });
const LOOSE = item(6, { title: 'Iğdır kurulumu' });
const LOOSE_SUB = item(7, { title: 'Alt iş', parentId: id(6), depth: 2, state: 'done' });
const ITEMS = [STAGE, TASK, SUB, TASK_TWO, EMPTY_STAGE, LOOSE, LOOSE_SUB];
const TODAY = '2026-11-30';
const isStage = (one: SnapshotItem): boolean => one.typeId === 'type-stage';

describe('the tree of a project', () => {
  test('three levels, each parent before its children, children only under an open parent', () => {
    const tree = buildTree(ITEMS, by('created'), turkish);
    const all = new Set([id(1), id(2), id(6)]);
    expect(
      flattenTree(tree, all, TODAY).map((row) => [row.item.title, row.level, row.hasChildren]),
    ).toEqual([
      ['Onay Aşaması', 1, true],
      ['İş 1', 2, true],
      ['ışık testi', 3, false],
      ['İş 2', 2, false],
      ['Teslim', 1, false],
      ['Iğdır kurulumu', 1, true],
      ['Alt iş', 2, false],
    ]);
    // Collapsed, the stage hides both levels below it; a closed branch under an open stage hides its own.
    expect(flattenTree(tree, new Set(), TODAY).map((row) => row.item.title)).toEqual([
      'Onay Aşaması',
      'Teslim',
      'Iğdır kurulumu',
    ]);
    expect(flattenTree(tree, new Set([id(1)]), TODAY).map((row) => row.item.title)).toEqual([
      'Onay Aşaması',
      'İş 1',
      'İş 2',
      'Teslim',
      'Iğdır kurulumu',
    ]);
  });

  test('a collapsed parent says how many open items under it are overdue, two levels down included', () => {
    const tree = buildTree(ITEMS, by('created'), turkish);
    const [stage] = flattenTree(tree, new Set(), TODAY);
    expect(stage?.overdueBelow).toBe(1);
    expect(overdueBelow(tree, id(2), TODAY)).toBe(1);
    // On the day it is due, it is not yet overdue; a done one never is.
    expect(overdueBelow(tree, id(2), '2026-11-25')).toBe(0);
    expect(
      overdueBelow(
        buildTree([STAGE, { ...TASK }, { ...SUB, state: 'done' }], by('created'), turkish),
        id(1),
        TODAY,
      ),
    ).toBe(0);
  });

  test('an item whose parent is not in the snapshot is shown at the top, not lost', () => {
    const tree = buildTree([TASK, SUB], by('created'), turkish);
    expect(tree.roots.map((root) => root.title)).toEqual(['İş 1']);
  });
});

describe('the sorts, each stable by when an item was made', () => {
  const ordered = (sort: TreeSort, items: readonly SnapshotItem[]): string[] =>
    items.toSorted(compareBy(sort, turkish)).map((one) => one.title);

  test('by due and by start, the undated last; equal days in the order they were made', () => {
    const a = item(10, { title: 'a', dueOn: '2026-12-02', startsOn: '2026-12-01' });
    const b = item(11, { title: 'b', dueOn: '2026-12-01' });
    const c = item(12, { title: 'c' });
    const d = item(13, { title: 'd', dueOn: '2026-12-01', startsOn: '2026-11-01' });
    expect(ordered(by('due'), [c, a, d, b])).toEqual(['b', 'd', 'a', 'c']);
    expect(ordered(by('start'), [c, a, d, b])).toEqual(['d', 'a', 'b', 'c']);
    expect(ordered(by('created'), [d, c, b, a])).toEqual(['a', 'b', 'c', 'd']);
  });

  test('items made in one millisecond, as a template’s stages are, keep the order they were numbered in', () => {
    // A UUIDv7 is random after its millisecond: these ids sort Trial, Plan, Handover, Approval, Prepare.
    const made = (number: number, title: string, random: string): SnapshotItem =>
      item(number, { title, id: `01a22e6e-9b81-7${random}` });
    const stages = [
      made(1, 'Plan', '22c-9616-4cba5747d672'),
      made(2, 'Prepare', 'e4d-9721-bb51a56489c6'),
      made(3, 'Trial', '08f-a756-3c734e4dfcc5'),
      made(4, 'Approval', 'c32-8441-ffdd8e223ba4'),
      made(5, 'Handover', '730-aea8-664da023c922'),
    ];
    const order = ['Plan', 'Prepare', 'Trial', 'Approval', 'Handover'];
    expect(ordered(by('created'), stages.toReversed())).toEqual(order);
    expect(ordered(by('due'), stages.toReversed())).toEqual(order);
  });

  test('by title in Turkish: dotted and dotless letters where a Turkish reader looks for them', () => {
    const titles = ['ışık', 'İş', 'Iğdır', 'iş', 'Zaman', 'çay'].map((title, at) =>
      item(20 + at, { title }),
    );
    expect(ordered(by('title'), titles)).toEqual(['çay', 'Iğdır', 'ışık', 'iş', 'İş', 'Zaman']);
  });

  test('by remaining: a done item has none left, a set remaining before the estimate, the unknown last', () => {
    const done = item(30, { title: 'done', state: 'done', estimateMinutes: 600 });
    const set = item(31, { title: 'set', estimateMinutes: 600, remainingMinutes: 30 });
    const estimated = item(32, { title: 'estimated', estimateMinutes: 120 });
    const unknown = item(33, { title: 'unknown' });
    expect(remainingOf(done)).toBe(0);
    expect(remainingOf(set)).toBe(30);
    expect(ordered(by('remaining'), [unknown, estimated, set, done])).toEqual([
      'done',
      'set',
      'estimated',
      'unknown',
    ]);
  });

  test('siblings in the tree are sorted, every level by itself', () => {
    const tree = buildTree(ITEMS, by('due'), turkish);
    expect(tree.roots.map((root) => root.title)).toEqual([
      'Teslim',
      'Onay Aşaması',
      'Iğdır kurulumu',
    ]);
    expect(tree.children.get(id(1))?.map((child) => child.title)).toEqual(['İş 2', 'İş 1']);
  });
});

describe('manual order and priority (design §6.28, §6.34)', () => {
  /** The same seven, given a hand order that is not the order they were made in. */
  const HAND = [
    { ...STAGE, rank: 'k' },
    { ...TASK, rank: 'm' },
    { ...SUB, rank: 'V' },
    { ...TASK_TWO, rank: 'c' },
    { ...EMPTY_STAGE, rank: 'C' },
    { ...LOOSE, rank: 'V' },
    { ...LOOSE_SUB, rank: 'V' },
  ];

  test('the tree reads each sibling set by its rank, compared byte by byte, ties by id', () => {
    const tree = buildTree(HAND, [], turkish);
    expect(tree.roots.map((one) => one.id)).toEqual([id(5), id(6), id(1)]);
    expect(tree.children.get(id(1))?.map((one) => one.id)).toEqual([id(4), id(2)]);
    const tied = buildTree([item(9, { rank: 'V' }), item(8, { rank: 'V' })], [], turkish);
    expect(tied.roots.map((one) => one.id)).toEqual([id(8), id(9)]);
  });

  test('a flat or grouped list under manual order reads the tree’s order: a parent’s place, then its children’s', () => {
    const [none] = groupItems(HAND, 'assignee', {
      sort: [],
      compareTitles: turkishTitles,
      order: [],
      isStage,
      today: TODAY,
    });
    expect(none?.items.map((one) => one.id)).toEqual([
      id(5),
      id(6),
      id(7),
      id(1),
      id(4),
      id(2),
      id(3),
    ]);
  });

  test('by priority, urgent first and none last; ties in manual order', () => {
    const items = [
      item(1, { priority: 'none', rank: 'a' }),
      item(2, { priority: 'urgent', rank: 'z' }),
      item(3, { priority: 'low', rank: 'b' }),
      item(4, { priority: 'urgent', rank: 'c' }),
      item(5, { priority: 'high', rank: 'd' }),
      item(6, { priority: 'medium', rank: 'e' }),
    ];
    expect(buildTree(items, by('priority'), turkish).roots.map((one) => one.number)).toEqual([
      4, 2, 5, 6, 3, 1,
    ]);
  });

  test('by priority in groups, ties in the tree’s order, a Turkish title no matter', () => {
    const items = [
      item(1, { title: 'İş', priority: 'high', rank: 'z' }),
      item(2, { title: 'ışık', priority: 'high', rank: 'a' }),
      item(3, { title: 'Iğdır', priority: 'urgent', parentId: id(1), depth: 2, rank: 'V' }),
    ];
    const [group] = groupItems(items, 'status', {
      sort: by('priority'),
      compareTitles: turkishTitles,
      order: [],
      isStage,
      today: TODAY,
    });
    expect(group?.items.map((one) => one.number)).toEqual([3, 2, 1]);
  });

  test('a change of status under manual order or priority keeps the tree; a change of rank or priority builds it anew', () => {
    for (const sort of [[], by('priority')]) {
      const tree = buildTree(HAND, sort, turkish);
      const statusChanged = HAND.map((one) =>
        one.id === id(2) ? { ...one, statusId: 'status-done' } : one,
      );
      const kept = updateTree({ items: HAND, tree }, statusChanged, sort, turkish);
      expect(kept.roots).toBe(tree.roots);
      const reordered = HAND.map((one) => (one.id === id(2) ? { ...one, rank: 'a' } : one));
      const rebuilt = updateTree({ items: HAND, tree }, reordered, sort, turkish);
      // Every priority here is none: under priority as under manual order, the rank decides.
      expect(rebuilt.children.get(id(1))?.map((one) => one.id)).toEqual([id(2), id(4)]);
      const raised = HAND.map((one) =>
        one.id === id(2) ? { ...one, priority: 'urgent' as const } : one,
      );
      const again = updateTree({ items: HAND, tree }, raised, sort, turkish);
      expect(again === tree).toBe(false);
    }
  });
});

describe('a chain of sorts (D-432)', () => {
  const PEOPLE = new Map([
    ['p-cem', 'Cem'],
    ['p-cagri', 'Çağrı'],
    ['p-deniz', 'Deniz'],
    ['p-ilker', 'İlker'],
    ['p-irmak', 'Irmak'],
  ]);
  const STATUSES = ['status-to-do', 'status-doing', 'status-done'];
  const context: SortContext = {
    compareTitles: turkishTitles,
    statusPlace: (statusId) => {
      const at = STATUSES.indexOf(statusId);
      return at === -1 ? undefined : at;
    },
    nameOf: (personId) => PEOPLE.get(personId),
  };
  const numbers = (sort: TreeSort, items: readonly SnapshotItem[]): number[] =>
    items.toSorted(compareBy(sort, context)).map((one) => one.number);
  const asc = (key: SortKey): SortLink => ({ key, dir: 'asc' });
  const desc = (key: SortKey): SortLink => ({ key, dir: 'desc' });

  test('each key reads first the way a person expects: urgent and the latest change first, the rest from the smallest', () => {
    expect(naturalDirection('priority')).toBe('desc');
    expect(naturalDirection('edited')).toBe('desc');
    for (const key of [
      'due',
      'start',
      'title',
      'created',
      'status',
      'assignee',
      'estimate',
      'createdBy',
    ] as const)
      expect(naturalDirection(key)).toBe('asc');
  });

  test('a missing value is last both ways: no due day, no estimate, no priority', () => {
    const items = [
      item(1, { dueOn: null, estimateMinutes: 30, priority: 'none' }),
      item(2, { dueOn: '2026-12-02', estimateMinutes: null, priority: 'low' }),
      item(3, { dueOn: '2026-12-01', estimateMinutes: 90, priority: 'urgent' }),
    ];
    expect(numbers([asc('due')], items)).toEqual([3, 2, 1]);
    expect(numbers([desc('due')], items)).toEqual([2, 3, 1]);
    expect(numbers([asc('estimate')], items)).toEqual([1, 3, 2]);
    expect(numbers([desc('estimate')], items)).toEqual([3, 1, 2]);
    expect(numbers([desc('priority')], items)).toEqual([3, 2, 1]);
    expect(numbers([asc('priority')], items)).toEqual([2, 3, 1]);
  });

  test('by status in the project’s order, a status it does not list last', () => {
    const items = [
      item(1, { statusId: 'status-done' }),
      item(2, { statusId: 'status-gone' }),
      item(3, { statusId: 'status-to-do' }),
      item(4, { statusId: 'status-doing' }),
    ];
    expect(numbers([asc('status')], items)).toEqual([3, 4, 1, 2]);
    expect(numbers([desc('status')], items)).toEqual([1, 4, 3, 2]);
  });

  test('by assignee and by who made it, names in Turkish order (Çağrı between Cem and Deniz), nobody and the unknown last', () => {
    const items = [
      item(1, { assigneeId: 'p-deniz', createdBy: null }),
      item(2, { assigneeId: null, createdBy: 'p-irmak' }),
      item(3, { assigneeId: 'p-cagri', createdBy: 'p-ilker' }),
      item(4, { assigneeId: 'p-former', createdBy: 'p-cem' }),
      item(5, { assigneeId: 'p-cem', createdBy: 'p-cagri' }),
      item(6, { assigneeId: 'p-irmak', createdBy: 'p-deniz' }),
      item(7, { assigneeId: 'p-ilker', createdBy: 'p-former' }),
    ];
    expect(numbers([asc('assignee')], items)).toEqual([5, 3, 1, 6, 7, 2, 4]);
    expect(numbers([desc('assignee')], items)).toEqual([7, 6, 1, 3, 5, 2, 4]);
    expect(numbers([asc('createdBy')], items)).toEqual([4, 5, 6, 2, 3, 1, 7]);
  });

  test('by last edited, the latest first; by created, the newest last unless turned', () => {
    const items = [
      item(1, { updatedAt: '2026-12-01T10:00:00.000Z' }),
      item(2, { updatedAt: '2026-12-03T10:00:00.000Z' }),
      item(3, { updatedAt: '2026-12-02T10:00:00.000Z' }),
    ];
    expect(numbers(by('edited'), items)).toEqual([2, 3, 1]);
    expect(numbers([asc('edited')], items)).toEqual([1, 3, 2]);
    expect(numbers([desc('created')], items)).toEqual([3, 2, 1]);
  });

  test('each key breaks the ties of the one before; what is still tied keeps the order it was numbered in', () => {
    const items = [
      item(1, { priority: 'high', dueOn: '2026-12-03', rank: 'a' }),
      item(2, { priority: 'urgent', dueOn: '2026-12-09', rank: 'b' }),
      item(3, { priority: 'high', dueOn: '2026-12-01', rank: 'c' }),
      item(4, { priority: 'high', dueOn: '2026-12-01', rank: 'b' }),
    ];
    expect(numbers([desc('priority'), asc('due')], items)).toEqual([2, 3, 4, 1]);
    expect(numbers([desc('priority'), desc('due')], items)).toEqual([2, 1, 3, 4]);
    expect(numbers([asc('due'), desc('priority')], items)).toEqual([4, 3, 1, 2]);
  });

  test('a chain that ends in priority keeps its ties in manual order, as priority alone always did', () => {
    const items = [
      item(1, { priority: 'high', dueOn: '2026-12-01', rank: 'z' }),
      item(2, { priority: 'high', dueOn: '2026-12-01', rank: 'a' }),
      item(3, { priority: 'urgent', dueOn: '2026-12-01', rank: 'm' }),
    ];
    expect(numbers([asc('due'), desc('priority')], items)).toEqual([3, 2, 1]);
    expect(numbers([desc('priority'), asc('due')], items)).toEqual([3, 1, 2]);
  });

  test('a group across the levels follows the chain; ending in priority, its ties are the tree’s order', () => {
    const items = [
      item(1, { title: 'Parent', priority: 'high', rank: 'z', dueOn: '2026-12-05' }),
      item(2, {
        title: 'Child',
        priority: 'high',
        parentId: id(1),
        depth: 2,
        rank: 'a',
        dueOn: '2026-12-05',
      }),
      item(3, { title: 'Other', priority: 'high', rank: 'a', dueOn: '2026-12-05' }),
    ];
    const [group] = groupItems(items, 'status', {
      ...context,
      sort: [asc('due'), desc('priority')],
      order: [],
      isStage,
      today: TODAY,
    });
    expect(group?.items.map((one) => one.number)).toEqual([3, 1, 2]);
    const [byDue] = groupItems(items, 'status', {
      ...context,
      sort: [asc('due')],
      order: [],
      isStage,
      today: TODAY,
    });
    expect(byDue?.items.map((one) => one.number)).toEqual([1, 2, 3]);
  });

  test('a change moves an item only where a key of the chain reads it, or its rank where ties are manual', () => {
    const was = item(1, { rank: 'a' });
    const changes: readonly [SortKey, Partial<SnapshotItem>][] = [
      ['priority', { priority: 'urgent' }],
      ['due', { dueOn: '2026-12-01' }],
      ['start', { startsOn: '2026-12-01' }],
      ['title', { title: 'Renamed' }],
      ['remaining', { remainingMinutes: 5 }],
      ['status', { statusId: 'status-done' }],
      ['assignee', { assigneeId: 'p-cem' }],
      ['createdBy', { createdBy: 'p-cem' }],
      ['estimate', { estimateMinutes: 60 }],
      ['edited', { updatedAt: '2026-12-09T00:00:00.000Z' }],
    ];
    for (const [key, change] of changes) {
      const now = { ...was, ...change };
      expect(placedAlike(was, now, [asc(key)])).toBe(false);
      expect(placedAlike(was, now, [asc('created')])).toBe(true);
      // A key further down the chain places an item as much as the first.
      expect(placedAlike(was, now, [asc('created'), asc(key)])).toBe(false);
    }
    const reranked = { ...was, rank: 'b' };
    expect(placedAlike(was, reranked, [])).toBe(false);
    expect(placedAlike(was, reranked, [asc('due'), desc('priority')])).toBe(false);
    expect(placedAlike(was, reranked, [desc('priority'), asc('due')])).toBe(true);
    expect(placedAlike(was, { ...was, parentId: id(9) }, [asc('created')])).toBe(false);
  });

  test('a status changed under a sort by status builds the tree anew in the new order', () => {
    const items = [item(1, { statusId: 'status-doing' }), item(2, { statusId: 'status-to-do' })];
    const tree = buildTree(items, [asc('status')], context);
    expect(tree.roots.map((one) => one.number)).toEqual([2, 1]);
    const next = items.map((one) =>
      one.number === 1 ? { ...one, statusId: 'status-to-do' } : one,
    );
    expect(
      updateTree({ items, tree }, next, [asc('status')], context).roots.map((one) => one.number),
    ).toEqual([1, 2]);
  });
});

describe('groups across the levels', () => {
  const options = {
    sort: by('created'),
    compareTitles: turkishTitles,
    isStage,
    today: TODAY,
    order: [] as readonly string[],
  };

  test('by status, in the statuses’ order, every level in its group', () => {
    const items = [
      { ...STAGE, statusId: 'status-doing' },
      TASK,
      { ...SUB, statusId: 'status-done', state: 'done' as const },
    ];
    expect(
      groupItems(items, 'status', {
        ...options,
        order: ['status-to-do', 'status-doing', 'status-done'],
      }).map((group) => [group.key, group.items.map((one) => one.title)]),
    ).toEqual([
      ['status-to-do', ['İş 1']],
      ['status-doing', ['Onay Aşaması']],
      ['status-done', ['ışık testi']],
    ]);
  });

  test('by assignee, the unassigned last', () => {
    const items = [
      { ...TASK, assigneeId: 'ayse' },
      SUB,
      { ...TASK_TWO, assigneeId: 'ayse' },
      { ...LOOSE, assigneeId: 'ilker' },
    ];
    expect(
      groupItems(items, 'assignee', { ...options, order: ['ilker', 'ayse'] }).map((group) => [
        group.key,
        group.items.map((one) => one.title),
      ]),
    ).toEqual([
      ['ilker', ['Iğdır kurulumu']],
      ['ayse', ['İş 1', 'İş 2']],
      [null, ['ışık testi']],
    ]);
  });

  test('by stage, two levels down in the stage’s group; outside any stage in the group of none', () => {
    expect(
      groupItems(ITEMS, 'stage', options).map((group) => [
        group.key,
        group.items.map((one) => one.title),
      ]),
    ).toEqual([
      [id(1), ['İş 1', 'ışık testi', 'İş 2']],
      [null, ['Iğdır kurulumu', 'Alt iş']],
    ]);
  });

  test('by priority, the most urgent first, no priority last', () => {
    const items = [
      item(1, { priority: 'low' }),
      item(2, { priority: 'none' }),
      item(3, { priority: 'urgent', parentId: id(1), depth: 2 }),
      item(4, { priority: 'medium' }),
      item(5, { priority: 'urgent' }),
    ];
    expect(
      groupItems(items, 'priority', { ...options, order: PRIORITY_GROUPS }).map((group) => [
        group.key,
        group.items.map((one) => one.number),
      ]),
    ).toEqual([
      ['urgent', [3, 5]],
      ['medium', [4]],
      ['low', [1]],
      [null, [2]],
    ]);
  });

  test('by due, in the buckets’ order, read on the day given; no due date last', () => {
    // Wednesday 2 December 2026: this week runs to Sunday the 6th, next week from the 7th to the 13th.
    const items = [
      item(1, { dueOn: '2026-12-14' }),
      item(2, { dueOn: '2026-12-01' }),
      item(3, { dueOn: '2026-12-01', state: 'done' }),
      item(4, { dueOn: '2026-12-06' }),
      item(5, { dueOn: '2026-12-02' }),
      item(6, { dueOn: '2026-12-07' }),
      item(7),
      item(8, { dueOn: '2026-12-13' }),
    ];
    expect(
      groupItems(items, 'due', { ...options, order: DUE_BUCKETS, today: '2026-12-02' }).map(
        (group) => [group.key, group.items.map((one) => one.number)],
      ),
    ).toEqual([
      ['overdue', [2]],
      ['today', [5]],
      ['this_week', [4]],
      ['next_week', [6, 8]],
      ['later', [1]],
      ['earlier', [3]],
      [null, [7]],
    ]);
  });

  test('by label, under its first, in the project’s order; a place the list lacks and no label last (D-439)', () => {
    const labels = [{ id: 'label-legal' }, { id: 'label-budget' }, { id: 'label-it' }];
    const items = [
      item(1, { labelRefs: [1, 0] }),
      item(2),
      item(3, { labelRefs: [0], parentId: id(1), depth: 2 }),
      item(4, { labelRefs: [2, 1] }),
      item(5, { labelRefs: [7] }),
      item(6, { labelRefs: [1] }),
    ];
    expect(
      groupItems(items, 'label', {
        ...options,
        order: labels.map((label) => label.id),
        labels,
      }).map((group) => [group.key, group.items.map((one) => one.number)]),
    ).toEqual([
      ['label-legal', [3]],
      ['label-budget', [1, 6]],
      ['label-it', [4]],
      [null, [2, 5]],
    ]);
  });
});

describe('an item’s labels, read by their places (D-439)', () => {
  const labels = [{ id: 'label-legal' }, { id: 'label-budget' }, { id: 'label-it' }];

  test('the first label is the first place’s, none without one or past the list', () => {
    expect(firstLabelId(item(1, { labelRefs: [2, 0] }), labels)).toBe('label-it');
    expect(firstLabelId(item(1), labels)).toBeNull();
    expect(firstLabelId(item(1, { labelRefs: [] }), labels)).toBeNull();
    expect(firstLabelId(item(1, { labelRefs: [9] }), labels)).toBeNull();
  });

  test('the labels worn are the item’s, in its order; a place past the list is left out', () => {
    expect(labelsWorn(item(1, { labelRefs: [2, 0] }), labels)).toEqual([
      { id: 'label-it' },
      { id: 'label-legal' },
    ]);
    expect(labelsWorn(item(1, { labelRefs: [9, 1] }), labels)).toEqual([{ id: 'label-budget' }]);
    expect(labelsWorn(item(1), labels)).toEqual([]);
  });

  test('a filter’s ids are places once, an id the project no longer holds none; an item matches any of them', () => {
    const places = labelPlacesOf(['label-it', 'label-gone', 'label-legal'], labels);
    expect([...places].toSorted()).toEqual([0, 2]);
    expect(wearsAnyOf(item(1, { labelRefs: [1, 2] }), places)).toBe(true);
    expect(wearsAnyOf(item(1, { labelRefs: [1] }), places)).toBe(false);
    expect(wearsAnyOf(item(1), places)).toBe(false);
    expect(wearsAnyOf(item(1, { labelRefs: [0] }), labelPlacesOf(['label-gone'], labels))).toBe(
      false,
    );
  });

  test('a labels clause counts as one, an empty one as none', () => {
    expect(filterClauses({ labels: ['label-it', 'label-legal'] })).toBe(1);
    expect(filterClauses({ labels: [] })).toBe(0);
    expect(filterClauses({ labels: ['label-it'], blocked: true })).toBe(2);
  });
});

describe('when an item is due, as the List groups it (D-445)', () => {
  const open = (dueOn: string | null): { state: 'open'; dueOn: string | null } => ({
    state: 'open',
    dueOn,
  });

  test('finished work whose day has passed is Earlier, never Overdue; open work is Overdue', () => {
    expect(dueBucketOf({ state: 'done', dueOn: '2026-11-01' }, '2026-12-02')).toBe('earlier');
    expect(dueBucketOf(open('2026-12-01'), '2026-12-02')).toBe('overdue');
    expect(dueBucketOf({ state: 'done', dueOn: '2026-12-02' }, '2026-12-02')).toBe('today');
    expect(dueBucketOf(open(null), '2026-12-02')).toBeNull();
  });

  test('the weeks run Monday to Sunday: on a Sunday this week is today alone, on a Monday it is the whole week', () => {
    // Sunday 6 December 2026.
    expect(dueBucketOf(open('2026-12-07'), '2026-12-06')).toBe('next_week');
    expect(dueBucketOf(open('2026-12-13'), '2026-12-06')).toBe('next_week');
    expect(dueBucketOf(open('2026-12-14'), '2026-12-06')).toBe('later');
    // Monday 7 December 2026.
    expect(dueBucketOf(open('2026-12-13'), '2026-12-07')).toBe('this_week');
    expect(dueBucketOf(open('2026-12-14'), '2026-12-07')).toBe('next_week');
    // Across a year's end: Thursday 31 December 2026, next week from Monday 4 January.
    expect(dueBucketOf(open('2027-01-03'), '2026-12-31')).toBe('this_week');
    expect(dueBucketOf(open('2027-01-10'), '2026-12-31')).toBe('next_week');
  });

  test('the day is the workspace’s: at 00:30 in Istanbul an item due the day before is late there, due today in UTC', () => {
    // 21:30 UTC on 2 December is 00:30 on 3 December in Istanbul (UTC+3); a device in UTC still reads the 2nd.
    const instant = '2026-12-02T21:30:00.000Z';
    const item = open('2026-12-02');
    expect(dueBucketOf(item, dayInZone('Europe/Istanbul', instant))).toBe('overdue');
    expect(dueBucketOf(item, dayInZone('UTC', instant))).toBe('today');
    // One minute before Istanbul's midnight, it is today there too.
    expect(dueBucketOf(item, dayInZone('Europe/Istanbul', '2026-12-02T20:59:00.000Z'))).toBe(
      'today',
    );
  });
});

/** A tree as plain data: its items by id in order, its roots and every list of children. */
const plain = (tree: ReturnType<typeof buildTree>): unknown => ({
  byId: [...tree.byId],
  size: tree.byId.size,
  roots: tree.roots,
  children: [...tree.children],
});

describe('a tree drawn again after a change', () => {
  // A stage › two tasks › a sub-task; a second stage › one task.
  const before = [
    item(1),
    item(2, { parentId: id(1), depth: 2, dueOn: '2026-12-05' }),
    item(3, { parentId: id(1), depth: 2, dueOn: '2026-12-01' }),
    item(4, { parentId: id(2), depth: 3 }),
    item(5),
    item(6, { parentId: id(5), depth: 2 }),
  ];
  const changed = (n: number, over: Partial<SnapshotItem>): SnapshotItem[] =>
    before.map((each) => (each.id === id(n) ? { ...each, ...over } : each));

  test('a change that moves nothing keeps the order: only the changed item’s place is new, every other list is the one it was', () => {
    const was = buildTree(before, by('due'), turkish);
    const next = changed(3, { statusId: 'status-done', state: 'done', assigneeId: 'someone' });
    const tree = updateTree({ items: before, tree: was }, next, by('due'), turkish);
    expect(plain(tree)).toEqual(plain(buildTree(next, by('due'), turkish)));
    expect(tree.roots).toBe(was.roots);
    expect(tree.children.get(id(5))).toBe(was.children.get(id(5)));
    expect(tree.children.get(id(2))).toBe(was.children.get(id(2)));
    expect(tree.children.get(id(1))).not.toBe(was.children.get(id(1)));
    expect(tree.byId.get(id(3))?.state).toBe('done');
  });

  test('a change of what the sort reads, of the parent, or of which items there are is a tree built anew', () => {
    const was = buildTree(before, by('due'), turkish);
    for (const next of [
      changed(3, { dueOn: '2026-12-09' }),
      changed(4, { parentId: id(3) }),
      before.slice(0, -1),
      [...before, item(7, { parentId: id(5), depth: 2 })],
      before.toReversed(),
    ]) {
      expect(updateTree({ items: before, tree: was }, next, by('due'), turkish)).toEqual(
        buildTree(next, by('due'), turkish),
      );
    }
    // By title, a renamed item may move; by remaining, a finished one does.
    const byTitle = buildTree(before, by('title'), turkish);
    const renamed = changed(2, { title: 'Aaa' });
    expect(updateTree({ items: before, tree: byTitle }, renamed, by('title'), turkish)).toEqual(
      buildTree(renamed, by('title'), turkish),
    );
    const byRemaining = buildTree(before, by('remaining'), turkish);
    const finished = changed(2, { state: 'done' });
    expect(
      updateTree({ items: before, tree: byRemaining }, finished, by('remaining'), turkish),
    ).toEqual(buildTree(finished, by('remaining'), turkish));
  });

  test('change after change reads as the tree built anew, however many changes have been laid over it', () => {
    // A hundred items, each changed in turn: past 64 changes the overlay is folded into a map of its own.
    let items: readonly SnapshotItem[] = Array.from({ length: 100 }, (_, at) =>
      at < 10 ? item(at + 1) : item(at + 1, { parentId: id((at % 10) + 1), depth: 2 }),
    );
    let tree = buildTree(items, by('created'), turkish);
    for (let turn = 0; turn < 150; turn += 1) {
      const n = (turn % 100) + 1;
      const next = items.map((each) =>
        each.id === id(n) ? { ...each, statusId: `status-${String(turn)}` } : each,
      );
      tree = updateTree({ items, tree }, next, by('created'), turkish);
      items = next;
    }
    const built = buildTree(items, by('created'), turkish);
    expect(plain(tree)).toEqual(plain(built));
    expect([...tree.byId.keys()]).toEqual([...built.byId.keys()]);
    expect([...tree.byId.values()]).toEqual([...built.byId.values()]);
    const seen: string[] = [];
    tree.byId.forEach((value, key) => seen.push(`${key}:${value.statusId}`));
    expect(seen).toEqual([...built.byId].map(([key, value]) => `${key}:${value.statusId}`));
    expect(tree.byId.has(id(1))).toBe(true);
    expect(tree.byId.has('nobody')).toBe(false);
  });

  const rowAt = (list: readonly SnapshotItem[], at: number): SnapshotItem => {
    const found = list[at];
    if (found === undefined) throw new Error(`no row at ${String(at)}`);
    return found;
  };

  test('the rows a caller tells as changed are read without a walk, to the same tree', () => {
    const was = buildTree(before, by('due'), turkish);
    const next = changed(4, { statusId: 'status-done', state: 'done' });
    const told = [{ was: rowAt(before, 3), now: rowAt(next, 3) }];
    const tree = updateTree({ items: before, tree: was }, next, by('due'), turkish, told);
    expect(plain(tree)).toEqual(plain(buildTree(next, by('due'), turkish)));
    expect(tree.byId.get(id(4))?.state).toBe('done');
    expect(tree.children.get(id(1))).toBe(was.children.get(id(1)));
    // A told change of what the sort reads is a tree built anew.
    const moved = changed(3, { dueOn: '2026-12-09' });
    expect(
      updateTree({ items: before, tree: was }, moved, by('due'), turkish, [
        { was: rowAt(before, 2), now: rowAt(moved, 2) },
      ]),
    ).toEqual(buildTree(moved, by('due'), turkish));
  });

  test('nothing changed is the same tree', () => {
    const was = buildTree(before, by('created'), turkish);
    expect(updateTree({ items: before, tree: was }, before, by('created'), turkish)).toBe(was);
  });
});

describe('More filters: every field of an item, pure (design §6.34)', () => {
  const ADA = 'user-ada';
  const BOB = 'user-bob';
  const ITEMS = [
    item(1, {
      statusId: 'status-to-do',
      assigneeId: ADA,
      priority: 'urgent',
      typeId: 'type-task',
      dueOn: '2026-12-01',
    }),
    item(2, {
      statusId: 'status-doing',
      assigneeId: BOB,
      priority: 'high',
      typeId: 'type-bug',
      dueOn: '2026-12-10',
    }),
    item(3, {
      statusId: 'status-done',
      state: 'done',
      assigneeId: null,
      priority: 'none',
      typeId: 'type-task',
      dueOn: null,
    }),
    item(4, {
      statusId: 'status-to-do',
      assigneeId: ADA,
      priority: 'low',
      typeId: 'type-bug',
      dueOn: '2026-12-20',
    }),
  ];
  const kept = (filter: ItemFilter): number[] =>
    ITEMS.filter((one) => matchesFilter(one, filter)).map((one) => one.number);

  test('no clause keeps every item', () => {
    expect(kept({})).toEqual([1, 2, 3, 4]);
    expect(filterClauses({})).toBe(0);
  });

  test('each clause alone: any of its values', () => {
    expect(kept({ statuses: ['status-to-do'] })).toEqual([1, 4]);
    expect(kept({ statuses: ['status-to-do', 'status-done'] })).toEqual([1, 3, 4]);
    expect(kept({ assignees: [BOB] })).toEqual([2]);
    expect(kept({ assignees: [null] })).toEqual([3]);
    expect(kept({ assignees: [ADA, null] })).toEqual([1, 3, 4]);
    expect(kept({ priorities: ['urgent', 'high'] })).toEqual([1, 2]);
    expect(kept({ types: ['type-bug'] })).toEqual([2, 4]);
    expect(kept({ due: { kind: 'before', day: '2026-12-10' } })).toEqual([1]);
    expect(kept({ due: { kind: 'between', from: '2026-12-10', to: '2026-12-20' } })).toEqual([
      2, 4,
    ]);
    expect(kept({ due: { kind: 'none' } })).toEqual([3]);
    expect(kept({ hideFinished: true })).toEqual([1, 2, 4]);
  });

  test('clauses together: every one of them', () => {
    const filter: ItemFilter = {
      statuses: ['status-to-do', 'status-doing'],
      assignees: [ADA],
      types: ['type-bug'],
      hideFinished: true,
    };
    expect(kept(filter)).toEqual([4]);
    expect(filterClauses(filter)).toBe(4);
    expect(filterClauses({ due: { kind: 'none' }, priorities: [] })).toBe(1);
    // Blocked is a clause of its own, read against the links (`itemsShown`), never by one item alone.
    expect(filterClauses({ blocked: true, hideFinished: true })).toBe(2);
    expect(kept({ blocked: true })).toEqual([1, 2, 3, 4]);
  });

  test('five thousand items filtered well within a frame', () => {
    const many = Array.from({ length: 5_000 }, (_, at) =>
      item(at + 1, {
        statusId: at % 3 === 0 ? 'status-done' : 'status-to-do',
        state: at % 3 === 0 ? 'done' : 'open',
        assigneeId: at % 2 === 0 ? ADA : BOB,
        priority: (['none', 'low', 'medium', 'high', 'urgent'] as const)[at % 5] ?? 'none',
        dueOn: at % 7 === 0 ? null : `2026-12-${String((at % 28) + 1).padStart(2, '0')}`,
      }),
    );
    const filter: ItemFilter = {
      statuses: ['status-to-do'],
      assignees: [ADA, null],
      priorities: ['high', 'urgent'],
      due: { kind: 'between', from: '2026-12-05', to: '2026-12-20' },
      hideFinished: true,
    };
    // Judged as `criticalPath`'s size test is: one pass to warm the code, then the best of five. A single cold pass timed
    // the first call's compilation and whatever else the machine was doing: with twenty busy loops on ten cores one pass
    // took up to 61 ms while the best of five stayed under 0.5 ms (0.1 ms quiet), so the line still catches a slower filter.
    many.filter((one) => matchesFilter(one, filter));
    const runs: number[] = [];
    for (let run = 0; run < 5; run += 1) {
      const started = performance.now();
      const shown = many.filter((one) => matchesFilter(one, filter));
      runs.push(performance.now() - started);
      expect(shown.length).toBeGreaterThan(0);
    }
    const best = Math.min(...runs);
    console.log(
      `matchesFilter 5000 items: best ${best.toFixed(1)} ms, runs ${runs.map((run) => run.toFixed(1)).join(' ')}`,
    );
    expect(best).toBeLessThan(8);
  });
});

describe('blocked, derived from the snapshot (plan G2, design §6.29)', () => {
  const link = (
    source: SnapshotItem,
    target: SnapshotItem,
    kind: 'blocks' | 'relates' = 'blocks',
  ): { kind: 'blocks' | 'relates'; sourceId: string; targetId: string } => ({
    kind,
    sourceId: source.id,
    targetId: target.id,
  });

  test('an open item with an open blocker is blocked; a done blocker, a done dependant and a related pair block nothing', () => {
    const [a, b, c, d, e, f] = [1, 2, 3, 4, 5, 6].map((n) => item(n));
    const done = item(7, { state: 'done' });
    const finished = item(8, { state: 'done' });
    if (!a || !b || !c || !d || !e || !f) throw new Error('six items');
    const blocked = blockedIds(
      [a, b, c, d, e, f, done, finished],
      [link(a, b), link(done, c), link(a, finished), link(d, e, 'relates'), link(b, f)],
    );
    // b waits on a; f waits on b, which is open though itself blocked.
    expect([...blocked].toSorted()).toEqual([b.id, f.id]);
  });

  test('a blocker of another project counts by the state the snapshot names it with', () => {
    const mine = item(1);
    const other = item(2);
    const farOpen = { id: item(90).id, state: 'open' as const };
    const farDone = { id: item(91).id, state: 'done' as const };
    const blocked = blockedIds(
      [mine, other],
      [
        { kind: 'blocks', sourceId: farOpen.id, targetId: mine.id },
        { kind: 'blocks', sourceId: farDone.id, targetId: other.id },
        // A far item this project blocks is the far project's to call blocked, not this one's.
        { kind: 'blocks', sourceId: mine.id, targetId: farOpen.id },
      ],
      [farOpen, farDone],
    );
    expect([...blocked]).toEqual([mine.id]);
  });

  test('no links, nothing blocked', () => {
    expect(blockedIds([item(1)], []).size).toBe(0);
  });
});
