/**
 * The List grouped by two things (D-542): each group cut into its sub-groups, with their own counts, words, folds and places;
 * and a change of a few items put right in the groups they stand in (`group-patch.ts`), the same groups as made anew.
 */
import { describe, expect, test } from 'bun:test';
import {
  buildTree,
  type ProjectDetail,
  type ProjectField,
  type ProjectLabel,
  type SnapshotItem,
  type SortContext,
  type TreeGrouping,
  type TreeSort,
  type WorkspaceMember,
} from '@purlay/types';
import { everyGroup, groupsOf, type GroupedWork, type GroupWords } from './group-lines';
import { regrouped, stepsBetween } from './group-patch';
import { headingsOf, heldLevels } from './sticky-group';
import { groupedLines, type Line } from './tree-lines';

const STAGE = 'type-stage';
const TASK = 'type-task';
const TODAY = '2026-12-03';
const SEGMENT = '0199155c-8100-7b7f-8c11-2a4d3f9e1c01';
const OWNER = '0199155c-8100-7b7f-8c11-2a4d3f9e1c02';
const LEGAL = '0199155c-8100-7b7f-8c11-2a4d3f9e1c03';

const project = {
  id: 'project-1',
  key: 'IZM',
  types: [
    { id: STAGE, name: 'Aşama', position: 0, glyph: 'stage', contains: true },
    { id: TASK, name: 'Görev', position: 1, glyph: 'task', contains: false },
  ],
  statuses: [
    { id: 'todo', name: 'Yapılacak', category: 'open', tone: 'neutral', glyph: 'dashed' },
    { id: 'doing', name: 'Sürüyor', category: 'open', tone: 'blue', glyph: 'half' },
    { id: 'done', name: 'Bitti', category: 'done', tone: 'green', glyph: 'check' },
  ],
} as unknown as ProjectDetail;

const member = (id: string, displayName: string): WorkspaceMember => ({
  user: { id, username: id, displayName, avatarUrl: null },
  role: 'member',
  joinedAt: '2026-11-01T09:00:00.000Z',
  profile: { title: null, timeZone: null, status: null },
});
const members = [member('ilker', 'İlker Aydın'), member('ada', 'Ada Yıldız')];
const labels = [
  { id: 'label-site', name: 'Şantiye', tone: 'teal' },
  { id: 'label-istanbul', name: 'İstanbul', tone: 'blue' },
] as unknown as readonly ProjectLabel[];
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

const context: SortContext = {
  compareTitles: new Intl.Collator('tr').compare,
  statusPlace: (id) => project.statuses.findIndex((status) => status.id === id),
  nameOf: (id) => members.find((each) => each.user.id === id)?.user.displayName,
  fields,
};
const BY_CREATED: TreeSort = [{ key: 'created', dir: 'asc' }];

const madeAnew = (
  items: readonly SnapshotItem[],
  grouping: TreeGrouping,
  subgrouping: TreeGrouping | null,
  sort: TreeSort = BY_CREATED,
): GroupedWork =>
  groupsOf({
    work: { project, items, members, today: TODAY, labels, fields },
    view: { grouping, subgrouping, sort },
    tree: buildTree(items, sort, context),
    context,
    words,
    me: 'ada',
  });

const linesOf = (grouped: GroupedWork, folded: readonly string[] = []): Line[] =>
  groupedLines(grouped.groups, new Set(folded), { notes: new Map() });

const shapeOf = (lines: readonly Line[]): string[] =>
  lines.map((line) =>
    line.kind === 'group'
      ? `${'›'.repeat(line.level)} ${line.title} ${String(line.count)}`
      : line.kind === 'item'
        ? `${line.item.id}${line.inset === true ? ' in' : ''}${line.last ? ' last' : ''}`
        : line.kind,
  );

const work: readonly SnapshotItem[] = [
  item('stage-plan', null, 1),
  item('late', 'stage-plan', 2, { assigneeId: 'ilker', dueOn: '2026-12-01', estimateMinutes: 60 }),
  item('ready', 'stage-plan', 3, { assigneeId: 'ada', estimateMinutes: 30 }),
  item('loose', null, 4),
  item('handed-in', null, 5, { assigneeId: 'ada', statusId: 'done', state: 'done' }),
  item('second', 'stage-plan', 6, { assigneeId: 'ilker' }),
];

describe('a List grouped by two things', () => {
  const byStatus = madeAnew(work, 'status', 'assignee');

  test('each group is cut into its sub-groups, their items one step in; a stage is no row', () => {
    expect(shapeOf(linesOf(byStatus))).toEqual([
      '› Yapılacak 4',
      // The people as every List orders them: the reader first, then by name, nobody last.
      '›› Ada Yıldız 1',
      'ready in last',
      '›› İlker Aydın 2',
      'late in',
      'second in last',
      '›› Kimse 1',
      'loose in last',
      '› Bitti 1',
      '›› Ada Yıldız 1',
      'handed-in in last',
    ]);
  });

  test('a sub-group counts and sums its own work, never its group’s', () => {
    const [todo] = byStatus.groups;
    expect(todo?.line.count).toBe(4);
    expect(todo?.subgroups?.map(({ line }) => [line.count, line.summary])).toEqual([
      [1, { overdue: 0, estimateMinutes: 30, doneShare: null }],
      [2, { overdue: 1, estimateMinutes: 60, doneShare: null }],
      [1, { overdue: 0, estimateMinutes: 0, doneShare: null }],
    ]);
    // By person first, a person's share done is theirs; under it a status says none.
    const [ada] = madeAnew(work, 'assignee', 'status').groups;
    expect(ada?.line.summary?.doneShare).toBe(50);
    expect(ada?.subgroups?.map(({ line }) => line.summary?.doneShare)).toEqual([null, null]);
  });

  test('a sub-group by due says no words of its own; under a due group none says late again', () => {
    const [todo] = madeAnew(work, 'status', 'due').groups;
    expect(todo?.subgroups?.map(({ line }) => [line.title, line.summary])).toEqual([
      ['Gecikmiş', undefined],
      ['Son tarihi yok', undefined],
    ]);
    const [overdue] = madeAnew(work, 'due', 'assignee').groups;
    expect(overdue?.line.title).toBe('Gecikmiş');
    expect(overdue?.subgroups?.map(({ line }) => line.summary?.overdue)).toEqual([0]);
  });

  test('by stage under a status, an item is found under its stage at the top of its branch', () => {
    expect(shapeOf(linesOf(madeAnew(work, 'status', 'stage'))).slice(0, 7)).toEqual([
      '› Yapılacak 4',
      '›› stage-plan 3',
      'late in',
      'ready in',
      'second in last',
      '›› Aşamasız 1',
      'loose in last',
    ]);
  });

  test('a second level that repeats the first is no level; left out, the List is as it was', () => {
    expect(linesOf(madeAnew(work, 'status', 'status'))).toEqual(
      linesOf(madeAnew(work, 'status', null)),
    );
    expect(shapeOf(linesOf(madeAnew(work, 'status', null)))).toEqual([
      '› Yapılacak 4',
      'late',
      'ready',
      'loose',
      'second last',
      '› Bitti 1',
      'handed-in last',
    ]);
  });

  test('a folded sub-group hides its items alone, a folded group its sub-groups; a fold is not another group’s', () => {
    expect(shapeOf(linesOf(byStatus, ['todo/assignee:ada', 'done']))).toEqual([
      '› Yapılacak 4',
      '›› Ada Yıldız 1',
      '›› İlker Aydın 2',
      'late in',
      'second in last',
      '›› Kimse 1',
      'loose in last',
      '› Bitti 1',
    ]);
    // Another second level's group of none is another fold.
    const byLabel = madeAnew(work, 'status', 'label');
    expect(linesOf(byLabel, ['todo/assignee:none'])).toEqual(linesOf(byLabel));
  });

  test('every heading and item knows its place among those beside it, for a screen reader', () => {
    expect(
      linesOf(byStatus).map((line) =>
        line.kind === 'group' || line.kind === 'item' ? [line.posInSet, line.setSize] : [],
      ),
    ).toEqual([
      [1, 2],
      [1, 3],
      [1, 1],
      [2, 3],
      [1, 2],
      [2, 2],
      [3, 3],
      [1, 1],
      [2, 2],
      [1, 1],
      [1, 1],
    ]);
  });

  test('every heading, a group and then its sub-groups, is folded and counted by a key of its own', () => {
    expect(everyGroup(byStatus.groups).map(({ line }) => line.fold)).toEqual([
      'todo',
      'todo/assignee:ada',
      'todo/assignee:ilker',
      'todo/assignee:none',
      'done',
      'done/assignee:ada',
    ]);
  });

  test('two headings are held over the rows, one over the other; one level holds one', () => {
    const lines = linesOf(byStatus);
    const heights = { heading: 48, subheading: 36 };
    const [group, sub, ...rest] = heldLevels(lines, headingsOf(lines), heights);
    expect(rest).toEqual([]);
    expect([group?.height, sub?.height]).toEqual([48, 36]);
    expect(lines.map((_, at) => group?.headOf(at))).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 8, 8, 8]);
    // A group's own heading is under no sub-group's.
    expect(lines.map((_, at) => sub?.headOf(at))).toEqual([null, 1, 1, 3, 3, 3, 6, 6, null, 9, 9]);
    const single = linesOf(madeAnew(work, 'status', null));
    expect(heldLevels(single, headingsOf(single), heights)).toHaveLength(1);
  });
});

describe('the groups after a change of a few items', () => {
  const changed = (
    items: readonly SnapshotItem[],
    id: string,
    over: Partial<SnapshotItem>,
  ): readonly SnapshotItem[] => items.map((each) => (each.id === id ? { ...each, ...over } : each));

  const patched = (
    was: GroupedWork,
    from: readonly SnapshotItem[],
    to: readonly SnapshotItem[],
    sort: TreeSort = BY_CREATED,
  ): GroupedWork | null => {
    const steps = stepsBetween(from, to);
    return steps === null ? null : regrouped(was, steps, project, sort);
  };

  test('an item given to another person leaves its old sub-group for the new one', () => {
    const was = madeAnew(work, 'status', 'assignee');
    const next = changed(work, 'late', { assigneeId: 'ada' });
    const now = patched(was, work, next);
    expect(now?.groups).toEqual(madeAnew(next, 'status', 'assignee').groups);
    expect(shapeOf(linesOf(now ?? was)).slice(0, 5)).toEqual([
      '› Yapılacak 4',
      '›› Ada Yıldız 2',
      'late in',
      'ready in last',
      '›› İlker Aydın 1',
    ]);
  });

  test('a group and a sub-group come with their first item, in their place, and go with their last', () => {
    const was = madeAnew(work, 'status', 'assignee');
    const next = changed(work, 'handed-in', { statusId: 'doing', state: 'open' });
    const now = patched(was, work, next);
    expect(now?.groups.map(({ line }) => line.title)).toEqual(['Yapılacak', 'Sürüyor']);
    expect(now?.groups).toEqual(madeAnew(next, 'status', 'assignee').groups);
  });

  test('what no change touched is the same object: its heading is not drawn again', () => {
    const was = madeAnew(work, 'status', 'assignee');
    const next = changed(work, 'ready', { title: 'Hazır' });
    const now = patched(was, work, next);
    expect(now?.groups[1]).toBe(was.groups[1]);
    expect(now?.groups[0]?.subgroups?.[1]).toBe(was.groups[0]?.subgroups?.[1]);
    const before = linesOf(was);
    const after = linesOf(now ?? was);
    expect(after[3]).toBe(before[3]);
    expect(after[8]).toBe(before[8]);
  });

  test('made anew where a patch could not know: an item added, a stage changed, a value the sort reads', () => {
    const was = madeAnew(work, 'status', 'assignee');
    expect(patched(was, work, [...work, item('new', null, 9)])).toBeNull();
    expect(patched(was, work, changed(work, 'stage-plan', { title: 'Kurulum' }))).toBeNull();
    const byDue: TreeSort = [{ key: 'due', dir: 'asc' }];
    const sorted = madeAnew(work, 'status', 'assignee', byDue);
    expect(patched(sorted, work, changed(work, 'late', { dueOn: '2026-12-20' }), byDue)).toBeNull();
  });

  /** The same numbers for the same seed, so a walk that falls is walked again (mulberry32). */
  const numbersOf = (seed: number): ((below: number) => number) => {
    let state = seed;
    return (below) => {
      state = (state + 0x6d2b79f5) | 0;
      let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
      mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
      return Math.floor((((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296) * below);
    };
  };

  const GROUPINGS: readonly TreeGrouping[] = [
    'stage',
    'status',
    'assignee',
    'priority',
    'due',
    'label',
    `f:${SEGMENT}`,
    `f:${OWNER}`,
    `f:${LEGAL}`,
  ];
  const SORTS: readonly TreeSort[] = [
    [],
    BY_CREATED,
    [{ key: 'title', dir: 'desc' }],
    [
      { key: 'due', dir: 'asc' },
      { key: 'priority', dir: 'desc' },
    ],
  ];

  /** One value of an item, at random: what a person changes in a cell, a menu or a drag. */
  const anyChange = (below: (n: number) => number): Partial<SnapshotItem> => {
    const one = <Value>(values: readonly Value[]): Value => {
      const value = values[below(values.length)];
      if (value === undefined) throw new Error('nothing to choose from');
      return value;
    };
    // Every value is drawn anew and one of them is taken, so a change says one thing.
    return one<Partial<SnapshotItem>>([
      one<Partial<SnapshotItem>>([
        { statusId: 'todo', state: 'open' },
        { statusId: 'doing', state: 'open' },
        { statusId: 'done', state: 'done' },
      ]),
      { assigneeId: one(['ada', 'ilker', 'left', null]) },
      { priority: one(['urgent', 'high', 'medium', 'low', 'none']) },
      { dueOn: one([null, '2026-11-20', TODAY, '2026-12-08']) },
      { labelRefs: one([[], [0], [1], [1, 0]]) },
      { title: `İş ${String(below(50))}` },
      { estimateMinutes: below(8) * 15 },
      { rank: one(['B', 'M', 'V', 'k']) },
      {
        values: one<NonNullable<SnapshotItem['values']>>([
          {},
          { '0': 0 },
          { '0': 1, '1': 'ada' },
          { '1': 'left' },
          { '2': true },
        ]),
      },
    ]);
  };

  const anyWork = (below: (n: number) => number): readonly SnapshotItem[] => {
    const made: SnapshotItem[] = [item('stage-a', null, 1), item('stage-b', null, 2)];
    for (let number = 3; number <= 40; number += 1) {
      const under = made[below(made.length + 1)];
      const parent = under !== undefined && under.depth < 3 ? under : null;
      let next = item(`task-${String(number)}`, parent?.id ?? null, number, {
        depth: (parent?.depth ?? 0) + 1,
      });
      for (let times = 0; times < 4; times += 1) next = { ...next, ...anyChange(below) };
      made.push(next);
    }
    return made;
  };

  test('over random changes, in every two groupings and in one, the same as made anew', () => {
    let patches = 0;
    let seed = 0;
    for (const grouping of GROUPINGS)
      for (const subgrouping of [null, ...GROUPINGS]) {
        seed += 1;
        const below = numbersOf(seed);
        const sort = SORTS[seed % SORTS.length] ?? [];
        let items = anyWork(below);
        let held = madeAnew(items, grouping, subgrouping, sort);
        for (let step = 0; step < 12; step += 1) {
          let next = items;
          for (let times = below(3); times >= 0; times -= 1)
            next = changed(next, `task-${String(3 + below(38))}`, anyChange(below));
          const anew = madeAnew(next, grouping, subgrouping, sort);
          const now = patched(held, items, next, sort);
          if (now !== null) {
            patches += 1;
            const said = { seed, step, grouping, subgrouping };
            expect({ ...said, groups: now.groups }).toEqual({ ...said, groups: anew.groups });
          }
          held = now ?? anew;
          items = next;
        }
      }
    // Most changes are patched: were none, the walk would have compared nothing.
    expect(patches).toBeGreaterThan(500);
  });
});
