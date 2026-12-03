/**
 * The List's rows, derived from the project's work (`tree-lines.ts`): a stage's heading, its items indented under it, its add
 * line while it is open; the items in no stage under a heading of their own; and, grouped, a heading per status with its work.
 */
import { describe, expect, test } from 'bun:test';
import { buildTree, updateTree, type ProjectDetail, type SnapshotItem } from '@purlay/types';
import type { ProjectWork } from './project-views';
import { inPlanOrder, keyOfLine, linesOf, patchedLines, stageCount, type Line } from './tree-lines';

const STAGE = 'type-stage';
const TASK = 'type-task';

const project = {
  id: 'project-1',
  key: 'IZM',
  types: [
    { id: STAGE, name: 'Aşama', position: 0, glyph: 'stage', contains: true },
    { id: TASK, name: 'Görev', position: 1, glyph: 'task', contains: false },
  ],
  statuses: [
    { id: 'todo', name: 'Yapılacak', category: 'open', tone: 'neutral', glyph: 'dashed' },
    { id: 'done', name: 'Bitti', category: 'done', tone: 'green', glyph: 'check' },
  ],
} as unknown as ProjectDetail;

const item = (
  id: string,
  parentId: string | null,
  number: number,
  over: Partial<SnapshotItem> = {},
): SnapshotItem => ({
  id,
  rank: 'V',
  number,
  priority: 'none',
  commentCount: 0,
  parentId,
  depth: parentId === null ? 1 : 2,
  typeId: id.startsWith('stage') ? STAGE : TASK,
  title: id,
  state: 'open',
  statusId: 'todo',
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

const compare = new Intl.Collator('tr').compare;
const words = { nobody: 'Kimse', noStage: 'Aşamasız' };

const workOf = (items: readonly SnapshotItem[], over: Partial<ProjectWork> = {}): ProjectWork =>
  ({
    project,
    items,
    members: [],
    rights: { edit: true, containers: true },
    today: '2026-12-03',
    notes: new Map(),
    movingBack: new Set(),
    ...over,
  }) as unknown as ProjectWork;

const ungrouped = { grouping: null, sort: 'created', addStage: false } as const;

const shapeOf = (lines: readonly Line[]): string[] =>
  lines.map((line) =>
    line.kind === 'item'
      ? `item:${line.item.id}:${String(line.depth)}${line.last ? ':last' : ''}`
      : line.kind === 'group'
        ? `group:${line.title}:${String(line.count)}`
        : line.kind === 'stage'
          ? `stage:${line.item.id}`
          : keyOfLine(line),
  );

// stage-a › task-1 › sub-1, task-2 ; stage-b (done) › task-3 ; loose-1, loose-2 at the top
const items: readonly SnapshotItem[] = [
  item('stage-a', null, 1),
  item('task-1', 'stage-a', 2),
  item('sub-1', 'task-1', 3, { depth: 3, state: 'done', statusId: 'done' }),
  item('task-2', 'stage-a', 4),
  item('stage-b', null, 5, { state: 'done', statusId: 'done' }),
  item('task-3', 'stage-b', 6, { state: 'done', statusId: 'done' }),
  item('loose-1', null, 7),
  item('loose-2', null, 8),
];
const tree = buildTree(items, 'created', compare);
const everyBranch = new Set(['stage-a', 'task-1', 'stage-b']);

describe('the List ungrouped', () => {
  test('a stage heads its items, indented under it; an open stage ends with its add line', () => {
    const lines = linesOf(workOf(items), ungrouped, tree, everyBranch, compare, words, true, 'me');
    expect(shapeOf(lines)).toEqual([
      'stage:stage-a',
      'item:task-1:1',
      'item:sub-1:2:last',
      'item:task-2:1:last',
      'add:stage-a',
      'stage:stage-b',
      'item:task-3:1:last',
      'group:Aşamasız:2',
      'item:loose-1:1',
      'item:loose-2:1:last',
    ]);
  });

  test('without the right to add, no add line; with Add stage, its line ends the List', () => {
    const reader = linesOf(
      workOf(items),
      ungrouped,
      tree,
      everyBranch,
      compare,
      words,
      false,
      'me',
    );
    expect(reader.some((line) => line.kind === 'add')).toBe(false);
    const lead = linesOf(
      workOf(items),
      { ...ungrouped, addStage: true },
      tree,
      everyBranch,
      compare,
      words,
      true,
      'me',
    );
    expect(lead.at(-1)?.kind).toBe('add-stage');
  });

  test('a closed branch hides what is under it, and a closed stage keeps no add line', () => {
    const lines = linesOf(workOf(items), ungrouped, tree, new Set(), compare, words, true, 'me');
    expect(shapeOf(lines)).toEqual([
      'stage:stage-a',
      'stage:stage-b',
      'group:Aşamasız:2',
      'item:loose-1:1',
      'item:loose-2:1:last',
    ]);
  });

  test('the heading of the items in no stage counts their work, sub-tasks too, open or folded', () => {
    const withSubs = [
      ...items,
      item('loose-sub-1', 'loose-1', 9, { depth: 2 }),
      item('loose-sub-2', 'loose-1', 10, { depth: 2 }),
    ];
    const subTree = buildTree(withSubs, 'created', compare);
    for (const open of [new Set<string>(), new Set(['loose-1'])]) {
      const heading = linesOf(
        workOf(withSubs),
        ungrouped,
        subTree,
        open,
        compare,
        words,
        true,
        'me',
      ).find((line) => line.kind === 'group');
      expect(heading?.kind === 'group' ? heading.count : null).toBe(4);
    }
  });

  test("a stage's refusal is a line under its heading", () => {
    const notes = new Map([
      ['stage-a', { words: 'Kapatılamadı', more: 'Önce bitirin', refused: true }],
    ]);
    const lines = linesOf(
      workOf(items, { notes }),
      ungrouped,
      tree,
      new Set(),
      compare,
      words,
      true,
      'me',
    );
    expect(lines[1]).toMatchObject({
      kind: 'refusal',
      words: 'Kapatılamadı',
      more: 'Önce bitirin',
    });
  });
});

describe('the List after a change that moves nothing', () => {
  test('the rows a patch told give the same lines as the List drawn anew', () => {
    const late = items.map((each) =>
      each.id === 'sub-1'
        ? { ...each, state: 'open' as const, statusId: 'todo', dueOn: '2026-11-01' }
        : each,
    );
    const lateTree = buildTree(late, 'created', compare);
    const lines = linesOf(
      workOf(late),
      ungrouped,
      lateTree,
      new Set(['stage-a']),
      compare,
      words,
      true,
      'me',
    );
    const index = new Map(
      lines.flatMap((line, at) =>
        line.kind === 'item' || line.kind === 'stage' ? [[line.item.id, at] as const] : [],
      ),
    );
    const drawn = {
      tree: lateTree,
      items: late,
      expanded: new Set(['stage-a']),
      shape: [],
      lines,
      index,
    };
    const at = late.findIndex((each) => each.id === 'sub-1');
    const was = late[at]!;
    for (const now of [
      { ...was, state: 'done' as const, statusId: 'done' },
      { ...was, title: 'Başka' },
    ]) {
      const next = late.with(at, now);
      const nextTree = updateTree({ items: late, tree: lateTree }, next, 'created', compare, [
        { was, now },
      ]);
      const patched = patchedLines(drawn, nextTree, next, workOf(next), ungrouped, [{ was, now }]);
      expect(patched).toEqual(
        linesOf(
          workOf(next),
          ungrouped,
          nextTree,
          new Set(['stage-a']),
          compare,
          words,
          true,
          'me',
        ),
      );
      // The walk finds the same.
      expect(patchedLines(drawn, nextTree, next, workOf(next), ungrouped)).toEqual(patched);
    }
    // A change of a parent can move rows: not patched.
    const moved = { ...was, parentId: 'task-2' };
    expect(
      patchedLines(drawn, lateTree, late.with(at, moved), workOf(late), ungrouped, [
        { was, now: moved },
      ]),
    ).toBeNull();
  });
});

describe('the List grouped by status', () => {
  test('a heading per status with its work and its count; a stage is never a row', () => {
    const lines = linesOf(
      workOf(items),
      { ...ungrouped, grouping: 'status' },
      tree,
      everyBranch,
      compare,
      words,
      true,
      'me',
    );
    expect(shapeOf(lines)).toEqual([
      'group:Yapılacak:4',
      'item:task-1:1',
      'item:task-2:1',
      'item:loose-1:1',
      'item:loose-2:1:last',
      'group:Bitti:2',
      'item:sub-1:1',
      'item:task-3:1:last',
    ]);
  });
});

describe("a stage's count", () => {
  test('every item under it at any depth, and how many are done', () => {
    expect(stageCount(tree, 'stage-a')).toEqual({ total: 3, done: 1, share: 33 });
    expect(stageCount(tree, 'stage-b')).toEqual({ total: 1, done: 1, share: 100 });
    expect(stageCount(tree, 'loose-1')).toEqual({ total: 0, done: 0, share: 0 });
  });
});

describe('stages in the plan order', () => {
  const isStage = (each: SnapshotItem): boolean => each.typeId === STAGE;

  test('the stages keep the order the project numbered them in, whatever the sort; loose items keep their place', () => {
    const byTitle = buildTree(
      [
        item('stage-z', null, 1, { title: 'Zeta' }),
        item('loose', null, 2, { title: 'Beta' }),
        item('stage-a', null, 3, { title: 'Alfa' }),
      ],
      'title',
      compare,
    );
    expect(byTitle.roots.map((root) => root.id)).toEqual(['stage-a', 'loose', 'stage-z']);
    expect(inPlanOrder(byTitle, isStage).roots.map((root) => root.id)).toEqual([
      'stage-z',
      'loose',
      'stage-a',
    ]);
  });

  test('a tree already in the plan order is the same tree', () => {
    expect(inPlanOrder(tree, isStage)).toBe(tree);
  });
});
