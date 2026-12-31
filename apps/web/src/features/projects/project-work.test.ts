/**
 * The rules a project's screen reads before it asks (design §6.11): which places an item may move to — never under itself or its
 * own branch, a done item, or so deep that its branch passes three levels, and a container nowhere but the top — and the words
 * a refused change is said in, a stage's and a task's told apart by the item's type.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act, renderHook } from '@testing-library/react';
import type { ItemFilter, ProjectDetail, ProjectField, SnapshotItem } from '@purlay/types';
import { ApiError } from '../../data/errors';
import { moveRefusalWords } from './move-refusal';
import {
  allowedParents,
  branchHeight,
  blockingLeadWords,
  branchOf,
  isWork,
  type UnlinkRights,
  itemsShown,
  type LinksContext,
  overdueCountOf,
  overdueWork,
  refusalLines,
  refusalWords,
  stageProgress,
  stageType,
  statusOfKey,
  typesToAdd,
  useExpanded,
  useFolds,
} from './project-work';
import { installDom } from '../../testing/dom';

installDom();

const STAGE = 'type-stage';
const TASK = 'type-task';

const project = {
  key: 'IZM',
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
  rank: 'V',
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
  createdBy: null,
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

/** A project's links where `loose` blocks `itemId`, the blocker open unless said finished. */
const blockedBy = (itemId: string, blocker: SnapshotItem['state'] = 'open'): LinksContext => ({
  items: items.map((each) => (each.id === 'loose' ? { ...each, state: blocker } : each)),
  links: [{ id: 'link', kind: 'blocks', sourceId: 'loose', targetId: itemId }],
  linkedItems: [],
});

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
      'projects.work.refused.stageOpen {"type":"Aşama","count":4} projects.work.refused.stageOpenFinish',
    );
    expect(say(open, item('task-1', 'stage-a', 2))).toBe(
      'projects.work.refused.openSubItems {"key":"IZM-1","count":4}',
    );
  });

  test('a stage’s second line offers “not needed” only where the project has a second way to be done', () => {
    const withNotNeeded = {
      ...project,
      statuses: [
        { id: 'open', name: 'Yapılacak', position: 0, category: 'open' },
        { id: 'done', name: 'Bitti', position: 1, category: 'done' },
        { id: 'skip', name: 'Gerekmiyor', position: 2, category: 'done' },
      ],
    } as unknown as ProjectDetail;
    expect(
      refusalLines(t, describe_, refusedWith(4), withNotNeeded, items, item('stage-a', null, 1))
        .more,
    ).toBe('projects.work.refused.stageOpenMore');
    const doneOnce = {
      ...project,
      statuses: [
        { id: 'open', name: 'Yapılacak', position: 0, category: 'open' },
        { id: 'done', name: 'Bitti', position: 1, category: 'done' },
      ],
    } as unknown as ProjectDetail;
    expect(
      refusalLines(t, describe_, refusedWith(4), doneOnce, items, item('stage-a', null, 1)).more,
    ).toBe('projects.work.refused.stageOpenFinish');
  });

  test('a hard work-in-progress limit’s refusal names the status and its limit, then where it is raised (D-396)', () => {
    const full = (statusId: string): ApiError =>
      new ApiError(
        409,
        'WIP_LIMIT_REACHED',
        'full',
        {},
        undefined,
        [],
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        { statusId, limit: 3, count: 3 },
      );
    const named = {
      ...project,
      statuses: [{ id: 'doing', name: 'Sürüyor', position: 0, category: 'open' }],
    } as unknown as ProjectDetail;
    expect(
      refusalLines(t, describe_, full('doing'), named, items, item('task-1', 'stage-a', 2)),
    ).toEqual({
      words: 'projects.work.refused.wipLimit {"status":"Sürüyor","count":3}',
      more: 'projects.work.refused.wipLimitMore',
    });
    // A status removed since: the refusal as any is described.
    expect(
      refusalLines(t, describe_, full('gone'), named, items, item('task-1', 'stage-a', 2)).words,
    ).toBe('described');
  });

  test('an archived project’s refusal says so, whatever was changed', () => {
    const archived = new ApiError(409, 'PROJECT_ARCHIVED', 'archived');
    expect(say(archived, item('task-1', 'stage-a', 2))).toBe('projects.work.refused.archived');
    expect(say(archived, item('stage-a', null, 1))).toBe('projects.work.refused.archived');
  });

  test('a stage’s refusal is a title with how many items the server counted open, then what to do', () => {
    expect(
      refusalLines(t, describe_, refusedWith(4), project, items, item('stage-a', null, 1)),
    ).toEqual({
      words: 'projects.work.refused.stageOpen {"type":"Aşama","count":4}',
      more: 'projects.work.refused.stageOpenFinish',
    });
    // An answer without the count (an older server): the open items under it, as this screen has them.
    expect(
      refusalLines(t, describe_, refusedWith(null), project, items, item('stage-a', null, 1)).words,
    ).toBe('projects.work.refused.stageOpen {"type":"Aşama","count":2}');
    expect(
      refusalLines(t, describe_, refusedWith(2), project, items, item('task-1', 'stage-a', 2)),
    ).toEqual({
      words: 'projects.work.refused.openSubItems {"key":"IZM-1","count":2}',
      more: null,
    });
    // Without the server's count: the open items under the task, as this screen has them.
    expect(
      refusalLines(t, describe_, refusedWith(null), project, items, item('task-1', 'stage-a', 2))
        .words,
    ).toBe('projects.work.refused.openSubItems {"key":"IZM-1","count":1}');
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

  test('a finish over an open blocker names the item, then says to finish what holds it back and who may finish it anyway', () => {
    const blocked = new ApiError(409, 'BLOCKED_BY_OPEN_ITEM', 'waits');
    expect(
      refusalLines(t, describe_, blocked, project, items, item('task-1', 'stage-a', 2)),
    ).toEqual({
      words: 'projects.work.refused.blocked {"key":"IZM-1"}',
      more: 'projects.work.refused.blockedMore',
    });
    expect(say(blocked, item('loose', null, 1))).toBe(
      'projects.work.refused.blocked {"key":"IZM-1"} projects.work.refused.blockedMore',
    );
  });

  test('a move to another project refused to a member says who may move a blocked item; any other refusal is described', () => {
    const forbidden = new ApiError(403, 'FORBIDDEN', 'no');
    const blockedOne = item('task-1', 'stage-a', 2);
    const context = blockedBy(blockedOne.id);
    expect(moveRefusalWords(t, describe_, forbidden, project, blockedOne, context)).toBe(
      'projects.work.refused.blockedMove',
    );
    // Nothing blocks it: the 403 is for something else.
    expect(
      moveRefusalWords(t, describe_, forbidden, project, item('loose', null, 1), context),
    ).toBe('described');
    // Its blocker is finished: it is not blocked.
    expect(
      moveRefusalWords(
        t,
        describe_,
        forbidden,
        project,
        blockedOne,
        blockedBy(blockedOne.id, 'done'),
      ),
    ).toBe('described');
    // A container is refused by its gates.
    expect(
      moveRefusalWords(t, describe_, forbidden, project, item('stage-c', null, 1), context),
    ).toBe('described');
    for (const other of [
      new ApiError(409, 'PROJECT_ITEMS_LIMIT', 'full'),
      new ApiError(400, 'VALIDATION_FAILED', 'bad'),
      new Error('offline'),
    ])
      expect(moveRefusalWords(t, describe_, other, project, blockedOne, context)).toBe('described');
  });

  test('a block’s say over a reopen, a move or a delete is described as any refusal, never as the blocked item’s or the gate’s (D-378)', () => {
    for (const act of ['reopen', 'move', 'delete'] as const) {
      const refusal = new ApiError(
        403,
        'BLOCKING_LEAD_REQUIRED',
        'no',
        {},
        undefined,
        [],
        null,
        null,
        null,
        null,
        null,
        null,
        { act, leadless: false },
      );
      for (const of of [item('task-1', 'stage-a', 2), item('stage-c', null, 1)]) {
        expect(say(refusal, of)).toBe('described');
        expect(moveRefusalWords(t, describe_, refusal, project, of)).toBe('described');
      }
    }
  });

  test('with no lead, in no project too, an owner or an admin alone is named, and an item with no key by its title', () => {
    const leaderless = { ...project, leadId: null } as ProjectDetail;
    const noProject = { ...project, key: '', leadId: null } as ProjectDetail;
    expect(
      moveRefusalWords(
        t,
        describe_,
        new ApiError(403, 'FORBIDDEN', 'no'),
        leaderless,
        item('task-1', 'stage-a', 2),
        blockedBy('task-1'),
      ),
    ).toBe('projects.work.refused.blockedMoveNoLead');
    const blocked = new ApiError(409, 'BLOCKED_BY_OPEN_ITEM', 'waits');
    expect(refusalLines(t, describe_, blocked, leaderless, items, item('loose', null, 1))).toEqual({
      words: 'projects.work.refused.blocked {"key":"IZM-1"}',
      more: 'projects.work.refused.blockedMoreNoLead',
    });
    expect(
      refusalLines(t, describe_, blocked, noProject, items, item('loose', null, 1)).words,
    ).toBe('projects.work.refused.blocked {"key":"loose"}');
  });
});

describe('a refused finish says what else the person may do (D-378)', () => {
  const t = (key: string, values?: Record<string, unknown>): string =>
    values === undefined ? key : `${key} ${JSON.stringify(values)}`;
  const describe_ = (): string => 'described';
  const lead = { ...project, id: 'p-here', leadId: 'me' } as ProjectDetail;
  const refusal = (mayOverride: boolean, projectIds: (string | null)[]): ApiError =>
    new ApiError(
      409,
      'BLOCKED_BY_OPEN_ITEM',
      'waits',
      {},
      undefined,
      [],
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      {
        blockers: projectIds.map((projectId, at) => ({
          id: `b${String(at)}`,
          key: `B-${String(at)}`,
          title: 'b',
          state: 'open' as const,
          projectId,
          archived: false,
        })),
        count: projectIds.length,
        mayOverride,
      },
    );
  const more = (failure: ApiError, rights?: UnlinkRights): string | null =>
    refusalLines(t, describe_, failure, lead, items, item('task-1', 'stage-a', 2), {
      items,
      links: [],
      linkedItems: [],
      ...(rights === undefined ? {} : { unlink: rights }),
    }).more;
  const leads = (admin: boolean, byProject: Record<string, string | null>): UnlinkRights => ({
    admin,
    userId: 'me',
    leadOf: (projectId: string) => byProject[projectId],
  });

  test('the lead of every project the blockers sit in may also remove the link, so the line says so', () => {
    expect(more(refusal(true, ['p-here']), leads(false, {}))).toBe(
      'projects.work.refused.panelFix',
    );
    expect(more(refusal(true, ['p-here', 'p-far']), leads(false, { 'p-far': 'me' }))).toBe(
      'projects.work.refused.panelFix',
    );
    expect(more(refusal(true, ['p-far']), leads(true, {}))).toBe('projects.work.refused.panelFix');
  });

  test('a lead who does not lead a blocker’s project is never told to remove the link', () => {
    for (const byProject of [{ 'p-far': 'somebody' }, { 'p-far': null }, {}]) {
      expect(more(refusal(true, ['p-here', 'p-far']), leads(false, byProject))).toBe(
        'projects.work.refused.panelFinish',
      );
    }
    expect(more(refusal(true, [null]), leads(false, {}))).toBe('projects.work.refused.panelFinish');
    expect(more(refusal(true, ['p-here']))).toBe('projects.work.refused.panelFinish');
  });

  test('somebody who may not finish it anyway is told who may, whoever leads what', () => {
    expect(more(refusal(false, ['p-here']), leads(false, {}))).toBe(
      'projects.work.refused.blockedMore',
    );
  });
});

describe('a block’s refusal in words (D-378, G2 design §3.5)', () => {
  const t = (key: string, values?: Record<string, unknown>): string =>
    values === undefined ? key : `${key} ${JSON.stringify(values)}`;
  const named: ProjectDetail = { ...project, name: 'İzmir' };
  const blocker = item('task-1', 'stage-a', 2, { number: 4, title: 'Tadilat' });
  const doneHere = item('task-2', 'stage-a', 2, { number: 5, title: 'Kurulum', state: 'done' });
  const openHere = item('sub-1', 'task-1', 3, { number: 6, title: 'Raf' });
  const far = {
    id: 'far-1',
    key: 'TED-9',
    title: 'Tedarik',
    state: 'open' as const,
    startsOn: null,
    dueOn: null,
    projectId: 'p-far',
    projectName: 'Tedarik projesi',
    archived: false,
  };
  const links = [
    { id: 'l1', kind: 'blocks' as const, sourceId: 'task-1', targetId: 'task-2' },
    { id: 'l2', kind: 'blocks' as const, sourceId: 'task-1', targetId: 'sub-1' },
    { id: 'l3', kind: 'blocks' as const, sourceId: 'task-1', targetId: 'far-1' },
  ];
  const context = { items: [blocker, doneHere, openHere], links, linkedItems: [far] };
  const refused = (act: 'reopen' | 'move' | 'delete' | 'unlink', leadless = false): ApiError =>
    new ApiError(
      403,
      'BLOCKING_LEAD_REQUIRED',
      'no',
      {},
      undefined,
      [],
      null,
      null,
      null,
      null,
      null,
      null,
      {
        act,
        leadless,
      },
    );

  test('a reopen names the done item that waits on it and its project', () => {
    expect(blockingLeadWords(t, refused('reopen'), named, blocker, context)).toBe(
      'projects.rule.reopen {"key":"IZM-4","dep":"IZM-5 Kurulum","project":"İzmir"}',
    );
    expect(blockingLeadWords(t, refused('reopen', true), named, blocker, context)).toBe(
      'projects.rule.reopenNoLead {"key":"IZM-4","dep":"IZM-5 Kurulum"}',
    );
  });

  test('a move says it stays in its project, and who may move it out', () => {
    expect(blockingLeadWords(t, refused('move'), named, blocker, context)).toBe(
      'projects.rule.move {"key":"IZM-4","project":"İzmir"}',
    );
    expect(blockingLeadWords(t, refused('move', true), named, blocker, context)).toBe(
      'projects.rule.moveNoLead {"key":"IZM-4","project":"İzmir"}',
    );
  });

  test('a delete names every project whose open work it holds back', () => {
    expect(blockingLeadWords(t, refused('delete'), named, blocker, context)).toBe(
      'projects.rule.delete {"key":"IZM-4","projects":"İzmir, Tedarik projesi"} projects.rule.deleteWhoMany',
    );
    const onlyHere = { ...context, links: links.slice(0, 2) };
    expect(blockingLeadWords(t, refused('delete'), named, blocker, onlyHere)).toBe(
      'projects.rule.delete {"key":"IZM-4","projects":"İzmir"} projects.rule.deleteWhoOne',
    );
    expect(blockingLeadWords(t, refused('delete', true), named, blocker, context)).toBe(
      'projects.rule.delete {"key":"IZM-4","projects":"İzmir, Tedarik projesi"} projects.rule.deleteWhoNoLead',
    );
  });

  test('anything else is said as any refusal is', () => {
    expect(blockingLeadWords(t, refused('unlink'), named, blocker, context)).toBeNull();
    expect(
      blockingLeadWords(t, new ApiError(403, 'FORBIDDEN', 'no'), named, blocker, context),
    ).toBeNull();
  });
});

describe('what the search and the filter leave', () => {
  const keyed = (each: SnapshotItem): string => `IZM-${String(each.number)}`;
  const shown = (
    over: Partial<{ query: string; only: 'mine' | 'overdue' | null; filter: ItemFilter }>,
    list: readonly SnapshotItem[] = items,
  ): string[] =>
    itemsShown(list, {
      query: '',
      only: null,
      me: 'me',
      today: '2026-12-01',
      keyOf: keyed,
      isWork: (each) => isWork(project, each),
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

  test('More filters and the finished hidden: the work that passes, with its containers; a search inside them too', () => {
    const list = [
      item('stage-a', null, 1),
      item('task-1', 'stage-a', 2, { priority: 'urgent', title: 'Kira' }),
      item('sub-1', 'task-1', 3, { state: 'done', title: 'Kira ödendi' }),
      item('task-2', 'stage-a', 2, { state: 'done', priority: 'urgent' }),
      item('stage-b', null, 1, { state: 'done' }),
      item('task-3', 'stage-b', 2, { state: 'done' }),
    ];
    expect(shown({ filter: { hideFinished: true } }, list)).toEqual(['stage-a', 'task-1']);
    expect(shown({ filter: { priorities: ['urgent'] } }, list)).toEqual([
      'stage-a',
      'task-1',
      'task-2',
    ]);
    expect(shown({ query: 'kira', filter: { hideFinished: true } }, list)).toEqual([
      'stage-a',
      'task-1',
    ]);
    expect(shown({ only: 'mine', filter: { hideFinished: true } }, list)).toEqual([]);
  });

  test('“or” sets keep the work any of them keeps, with its containers and beside Mine and a search (D-542)', () => {
    const list = [
      item('stage-a', null, 1),
      item('task-1', 'stage-a', 2, { priority: 'urgent', assigneeId: 'me' }),
      item('task-2', 'stage-a', 2, { dueOn: '2026-12-01', title: 'Kira' }),
      item('stage-b', null, 1, { priority: 'urgent' }),
      item('task-3', 'stage-b', 2),
    ];
    const filter: ItemFilter = {
      any: [{ priorities: ['urgent'] }, { due: { kind: 'range', range: 'today' } }],
    };
    expect(shown({ filter }, list)).toEqual(['stage-a', 'task-1', 'task-2']);
    expect(shown({ filter, only: 'mine' }, list)).toEqual(['stage-a', 'task-1']);
    expect(shown({ filter, query: 'kira' }, list)).toEqual(['stage-a', 'task-2']);
  });

  test('a clause on a project’s own field keeps the work whose value passes it, with the other clauses (D-457, F6)', () => {
    const budget = '0199155c-8100-7b7f-8c11-2a4d3f9e1c02';
    const fields: readonly ProjectField[] = [
      { id: budget, name: 'Bedel', kind: 'number', number: { style: 'plain', decimals: 0 } },
    ];
    const list = [
      item('stage-a', null, 1),
      item('task-1', 'stage-a', 2, { values: { '0': 1200 }, priority: 'urgent' }),
      item('task-2', 'stage-a', 2, { values: { '0': 400 }, priority: 'urgent' }),
      item('task-3', null, 2, { values: { '0': 5000 } }),
    ];
    const atLeast = (filter: ItemFilter): string[] =>
      itemsShown(list, {
        query: '',
        only: null,
        filter,
        me: 'me',
        today: '2026-12-01',
        keyOf: keyed,
        isWork: (each) => isWork(project, each),
        fields,
      }).map((each) => each.id);
    expect(atLeast({ fields: [{ field: budget, atLeast: 1000 }] })).toEqual([
      'stage-a',
      'task-1',
      'task-3',
    ]);
    expect(atLeast({ fields: [{ field: budget, atLeast: 1000 }], priorities: ['urgent'] })).toEqual(
      ['stage-a', 'task-1'],
    );
    // A clause on a field the project no longer has narrows nothing, as a deleted field is passed over everywhere.
    expect(shown({ filter: { fields: [{ field: budget, atLeast: 1000 }] } }, list)).toEqual(
      list.map((each) => each.id),
    );
  });

  test('a stage is never what a filter finds: an overdue stage with no overdue task in it is not shown', () => {
    const list = [
      item('stage-a', null, 1, { dueOn: '2026-11-20' }),
      item('task-1', 'stage-a', 2),
      item('stage-b', null, 1, { assigneeId: 'me' }),
    ];
    expect(shown({ only: 'overdue' }, list)).toEqual([]);
    expect(shown({ only: 'mine' }, list)).toEqual([]);
  });
});

describe('what counts as work (tasks and sub-tasks, never a container)', () => {
  // İzmir's shape: a late stage, two late tasks in it, a late one done, a late sub-task, and one loose task on time.
  const izmir = [
    item('stage-a', null, 1, { dueOn: '2026-11-20' }),
    item('task-1', 'stage-a', 2, { dueOn: '2026-11-25' }),
    item('task-2', 'stage-a', 2, { dueOn: '2026-11-26', state: 'done' }),
    item('sub-1', 'task-1', 3, { dueOn: '2026-11-28' }),
    item('stage-b', null, 1, { state: 'done' }),
    item('loose', null, 1, { dueOn: '2026-12-10' }),
  ];

  test('a container is not work; a task and a sub-task are', () => {
    expect(isWork(project, item('stage-a', null, 1))).toBe(false);
    expect(isWork(project, item('task-1', 'stage-a', 2))).toBe(true);
    expect(isWork(project, item('sub-1', 'task-1', 3))).toBe(true);
  });

  test('the Overdue filter counts what the overview counts: open tasks and sub-tasks past their date, never the stage', () => {
    // The overview's rule (`overview.ts`): open, due before today, not a container — two here.
    expect(overdueWork(project, izmir, '2026-12-01')).toBe(2);
  });

  test('the overdue count after a change starts from the last one and weighs only the rows that changed', () => {
    const first = overdueCountOf(null, project, izmir, '2026-12-01');
    expect(first.count).toBe(2);
    expect(overdueCountOf(first, project, izmir, '2026-12-01')).toBe(first);
    // One late task finished: one fewer; reopened, as before.
    const late = izmir.findIndex(
      (each) =>
        each.state === 'open' &&
        each.dueOn !== null &&
        each.dueOn < '2026-12-01' &&
        isWork(project, each),
    );
    const finished = izmir.with(late, { ...izmir[late]!, state: 'done' });
    const after = overdueCountOf(first, project, finished, '2026-12-01');
    expect(after.count).toBe(1);
    expect(after.count).toBe(overdueWork(project, finished, '2026-12-01'));
    expect(overdueCountOf(after, project, izmir, '2026-12-01').count).toBe(2);
    // A stage made late counts nothing; another day, or items in other places, are counted whole.
    const stage = izmir.findIndex((each) => !isWork(project, each));
    const lateStage = izmir.with(stage, { ...izmir[stage]!, state: 'open', dueOn: '2026-01-01' });
    expect(overdueCountOf(first, project, lateStage, '2026-12-01').count).toBe(2);
    expect(overdueCountOf(first, project, izmir, '2027-06-01').count).toBe(
      overdueWork(project, izmir, '2027-06-01'),
    );
    expect(overdueCountOf(first, project, izmir.toReversed(), '2026-12-01').count).toBe(2);
  });

  test('the overdue count from the rows a patch told is the count made whole', () => {
    const first = overdueCountOf(null, project, izmir, '2026-12-01');
    const late = izmir.findIndex(
      (each) =>
        each.state === 'open' &&
        each.dueOn !== null &&
        each.dueOn < '2026-12-01' &&
        isWork(project, each),
    );
    const was = izmir[late]!;
    for (const now of [
      { ...was, state: 'done' as const },
      { ...was, dueOn: '2027-01-01' },
      { ...was, title: 'Yeni ad' },
    ]) {
      const next = izmir.with(late, now);
      const told = overdueCountOf(first, project, next, '2026-12-01', [{ was, now }]);
      expect(told.count).toBe(overdueWork(project, next, '2026-12-01'));
    }
    // Told rows of another day are not trusted: counted whole.
    const next = izmir.with(late, { ...was, state: 'done' });
    expect(
      overdueCountOf(first, project, next, '2027-06-01', [{ was, now: next[late]! }]).count,
    ).toBe(overdueWork(project, next, '2027-06-01'));
  });

  test('a stage’s progress counts every task and sub-task under it, whatever the List shows', () => {
    const progress = stageProgress(project, izmir);
    expect(progress.get('stage-a')).toEqual({
      total: 3,
      done: 1,
      share: 33,
      estimateMinutes: 0,
    });
    expect(progress.get('stage-b')).toEqual({ total: 0, done: 0, share: 0, estimateMinutes: 0 });
    expect(progress.has('loose')).toBe(false);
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

describe('the groups a person folded (D-445)', () => {
  const KEY = 'purlay.projects.folds.me.p-1.due';
  afterEach(() => {
    localStorage.clear();
  });

  test('are kept per person, project and grouping on this device; the last one opened leaves nothing kept', () => {
    const first = renderHook(({ grouping }) => useFolds('me', 'p-1', grouping), {
      initialProps: { grouping: 'due' },
    });
    expect(first.result.current.folded.size).toBe(0);
    act(() => {
      first.result.current.fold(['overdue', 'today'], true);
    });
    expect([...first.result.current.folded]).toEqual(['overdue', 'today']);
    expect(JSON.parse(localStorage.getItem(KEY) ?? 'null')).toEqual(['overdue', 'today']);
    // Folding what is folded changes nothing, not even the set.
    const before = first.result.current.folded;
    act(() => {
      first.result.current.fold(['overdue'], true);
    });
    expect(first.result.current.folded).toBe(before);
    // Another grouping reads its own, drawn at once without the last one's.
    first.rerender({ grouping: 'priority' });
    expect(first.result.current.folded.size).toBe(0);
    first.rerender({ grouping: 'due' });
    expect([...first.result.current.folded]).toEqual(['overdue', 'today']);
    // Another person's and another project's are their own.
    expect(renderHook(() => useFolds('you', 'p-1', 'due')).result.current.folded.size).toBe(0);
    expect(renderHook(() => useFolds('me', 'p-2', 'due')).result.current.folded.size).toBe(0);
    act(() => {
      first.result.current.fold(['overdue', 'today'], false);
    });
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  test('a kept value that is not a list of keys reads as nothing folded, and a store that refuses still folds', () => {
    localStorage.setItem(KEY, '{"not":"a list"}');
    expect(renderHook(() => useFolds('me', 'p-1', 'due')).result.current.folded.size).toBe(0);
    localStorage.setItem(KEY, '["later", 7]');
    expect([...renderHook(() => useFolds('me', 'p-1', 'due')).result.current.folded]).toEqual([
      'later',
    ]);
    const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get: (): never => {
        throw new Error('blocked');
      },
    });
    try {
      const refused = renderHook(() => useFolds('me', 'p-1', 'due'));
      act(() => {
        refused.result.current.fold(['overdue'], true);
      });
      expect([...refused.result.current.folded]).toEqual(['overdue']);
    } finally {
      if (original !== undefined) Object.defineProperty(globalThis, 'localStorage', original);
    }
  });
});

describe('a number key in a status menu', () => {
  const statuses = ['Not started', 'In progress', 'Done'] as const;

  test('names the status it stands beside, 1 the first', () => {
    expect(statusOfKey(statuses, '1')).toBe('Not started');
    expect(statusOfKey(statuses, '3')).toBe('Done');
  });

  test('names none past the last, for 0, or for any key that is not one digit', () => {
    for (const key of ['4', '9', '0', ' ', 'Enter', '12', '-1', 'a', '١'])
      expect(statusOfKey(statuses, key)).toBeUndefined();
  });
});
