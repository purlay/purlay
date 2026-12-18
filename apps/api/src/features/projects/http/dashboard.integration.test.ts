/**
 * The dashboard over HTTP, on a real database (G0b, design v1.5): each count against a world written by hand, the numbers that
 * must agree with the overview's rows (status and overdue sums), the viewer's day put on a moment by their zone, the validator
 * and its `304`, the refusals, and the drill lists as long as the numbers they open.
 *
 * Dates are written as `YYYY-MM-DD` text and moments as instants, and the days are read by the database itself, so running
 * this file in any `TZ` answers the same.
 *
 * @needs-modules projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { Value } from '@sinclair/typebox/value';
import { closeIntegrationDatabase, withRollback, type Executor } from '@purlay/db';
import {
  DashboardItemPage,
  ProjectDashboard,
  ProjectOverview,
  messageId,
  statusLooks,
  type DashboardProject,
  type UserRole,
} from '@purlay/types';
import { composition } from '../../../composition';
import { fixedClock } from '../../../platform/clock';
import { NOW, testDependencies } from '../../../testing/doubles';
import { aSignedInUser, type SignedInUser } from '../../../testing/signed-in';
import {
  expectEachTradeSeen,
  setColumn,
  swapColumn,
  type Trade,
} from '../../../testing/swap-column';
import { aUniqueSlug } from '../../../testing/users';
import { createApp } from '../../../ingress/http/app';

// Eight rounds of each kind of trade, each a write and a read with the previous validator: about two seconds on a quiet
// machine and in CI, past the default five under a loaded one, so the round count, not the machine, sets the bound.
const SWAP_ROUNDS_TIMEOUT_MS = 30_000;

afterAll(async () => {
  await closeIntegrationDatabase();
});

const ORIGIN = 'https://purlay.test';
/** The doubles' `NOW` is noon in UTC on this day, a Wednesday. */
const TODAY = '2026-09-09';
const ZONE = 'Europe/Istanbul';
let tick = 0;
const nextClock = (): ReturnType<typeof fixedClock> =>
  fixedClock(new Date(NOW.getTime() + (tick += 5)));

interface Answer {
  readonly status: number;
  readonly body: unknown;
  readonly etag: string | null;
}

const caller =
  (db: Executor) =>
  async (
    path: string,
    who: SignedInUser,
    headers: Record<string, string> = {},
  ): Promise<Answer> => {
    const app = createApp(testDependencies({ database: db, clock: nextClock(), composition }));
    const response = await app.handle(
      new Request(`${ORIGIN}${path}`, { headers: { cookie: who.cookie, ...headers } }),
    );
    const text = await response.text();
    return {
      status: response.status,
      body: text === '' ? null : (JSON.parse(text) as unknown),
      etag: response.headers.get('etag'),
    };
  };

const fieldsOf = (answer: Answer): unknown => ({
  status: answer.status,
  fields: Object.keys(
    (answer.body as { error?: { details?: { fields?: Record<string, string> } } }).error?.details
      ?.fields ?? {},
  ),
});

interface Workspace {
  readonly id: string;
  readonly people: Readonly<Record<string, SignedInUser>>;
}

const aWorkspace = async (
  db: Executor,
  roles: Readonly<Record<string, UserRole>>,
): Promise<Workspace> => {
  const workspace = await db
    .insertInto('workspaces')
    .values({ name: 'Dashboard', slug: aUniqueSlug('db') })
    .returning('id')
    .executeTakeFirstOrThrow();
  const people: Record<string, SignedInUser> = {};
  for (const [name, role] of Object.entries(roles)) {
    const person = await aSignedInUser(db, nextClock(), name);
    people[name] = person;
    await db
      .insertInto('workspace_members')
      .values({ workspace_id: workspace.id, user_id: person.userId, role })
      .execute();
  }
  return { id: workspace.id, people };
};

const person = (workspace: Workspace, name: string): SignedInUser => {
  const found = workspace.people[name];
  if (found === undefined) throw new Error(`no ${name}`);
  return found;
};

interface Shape {
  readonly projectId: string;
  readonly key: string;
  readonly stageType: string;
  readonly taskType: string;
  /** Its open statuses in their order, then its done one. */
  readonly open: readonly string[];
  readonly done: string;
}

/** A project with a Stage and a Task type, `opens` open statuses (To do first) and a done one, written by hand. */
const aProject = async (
  db: Executor,
  workspace: Workspace,
  name: string,
  more: {
    readonly opens?: number;
    readonly archived?: true;
    readonly template?: string;
    readonly key?: string;
    /** Make the first open status a backlog, as the Software template's, before the one that is to do. */
    readonly backlog?: true;
  } = {},
): Promise<Shape> => {
  const now = nextClock().now();
  const projectId = messageId(now);
  const key = more.key ?? `K${projectId.slice(-6).toUpperCase().replaceAll('-', '')}`;
  await db
    .insertInto('projects')
    .values({
      id: projectId,
      workspace_id: workspace.id,
      name,
      key,
      template_name: more.template ?? null,
      archived_at: more.archived === true ? now : null,
    })
    .execute();
  const owned = { workspace_id: workspace.id, project_id: projectId };
  const stageType = messageId(nextClock().now());
  const taskType = messageId(nextClock().now());
  await db
    .insertInto('project_types')
    .values([
      { ...owned, id: stageType, name: 'Stage', position: 0, glyph: 'stage', contains: true },
      { ...owned, id: taskType, name: 'Task', position: 1, glyph: 'task', contains: false },
    ])
    .execute();
  const open = Array.from({ length: more.opens ?? 1 }, () => messageId(nextClock().now()));
  const done = messageId(nextClock().now());
  const looks = statusLooks([
    ...open.map(() => ({ category: 'open' as const })),
    { category: 'done' as const },
  ]);
  await db
    .insertInto('project_statuses')
    .values([
      ...open.map((id, position) => ({
        ...owned,
        id,
        name: `Open ${String(position)}`,
        position,
        category: 'open' as const,
        // A backlog looks as a to do does, as the Software template gives it.
        glyph:
          more.backlog === true && position === 1 ? 'dashed' : (looks[position]?.glyph ?? 'half'),
      })),
      { ...owned, id: done, name: 'Done', position: open.length, category: 'done', glyph: 'check' },
    ])
    .execute();
  return { projectId, key, stageType, taskType, open, done };
};

interface ItemSpec {
  readonly stage?: true;
  readonly title?: string;
  /** Its open status's place; done when `finishedAt` is given. */
  readonly status?: number;
  readonly dueOn?: string;
  readonly parentId?: string;
  readonly level?: 2 | 3;
  readonly assigneeId?: string;
  readonly createdAt?: string;
  readonly finishedAt?: string;
}

const anItem = async (
  db: Executor,
  workspace: Workspace,
  shape: Shape,
  spec: ItemSpec = {},
): Promise<string> => {
  const id = messageId(nextClock().now());
  const { last_item_number: number } = await db
    .updateTable('projects')
    .set((builder) => ({ last_item_number: builder('last_item_number', '+', 1) }))
    .where('id', '=', shape.projectId)
    .returning('last_item_number')
    .executeTakeFirstOrThrow();
  const done = spec.finishedAt !== undefined;
  await db
    .insertInto('work_items')
    .values({
      id,
      workspace_id: workspace.id,
      title: spec.title ?? 'An item',
      project_id: shape.projectId,
      number,
      rank: 'V',
      type_id: spec.stage === true ? shape.stageType : shape.taskType,
      status_id: done ? shape.done : (shape.open[spec.status ?? 0] ?? shape.done),
      state: done ? 'done' : 'open',
      due_on: spec.dueOn ?? null,
      parent_id: spec.parentId ?? null,
      depth: spec.parentId === undefined ? 1 : (spec.level ?? 2),
      parent_depth: spec.parentId === undefined ? null : (spec.level ?? 2) - 1,
      assignee_id: spec.assigneeId ?? null,
      created_at: spec.createdAt ?? '2026-06-01T09:00:00.000Z',
      completed_at: spec.finishedAt ?? null,
    })
    .execute();
  return id;
};

const dashboardPath = (w: Workspace, zone: string = ZONE, today: string = TODAY): string =>
  `/api/workspaces/${w.id}/project-dashboard?today=${today}&zone=${encodeURIComponent(zone)}`;

const itemsPath = (w: Workspace, query: string): string =>
  `/api/workspaces/${w.id}/project-dashboard/items?today=${TODAY}&${query}`;

const projectOf = (dashboard: ProjectDashboard, shape: Shape): DashboardProject => {
  const found = dashboard.projects.find((project) => project.projectId === shape.projectId);
  if (found === undefined) throw new Error('no project');
  return found;
};

/**
 * A world written by hand: a project of four open statuses with a stage, tasks and sub-tasks under it, overdue tasks for two
 * people and for nobody, undated ones, finished ones in and before the window; a second plain project; an archived one whose
 * tasks count nowhere.
 */
interface World {
  readonly w: Workspace;
  readonly ada: string;
  readonly bob: string;
  readonly main: Shape;
  readonly plain: Shape;
  readonly archived: Shape;
  readonly stage: string;
  readonly closed: string;
}

const aWorld = async (db: Executor): Promise<World> => {
  const w = await aWorkspace(db, { ada: 'owner', bob: 'member', cem: 'member' });
  const ada = person(w, 'ada').userId;
  const bob = person(w, 'bob').userId;
  const main = await aProject(db, w, 'Rollout', {
    opens: 4,
    template: 'Branch opening',
    key: 'RLL',
  });
  const stage = await anItem(db, w, main, { stage: true, title: 'Build', dueOn: '2026-09-20' });
  const closed = await anItem(db, w, main, { stage: true, title: 'Plan', dueOn: '2026-08-01' });
  await db
    .updateTable('work_items')
    .set({ state: 'done', status_id: main.done, completed_at: '2026-08-02T10:00:00.000Z' })
    .where('id', '=', closed)
    .execute();
  // Under Plan: two done.
  await anItem(db, w, main, { parentId: closed, finishedAt: '2026-07-30T10:00:00.000Z' });
  await anItem(db, w, main, { parentId: closed, finishedAt: '2026-09-08T08:00:00.000Z' });
  // Under Build: overdue for Ada (to do) and Bob (in review), one due after the stage, one undated in progress.
  const parent = await anItem(db, w, main, {
    parentId: stage,
    title: 'Overdue A',
    dueOn: '2026-09-01',
    assigneeId: ada,
  });
  await anItem(db, w, main, {
    parentId: parent,
    level: 3,
    title: 'Overdue B',
    status: 3,
    dueOn: '2026-09-05',
    assigneeId: bob,
  });
  await anItem(db, w, main, {
    parentId: stage,
    title: 'After its stage',
    status: 1,
    dueOn: '2026-09-25',
  });
  await anItem(db, w, main, { parentId: stage, title: 'Undated', status: 2 });
  // Loose tasks: overdue for nobody, one due today, one in a month, one done within the week.
  await anItem(db, w, main, { title: 'Overdue nobody', dueOn: '2026-09-08' });
  await anItem(db, w, main, { title: 'Due today', dueOn: TODAY, status: 1 });
  await anItem(db, w, main, { title: 'Due later', dueOn: '2026-10-09' });
  await anItem(db, w, main, {
    title: 'Done this week',
    createdAt: '2026-09-03T09:00:00.000Z',
    finishedAt: '2026-09-04T09:00:00.000Z',
  });
  const plain = await aProject(db, w, 'Plain');
  await anItem(db, w, plain, { dueOn: '2026-09-10', assigneeId: ada });
  await anItem(db, w, plain, { dueOn: '2026-09-02', assigneeId: ada });
  await anItem(db, w, plain, {});
  const archived = await aProject(db, w, 'Old', { archived: true });
  await anItem(db, w, archived, { dueOn: '2026-09-01', assigneeId: ada });
  return { w, ada, bob, main, plain, archived, stage, closed };
};

describe('integration: the dashboard', () => {
  test('each count of a world written by hand, tasks only, the archived absent', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const world = await aWorld(db);
      const answer = await call(dashboardPath(world.w), person(world.w, 'cem'));
      expect(answer.status).toBe(200);
      expect(Value.Check(ProjectDashboard, answer.body)).toBe(true);
      const dashboard = answer.body as ProjectDashboard;
      expect(dashboard.window).toEqual({
        from: '2026-06-17',
        since: '2026-09-03',
        dueTo: '2026-10-18',
      });
      expect(dashboard.projects.map((project) => project.projectId).toSorted()).toEqual(
        [world.main.projectId, world.plain.projectId].toSorted(),
      );

      const main = projectOf(dashboard, world.main);
      expect(main.templateName).toBe('Branch opening');
      // A name no shipped template has, in either language, is no shipped template's.
      expect(main.templateId).toBeNull();
      // Open tasks: Overdue A (to do), Overdue B (review), After its stage (doing), Undated (doing), Overdue nobody (to do),
      // Due today (doing), Due later (to do).
      expect(main.status).toEqual({ todo: 3, doing: 3, review: 1 });
      expect(main.noDue).toBe(1);
      expect(main.overdue).toEqual(
        [
          { assigneeId: null, count: 1 },
          { assigneeId: world.ada, count: 1 },
          { assigneeId: world.bob, count: 1 },
        ].toSorted((a, b) => (a.assigneeId ?? '').localeCompare(b.assigneeId ?? '')),
      );
      expect(main.due).toEqual([
        { day: '2026-09-09', count: 1 },
        { day: '2026-09-25', count: 1 },
        { day: '2026-10-09', count: 1 },
      ]);
      // Finished in the window (from Jun 17): the sub-task of Plan on Sep 8 and the loose one on Sep 4; Jul 30's is in too.
      expect(main.finished).toEqual([
        { day: '2026-07-30', count: 1 },
        { day: '2026-09-04', count: 1 },
        { day: '2026-09-08', count: 1 },
      ]);
      expect(main.created).toEqual([{ day: '2026-09-03', count: 1 }]);
      expect(main.stages).toEqual([
        {
          id: world.stage,
          number: 1,
          title: 'Build',
          dueOn: '2026-09-20',
          closedOn: null,
          tasks: 4,
          doneTasks: 0,
          openTasks: 4,
        },
        {
          id: world.closed,
          number: 2,
          title: 'Plan',
          dueOn: '2026-08-01',
          closedOn: '2026-08-02',
          tasks: 2,
          doneTasks: 2,
          openTasks: 0,
        },
      ]);
      // The open task due first: Overdue A, on Sep 1.
      expect(main.next).toMatchObject({
        key: 'RLL-5',
        title: 'Overdue A',
        assigneeId: world.ada,
        dueOn: '2026-09-01',
      });
      expect(main.lateForStage.count).toBe(1);
      expect(main.lateForStage.first).toMatchObject({
        key: 'RLL-7',
        title: 'After its stage',
        dueOn: '2026-09-25',
        stage: 'Build',
        stageDueOn: '2026-09-20',
      });
      const plain = projectOf(dashboard, world.plain);
      expect(plain).toMatchObject({
        status: { todo: 3, doing: 0, review: 0 },
        noDue: 1,
        overdue: [{ assigneeId: world.ada, count: 1 }],
        stages: [],
        lateForStage: { count: 0, first: null },
      });
      expect(dashboard.people.map((user) => user.id).toSorted()).toEqual(
        [world.ada, world.bob].toSorted(),
      );
    });
  });

  test('a backlog before the to do column counts as to do, as the Software template lays it out', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { cem: 'member' });
      const software = await aProject(db, w, 'Software', { opens: 4, backlog: true });
      await anItem(db, w, software, { status: 0 });
      await anItem(db, w, software, { status: 1 });
      await anItem(db, w, software, { status: 2 });
      await anItem(db, w, software, { status: 3 });
      const answer = await call(dashboardPath(w), person(w, 'cem'));
      expect(projectOf(answer.body as ProjectDashboard, software).status).toEqual({
        todo: 2,
        doing: 1,
        review: 1,
      });
      const drill = await call(itemsPath(w, 'kind=status&status=todo'), person(w, 'cem'));
      expect((drill.body as DashboardItemPage).data).toHaveLength(2);
    });
  });

  test('the status and overdue counts add up to the overview’s open and overdue items', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const world = await aWorld(db);
      const cem = person(world.w, 'cem');
      const dashboard = (await call(dashboardPath(world.w), cem)).body as ProjectDashboard;
      const overview = (
        await call(`/api/workspaces/${world.w.id}/project-overview?today=${TODAY}`, cem)
      ).body as ProjectOverview;
      expect(Value.Check(ProjectOverview, overview)).toBe(true);
      for (const row of overview.rows) {
        const project = dashboard.projects.find((each) => each.projectId === row.projectId);
        expect(project).toBeDefined();
        if (project === undefined) continue;
        const { todo, doing, review } = project.status;
        expect(todo + doing + review).toBe(row.openItems);
        expect(project.overdue.reduce((sum, each) => sum + each.count, 0)).toBe(row.overdueItems);
      }
    });
  });

  for (const zone of ['Europe/Istanbul', 'Pacific/Honolulu', 'Pacific/Auckland']) {
    test(`a task finished a minute after the start of the viewer's day a week ago is on that day, a minute before on the one before (${zone})`, async () => {
      await withRollback(async (db) => {
        const call = caller(db);
        const w = await aWorkspace(db, { ada: 'owner' });
        const project = await aProject(db, w, 'Zones');
        // Midnight of Sep 2 where the viewer is, worked out apart from the database.
        const start = new Date(midnightIn('2026-09-02', zone));
        await anItem(db, w, project, {
          finishedAt: new Date(start.getTime() + 60_000).toISOString(),
        });
        await anItem(db, w, project, {
          finishedAt: new Date(start.getTime() - 60_000).toISOString(),
        });
        const dashboard = (await call(dashboardPath(w, zone), person(w, 'ada')))
          .body as ProjectDashboard;
        expect(projectOf(dashboard, project).finished).toEqual([
          { day: '2026-09-01', count: 1 },
          { day: '2026-09-02', count: 1 },
        ]);
      });
    });
  }

  test('the validator is the content’s: the same answer is 304 with no body, a change is a new one', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const world = await aWorld(db);
      const cem = person(world.w, 'cem');
      const first = await call(dashboardPath(world.w), cem);
      expect(first.etag).toMatch(/^W\/"[\w-]+"$/);
      const again = await call(dashboardPath(world.w), cem, { 'if-none-match': first.etag ?? '' });
      expect(again.status).toBe(304);
      expect(again.body).toBeNull();
      expect(again.etag).toBe(first.etag);
      await anItem(db, world.w, world.plain, { dueOn: '2026-09-15' });
      const changed = await call(dashboardPath(world.w), cem, {
        'if-none-match': first.etag ?? '',
      });
      expect(changed.status).toBe(200);
      expect(changed.etag).not.toBe(first.etag);
    });
  });

  test('the validator is read before the answer: whatever the answer is made of, changed, is a new one; a save of nothing is not', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const world = await aWorld(db);
      const cem = person(world.w, 'cem');
      const first = (await call(dashboardPath(world.w), cem)).etag ?? '';
      const asked = async (path = dashboardPath(world.w)): Promise<Answer> =>
        await call(path, cem, { 'if-none-match': first });
      // Another day and another zone are other answers.
      expect((await asked(dashboardPath(world.w, ZONE, '2026-09-10'))).status).toBe(200);
      expect((await asked(dashboardPath(world.w, 'America/New_York'))).status).toBe(200);
      // A save that changes no column is still the same answer.
      await db
        .updateTable('work_items')
        .set((eb) => ({ title: eb.ref('title') }))
        .where('project_id', '=', world.main.projectId)
        .execute();
      expect((await asked()).status).toBe(304);
      const changes: readonly (() => Promise<unknown>)[] = [
        (): Promise<unknown> =>
          db
            .updateTable('projects')
            .set({ key: 'RLX' })
            .where('id', '=', world.main.projectId)
            .execute(),
        (): Promise<unknown> =>
          db
            .updateTable('project_statuses')
            .set({ category: 'done' })
            .where('project_id', '=', world.main.projectId)
            .where('category', '=', 'open')
            .where('position', '=', 1)
            .execute(),
        (): Promise<unknown> =>
          db
            .updateTable('project_statuses')
            .set({ glyph: 'dashed' })
            .where('project_id', '=', world.main.projectId)
            .where('category', '=', 'open')
            .where('position', '=', 2)
            .execute(),
        (): Promise<unknown> =>
          db
            .updateTable('users')
            .set({ display_name: 'Ada Yeni' })
            .where('id', '=', world.ada)
            .execute(),
        (): Promise<unknown> =>
          db
            .updateTable('work_items')
            .set({ assignee_id: world.bob })
            .where('project_id', '=', world.plain.projectId)
            .execute(),
        (): Promise<unknown> =>
          db
            .updateTable('projects')
            .set({ archived_at: NOW.toISOString() })
            .where('id', '=', world.plain.projectId)
            .execute(),
        (): Promise<unknown> =>
          db
            .deleteFrom('work_items')
            .where('project_id', '=', world.main.projectId)
            .where('title', '=', 'Undated')
            .execute(),
        (): Promise<unknown> =>
          db
            .updateTable('work_items')
            .set({ title: 'Overdue A, renamed' })
            .where('project_id', '=', world.main.projectId)
            .where('title', '=', 'Overdue A')
            .execute(),
        (): Promise<unknown> => aProject(db, world.w, 'Yeni', { opens: 1, key: 'YNI' }),
        (): Promise<unknown> =>
          db.deleteFrom('workspace_members').where('user_id', '=', world.bob).execute(),
      ];
      let held = first;
      for (const [at, change] of changes.entries()) {
        await change();
        const answer = await call(dashboardPath(world.w), cem, { 'if-none-match': held });
        expect(answer.status, `change ${String(at)}`).toBe(200);
        expect(answer.etag).not.toBe(held);
        held = answer.etag ?? '';
      }
    });
  });

  test(
    'two rows that trade a value are a change the validator sees, each time: projects, items, links and people',
    async () => {
      await withRollback(async (db) => {
        const call = caller(db);
        const world = await aWorld(db);
        const cem = person(world.w, 'cem');
        const [one, two, ...ends] = (
          await db
            .selectFrom('work_items')
            .select('id')
            .where('project_id', '=', world.main.projectId)
            .orderBy('id')
            .limit(6)
            .execute()
        ).map((row) => row.id);
        if (one === undefined || two === undefined || ends.length < 4) throw new Error('six items');
        const link = async (source: string, target: string): Promise<string> =>
          (
            await db
              .insertInto('work_item_links')
              .values({
                id: messageId(nextClock().now()),
                workspace_id: world.w.id,
                kind: 'blocks',
                source_id: source,
                target_id: target,
              })
              .returning('id')
              .executeTakeFirstOrThrow()
          ).id;
        let linkA = '';
        let linkB = '';
        const trades: readonly Trade[] = [
          {
            what: 'project templates',
            prepare: async (round): Promise<void> => {
              await setColumn(
                db,
                'projects',
                'template_name',
                world.main.projectId,
                `A${String(round)}`,
              );
              await setColumn(
                db,
                'projects',
                'template_name',
                world.plain.projectId,
                `B${String(round * 3)}`,
              );
            },
            swap: () =>
              swapColumn(
                db,
                'projects',
                'template_name',
                world.main.projectId,
                world.plain.projectId,
              ),
          },
          {
            what: 'item titles',
            prepare: async (round): Promise<void> => {
              await setColumn(db, 'work_items', 'title', one, `Işık ${String(round)}`);
              await setColumn(db, 'work_items', 'title', two, `Çağrı ${String(round * 7)}`);
            },
            swap: () => swapColumn(db, 'work_items', 'title', one, two),
          },
          {
            what: 'the ends of two links',
            prepare: async (round): Promise<void> => {
              await db.deleteFrom('work_item_links').where('id', 'in', [linkA, linkB]).execute();
              linkA = await link(one, ends[round % 4] ?? one);
              linkB = await link(two, ends[(round + (round < 4 ? 1 : 2)) % 4] ?? two);
            },
            swap: () => swapColumn(db, 'work_item_links', 'target_id', linkA, linkB),
          },
          {
            what: 'people’s names',
            prepare: async (round): Promise<void> => {
              await setColumn(db, 'users', 'display_name', world.ada, `Ada ${String(round)}`);
              await setColumn(db, 'users', 'display_name', world.bob, `Bob ${String(round * 5)}`);
            },
            swap: () => swapColumn(db, 'users', 'display_name', world.ada, world.bob),
          },
        ];
        linkA = await link(one, ends[0] ?? one);
        linkB = await link(two, ends[1] ?? two);
        await expectEachTradeSeen(
          trades,
          async () => (await call(dashboardPath(world.w), cem)).etag ?? '',
          async (held) =>
            (await call(dashboardPath(world.w), cem, { 'if-none-match': held })).status,
        );
      });
    },
    SWAP_ROUNDS_TIMEOUT_MS,
  );

  test('a zone that is not one, none, and a today far from the server’s are refused', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner' });
      const ada = person(w, 'ada');
      expect(fieldsOf(await call(dashboardPath(w, 'Mars/Olympus'), ada))).toEqual({
        status: 400,
        fields: ['zone'],
      });
      expect(fieldsOf(await call(dashboardPath(w, '+03:00'), ada))).toEqual({
        status: 400,
        fields: ['zone'],
      });
      expect(
        (await call(`/api/workspaces/${w.id}/project-dashboard?today=${TODAY}`, ada)).status,
      ).toBe(400);
      expect(fieldsOf(await call(dashboardPath(w, ZONE, '2026-09-20'), ada))).toEqual({
        status: 400,
        fields: ['today'],
      });
    });
  });

  test('an empty workspace answers empty lists', async () => {
    await withRollback(async (db) => {
      const w = await aWorkspace(db, { ada: 'owner' });
      const answer = await caller(db)(dashboardPath(w), person(w, 'ada'));
      expect(answer.status).toBe(200);
      expect((answer.body as ProjectDashboard).projects).toEqual([]);
    });
  });
});

describe('integration: the dashboard’s drill lists', () => {
  test('each list is as long as the number it opens, in projects in use, longest late first', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const world = await aWorld(db);
      const cem = person(world.w, 'cem');
      const dashboard = (await call(dashboardPath(world.w), cem)).body as ProjectDashboard;
      const sum = (pick: (project: DashboardProject) => number): number =>
        dashboard.projects.reduce((total, project) => total + pick(project), 0);
      const list = async (query: string): Promise<DashboardItemPage> => {
        const answer = await call(itemsPath(world.w, query), cem);
        expect(answer.status).toBe(200);
        expect(Value.Check(DashboardItemPage, answer.body)).toBe(true);
        return answer.body as DashboardItemPage;
      };
      const overdue = await list('kind=overdue');
      expect(overdue.data.length).toBe(
        sum((project) => project.overdue.reduce((total, each) => total + each.count, 0)),
      );
      expect(overdue.data.map((item) => item.dueOn)).toEqual([
        '2026-09-01',
        '2026-09-02',
        '2026-09-05',
        '2026-09-08',
      ]);
      expect(overdue.data[0]).toMatchObject({ title: 'Overdue A', kind: 'todo', key: 'RLL-5' });
      expect((await list(`kind=person&person=${world.ada}`)).data.length).toBe(2);
      expect((await list('kind=person&person=none')).data.map((item) => item.title)).toEqual([
        'Overdue nobody',
      ]);
      expect((await list('kind=no_due')).data.length).toBe(sum((project) => project.noDue));
      expect((await list('kind=status&status=doing')).data.length).toBe(
        sum((project) => project.status.doing),
      );
      expect((await list('kind=status&status=review')).data.map((item) => item.title)).toEqual([
        'Overdue B',
      ]);
      expect((await list(`kind=due&due=${TODAY}`)).data.map((item) => item.title)).toEqual([
        'Due today',
      ]);
      expect((await list('kind=overdue')).people.map((user) => user.id).toSorted()).toEqual(
        [world.ada, world.bob].toSorted(),
      );
    });
  });

  test('pages follow on from their cursor, the undated last, nothing twice and nothing missed', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const world = await aWorld(db);
      const cem = person(world.w, 'cem');
      const seen: string[] = [];
      let after: string | null = null;
      for (let page = 0; page < 10; page += 1) {
        const answer = await call(
          itemsPath(
            world.w,
            `kind=status&status=todo&limit=2${after === null ? '' : `&after=${after}`}`,
          ),
          cem,
        );
        const body = answer.body as DashboardItemPage;
        seen.push(...body.data.map((item) => item.title));
        after = body.nextCursor;
        if (after === null) break;
      }
      // By due day, the undated last: Sep 1, Plain's Sep 2, Sep 8, Plain's Sep 10, Oct 9, Plain's undated.
      expect(seen).toEqual([
        'Overdue A',
        'An item',
        'Overdue nobody',
        'An item',
        'Due later',
        'An item',
      ]);
    });
  });

  test('Finished and Due in 7 days list as many tasks as the dashboard counts, newest finish first, soonest due first', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const world = await aWorld(db);
      const cem = person(world.w, 'cem');
      const dashboard = (await call(dashboardPath(world.w), cem)).body as ProjectDashboard;
      const sinceDay = dashboard.window.since;
      const lastDue = '2026-09-15';
      const sum = (pick: (project: DashboardProject) => number): number =>
        dashboard.projects.reduce((total, project) => total + pick(project), 0);
      const list = async (query: string): Promise<DashboardItemPage> => {
        const answer = await call(itemsPath(world.w, query), cem);
        expect(answer.status).toBe(200);
        expect(Value.Check(DashboardItemPage, answer.body)).toBe(true);
        return answer.body as DashboardItemPage;
      };
      const finished = await list(`kind=finished&zone=${encodeURIComponent(ZONE)}`);
      expect(finished.data.length).toBe(
        sum((project) =>
          project.finished
            .filter((each) => each.day >= sinceDay)
            .reduce((total, each) => total + each.count, 0),
        ),
      );
      // Sep 8's sub-task under Plan, then Sep 4's loose task; the stage closed on Aug 2 holds others and is no task.
      expect(finished.data.map((item) => [item.completedOn, item.dueOn])).toEqual([
        ['2026-09-08', null],
        ['2026-09-04', null],
      ]);
      expect(finished.data[1]).toMatchObject({ title: 'Done this week', status: 'Done' });
      const due = await list('kind=due7');
      expect(due.data.length).toBe(
        sum((project) =>
          project.due
            .filter((each) => each.day >= TODAY && each.day <= lastDue)
            .reduce((total, each) => total + each.count, 0),
        ),
      );
      expect(due.data.map((item) => [item.title, item.dueOn, item.completedOn])).toEqual([
        ['Due today', TODAY, null],
        ['An item', '2026-09-10', null],
      ]);
    });
  });

  for (const zone of ['Europe/Istanbul', 'Pacific/Honolulu', 'Pacific/Auckland']) {
    test(`Finished starts at the viewer's midnight six days ago: a minute after is listed, a minute before is not (${zone})`, async () => {
      await withRollback(async (db) => {
        const call = caller(db);
        const w = await aWorkspace(db, { ada: 'owner' });
        const project = await aProject(db, w, 'Zones');
        const start = new Date(midnightIn('2026-09-03', zone));
        await anItem(db, w, project, {
          title: 'In',
          finishedAt: new Date(start.getTime() + 60_000).toISOString(),
        });
        await anItem(db, w, project, {
          title: 'Out',
          finishedAt: new Date(start.getTime() - 60_000).toISOString(),
        });
        const answer = await call(
          itemsPath(w, `kind=finished&zone=${encodeURIComponent(zone)}`),
          person(w, 'ada'),
        );
        expect((answer.body as DashboardItemPage).data.map((item) => item.title)).toEqual(['In']);
        expect((answer.body as DashboardItemPage).data[0]?.completedOn).toBe('2026-09-03');
      });
    });
  }

  test('Finished pages follow on from their cursor across tasks of one day, nothing twice and nothing missed', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner' });
      const project = await aProject(db, w, 'Paged');
      const moments = [
        '2026-09-09T08:00:00.000Z',
        '2026-09-07T08:00:00.000Z',
        '2026-09-07T08:00:00.000Z',
        '2026-09-07T09:30:00.000Z',
        '2026-09-05T08:00:00.000Z',
      ];
      for (const [index, finishedAt] of moments.entries())
        await anItem(db, w, project, { title: `F${String(index)}`, finishedAt });
      const seen: string[] = [];
      let after: string | null = null;
      for (let page = 0; page < 10; page += 1) {
        const answer = await call(
          itemsPath(w, `kind=finished&zone=UTC&limit=1${after === null ? '' : `&after=${after}`}`),
          person(w, 'ada'),
        );
        expect(answer.status).toBe(200);
        const body = answer.body as DashboardItemPage;
        seen.push(...body.data.map((item) => `${item.completedOn ?? ''} ${item.title}`));
        after = body.nextCursor;
        if (after === null) break;
      }
      expect(seen).toEqual([
        '2026-09-09 F0',
        '2026-09-07 F1',
        '2026-09-07 F2',
        '2026-09-07 F3',
        '2026-09-05 F4',
      ]);
    });
  });

  test('the value a kind needs is required with it and refused with any other', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner' });
      const ada = person(w, 'ada');
      expect(fieldsOf(await call(itemsPath(w, 'kind=status'), ada))).toEqual({
        status: 400,
        fields: ['status'],
      });
      expect(fieldsOf(await call(itemsPath(w, `kind=overdue&due=${TODAY}`), ada))).toEqual({
        status: 400,
        fields: ['due'],
      });
      expect(fieldsOf(await call(itemsPath(w, 'kind=person&person=someone'), ada))).toEqual({
        status: 400,
        fields: ['person'],
      });
      expect(fieldsOf(await call(itemsPath(w, 'kind=finished'), ada))).toEqual({
        status: 400,
        fields: ['zone'],
      });
      expect(fieldsOf(await call(itemsPath(w, 'kind=due7&zone=UTC'), ada))).toEqual({
        status: 400,
        fields: ['zone'],
      });
      expect(fieldsOf(await call(itemsPath(w, 'kind=finished&zone=Mars/Base'), ada))).toEqual({
        status: 400,
        fields: ['zone'],
      });
    });
  });
});

/** The instant of a day's midnight in a zone, worked out from the zone's own offset at that moment. */
const midnightIn = (day: string, zone: string): number => {
  const utcMidnight = Date.parse(`${day}T00:00:00.000Z`);
  const offsetAt = (instant: number): number => {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).formatToParts(new Date(instant));
    const part = (type: string): number => Number(parts.find((each) => each.type === type)?.value);
    const wall = Date.UTC(
      part('year'),
      part('month') - 1,
      part('day'),
      part('hour'),
      part('minute'),
      part('second'),
    );
    return wall - instant;
  };
  return utcMidnight - offsetAt(utcMidnight - offsetAt(utcMidnight));
};
