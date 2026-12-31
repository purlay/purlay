/**
 * The List's rows, derived from the project's work (`tree-lines.ts`): a stage's heading, its items indented under it, its add
 * line while it is open; the items in no stage under a heading of their own; and, grouped, a heading per status with its work.
 */
import { describe, expect, test } from 'bun:test';
import {
  buildTree,
  updateTree,
  type ProjectDetail,
  type ProjectField,
  type SnapshotItem,
  type SortContext,
  type TreeSort,
  type WorkspaceMember,
} from '@purlay/types';
import type { GroupWords } from './group-lines';
import type { Note, ProjectWork } from './project-views';
import { gapsAmong, nearestGap } from './manual-order';
import { goneNoteKeys, noteLineKey } from './note-lines';
import {
  blockOf,
  withAddUnder,
  carriedLines,
  drawnOrderOf,
  inPlanOrder,
  keyOfLine,
  LOOSE_FOLD,
  linesOf,
  linesWithout,
  listTotalsOf,
  notedLines,
  patchedLines,
  stageCount,
  type Line,
  type ListTotals,
} from './tree-lines';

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

const compare: SortContext = { compareTitles: new Intl.Collator('tr').compare };
const BY_CREATED: TreeSort = [{ key: 'created', dir: 'asc' }];
const words: GroupWords = {
  nobody: 'Kimse',
  noStage: 'Aşamasız',
  noPriority: 'Öncelik yok',
  noDue: 'Son tarihi yok',
  noLabel: 'Etiketsiz',
  empty: 'Boş',
  yes: 'Evet',
  no: 'Hayır',
  former: 'Eski üye',
  priority: { urgent: 'Acil', high: 'Yüksek', medium: 'Orta', low: 'Düşük' },
  due: {
    overdue: 'Gecikmiş',
    today: 'Bugün',
    this_week: 'Bu hafta',
    next_week: 'Gelecek hafta',
    later: 'Daha sonra',
    earlier: 'Daha önce',
  },
};

const workOf = (items: readonly SnapshotItem[], over: Partial<ProjectWork> = {}): ProjectWork =>
  ({
    project,
    items,
    members: [],
    labels: [],
    rights: { edit: true, containers: true },
    today: '2026-12-03',
    notes: new Map(),
    movingBack: new Set(),
    ...over,
  }) as unknown as ProjectWork;

const ungrouped = { grouping: null, sort: BY_CREATED, addStage: false } as const;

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
const tree = buildTree(items, BY_CREATED, compare);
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
    const subTree = buildTree(withSubs, BY_CREATED, compare);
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
    const lateTree = buildTree(late, BY_CREATED, compare);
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
      notes: new Map(),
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
      const nextTree = updateTree({ items: late, tree: lateTree }, next, BY_CREATED, compare, [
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

  test('the order drawn is kept while the rows’ index is: a title saved walks no row for it', () => {
    const tree = buildTree(items, BY_CREATED, compare);
    const lines = linesOf(
      workOf(items),
      ungrouped,
      tree,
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
    const idsOf = (drawn: readonly Line[]): string[] =>
      drawn.flatMap((line) =>
        line.kind === 'item' || line.kind === 'stage' ? [line.item.id] : [],
      );
    const order = drawnOrderOf(lines, index);
    expect(order).toEqual([idsOf(lines)]);
    // The same index with lines patched in place (a title): the same order, the lines never read.
    const unread = new Proxy([] as Line[], {
      get: (): never => {
        throw new Error('the lines were walked');
      },
    });
    expect(drawnOrderOf(unread, index)).toBe(order);
    // A new index (a row added, moved or folded): the order is drawn again.
    const again = drawnOrderOf(lines.slice(1), new Map(index));
    expect(again).not.toBe(order);
    expect(again).toEqual([idsOf(lines.slice(1))]);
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

describe('the List grouped by priority and by due, and folded (D-445)', () => {
  // Thursday 3 December 2026 is the workspace's day (`workOf`): this week runs to Sunday the 6th.
  const work = [
    item('stage-a', null, 1),
    item('urgent-late', 'stage-a', 2, { priority: 'urgent', dueOn: '2026-12-01' }),
    item('high-today', 'stage-a', 3, { priority: 'high', dueOn: '2026-12-03' }),
    item('none-done', 'stage-a', 4, {
      dueOn: '2026-11-20',
      state: 'done',
      statusId: 'done',
    }),
    item('low-next', null, 5, { priority: 'low', dueOn: '2026-12-08' }),
    item('urgent-undated', null, 6, { priority: 'urgent' }),
  ];
  const workTree = buildTree(work, BY_CREATED, compare);
  const grouped = (grouping: 'priority' | 'due', folded: ReadonlySet<string> = new Set()): Line[] =>
    linesOf(
      workOf(work),
      { ...ungrouped, grouping },
      workTree,
      new Set(),
      compare,
      words,
      true,
      'me',
      folded,
    );

  test('by priority: the most urgent first, no priority last; the stage is no row', () => {
    expect(shapeOf(grouped('priority'))).toEqual([
      'group:Acil:2',
      'item:urgent-late:1',
      'item:urgent-undated:1:last',
      'group:Yüksek:1',
      'item:high-today:1:last',
      'group:Düşük:1',
      'item:low-next:1:last',
      'group:Öncelik yok:1',
      'item:none-done:1:last',
    ]);
  });

  test('by due: late, today, next week, finished work whose day passed, undated last; a due group says only its count', () => {
    const lines = grouped('due');
    expect(shapeOf(lines)).toEqual([
      'group:Gecikmiş:1',
      'item:urgent-late:1:last',
      'group:Bugün:1',
      'item:high-today:1:last',
      'group:Gelecek hafta:1',
      'item:low-next:1:last',
      'group:Daha önce:1',
      'item:none-done:1:last',
      'group:Son tarihi yok:1',
      'item:urgent-undated:1:last',
    ]);
    expect(lines.flatMap((line) => (line.kind === 'group' ? [line.summary] : []))).toEqual(
      Array.from({ length: 5 }, () => undefined),
    );
  });

  test('a folded group keeps its heading, its count and its numbers, and draws none of its items', () => {
    const lines = grouped('priority', new Set(['urgent', 'none']));
    expect(shapeOf(lines)).toEqual([
      'group:Acil:2',
      'group:Yüksek:1',
      'item:high-today:1:last',
      'group:Düşük:1',
      'item:low-next:1:last',
      'group:Öncelik yok:1',
    ]);
    const urgent = lines[0];
    expect(
      urgent?.kind === 'group' ? [urgent.expanded, urgent.fold, urgent.summary] : null,
    ).toEqual([false, 'urgent', { overdue: 1, estimateMinutes: 0, doneShare: 0 }]);
  });

  test('a priority group wears its priority, a due group its urgency: red late, amber today', () => {
    const marks = (lines: readonly Line[]): unknown[] =>
      lines.flatMap((line) => (line.kind === 'group' ? [[line.fold, line.hue, line.mark]] : []));
    expect(marks(grouped('priority'))).toEqual([
      ['urgent', 'red', { kind: 'priority', priority: 'urgent' }],
      ['high', 'amber', { kind: 'priority', priority: 'high' }],
      ['low', 'neutral', { kind: 'priority', priority: 'low' }],
      ['none', 'neutral', { kind: 'priority', priority: 'none' }],
    ]);
    expect(marks(grouped('due')).map((mark) => (mark as unknown[]).slice(0, 2))).toEqual([
      ['overdue', 'red'],
      ['today', 'amber'],
      ['next_week', 'neutral'],
      ['earlier', 'neutral'],
      ['none', 'neutral'],
    ]);
  });

  test('by label: under the first label, in the project’s order, its tone’s dot; no label last', () => {
    const labels = [
      { id: 'label-site', name: 'Şantiye', tone: 'teal' },
      { id: 'label-istanbul', name: 'İstanbul', tone: 'blue' },
    ] as const;
    const worn: Readonly<Record<string, number[]>> = {
      'high-today': [1, 0],
      'none-done': [0],
      'low-next': [1],
    };
    const labelled = work.map((each) => {
      const labelRefs = worn[each.id];
      return labelRefs === undefined ? each : { ...each, labelRefs };
    });
    const lines = linesOf(
      workOf(labelled, { labels }),
      { ...ungrouped, grouping: 'label' },
      buildTree(labelled, BY_CREATED, compare),
      new Set(),
      compare,
      words,
      true,
      'me',
      new Set(),
    );
    expect(shapeOf(lines)).toEqual([
      'group:Şantiye:1',
      'item:none-done:1:last',
      'group:İstanbul:2',
      'item:high-today:1',
      'item:low-next:1:last',
      'group:Etiketsiz:2',
      'item:urgent-late:1',
      'item:urgent-undated:1:last',
    ]);
    expect(
      lines.flatMap((line) => (line.kind === 'group' ? [[line.fold, line.hue, line.mark]] : [])),
    ).toEqual([
      ['label-site', 'teal', { kind: 'dot' }],
      ['label-istanbul', 'blue', { kind: 'dot' }],
      ['none', 'neutral', null],
    ]);
  });

  describe('by a project’s own field (D-457, F6)', () => {
    const SEGMENT = '0199155c-8100-7b7f-8c11-2a4d3f9e1c01';
    const OWNER = '0199155c-8100-7b7f-8c11-2a4d3f9e1c02';
    const LEGAL = '0199155c-8100-7b7f-8c11-2a4d3f9e1c03';
    const fields: readonly ProjectField[] = [
      {
        id: SEGMENT,
        name: 'Segment',
        kind: 'select',
        options: [
          { id: 'opt-corporate', name: 'Kurumsal', tone: 'blue' },
          { id: 'opt-sme', name: 'KOBİ', tone: 'green' },
        ],
      },
      { id: OWNER, name: 'Onaylayan', kind: 'person' },
      { id: LEGAL, name: 'Hukuk onayı', kind: 'checkbox' },
    ];
    const member = (id: string, displayName: string): WorkspaceMember => ({
      user: { id, username: id, displayName, avatarUrl: null },
      role: 'member',
      joinedAt: '2026-11-01T09:00:00.000Z',
      profile: { title: null, timeZone: null, status: null },
    });
    const members = [member('ada', 'Ada Yıldız'), member('ilker', 'İlker Aydın')];
    // Values by the field's place: the select's option place, a person's id, a box ticked.
    const valued = work.map((each) => {
      const values: Readonly<Record<string, SnapshotItem['values']>> = {
        'urgent-late': { '0': 1, '1': 'ilker', '2': true },
        'high-today': { '0': 0, '1': 'ada' },
        'low-next': { '0': 1, '1': 'left-the-workspace' },
      };
      const own = values[each.id];
      return own === undefined ? each : { ...each, values: own };
    });
    const byField = (field: string): Line[] =>
      linesOf(
        workOf(valued, { fields, members }),
        { ...ungrouped, grouping: `f:${field}` },
        buildTree(valued, BY_CREATED, compare),
        new Set(),
        { ...compare, fields },
        words,
        true,
        'me',
        new Set(),
      );
    const heads = (lines: readonly Line[]): unknown[] =>
      lines.flatMap((line) => (line.kind === 'group' ? [[line.title, line.hue, line.mark]] : []));

    test('by a select: its options in the field’s order, each in its tone with its dot; Empty last', () => {
      const lines = byField(SEGMENT);
      expect(shapeOf(lines)).toEqual([
        'group:Kurumsal:1',
        'item:high-today:1:last',
        'group:KOBİ:2',
        'item:urgent-late:1',
        'item:low-next:1:last',
        'group:Boş:2',
        'item:none-done:1',
        'item:urgent-undated:1:last',
      ]);
      expect(heads(lines)).toEqual([
        ['Kurumsal', 'blue', { kind: 'dot' }],
        ['KOBİ', 'green', { kind: 'dot' }],
        ['Boş', 'neutral', null],
      ]);
    });

    test('by a person: each named, in the people’s order, one who left as a former member, never Nobody; Nobody last', () => {
      const lines = byField(OWNER);
      expect(heads(lines)).toEqual([
        ['Ada Yıldız', 'neutral', { kind: 'person', personId: 'ada' }],
        ['İlker Aydın', 'neutral', { kind: 'person', personId: 'ilker' }],
        ['Eski üye', 'neutral', { kind: 'person', personId: 'left-the-workspace' }],
        ['Kimse', 'neutral', { kind: 'person', personId: null }],
      ]);
      expect(shapeOf(lines)).toContain('group:Kimse:2');
    });

    test('by a checkbox: Yes, then No for every box left empty', () => {
      expect(shapeOf(byField(LEGAL))).toEqual([
        'group:Evet:1',
        'item:urgent-late:1:last',
        'group:Hayır:4',
        'item:high-today:1',
        'item:none-done:1',
        'item:low-next:1',
        'item:urgent-undated:1:last',
      ]);
    });
  });

  test('in the plan, folding the heading of items in no stage hides that run, its sub-tasks too, and keeps its count', () => {
    const lines = linesOf(
      workOf(items),
      ungrouped,
      tree,
      everyBranch,
      compare,
      words,
      true,
      'me',
      new Set([LOOSE_FOLD]),
    );
    expect(shapeOf(lines)).toEqual([
      'stage:stage-a',
      'item:task-1:1',
      'item:sub-1:2:last',
      'item:task-2:1:last',
      'add:stage-a',
      'stage:stage-b',
      'item:task-3:1:last',
      'group:Aşamasız:2',
    ]);
  });
});

describe('the List’s totals (D-445)', () => {
  /** A count made whole, from nothing counted before. */
  const listTotals = (work: ProjectWork): ListTotals => listTotalsOf(null, work).totals;

  test('equal a count made apart: work only, done share, people, late, estimate; folds and stages count nothing', () => {
    const shown = [
      item('stage-a', null, 1, { estimateMinutes: 600, assigneeId: 'stage-lead' }),
      item('t1', 'stage-a', 2, { assigneeId: 'ada', estimateMinutes: 90, dueOn: '2026-12-01' }),
      item('t2', 'stage-a', 3, {
        assigneeId: 'ada',
        state: 'done',
        statusId: 'done',
        dueOn: '2026-11-01',
        estimateMinutes: 30,
      }),
      item('t3', 't1', 4, { depth: 3, assigneeId: 'cem' }),
      item('t4', null, 5, { dueOn: '2026-12-02' }),
    ];
    const work = workOf(shown);
    const counted = shown.filter((one) => one.typeId !== STAGE);
    expect(listTotals(work)).toEqual({
      items: counted.length,
      doneShare: Math.round(
        (counted.filter((one) => one.state === 'done').length / counted.length) * 100,
      ),
      people: new Set(counted.flatMap((one) => (one.assigneeId === null ? [] : [one.assigneeId])))
        .size,
      overdue: counted.filter(
        (one) => one.state === 'open' && one.dueOn !== null && one.dueOn < work.today,
      ).length,
      estimateMinutes: counted.reduce((sum, one) => sum + (one.estimateMinutes ?? 0), 0),
    });
    expect(listTotals(work)).toEqual({
      items: 4,
      doneShare: 25,
      people: 2,
      overdue: 2,
      estimateMinutes: 120,
    });
  });

  test('nothing shown is nothing done, nobody, none late', () => {
    expect(listTotals(workOf([]))).toEqual({
      items: 0,
      doneShare: 0,
      people: 0,
      overdue: 0,
      estimateMinutes: 0,
    });
  });

  test('counted on from the last count after each change, they equal a count made whole (#1966)', () => {
    const at = (rows: readonly SnapshotItem[]): ProjectWork => workOf(rows);
    const first = [
      item('stage-a', null, 1, { assigneeId: 'stage-lead' }),
      item('t1', 'stage-a', 2, { assigneeId: 'ada', estimateMinutes: 90, dueOn: '2026-12-01' }),
      item('t2', 'stage-a', 3, { assigneeId: 'cem', estimateMinutes: 30 }),
      item('t3', null, 4, { assigneeId: 'ada' }),
    ];
    // Each step a new array, as the snapshot gives one: rows replaced in place, then other rows, then fewer of them.
    const done = first.map((one) =>
      one.id === 't1' ? { ...one, state: 'done' as const, statusId: 'done' } : one,
    );
    const nobodyCem = done.map((one) => (one.id === 't2' ? { ...one, assigneeId: null } : one));
    const lateMore = nobodyCem.map((one) =>
      one.id === 't3' ? { ...one, dueOn: '2026-11-20', estimateMinutes: 15 } : one,
    );
    const reordered = [lateMore[0], lateMore[3], lateMore[1], lateMore[2]].filter(
      (one) => one !== undefined,
    );
    const fewer = reordered.slice(0, 2);
    let kept = listTotalsOf(null, at(first));
    for (const rows of [done, nobodyCem, lateMore, reordered, fewer]) {
      kept = listTotalsOf(kept, at(rows));
      expect(kept.totals, rows.map((one) => one.id).join()).toEqual(listTotals(at(rows)));
    }
    // An item made a stage stops counting; another day counts the same items whole, late by that day.
    const staged = first.map((one) => (one.id === 't2' ? { ...one, typeId: STAGE } : one));
    kept = listTotalsOf(listTotalsOf(null, at(first)), at(staged));
    expect(kept.totals).toEqual(listTotals(at(staged)));
    const later = workOf(staged, { today: '2027-01-10' });
    expect(listTotalsOf(kept, later).totals).toEqual(listTotals(later));
    expect(listTotalsOf(kept, later).totals.overdue).toBe(1);
    // A person no item is given to any more leaves the count.
    expect(listTotalsOf(listTotalsOf(null, at(done)), at(nobodyCem)).totals.people).toBe(1);
    // The same items are the same count, not counted again.
    const same = at(first);
    const once = listTotalsOf(null, same);
    expect(listTotalsOf(once, same)).toBe(once);
  });
});

describe('a group heading’s summary (notion-gap #3)', () => {
  const people = [
    item('stage-a', null, 1),
    item('a-late', 'stage-a', 2, { assigneeId: 'ada', dueOn: '2026-12-01', estimateMinutes: 90 }),
    item('a-done', 'stage-a', 3, {
      assigneeId: 'ada',
      state: 'done',
      statusId: 'done',
      dueOn: '2026-11-01',
      estimateMinutes: 30,
    }),
    item('a-open', 'stage-a', 4, { assigneeId: 'ada' }),
    item('nobody', 'stage-a', 5),
  ];
  const grouped = (grouping: 'assignee' | 'status'): Line[] =>
    linesOf(
      workOf(people),
      { ...ungrouped, grouping },
      buildTree(people, BY_CREATED, compare),
      new Set(['stage-a']),
      compare,
      words,
      true,
      'me',
    );
  /** A heading's summary, by its key: `group:<assignee or status>`, `group:none` for nobody. */
  const summaryOf = (lines: readonly Line[], key: string): unknown => {
    const found = lines.find((line) => line.kind === 'group' && line.key === key);
    return found?.kind === 'group' ? found.summary : undefined;
  };

  test('a person’s group says its late work, its estimate and how much is done; a done item is never late', () => {
    const lines = grouped('assignee');
    expect(summaryOf(lines, 'group:none')).toEqual({
      overdue: 0,
      estimateMinutes: 0,
      doneShare: 0,
    });
    expect(summaryOf(lines, 'group:ada')).toEqual({
      overdue: 1,
      estimateMinutes: 120,
      doneShare: 33,
    });
  });

  test('a status group leaves out how much is done: every item in it is one or the other', () => {
    expect(summaryOf(grouped('status'), 'group:done')).toEqual({
      overdue: 0,
      estimateMinutes: 30,
      doneShare: null,
    });
  });
});

describe("a stage's count", () => {
  test('every item under it at any depth, and how many are done', () => {
    expect(stageCount(tree, 'stage-a')).toEqual({
      total: 3,
      done: 1,
      share: 33,
      estimateMinutes: 0,
    });
    expect(stageCount(tree, 'stage-b')).toEqual({
      total: 1,
      done: 1,
      share: 100,
      estimateMinutes: 0,
    });
    expect(stageCount(tree, 'loose-1')).toEqual({
      total: 0,
      done: 0,
      share: 0,
      estimateMinutes: 0,
    });
  });

  test('its estimate is every item’s under it, at any depth; an item without one adds nothing', () => {
    const estimated = buildTree(
      items.map((one) =>
        one.id === 'task-1'
          ? { ...one, estimateMinutes: 90 }
          : one.id === 'sub-1'
            ? { ...one, estimateMinutes: 30 }
            : one,
      ),
      BY_CREATED,
      compare,
    );
    expect(stageCount(estimated, 'stage-a').estimateMinutes).toBe(120);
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
      [{ key: 'title', dir: 'asc' }],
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

describe('a row carried in the List (addendum A4, g1c triage §3)', () => {
  const lines = linesOf(workOf(items), ungrouped, tree, everyBranch, compare, words, true, 'me');
  const at = (id: string): number =>
    lines.findIndex(
      (line) => (line.kind === 'item' || line.kind === 'stage') && line.item.id === id,
    );
  const drawn = (shown: readonly Line[]): string[] =>
    shown.map((line) =>
      line.kind === 'place'
        ? `place:${line.line.item.id}${line.line.expanded ? ':open' : ''}`
        : keyOfLine(line),
    );

  test('a row carries its open branch; a stage carries everything under its heading, its add line too', () => {
    expect(blockOf(lines, at('task-1'))).toEqual({ from: at('task-1'), to: at('task-2') });
    expect(blockOf(lines, at('task-2'))).toEqual({ from: at('task-2'), to: at('task-2') + 1 });
    expect(blockOf(lines, at('stage-a'))).toEqual({ from: at('stage-a'), to: at('stage-b') });
  });

  test('a quick add line opened under a sub-item is carried with every row above it that it sits under', () => {
    const index = new Map(
      lines.flatMap((line, row) =>
        line.kind === 'item' || line.kind === 'stage' ? [[line.item.id, row] as const] : [],
      ),
    );
    const opened = withAddUnder(lines, index, 'task-1').lines;
    const find = (id: string): number =>
      opened.findIndex(
        (line) => (line.kind === 'item' || line.kind === 'stage') && line.item.id === id,
      );
    const under = opened.findIndex((line) => keyOfLine(line) === 'add-under:task-1');
    // Right after task-1's branch, at its children's depth.
    expect(under).toBe(find('sub-1') + 1);
    expect(blockOf(opened, find('task-1'))).toEqual({ from: find('task-1'), to: find('task-2') });
    // The stage carries it too, and everything after it under its heading.
    expect(blockOf(opened, find('stage-a'))).toEqual({
      from: find('stage-a'),
      to: find('stage-b'),
    });
  });

  test('carried down: its block leaves, its place stands in the gap, folded, and the rows between move up', () => {
    const block = blockOf(lines, at('task-1'));
    const rest = linesWithout(lines, block);
    // After task-2, before the add line: the gap after the last sibling.
    const gap = rest.findIndex((line) => line.kind === 'add');
    expect(drawn(carriedLines(lines, block, gap)).slice(0, 4)).toEqual([
      'stage-a',
      'task-2',
      'place:task-1',
      'add:stage-a',
    ]);
  });

  test('carried up: the place goes in above, the rows below it move down', () => {
    const block = blockOf(lines, at('task-2'));
    expect(drawn(carriedLines(lines, block, at('task-1'))).slice(0, 5)).toEqual([
      'stage-a',
      'place:task-2',
      'task-1',
      'sub-1',
      'add:stage-a',
    ]);
  });

  test('a stage carried past the last stage’s branch; at its own place nothing moves but its branch folding', () => {
    const block = blockOf(lines, at('stage-a'));
    const rest = linesWithout(lines, block);
    const gaps = gapsAmong(rest, new Map([['stage-b', null]]), 'stage-b');
    expect(gaps).toEqual([
      { after: null, index: 0 },
      { after: 'stage-b', index: rest.findIndex((line) => line.kind === 'group') },
    ]);
    expect(drawn(carriedLines(lines, block, gaps[1]?.index ?? -1))).toEqual([
      'stage-b',
      'task-3',
      'place:stage-a',
      'group:loose:loose-1',
      'loose-1',
      'loose-2',
    ]);
    expect(drawn(carriedLines(lines, block, block.from))).toEqual([
      'place:stage-a',
      'stage-b',
      'task-3',
      'group:loose:loose-1',
      'loose-1',
      'loose-2',
    ]);
  });

  test('the gap at either end is held to the lines there are', () => {
    const block = blockOf(lines, at('loose-2'));
    expect(drawn(carriedLines(lines, block, 99)).at(-1)).toBe('place:loose-2');
    expect(drawn(carriedLines(lines, block, -3))[0]).toBe('place:loose-2');
  });

  test('the place nearest the copy’s top is chosen by the offsets of the lines without the block', () => {
    const gaps = [
      { after: null, index: 1 },
      { after: 'a', index: 2 },
      { after: 'b', index: 4 },
    ];
    const tops = [0, 40, 80, 120, 160, 200];
    expect(nearestGap(gaps, tops, 30)?.after).toBeNull();
    expect(nearestGap(gaps, tops, 95)?.after).toBe('a');
    expect(nearestGap(gaps, tops, 400)?.after).toBe('b');
    expect(nearestGap([], tops, 10)).toBeNull();
  });
});

describe('the List after its notes changed (D-458)', () => {
  const indexOf = (lines: readonly Line[]): Map<string, number> =>
    new Map(
      lines.flatMap((line, at) =>
        line.kind === 'item' || line.kind === 'stage' ? [[line.item.id, at] as const] : [],
      ),
    );
  const conflict: Note = {
    words: 'Ayşe changed the priority to Urgent.',
    refused: true,
    conflict: {
      useMine: (): void => undefined,
      words: {
        theirs: [{ text: 'Ayşe changed the priority to Urgent.', mark: 'plain' }],
        mine: [{ text: 'Yours, Low, was not saved.', mark: 'plain' }],
      },
    },
  };
  type Notes = ProjectWork['notes'];
  const steps: readonly Notes[] = [
    new Map(),
    // A conflict under an item, and another person's change under another.
    new Map([
      ['task-1', conflict],
      ['loose-2', { words: 'Ayşe changed the due date.', refused: false }],
    ]),
    // The conflict's line swapped for a finish refused over a blocker; a stage's close refused; a refusal said beside its
    // title draws no line; a hidden row's note none.
    new Map([
      [
        'task-1',
        {
          words: 'task-1 can’t be done yet: something it waits on is still open.',
          refused: true,
          blocked: {
            blockers: [
              { id: 'task-2', key: 'IZM-4', title: 'task-2', projectId: null, archived: false },
            ],
            count: 1,
            mayOverride: false,
            shown: { statusId: 'done' },
            request: { status: 'done' },
          },
        },
      ],
      ['loose-2', { words: 'Ayşe changed the due date.', refused: false }],
      ['stage-a', { words: 'Kapatılamadı', more: 'Önce bitirin', refused: true }],
      ['task-2', { words: 'Kaydedilemedi', refused: true }],
      ['task-3', { words: 'Ayşe changed the title.', refused: false }],
    ]),
    // The same item's note again, as a new note: its line is swapped, not doubled.
    new Map([
      ['loose-2', { words: 'Ayşe changed the title.', refused: false }],
      ['stage-a', { words: 'Kapatılamadı', more: 'Önce bitirin', refused: true }],
    ]),
    new Map(),
  ];
  const open = new Set(['stage-a', 'task-1']);
  const drawnWith = (notes: Notes, grouping: 'status' | null): Line[] =>
    linesOf(
      workOf(items, { notes }),
      { ...ungrouped, grouping },
      tree,
      open,
      compare,
      words,
      true,
      'me',
    );

  for (const grouping of [null, 'status'] as const) {
    test(`a note's line is put in, swapped and taken out under its row alone, as the List drawn anew (${grouping ?? 'ungrouped'})`, () => {
      let lines: readonly Line[] = drawnWith(new Map(), grouping);
      let index: ReadonlyMap<string, number> = indexOf(lines);
      steps.forEach((notes, at) => {
        const was = steps[at - 1] ?? new Map();
        ({ lines, index } = notedLines(lines, index, was, notes));
        const anew = drawnWith(notes, grouping);
        expect(lines).toEqual(anew);
        expect(index).toEqual(indexOf(anew));
      });
    });
  }

  test('notes the same as before leave the lines and their index as they were', () => {
    const notes: Notes = new Map([['task-1', conflict]]);
    const lines = drawnWith(notes, null);
    const index = indexOf(lines);
    const same = notedLines(lines, index, notes, new Map(notes));
    expect(same.lines).toBe(lines);
    expect(same.index).toBe(index);
  });
});

describe('the heights a List keeps of its note lines', () => {
  test('a note line’s height goes with its note; a standing note’s and every other line’s stay', () => {
    const standing = noteLineKey('item-1');
    const answered = noteLineKey('item-2');
    const notes: ProjectWork['notes'] = new Map([
      ['item-1', { words: 'Ayşe Yılmaz changed the due date.', refused: false }],
    ]);
    expect(goneNoteKeys([standing, answered, 'add:stage-1', 'item-2'], notes)).toEqual([answered]);
    // Nothing gone, nothing to let go: the List keeps the heights it has.
    expect(goneNoteKeys([standing, 'add:stage-1'], notes)).toEqual([]);
    expect(goneNoteKeys([], new Map())).toEqual([]);
  });
});
