/**
 * The overview over HTTP, on a real database (D-364, design §6.4, §6.5): every project in use with the health `projectHealth`
 * gives the same facts, against the viewer's today; the archived absent; the two counts the sidebar shows; a today too far
 * from the server's refused; and five hundred projects in one answer, in as many statements as five.
 *
 * Dates are written as `YYYY-MM-DD` text and read back by the database, so running this file with `TZ=Europe/Istanbul`,
 * `TZ=Pacific/Auckland`, `TZ=Pacific/Honolulu` and `TZ=UTC` answers the same.
 *
 * @needs-modules projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { Value } from '@sinclair/typebox/value';
import { closeIntegrationDatabase, sql, withRollback, type Executor } from '@purlay/db';
import {
  BLOCKER_CHAIN_MAX,
  PROJECTS_PER_WORKSPACE_MAX,
  ProjectOverview,
  messageId,
  projectHealth,
  type DatedCount,
  type OverviewRow,
  type ProjectDetail,
  type ProjectFacts,
  type BlockerStep,
  type StageFacts,
  type UserRole,
  type WorkNode,
  workLeft,
} from '@purlay/types';
import { composition } from '../../../composition';
import { fixedClock } from '../../../platform/clock';
import { requireWorkspaceMembership } from '../../../platform/tenancy';
import { NOW, testDependencies } from '../../../testing/doubles';
import { analyzed } from '../../../testing/planner-statistics';
import { aSignedInUser, type SignedInUser } from '../../../testing/signed-in';
import {
  expectEachTradeSeen,
  setColumn,
  swapColumn,
  type Trade,
} from '../../../testing/swap-column';
import { aUniqueSlug } from '../../../testing/users';
import { createApp } from '../../../ingress/http/app';
import { overviewOf } from '../overview';

// Eight rounds of each kind of trade, each a write and a read with the previous validator: about two seconds on a quiet
// machine and in CI, past the default five under a loaded one, so the round count, not the machine, sets the bound.
const SWAP_ROUNDS_TIMEOUT_MS = 30_000;

afterAll(async () => {
  await closeIntegrationDatabase();
});

const ORIGIN = 'https://purlay.test';
/** The doubles' `NOW` is noon in UTC on this day. */
const TODAY = '2026-09-09';
let tick = 0;
const nextClock = (): ReturnType<typeof fixedClock> =>
  fixedClock(new Date(NOW.getTime() + (tick += 5)));

interface Answer {
  readonly status: number;
  readonly body: unknown;
}

const caller =
  (db: Executor) =>
  async (path: string, who: SignedInUser | null): Promise<Answer> => {
    const app = createApp(testDependencies({ database: db, clock: nextClock(), composition }));
    const response = await app.handle(
      new Request(`${ORIGIN}${path}`, { headers: who === null ? {} : { cookie: who.cookie } }),
    );
    const text = await response.text();
    return { status: response.status, body: text === '' ? null : (JSON.parse(text) as unknown) };
  };

const refusal = (answer: Answer): unknown => {
  const error = (
    answer.body as { error?: { code?: string; details?: { fields?: Record<string, string> } } }
  ).error;
  return {
    status: answer.status,
    code: error?.code,
    fields: Object.keys(error?.details?.fields ?? {}),
  };
};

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
    .values({ name: 'Overview', slug: aUniqueSlug('ov') })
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

const overviewPath = (workspace: Workspace, today: string = TODAY): string =>
  `/api/workspaces/${workspace.id}/project-overview?today=${today}`;

interface Shape {
  readonly projectId: string;
  readonly stageType: string;
  readonly taskType: string;
  readonly open: string;
  readonly done: string;
}

/** A project with a container type (Stage) and a plain one (Task), an open status and a done one, written by hand. */
const aProject = async (
  db: Executor,
  workspace: Workspace,
  name: string,
  more: { readonly dueOn?: string; readonly archived?: true; readonly leadId?: string } = {},
): Promise<Shape> => {
  const now = nextClock().now();
  const projectId = messageId(now);
  await db
    .insertInto('projects')
    .values({
      id: projectId,
      workspace_id: workspace.id,
      name,
      key: `K${projectId.slice(-9).toUpperCase()}`,
      lead_id: more.leadId ?? null,
      due_on: more.dueOn ?? null,
      archived_at: more.archived === true ? now : null,
    })
    .execute();
  const owned = { workspace_id: workspace.id, project_id: projectId };
  const shape = {
    projectId,
    stageType: messageId(nextClock().now()),
    taskType: messageId(nextClock().now()),
    open: messageId(nextClock().now()),
    done: messageId(nextClock().now()),
  };
  await db
    .insertInto('project_types')
    .values([
      { ...owned, id: shape.stageType, name: 'Stage', position: 0, glyph: 'stage', contains: true },
      { ...owned, id: shape.taskType, name: 'Task', position: 1, glyph: 'task', contains: false },
    ])
    .execute();
  await db
    .insertInto('project_statuses')
    .values([
      { ...owned, id: shape.open, name: 'To do', position: 0, category: 'open' },
      { ...owned, id: shape.done, name: 'Done', position: 1, category: 'done' },
    ])
    .execute();
  return shape;
};

interface ItemSpec {
  readonly title?: string;
  readonly stage?: true;
  readonly done?: true;
  readonly dueOn?: string;
  readonly parentId?: string;
  /** Under a parent: 2 under a stage (the default), 3 under a stage's task. */
  readonly level?: 2 | 3;
  readonly assigneeId?: string;
  readonly estimateMinutes?: number;
  readonly remainingMinutes?: number;
}

/** An item of the project, written by hand; one made later than the last, so stages tie on their date by creation. */
const anItem = async (
  db: Executor,
  workspace: Workspace,
  shape: Shape,
  spec: ItemSpec = {},
): Promise<string> => {
  const now = nextClock().now();
  const id = messageId(now);
  const { last_item_number: number } = await db
    .updateTable('projects')
    .set((builder) => ({ last_item_number: builder('last_item_number', '+', 1) }))
    .where('id', '=', shape.projectId)
    .returning('last_item_number')
    .executeTakeFirstOrThrow();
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
      status_id: spec.done === true ? shape.done : shape.open,
      state: spec.done === true ? 'done' : 'open',
      due_on: spec.dueOn ?? null,
      parent_id: spec.parentId ?? null,
      depth: spec.parentId === undefined ? 1 : (spec.level ?? 2),
      parent_depth: spec.parentId === undefined ? null : (spec.level ?? 2) - 1,
      assignee_id: spec.assigneeId ?? null,
      estimate_minutes: spec.estimateMinutes ?? null,
      remaining_minutes: spec.remainingMinutes ?? null,
      created_at: now,
      completed_at: spec.done === true ? now : null,
    })
    .execute();
  return id;
};

/** An item in no project, as every migrated issue is. */
const aLooseItem = async (
  db: Executor,
  workspace: Workspace,
  spec: { readonly done?: true; readonly assigneeId?: string } = {},
): Promise<void> => {
  await db
    .insertInto('work_items')
    .values({
      id: messageId(nextClock().now()),
      workspace_id: workspace.id,
      title: 'A migrated issue',
      state: spec.done === true ? 'done' : 'open',
      assignee_id: spec.assigneeId ?? null,
    })
    .execute();
};

/**
 * What `projectHealth` reads of each project in use, folded here from the items read one by one, the days read by the
 * database itself: not the overview's grouped statements, so the comparison below is with another reading of the same rows.
 */
const factsFromTheRows = async (
  db: Executor,
  workspaceId: string,
): Promise<
  ReadonlyMap<
    string,
    { readonly row: { name: string; leadId: string | null }; readonly facts: ProjectFacts }
  >
> => {
  const every = await db
    .selectFrom('projects')
    .select([
      'id',
      'name',
      'lead_id',
      'archived_at',
      sql<string | null>`to_char(due_on, 'YYYY-MM-DD')`.as('due'),
    ])
    .where('workspace_id', '=', workspaceId)
    .execute();
  const projects = every.filter((project) => project.archived_at === null);
  // Every item of the workspace, those in no project too: a blocker may be one.
  const items = await db
    .selectFrom('work_items')
    .leftJoin('project_types', 'project_types.id', 'work_items.type_id')
    .select([
      'work_items.id',
      'work_items.project_id',
      'work_items.parent_id',
      'work_items.title',
      'work_items.number',
      'work_items.state',
      'work_items.created_at',
      'work_items.completed_at',
      'work_items.estimate_minutes',
      'work_items.remaining_minutes',
      'work_items.assignee_id',
      sql<boolean>`coalesce(project_types.contains, false)`.as('contains'),
      sql<string | null>`to_char(work_items.due_on, 'YYYY-MM-DD')`.as('due'),
    ])
    .where('work_items.workspace_id', '=', workspaceId)
    .execute();
  const links = await db
    .selectFrom('work_item_links')
    .select(['source_id', 'target_id'])
    .where('workspace_id', '=', workspaceId)
    .where('kind', '=', 'blocks')
    .execute();
  const itemById = new Map(items.map((item) => [item.id, item]));
  const projectById = new Map(every.map((project) => [project.id, project]));
  const nodeOf = (item: (typeof items)[number]): WorkNode => ({
    id: item.id,
    parentId: item.parent_id,
    container: item.contains,
    state: item.state,
    estimateMinutes: item.estimate_minutes,
    remainingMinutes: item.remaining_minutes,
    assigneeId: item.assignee_id,
  });
  const stepOf = (item: (typeof items)[number]): BlockerStep => {
    const project = item.project_id === null ? undefined : projectById.get(item.project_id);
    return {
      id: item.id,
      title: item.title,
      projectId: item.project_id,
      projectName: project?.name ?? null,
      projectArchived: project !== undefined && project.archived_at !== null,
      dueOn: item.due,
    };
  };
  const facts = new Map<
    string,
    { row: { name: string; leadId: string | null }; facts: ProjectFacts }
  >();
  for (const project of projects) {
    const own = items.filter((item) => item.project_id === project.id);
    const open = own.filter((item) => item.state === 'open');
    const perDate = new Map<string, number>();
    for (const item of open)
      if (!item.contains && item.due !== null)
        perDate.set(item.due, (perDate.get(item.due) ?? 0) + 1);
    const openTaskDueDates: DatedCount[] = [...perDate].map(([dueOn, count]) => ({ dueOn, count }));
    const openStages: StageFacts[] = open
      .filter((item) => item.contains)
      .map((stage) => ({
        id: stage.id,
        number: stage.number ?? 0,
        title: stage.title,
        dueOn: stage.due,
        createdAt: stage.created_at.toISOString(),
        openChildren: open.filter(
          (item) =>
            item.parent_id === stage.id ||
            own.find((parent) => parent.id === item.parent_id)?.parent_id === stage.id,
        ).length,
        work: workLeft(
          own
            .filter(
              (item) =>
                item.parent_id === stage.id ||
                own.find((parent) => parent.id === item.parent_id)?.parent_id === stage.id,
            )
            .map(nodeOf),
        ),
      }));
    // Its open items held by an open item of another project, of none, or of an archived one: by link, read one by one.
    const crossing = links.flatMap((link) => {
      const target = itemById.get(link.target_id);
      const blocker = itemById.get(link.source_id);
      if (target === undefined || blocker === undefined) return [];
      if (target.project_id !== project.id || target.state !== 'open' || target.contains) return [];
      if (blocker.state !== 'open' || blocker.project_id === project.id) return [];
      // Only an overdue blocker is named (the read asks of no other).
      if (blocker.due === null || blocker.due >= TODAY) return [];
      return [{ target, blocker }];
    });
    const firstCrossing = crossing.toSorted(
      (a, b) =>
        (a.blocker.due ?? '9999').localeCompare(b.blocker.due ?? '9999') ||
        a.blocker.id.localeCompare(b.blocker.id) ||
        a.target.id.localeCompare(b.target.id),
    )[0];
    const firstOpen = open
      .filter((item) => !item.contains && item.due !== null)
      .sort((a, b) => (a.due ?? '').localeCompare(b.due ?? '') || a.id.localeCompare(b.id))[0];
    const finishes = own
      .map((item) => item.completed_at?.toISOString() ?? null)
      .filter((finish) => finish !== null)
      .sort();
    facts.set(project.id, {
      row: { name: project.name, leadId: project.lead_id },
      facts: {
        dueOn: project.due,
        items: own.length,
        openItems: open.length,
        tasks: own.filter((item) => !item.contains).length,
        openTasks: open.filter((item) => !item.contains).length,
        openTaskDueDates,
        openStages,
        firstOpenTask:
          firstOpen?.due == null ? null : { title: firstOpen.title, dueOn: firstOpen.due },
        lastCompletedAt: finishes[finishes.length - 1] ?? null,
        work: workLeft(own.map(nodeOf)),
        firstCrossProjectBlocker:
          firstCrossing === undefined
            ? null
            : {
                item: { id: firstCrossing.target.id, title: firstCrossing.target.title },
                blocker: stepOf(firstCrossing.blocker),
              },
        blockedBy: [],
      },
    });
  }
  return facts;
};

/** The overview's row for a project, as the pure rule says it from the facts the test read. */
const expectedRow = (
  projectId: string,
  from: { readonly row: { name: string; leadId: string | null }; readonly facts: ProjectFacts },
  today: string,
): OverviewRow => {
  const health = projectHealth(from.facts, today);
  return {
    projectId,
    name: from.row.name,
    leadId: from.row.leadId,
    health: health.health,
    reason: health.reason,
    stage: health.currentStage?.title ?? null,
    stageDueOn: health.currentStage?.dueOn ?? null,
    dueOn: from.facts.dueOn,
    date: health.date,
    daysOver: health.daysOver,
    openItems: health.openItems,
    overdueItems: health.overdueItems,
    totalItems: from.facts.tasks,
    doneItems: from.facts.tasks - from.facts.openTasks,
    containerItems: from.facts.items - from.facts.tasks,
    finishedAt: health.finishedAt,
  };
};

/** One project of each health, and the reasons between them. */
type Portfolio = Readonly<
  Record<
    | 'lateByStage'
    | 'lateByDate'
    | 'riskByItems'
    | 'stageSoon'
    | 'projectSoon'
    | 'dueToday'
    | 'done'
    | 'empty',
    Shape
  >
>;

const aPortfolio = async (db: Executor, w: Workspace): Promise<Portfolio> => {
  const ada = person(w, 'ada');
  const lateByStage = await aProject(db, w, 'Customer A rollout', { leadId: ada.userId });
  const trial = await anItem(db, w, lateByStage, {
    title: 'Trial',
    stage: true,
    dueOn: '2026-09-01',
  });
  await anItem(db, w, lateByStage, { parentId: trial });
  await anItem(db, w, lateByStage, { title: 'Handover', stage: true, dueOn: '2026-10-01' });

  const lateByDate = await aProject(db, w, 'Office move', { dueOn: '2026-09-05' });
  await anItem(db, w, lateByDate, { dueOn: '2026-12-01' });

  const riskByItems = await aProject(db, w, 'Customer C launch');
  const prepare = await anItem(db, w, riskByItems, {
    title: 'Prepare',
    stage: true,
    dueOn: '2026-12-20',
  });
  await anItem(db, w, riskByItems, { parentId: prepare, dueOn: '2026-09-08' });
  await anItem(db, w, riskByItems, { parentId: prepare, dueOn: '2026-09-08' });
  await anItem(db, w, riskByItems, { dueOn: '2026-09-02', done: true });
  await anItem(db, w, riskByItems, { title: 'Depo B sayım listesi', dueOn: '2026-09-02' });

  const stageSoon = await aProject(db, w, 'Milestone three');
  const milestone = await anItem(db, w, stageSoon, {
    title: 'Milestone 3',
    stage: true,
    dueOn: '2026-09-13',
  });
  // Its open work at both levels below it counts (D-366): a task, and the task's open sub-task.
  const milestoneTask = await anItem(db, w, stageSoon, { parentId: milestone });
  await anItem(db, w, stageSoon, { parentId: milestoneTask, level: 3 });

  const projectSoon = await aProject(db, w, 'Fair stand', { dueOn: '2026-09-16' });
  await anItem(db, w, projectSoon);

  // Due on the viewer's day: not overdue there, overdue for a viewer already on the next one.
  const dueToday = await aProject(db, w, 'Customer B onboarding');
  await anItem(db, w, dueToday, { title: 'Plan', stage: true, dueOn: '2026-12-13' });
  await anItem(db, w, dueToday, { dueOn: TODAY });

  const done = await aProject(db, w, 'Closed out');
  await anItem(db, w, done, { done: true });
  await anItem(db, w, done, { stage: true, done: true });

  const empty = await aProject(db, w, 'Empty');
  return { lateByStage, lateByDate, riskByItems, stageSoon, projectSoon, dueToday, done, empty };
};

describe('integration: the overview', () => {
  test('every project in use with the health projectHealth gives the facts the rows hold, in the overview’s order', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner', bob: 'member' });
      const p = await aPortfolio(db, w);
      const answer = await call(overviewPath(w), person(w, 'bob'));
      expect(answer.status).toBe(200);
      expect(Value.Check(ProjectOverview, answer.body)).toBe(true);
      const overview = answer.body as ProjectOverview;

      const facts = await factsFromTheRows(db, w.id);
      expect([...overview.rows].sort((a, b) => a.projectId.localeCompare(b.projectId))).toEqual(
        [...facts]
          .map(([id, from]) => expectedRow(id, from, TODAY))
          .sort((a, b) => a.projectId.localeCompare(b.projectId)),
      );

      // And by hand, so the rule is seen to have been fed what the rows say.
      const rowOf = (projectId: string): OverviewRow | undefined =>
        overview.rows.find((row) => row.projectId === projectId);
      expect(rowOf(p.lateByStage.projectId)).toEqual({
        projectId: p.lateByStage.projectId,
        name: 'Customer A rollout',
        leadId: person(w, 'ada').userId,
        health: 'late',
        reason: { code: 'stage_overdue', stage: 'Trial', date: '2026-09-01', open: 1 },
        stage: 'Trial',
        stageDueOn: '2026-09-01',
        dueOn: null,
        date: '2026-09-01',
        daysOver: 8,
        // Work is what holds no others: the stages Trial and Handover are not counted, the task under Trial is.
        openItems: 1,
        overdueItems: 0,
        totalItems: 1,
        doneItems: 0,
        containerItems: 2,
        finishedAt: null,
      });
      expect(rowOf(p.lateByDate.projectId)).toMatchObject({
        health: 'late',
        reason: { code: 'project_overdue', date: '2026-09-05' },
        stage: null,
        daysOver: 4,
      });
      expect(rowOf(p.riskByItems.projectId)).toMatchObject({
        health: 'at_risk',
        // The overdue item due first is named, with its date; the done one due that day is not.
        reason: {
          code: 'items_overdue',
          count: 3,
          title: 'Depo B sayım listesi',
          date: '2026-09-02',
        },
        stage: 'Prepare',
        date: '2026-12-20',
        openItems: 3,
        overdueItems: 3,
        totalItems: 4,
        doneItems: 1,
      });
      expect(rowOf(p.stageSoon.projectId)).toMatchObject({
        health: 'at_risk',
        reason: { code: 'stage_due_soon', stage: 'Milestone 3', days: 4, open: 2 },
      });
      expect(rowOf(p.projectSoon.projectId)).toMatchObject({
        health: 'at_risk',
        reason: { code: 'project_due_soon', days: 7, open: 1 },
      });
      expect(rowOf(p.dueToday.projectId)).toMatchObject({
        health: 'on_track',
        reason: null,
        overdueItems: 0,
      });
      // Finished when its last item was: the later of its two.
      const finishes = await db
        .selectFrom('work_items')
        .select('completed_at')
        .where('project_id', '=', p.done.projectId)
        .orderBy('completed_at', 'desc')
        .execute();
      expect(rowOf(p.done.projectId)).toMatchObject({
        health: 'done',
        reason: { code: 'all_done' },
        daysOver: null,
        openItems: 0,
        totalItems: 1,
        doneItems: 1,
        finishedAt: finishes[0]?.completed_at?.toISOString(),
      });
      // An empty project is told from a finished one by its count.
      expect(rowOf(p.empty.projectId)).toMatchObject({
        health: 'on_track',
        openItems: 0,
        date: null,
        totalItems: 0,
        doneItems: 0,
        finishedAt: null,
      });

      expect(overview.rows.map((row) => row.name)).toEqual([
        'Customer A rollout',
        'Office move',
        'Milestone three',
        'Fair stand',
        'Customer C launch',
        'Customer B onboarding',
        'Empty',
        'Closed out',
      ]);
    });
  });

  test('a project’s own due date is its row’s, apart from the date of the stage that set its health, as the database holds both', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner' });
      const contracts = await aProject(db, w, 'Supplier contracts', { dueOn: '2027-01-14' });
      await anItem(db, w, contracts, { title: 'Legal approval', stage: true, dueOn: '2026-09-11' });
      const answer = await call(overviewPath(w), person(w, 'ada'));
      expect(Value.Check(ProjectOverview, answer.body)).toBe(true);
      const row = (answer.body as ProjectOverview).rows[0];
      const stored = await db
        .selectFrom('projects')
        .select(sql<string>`due_on::text`.as('dueOn'))
        .where('id', '=', contracts.projectId)
        .executeTakeFirstOrThrow();
      const stage = await db
        .selectFrom('work_items')
        .select(sql<string>`due_on::text`.as('dueOn'))
        .where('project_id', '=', contracts.projectId)
        .where('title', '=', 'Legal approval')
        .executeTakeFirstOrThrow();
      expect(row).toMatchObject({
        health: 'at_risk',
        stage: 'Legal approval',
        dueOn: stored.dueOn,
        stageDueOn: stage.dueOn,
        date: stage.dueOn,
      });
      expect(row?.dueOn).toBe('2027-01-14');
      expect(row?.stageDueOn).toBe('2026-09-11');
    });
  });

  test('follows the viewer’s date: a day ahead of the server, what fell due today is overdue; two days ahead is refused', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner' });
      const ada = person(w, 'ada');
      const p = await aPortfolio(db, w);
      const tomorrow = '2026-09-10';
      const answer = await call(overviewPath(w, tomorrow), ada);
      expect(answer.status).toBe(200);
      const overview = answer.body as ProjectOverview;
      const facts = await factsFromTheRows(db, w.id);
      for (const row of overview.rows) {
        const from = facts.get(row.projectId);
        if (from === undefined) throw new Error('a project the rows do not hold');
        expect(row).toEqual(expectedRow(row.projectId, from, tomorrow));
      }
      expect(overview.rows.find((row) => row.projectId === p.dueToday.projectId)).toMatchObject({
        health: 'at_risk',
        reason: { code: 'items_overdue', count: 1 },
        overdueItems: 1,
      });
      // A day behind (Honolulu, before the server's midnight in UTC) is still a day the server takes.
      expect((await call(overviewPath(w, '2026-09-08'), ada)).status).toBe(200);
      for (const far of ['2026-09-11', '2026-09-07', '2026-02-30', 'tomorrow'])
        expect(refusal(await call(overviewPath(w, far), ada))).toEqual({
          status: 400,
          code: 'VALIDATION_FAILED',
          fields: ['today'],
        });
      expect(refusal(await call(`/api/workspaces/${w.id}/project-overview`, ada))).toEqual({
        status: 400,
        code: 'VALIDATION_FAILED',
        fields: ['today'],
      });
      expect(refusal(await call(`${overviewPath(w)}&limit=5`, ada))).toMatchObject({
        status: 400,
        fields: ['limit'],
      });
    });
  });

  test('an archived project is absent, and its items count nowhere: not in My work, not as no project', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner', bob: 'member' });
      const bob = person(w, 'bob');
      const archived = await aProject(db, w, 'Put away', { archived: true, dueOn: '2026-01-01' });
      await anItem(db, w, archived, { assigneeId: bob.userId, dueOn: '2026-01-01' });
      await anItem(db, w, archived, { stage: true, assigneeId: bob.userId });
      const inUse = await aProject(db, w, 'In use');
      await anItem(db, w, inUse, { assigneeId: bob.userId });
      await anItem(db, w, inUse, { assigneeId: bob.userId, done: true });
      await anItem(db, w, inUse, { assigneeId: person(w, 'ada').userId });
      await aLooseItem(db, w, { assigneeId: bob.userId });
      await aLooseItem(db, w, { assigneeId: bob.userId, done: true });
      const answer = await call(overviewPath(w), bob);
      expect(answer.status).toBe(200);
      const overview = answer.body as ProjectOverview;
      expect(overview.rows.map((row) => row.projectId)).toEqual([inUse.projectId]);
      expect(overview.rows[0]).toMatchObject({ health: 'on_track', openItems: 2 });
      // Bob's open items: one in the project in use and one in none; the done one and the archived project's are not.
      expect(overview.myOpenCount).toBe(2);
      // Every item in no project, the done one too: the No project list's length.
      expect(overview.noProjectCount).toBe(2);
      // Ada's own count is hers.
      expect(
        ((await call(overviewPath(w), person(w, 'ada'))).body as ProjectOverview).myOpenCount,
      ).toBe(1);
      // Its key is still held, so a new project's dialog never offers it (G0 minor 6).
      const keys = await db
        .selectFrom('projects')
        .select('key')
        .where('workspace_id', '=', w.id)
        .orderBy('key')
        .execute();
      expect(overview.takenKeys).toEqual(keys.map((row) => row.key));
      expect(overview.takenKeys).toHaveLength(2);
    });
  });

  test('one count of work everywhere: tasks and sub-tasks, never a stage, in the row, the project’s counts and My work, as SQL counts them', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner', bob: 'member' });
      const bob = person(w, 'bob');
      // The İzmir shape: three stages, one of them done, and seven tasks, three of them done.
      const izmir = await aProject(db, w, 'İzmir');
      const plan = await anItem(db, w, izmir, { title: 'Planlama', stage: true, done: true });
      const venue = await anItem(db, w, izmir, {
        title: 'Salon',
        stage: true,
        assigneeId: bob.userId,
      });
      await anItem(db, w, izmir, { title: 'Teslim', stage: true });
      await anItem(db, w, izmir, { parentId: plan, done: true });
      await anItem(db, w, izmir, { parentId: plan, done: true });
      const task = await anItem(db, w, izmir, { parentId: venue, assigneeId: bob.userId });
      await anItem(db, w, izmir, { parentId: task, level: 3 });
      await anItem(db, w, izmir, { parentId: task, level: 3, done: true });
      await anItem(db, w, izmir, { parentId: venue });
      await anItem(db, w, izmir);
      // Staged delivery as it is made: five open stages and no task yet.
      const staged = await aProject(db, w, 'Müşteri kurulumu');
      for (const title of ['Planlama', 'Hazırlık', 'Deneme', 'Onay', 'Teslim'])
        await anItem(db, w, staged, { title, stage: true });

      const { rows: counted } = await sql<{ project_id: string; total: number; open: number }>`
        select work_items.project_id, count(*)::int as total,
               (count(*) filter (where work_items.state = 'open'))::int as open
        from work_items join project_types on project_types.id = work_items.type_id
        where work_items.workspace_id = ${w.id} and not project_types.contains
        group by work_items.project_id`.execute(db);
      const sqlOf = (projectId: string): { total: number; open: number } => {
        const row = counted.find((each) => each.project_id === projectId);
        return { total: row?.total ?? 0, open: row?.open ?? 0 };
      };
      expect(sqlOf(izmir.projectId)).toEqual({ total: 7, open: 4 });
      expect(sqlOf(staged.projectId)).toEqual({ total: 0, open: 0 });

      const overview = (await call(overviewPath(w), bob)).body as ProjectOverview;
      const rowOf = (projectId: string): OverviewRow | undefined =>
        overview.rows.find((row) => row.projectId === projectId);
      expect(rowOf(izmir.projectId)).toMatchObject({ openItems: 4, totalItems: 7, doneItems: 3 });
      // No task yet is not "on track with five open": nothing is counted, and the web says it has no items yet.
      expect(rowOf(staged.projectId)).toMatchObject({
        health: 'on_track',
        reason: null,
        openItems: 0,
        totalItems: 0,
        doneItems: 0,
        containerItems: 5,
        finishedAt: null,
      });
      // Bob holds a stage and a task: his open work is the task.
      expect(overview.myOpenCount).toBe(1);

      for (const [shape, total, open] of [
        [izmir, 7, 4],
        [staged, 0, 0],
      ] as const) {
        const detail = (await call(`/api/workspaces/${w.id}/projects/${shape.projectId}`, bob))
          .body as ProjectDetail;
        expect(detail.itemCounts).toEqual({ total, open, done: total - open, finishedAt: null });
      }
    });
  });

  test('a workspace whose only items are migrated issues in no project answers no rows and their count', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner' });
      await aLooseItem(db, w);
      await aLooseItem(db, w);
      await aLooseItem(db, w, { done: true });
      expect(await call(overviewPath(w), person(w, 'ada'))).toEqual({
        status: 200,
        body: { rows: [], noProjectCount: 3, myOpenCount: 0, people: [], takenKeys: [] },
      });
      const bare = await aWorkspace(db, { bea: 'owner' });
      expect(await call(overviewPath(bare), person(bare, 'bea'))).toEqual({
        status: 200,
        body: { rows: [], noProjectCount: 0, myOpenCount: 0, people: [], takenKeys: [] },
      });
    });
  });

  test('another workspace’s projects are not in it, a stranger is told the workspace is not there, and nobody signed in is 401', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner' });
      const other = await aWorkspace(db, { olga: 'owner' });
      const theirs = await aProject(db, other, 'Theirs');
      await anItem(db, other, theirs);
      await aLooseItem(db, other, { assigneeId: person(other, 'olga').userId });
      expect((await call(overviewPath(w), person(w, 'ada'))).body).toEqual({
        rows: [],
        noProjectCount: 0,
        myOpenCount: 0,
        people: [],
        takenKeys: [],
      });
      expect(refusal(await call(overviewPath(w), person(other, 'olga')))).toEqual({
        status: 404,
        code: 'WORKSPACE_NOT_FOUND',
        fields: [],
      });
      expect((await call(overviewPath(w), null)).status).toBe(401);
    });
  });

  test(`${String(PROJECTS_PER_WORKSPACE_MAX)} projects answer in one response, in the statements five take`, async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner' });
      const ada = person(w, 'ada');
      const small = await aWorkspace(db, { sam: 'owner' });
      for (let n = 0; n < 5; n += 1) {
        const shape = await aProject(db, small, `Small ${String(n)}`);
        await anItem(db, small, shape, { stage: true, dueOn: '2026-09-20' });
        await anItem(db, small, shape, { dueOn: '2026-09-01' });
      }
      // Each project with a type of each kind, an open status, and three open items: a stage and two dated tasks.
      await sql`
        with made as (
          insert into projects (id, workspace_id, name, key, last_item_number, due_on)
          select gen_random_uuid(), ${w.id}, 'Project ' || n, 'P' || n, 3, date '2026-09-01' + n
          from generate_series(1, ${PROJECTS_PER_WORKSPACE_MAX}) as n
          returning id, workspace_id
        ), types as (
          insert into project_types (id, workspace_id, project_id, name, position, glyph, contains)
          select gen_random_uuid(), workspace_id, id, kind.name, kind.position, kind.glyph, kind.contains
          from made, (values ('Stage', 0, 'stage', true), ('Task', 1, 'task', false)) as kind(name, position, glyph, contains)
          returning id, project_id, contains
        ), statuses as (
          insert into project_statuses (id, workspace_id, project_id, name, position, category)
          select gen_random_uuid(), workspace_id, id, 'To do', 0, 'open' from made
          returning id, project_id
        )
        insert into work_items (id, workspace_id, title, project_id, type_id, status_id, state, due_on, number, rank)
        select gen_random_uuid(), ${w.id}, 'Item ' || copy, types.project_id, types.id, statuses.id, 'open',
               date '2026-09-05' + copy, copy + case when types.contains then 2 else 0 end, 'V'
        from types join statuses using (project_id), generate_series(1, 2) as copy
        where not types.contains or copy = 1`.execute(db);
      // Planned on statistics that never saw these rows, the overview joins them once a row (#1710).
      await analyzed(db, ['projects', 'project_types', 'project_statuses', 'work_items']);

      const answer = await call(overviewPath(w), ada);
      expect(answer.status).toBe(200);
      expect(Value.Check(ProjectOverview, answer.body)).toBe(true);
      const overview = answer.body as ProjectOverview;
      expect(overview.rows).toHaveLength(PROJECTS_PER_WORKSPACE_MAX);
      expect(new Set(overview.rows.map((row) => row.projectId)).size).toBe(
        PROJECTS_PER_WORKSPACE_MAX,
      );
      // Two open tasks each: the stage holds work and is none.
      expect(overview.rows.reduce((sum, row) => sum + row.openItems, 0)).toBe(
        2 * PROJECTS_PER_WORKSPACE_MAX,
      );

      // No statement per project: as many for five hundred as for five.
      const statementsFor = async (
        workspaceId: string,
        userId: string,
        depth: 'health' | 'cause' = 'health',
      ): Promise<number> => {
        let statements = 0;
        const counted = db.withPlugin({
          transformQuery: (args) => args.node,
          transformResult: (args) => {
            statements += 1;
            return Promise.resolve(args.result);
          },
        });
        const context = await requireWorkspaceMembership(db, userId, workspaceId);
        await overviewOf(counted, context, TODAY, depth);
        return statements;
      };
      const forFive = await statementsFor(small.id, person(small, 'sam').userId);
      expect(await statementsFor(w.id, ada.userId)).toBe(forFive);
      // The projects, the items counted, the open stages, the open work under each branch's top, the open item due first in
      // each project, the work left, the blocker due first of the items held across projects, the work with no estimate where
      // short of time is said, the reader’s language and the sidebar’s counts (design §6.15's first depth).
      expect(forFive).toBe(10);
      // And the chains: the items chosen, then a statement a step, whatever the number of projects.
      const causesForFive = await statementsFor(small.id, person(small, 'sam').userId, 'cause');
      expect(await statementsFor(w.id, ada.userId, 'cause')).toBe(causesForFive);
      expect(causesForFive).toBe(10 + 1 + BLOCKER_CHAIN_MAX);
    });
  });
});

/** A call that sends headers and reads the validator back. */
const conditional =
  (db: Executor) =>
  async (
    path: string,
    who: SignedInUser,
    held?: string,
  ): Promise<Answer & { readonly etag: string | null; readonly cache: string | null }> => {
    const app = createApp(testDependencies({ database: db, clock: nextClock(), composition }));
    const response = await app.handle(
      new Request(`${ORIGIN}${path}`, {
        headers: { cookie: who.cookie, ...(held === undefined ? {} : { 'if-none-match': held }) },
      }),
    );
    const text = await response.text();
    return {
      status: response.status,
      body: text === '' ? null : (JSON.parse(text) as unknown),
      etag: response.headers.get('etag'),
      cache: response.headers.get('cache-control'),
    };
  };

const causePath = (workspace: Workspace, today: string = TODAY): string =>
  `${overviewPath(workspace, today)}&detail=cause`;

/** A `blocks` link: `source` blocks `target`. */
const aLink = async (
  db: Executor,
  workspace: Workspace,
  source: string,
  target: string,
): Promise<void> => {
  await db
    .insertInto('work_item_links')
    .values({
      id: messageId(nextClock().now()),
      workspace_id: workspace.id,
      kind: 'blocks',
      source_id: source,
      target_id: target,
    })
    .execute();
};

/** An open item in no project, with a title and a date. */
const aLooseBlocker = async (
  db: Executor,
  workspace: Workspace,
  title: string,
  dueOn: string,
): Promise<string> => {
  const id = messageId(nextClock().now());
  await db
    .insertInto('work_items')
    .values({ id, workspace_id: workspace.id, title, state: 'open', due_on: dueOn })
    .execute();
  return id;
};

/**
 * Plan G5's world, on Wednesday the 9th: Northwind's *Data import* waits on Security review's *API credentials*, five days late,
 * and *Go-live rehearsal* on *Data import*; Fit-out's two items wait on an item of no project and on one of an archived project;
 * Mobile app's stage Beta holds 62 h for one person, due Tuesday (five working days); Website's *Content* waits on Photo shoot's
 * *Brand photography*, due in four days (On track); Kitchen's *Install* waits on its own overdue *Survey*.
 */
const aWorldOfCauses = async (
  db: Executor,
  w: Workspace,
): Promise<{ readonly content: string; readonly survey: string }> => {
  const ada = person(w, 'ada');
  const security = await aProject(db, w, 'Security review', { dueOn: '2026-12-01' });
  const credentials = await anItem(db, w, security, {
    title: 'API credentials',
    dueOn: '2026-09-04',
  });
  const northwind = await aProject(db, w, 'Northwind onboarding', { dueOn: '2026-12-01' });
  const dataImport = await anItem(db, w, northwind, { title: 'Data import', dueOn: '2026-11-01' });
  // Due before Data import, so of the two chains that end at API credentials, its own (one step longer) is the one named.
  const rehearsal = await anItem(db, w, northwind, {
    title: 'Go-live rehearsal',
    dueOn: '2026-10-15',
  });
  await aLink(db, w, credentials, dataImport);
  await aLink(db, w, dataImport, rehearsal);

  const fitOut = await aProject(db, w, 'Fit-out', { dueOn: '2026-12-01' });
  const insurance = await aLooseBlocker(db, w, 'Insurance', '2026-09-08');
  const shelf = await aProject(db, w, 'Iğdır', { archived: true });
  const permit = await anItem(db, w, shelf, { title: 'Permit', dueOn: '2026-09-07' });
  const floor = await anItem(db, w, fitOut, { title: 'Floor' });
  const lights = await anItem(db, w, fitOut, { title: 'Lights' });
  await aLink(db, w, insurance, floor);
  await aLink(db, w, permit, lights);
  // Held by an item of no project alone.
  const lease = await aProject(db, w, 'Lease', { dueOn: '2026-12-01' });
  const signing = await anItem(db, w, lease, { title: 'Signing' });
  await aLink(db, w, await aLooseBlocker(db, w, 'Guarantor letter', '2026-09-06'), signing);

  const mobile = await aProject(db, w, 'Mobile app', { dueOn: '2026-12-01' });
  const beta = await anItem(db, w, mobile, { title: 'Beta', stage: true, dueOn: '2026-09-15' });
  // A 40 h guess over 38 h of sub-tasks counts 38 h; 24 h beside it; one item with no estimate.
  const login = await anItem(db, w, mobile, {
    parentId: beta,
    estimateMinutes: 40 * 60,
    assigneeId: ada.userId,
  });
  await anItem(db, w, mobile, {
    parentId: login,
    level: 3,
    estimateMinutes: 20 * 60,
    assigneeId: ada.userId,
  });
  await anItem(db, w, mobile, {
    parentId: login,
    level: 3,
    estimateMinutes: 18 * 60,
    assigneeId: ada.userId,
  });
  await anItem(db, w, mobile, { parentId: beta, estimateMinutes: 24 * 60, assigneeId: ada.userId });
  await anItem(db, w, mobile, { parentId: beta });

  const photo = await aProject(db, w, 'Photo shoot', { dueOn: '2026-12-01' });
  const brand = await anItem(db, w, photo, { title: 'Brand photography', dueOn: '2026-09-13' });
  const website = await aProject(db, w, 'Website', { dueOn: '2026-12-01' });
  const content = await anItem(db, w, website, { title: 'Content', dueOn: '2026-10-01' });
  await aLink(db, w, brand, content);

  const kitchen = await aProject(db, w, 'Kitchen', { dueOn: '2026-12-01' });
  const survey = await anItem(db, w, kitchen, { title: 'Survey', dueOn: '2026-09-02' });
  const install = await anItem(db, w, kitchen, { title: 'Install', dueOn: '2026-10-01' });
  await aLink(db, w, survey, install);
  return { content, survey };
};

const rowNamed = (overview: ProjectOverview, name: string): OverviewRow => {
  const found = overview.rows.find((row) => row.name === name);
  if (found === undefined) throw new Error(`no row ${name}`);
  return found;
};

describe('integration: health says why (plan G5, design §6.15)', () => {
  test('a late blocker of another project, of no project or of an archived one makes a project at risk by name; one of its own is an overdue item with its chain', async () => {
    await withRollback(async (db) => {
      const w = await aWorkspace(db, { ada: 'owner' });
      await aWorldOfCauses(db, w);
      const answer = await caller(db)(causePath(w), person(w, 'ada'));
      expect(answer.status).toBe(200);
      expect(Value.Check(ProjectOverview, answer.body)).toBe(true);
      const overview = answer.body as ProjectOverview;
      expect(rowNamed(overview, 'Northwind onboarding')).toMatchObject({
        health: 'at_risk',
        reason: {
          code: 'blocked_by_late',
          item: 'Data import',
          blocker: 'API credentials',
          project: 'Security review',
          archived: false,
          days: 5,
        },
      });
      // Its two blocked items end at API credentials; Go-live rehearsal, due first, by way of Data import.
      expect(rowNamed(overview, 'Northwind onboarding').cause).toMatchObject({
        item: { title: 'Go-live rehearsal' },
        blocker: { title: 'API credentials', projectName: 'Security review', dueOn: '2026-09-04' },
        via: 1,
        daysLate: 5,
      });
      // The archived project's Permit (two days late) is due before the loose Insurance (one day).
      expect(rowNamed(overview, 'Fit-out').reason).toEqual({
        code: 'blocked_by_late',
        item: 'Lights',
        blocker: 'Permit',
        project: 'Iğdır',
        archived: true,
        days: 2,
      });
      expect(rowNamed(overview, 'Lease').reason).toEqual({
        code: 'blocked_by_late',
        item: 'Signing',
        blocker: 'Guarantor letter',
        project: null,
        archived: false,
        days: 3,
      });
      expect(rowNamed(overview, 'Kitchen').reason?.code).toBe('items_overdue');
      expect(rowNamed(overview, 'Kitchen').cause).toMatchObject({
        item: { title: 'Install' },
        blocker: { title: 'Survey', projectName: 'Kitchen' },
        via: 0,
        daysLate: 7,
      });
      // On track, waiting on a blocker not yet late.
      expect(rowNamed(overview, 'Website')).toMatchObject({
        health: 'on_track',
        reason: null,
        cause: {
          item: { title: 'Content' },
          blocker: { title: 'Brand photography', projectName: 'Photo shoot', dueOn: '2026-09-13' },
          via: 0,
          daysLate: -4,
        },
      });
      expect(rowNamed(overview, 'Photo shoot').cause).toBeNull();
    });
  });

  test('a stage waiting on another project’s late item, or on the stage before it, is not work: no reason and no cause names it', async () => {
    await withRollback(async (db) => {
      const w = await aWorkspace(db, { ada: 'owner' });
      const other = await aProject(db, w, 'Supplier', { dueOn: '2026-12-01' });
      const late = await anItem(db, w, other, { title: 'Contract', dueOn: '2026-09-01' });
      const staged = await aProject(db, w, 'Staged', { dueOn: '2026-12-01' });
      const plan = await anItem(db, w, staged, { title: 'Plan', stage: true, dueOn: '2026-11-01' });
      const build = await anItem(db, w, staged, {
        title: 'Build',
        stage: true,
        dueOn: '2026-11-20',
      });
      await aLink(db, w, late, build);
      await aLink(db, w, plan, build);
      const overview = (await caller(db)(causePath(w), person(w, 'ada'))).body as ProjectOverview;
      expect(rowNamed(overview, 'Staged')).toMatchObject({
        health: 'on_track',
        reason: null,
        cause: null,
      });
    });
  });

  test('short of time from the estimates written: the parent’s own guess never added, the item with none said', async () => {
    await withRollback(async (db) => {
      const w = await aWorkspace(db, { ada: 'owner' });
      await aWorldOfCauses(db, w);
      const overview = (await caller(db)(overviewPath(w), person(w, 'ada')))
        .body as ProjectOverview;
      expect(rowNamed(overview, 'Mobile app').reason).toEqual({
        code: 'short_of_time',
        scope: 'stage',
        stage: 'Beta',
        needMinutes: 62 * 60,
        haveMinutes: 40 * 60,
        unestimated: 1,
      });
    });
  });

  test('every row is the health projectHealth gives the facts read one by one, at both depths, and only the second carries the cause', async () => {
    await withRollback(async (db) => {
      const w = await aWorkspace(db, { ada: 'owner' });
      await aPortfolio(db, w);
      await aWorldOfCauses(db, w);
      const ada = person(w, 'ada');
      const shallow = (await caller(db)(overviewPath(w), ada)).body as ProjectOverview;
      const deep = (await caller(db)(causePath(w), ada)).body as ProjectOverview;
      const facts = await factsFromTheRows(db, w.id);
      for (const row of shallow.rows) {
        const from = facts.get(row.projectId);
        if (from === undefined) throw new Error(`no facts for ${row.name}`);
        expect(row).toEqual(expectedRow(row.projectId, from, TODAY));
        expect('cause' in row).toBe(false);
      }
      // `toEqual` passes over a field that is undefined: the rows less their cause.
      expect(deep.rows.map((row) => ({ ...row, cause: undefined }))).toEqual(
        shallow.rows.map((row) => ({ ...row, cause: undefined })),
      );
      expect(deep.rows.every((row) => 'cause' in row)).toBe(true);
    });
  });

  test('answers 304 while nothing it reads changed; an estimate, a link or another day answers anew; the tag is the viewer’s', async () => {
    await withRollback(async (db) => {
      const w = await aWorkspace(db, { ada: 'owner', ben: 'member' });
      const world = await aWorldOfCauses(db, w);
      const ask = conditional(db);
      const ada = person(w, 'ada');
      const first = await ask(causePath(w), ada);
      expect(first.status).toBe(200);
      expect(first.cache).toBe('private, no-cache');
      const tag = first.etag ?? '';
      expect(tag).toMatch(/^W\/"/);
      expect((await ask(causePath(w), ada, tag)).status).toBe(304);
      // Another depth, another day and another person are other answers.
      expect((await ask(overviewPath(w), ada, tag)).status).toBe(200);
      expect((await ask(causePath(w, '2026-09-10'), ada, tag)).status).toBe(200);
      expect((await ask(causePath(w), person(w, 'ben'), tag)).status).toBe(200);
      await db
        .updateTable('work_items')
        .set({ estimate_minutes: 600 })
        .where('id', '=', world.content)
        .execute();
      const estimated = await ask(causePath(w), ada, tag);
      expect(estimated.status).toBe(200);
      await aLink(db, w, world.survey, world.content);
      expect((await ask(causePath(w), ada, estimated.etag ?? '')).status).toBe(200);
    });
  });

  test(
    'two rows that trade a value are a change the validator sees, each time: projects, items, links and people',
    async () => {
      await withRollback(async (db) => {
        const w = await aWorkspace(db, { ada: 'owner', ben: 'member' });
        const ada = person(w, 'ada');
        const ben = person(w, 'ben');
        const ask = conditional(db);
        const left = await aProject(db, w, 'Left', { dueOn: '2026-12-01' });
        const right = await aProject(db, w, 'Right', { dueOn: '2026-12-02' });
        const items = [
          await anItem(db, w, left, { title: 'One' }),
          await anItem(db, w, left, { title: 'Two' }),
          await anItem(db, w, right, { title: 'Three' }),
          await anItem(db, w, right, { title: 'Four' }),
          await anItem(db, w, right, { title: 'Five' }),
          await anItem(db, w, right, { title: 'Six' }),
        ] as const;
        const link = async (source: string, target: string): Promise<string> => {
          const id = messageId(nextClock().now());
          await db
            .insertInto('work_item_links')
            .values({
              id,
              workspace_id: w.id,
              kind: 'blocks',
              source_id: source,
              target_id: target,
            })
            .execute();
          return id;
        };
        let linkA = '';
        let linkB = '';
        const trades: readonly Trade[] = [
          {
            what: 'project names',
            prepare: async (round): Promise<void> => {
              await setColumn(db, 'projects', 'name', left.projectId, `Sol ${String(round)}`);
              await setColumn(db, 'projects', 'name', right.projectId, `Sağ ${String(round * 3)}`);
            },
            swap: () => swapColumn(db, 'projects', 'name', left.projectId, right.projectId),
          },
          {
            what: 'project leads',
            prepare: async (round): Promise<void> => {
              await setColumn(
                db,
                'projects',
                'lead_id',
                left.projectId,
                round % 2 === 0 ? ada.userId : null,
              );
              await setColumn(
                db,
                'projects',
                'lead_id',
                right.projectId,
                round % 2 === 0 ? ben.userId : ada.userId,
              );
            },
            swap: () => swapColumn(db, 'projects', 'lead_id', left.projectId, right.projectId),
          },
          {
            what: 'item titles',
            prepare: async (round): Promise<void> => {
              await setColumn(db, 'work_items', 'title', items[0], `Işık ${String(round)}`);
              await setColumn(db, 'work_items', 'title', items[1], `Çağrı ${String(round * 7)}`);
            },
            swap: () => swapColumn(db, 'work_items', 'title', items[0], items[1]),
          },
          {
            what: 'the ends of two links',
            prepare: async (round): Promise<void> => {
              await db.deleteFrom('work_item_links').where('id', 'in', [linkA, linkB]).execute();
              linkA = await link(items[0], items[2 + (round % 4)] ?? items[2]);
              linkB = await link(
                items[1],
                items[2 + ((round + (round < 4 ? 1 : 2)) % 4)] ?? items[3],
              );
            },
            swap: () => swapColumn(db, 'work_item_links', 'target_id', linkA, linkB),
          },
          {
            what: 'people’s names',
            prepare: async (round): Promise<void> => {
              await setColumn(db, 'users', 'display_name', ada.userId, `Ada ${String(round)}`);
              await setColumn(db, 'users', 'display_name', ben.userId, `Ben ${String(round * 5)}`);
            },
            swap: () => swapColumn(db, 'users', 'display_name', ada.userId, ben.userId),
          },
        ];
        linkA = await link(items[0], items[2]);
        linkB = await link(items[1], items[3]);
        await expectEachTradeSeen(
          trades,
          async () => (await ask(overviewPath(w), ada)).etag ?? '',
          async (held) => (await ask(overviewPath(w), ada, held)).status,
        );
      });
    },
    SWAP_ROUNDS_TIMEOUT_MS,
  );

  test('who reads a blocker’s name: a guest let into projects reads what a member does; a guest kept out, a stranger and nobody are refused before anything is read', async () => {
    await withRollback(async (db) => {
      const w = await aWorkspace(db, { ada: 'owner', gul: 'member', cem: 'member' });
      await aWorldOfCauses(db, w);
      const asGuest = async (name: string, modules: readonly string[]): Promise<void> => {
        await db
          .updateTable('workspace_members')
          .set({ access_kind: 'guest', guest_since: new Date(0), guest_modules: [...modules] })
          .where('workspace_id', '=', w.id)
          .where('user_id', '=', person(w, name).userId)
          .execute();
      };
      await asGuest('gul', ['projects']);
      await asGuest('cem', ['chat']);
      const ask = conditional(db);
      const member = await ask(causePath(w), person(w, 'ada'));
      const guest = await ask(causePath(w), person(w, 'gul'));
      expect(guest.status).toBe(200);
      const rows = (answer: Answer): unknown =>
        (answer.body as ProjectOverview).rows.map(({ name, reason, cause }) => ({
          name,
          reason,
          cause,
        }));
      expect(rows(guest)).toEqual(rows(member));
      const kept = await ask(causePath(w), person(w, 'cem'), member.etag ?? '');
      expect(kept.status).toBe(404);
      expect(JSON.stringify(kept.body)).not.toContain('API credentials');
      expect(kept.etag).toBeNull();
      const other = await aWorkspace(db, { olga: 'owner' });
      const stranger = await ask(causePath(w), person(other, 'olga'), member.etag ?? '');
      expect(refusal(stranger)).toEqual({ status: 404, code: 'WORKSPACE_NOT_FOUND', fields: [] });
      expect(stranger.etag).toBeNull();
      expect((await caller(db)(causePath(w), null)).status).toBe(401);
      // Another workspace's blockers are never this one's: its own late link holds nothing here.
      const theirs = await aProject(db, other, 'Theirs');
      const late = await anItem(db, other, theirs, { title: 'Secret plan', dueOn: '2026-09-01' });
      const held = await anItem(db, other, theirs, { title: 'Held' });
      await aLink(db, other, late, held);
      expect(JSON.stringify((await ask(causePath(w), person(w, 'ada'))).body)).not.toContain(
        'Secret plan',
      );
    });
  });
});
