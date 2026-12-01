/**
 * The rules a project's screen reads before it asks (design §6.11): which places an item may move to — never under itself or its
 * own branch, a done item, or so deep that its branch passes three levels, and a container nowhere but the top — and the words
 * a refused change is said in, a stage's and a task's told apart by the item's type.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act, renderHook } from '@testing-library/react';
import type { ProjectDetail, SnapshotItem } from '@purlay/types';
import { ApiError } from '../../data/errors';
import {
  allowedParents,
  branchHeight,
  branchOf,
  itemsShown,
  refusalLines,
  refusalWords,
  stageType,
  typesToAdd,
  useExpanded,
} from './project-work';
import { installDom } from '../../testing/dom';

installDom();

const STAGE = 'type-stage';
const TASK = 'type-task';

const project = {
  types: [
    { id: STAGE, name: 'Aşama', position: 0, glyph: 'stage', contains: true },
    { id: TASK, name: 'Görev', position: 1, glyph: 'task', contains: false },
  ],
  statuses: [],
} as unknown as ProjectDetail;

const item = (
  id: string,
  parentId: string | null,
  depth: number,
  over: Partial<SnapshotItem> = {},
): SnapshotItem => ({
  id,
  number: 1,
  priority: 'none',
  commentCount: 0,
  parentId,
  depth,
  typeId: depth === 1 && id.startsWith('stage') ? STAGE : TASK,
  title: id,
  state: 'open',
  statusId: 'open',
  assigneeId: null,
  startsOn: null,
  dueOn: null,
  estimateMinutes: null,
  remainingMinutes: null,
  completedAt: null,
  updatedAt: '2026-11-30T09:00:00.000Z',
  updatedBy: null,
  ...over,
});

// stage-a › task-1 › sub-1; stage-b (done) ; stage-c › task-2 ; loose (a task at the top)
const items: readonly SnapshotItem[] = [
  item('stage-a', null, 1),
  item('task-1', 'stage-a', 2),
  item('sub-1', 'task-1', 3),
  item('stage-b', null, 1, { state: 'done' }),
  item('stage-c', null, 1),
  item('task-2', 'stage-c', 2),
  item('loose', null, 1),
];

const ids = (list: readonly SnapshotItem[]): string[] => list.map((each) => each.id).sort();

describe('where an item may go', () => {
  test('a branch’s height and its items, whatever order they were made in', () => {
    expect(branchHeight(items, 'stage-a')).toBe(3);
    expect(branchHeight(items, 'task-1')).toBe(2);
    expect(branchHeight(items, 'sub-1')).toBe(1);
    expect([...branchOf([...items].reverse(), 'stage-a')].sort()).toEqual([
      'stage-a',
      'sub-1',
      'task-1',
    ]);
  });

  test('a task with a sub-task goes under a top item only: deeper would make a fourth level; never under its own branch or a done item', () => {
    expect(ids(allowedParents(project, items, item('task-1', 'stage-a', 2)))).toEqual([
      'loose',
      'stage-a',
      'stage-c',
    ]);
  });

  test('a sub-task may go under any open item of the first two levels', () => {
    expect(ids(allowedParents(project, items, item('sub-1', 'task-1', 3)))).toEqual([
      'loose',
      'stage-a',
      'stage-c',
      'task-1',
      'task-2',
    ]);
  });

  test('a container goes under nothing', () => {
    expect(allowedParents(project, items, item('stage-c', null, 1))).toEqual([]);
  });
});

describe('a refusal in words', () => {
  const t = (key: string, values?: Record<string, unknown>): string =>
    values === undefined ? key : `${key} ${JSON.stringify(values)}`;
  const describe_ = (): string => 'described';
  const say = (failure: unknown, of: SnapshotItem): string =>
    refusalWords(t, describe_, failure, project, items, of);

  const refusedWith = (open: number | null): ApiError =>
    new ApiError(
      409,
      'STAGE_HAS_OPEN_ITEMS',
      'open',
      {},
      undefined,
      [],
      null,
      null,
      null,
      null,
      open,
    );

  test('open work under a stage and under a task are said differently', () => {
    const open = refusedWith(4);
    expect(say(open, item('stage-a', null, 1))).toBe(
      'projects.work.refused.stageOpen {"type":"Aşama","count":4} projects.work.refused.stageOpenMore',
    );
    expect(say(open, item('task-1', 'stage-a', 2))).toBe('projects.work.refused.openSubItems');
  });

  test('a stage’s refusal is a title with how many items the server counted open, then what to do', () => {
    expect(
      refusalLines(t, describe_, refusedWith(4), project, items, item('stage-a', null, 1)),
    ).toEqual({
      words: 'projects.work.refused.stageOpen {"type":"Aşama","count":4}',
      more: 'projects.work.refused.stageOpenMore',
    });
    // An answer without the count (an older server): the open items under it, as this screen has them.
    expect(
      refusalLines(t, describe_, refusedWith(null), project, items, item('stage-a', null, 1)).words,
    ).toBe('projects.work.refused.stageOpen {"type":"Aşama","count":2}');
    expect(
      refusalLines(t, describe_, refusedWith(2), project, items, item('task-1', 'stage-a', 2)),
    ).toEqual({ words: 'projects.work.refused.openSubItems', more: null });
  });

  test('a stage closed by somebody who is not its lead names who may; the depth names the branch’s height', () => {
    expect(say(new ApiError(403, 'FORBIDDEN', 'no'), item('stage-a', null, 1))).toBe(
      'projects.work.refused.gatekeeper',
    );
    expect(say(new ApiError(403, 'FORBIDDEN', 'no'), item('task-1', 'stage-a', 2))).toBe(
      'described',
    );
    expect(say(new ApiError(409, 'DEPTH_LIMIT', 'deep'), item('task-1', 'stage-a', 2))).toBe(
      'projects.work.refused.depth {"height":2}',
    );
    expect(say(new Error('offline'), item('task-1', 'stage-a', 2))).toBe('described');
  });
});

describe('what the search and the filter leave', () => {
  const keyed = (each: SnapshotItem): string => `IZM-${String(each.number)}`;
  const shown = (
    over: Partial<{ query: string; only: 'mine' | 'overdue' | null }>,
    list: readonly SnapshotItem[] = items,
  ): string[] =>
    itemsShown(list, {
      query: '',
      only: null,
      me: 'me',
      today: '2026-12-01',
      keyOf: keyed,
      ...over,
    }).map((each) => each.id);

  test('nothing asked: every item, in its order', () => {
    expect(shown({})).toEqual(items.map((each) => each.id));
  });

  test('a word: the items whose title has it, with every container above them, in order', () => {
    expect(shown({ query: 'SUB' })).toEqual(['stage-a', 'task-1', 'sub-1']);
    expect(shown({ query: 'nothing like it' })).toEqual([]);
  });

  test('a key finds its item, and Turkish letters fold as Turkish does', () => {
    const numbered = [
      item('stage-a', null, 1, { number: 1 }),
      item('İzmir', 'stage-a', 2, { number: 14 }),
    ];
    expect(shown({ query: 'izm-14' }, numbered)).toEqual(['stage-a', 'İzmir']);
    expect(shown({ query: 'izmir' }, numbered)).toEqual(['stage-a', 'İzmir']);
  });

  test('marks fold away, however the words are typed: ACILIS DAVET finds “Açılış daveti”', () => {
    const titled = [
      item('stage-a', null, 1, { title: 'Hazırlık' }),
      item('davet', 'stage-a', 2, { title: 'Açılış daveti — Iğdır' }),
      item('other', 'stage-a', 2, { title: 'Kira sözleşmesi' }),
    ];
    for (const query of ['ACILIS DAVET', 'açılış davet', 'Acilis', 'IĞDIR', 'igdir'])
      expect(shown({ query }, titled)).toEqual(['stage-a', 'davet']);
    expect(shown({ query: 'SOZLESME' }, titled)).toEqual(['stage-a', 'other']);
  });

  test('mine: the items assigned to me; overdue: the open ones past their date', () => {
    const list = [
      item('stage-a', null, 1),
      item('task-1', 'stage-a', 2, { assigneeId: 'me' }),
      item('task-2', 'stage-a', 2, { dueOn: '2026-11-30' }),
      item('task-3', 'stage-a', 2, { dueOn: '2026-11-30', state: 'done' }),
    ];
    expect(shown({ only: 'mine' }, list)).toEqual(['stage-a', 'task-1']);
    expect(shown({ only: 'overdue' }, list)).toEqual(['stage-a', 'task-2']);
  });
});

describe('what a person may add, and the stage Add stage makes', () => {
  test('one who may edit adds any type, a container only when they may close one; one who may not adds nothing', () => {
    expect(typesToAdd(project, { edit: true, containers: true }).map((type) => type.id)).toEqual([
      STAGE,
      TASK,
    ]);
    expect(typesToAdd(project, { edit: true, containers: false }).map((type) => type.id)).toEqual([
      TASK,
    ]);
    expect(typesToAdd(project, { edit: false, containers: false })).toEqual([]);
  });

  test('Add stage makes the stage, else the first container the project has, else nothing', () => {
    expect(stageType(project)?.id).toBe(STAGE);
    const epics = {
      ...project,
      types: [
        { id: 'type-epic', name: 'Epic', position: 0, glyph: 'epic', contains: true },
        { id: TASK, name: 'Task', position: 1, glyph: 'task', contains: false },
      ],
    } as unknown as ProjectDetail;
    expect(stageType(epics)?.id).toBe('type-epic');
    const flat = { ...project, types: [project.types[1]] } as unknown as ProjectDetail;
    expect(stageType(flat)).toBeUndefined();
  });
});

describe('the branches a person left open', () => {
  const KEY = 'purlay.projects.expanded.p-1';
  afterEach(() => {
    localStorage.removeItem(KEY);
  });

  test('start as the screen says for a project never opened here, are kept on this device, and come back next time', () => {
    const first = renderHook(() => useExpanded('p-1', () => ['stage-1']));
    expect([...first.result.current.expanded]).toEqual(['stage-1']);
    act(() => {
      first.result.current.toggle('task-1', true);
    });
    act(() => {
      first.result.current.toggle('stage-1', false);
    });
    expect([...first.result.current.expanded]).toEqual(['task-1']);
    expect(JSON.parse(localStorage.getItem(KEY) ?? 'null')).toEqual(['task-1']);
    // Opening what is open changes nothing.
    const before = first.result.current.expanded;
    act(() => {
      first.result.current.toggle('task-1', true);
    });
    expect(first.result.current.expanded).toBe(before);
    first.unmount();
    const again = renderHook(() => useExpanded('p-1', () => ['stage-1']));
    expect([...again.result.current.expanded]).toEqual(['task-1']);
  });

  test('a kept value that is not a list of ids, or a store that refuses, falls back to the screen’s first state', () => {
    localStorage.setItem(KEY, '{"not":"a list"}');
    expect([
      ...renderHook(() => useExpanded('p-1', () => ['stage-1'])).result.current.expanded,
    ]).toEqual(['stage-1']);
    localStorage.setItem(KEY, '["task-2", 7]');
    expect([...renderHook(() => useExpanded('p-1', () => [])).result.current.expanded]).toEqual([
      'task-2',
    ]);
    const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get: (): never => {
        throw new Error('blocked');
      },
    });
    try {
      const refused = renderHook(() => useExpanded('p-1', () => ['stage-1']));
      expect([...refused.result.current.expanded]).toEqual(['stage-1']);
      act(() => {
        refused.result.current.toggle('task-1', true);
      });
      expect([...refused.result.current.expanded]).toEqual(['stage-1', 'task-1']);
    } finally {
      if (original !== undefined) Object.defineProperty(globalThis, 'localStorage', original);
    }
  });
});
