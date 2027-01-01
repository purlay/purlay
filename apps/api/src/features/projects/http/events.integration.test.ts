/**
 * A project's recorded week on a real database (dashboard v1.7 §1.2, D-375): a change writes its line in its own transaction,
 * against the health last recorded; the daily date check writes what the calendar moved, once a day, judged on the day of the
 * workspace’s zone (else UTC, never a person’s own); and the week is read over HTTP with a validator of its own.
 *
 * @needs-modules projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { Value } from '@sinclair/typebox/value';
import {
  closeIntegrationDatabase,
  withRollback,
  type Executor,
  type Transaction,
} from '@purlay/db';
import {
  ERASED_USERNAME_PREFIX,
  ProjectEventPage,
  messageId,
  type ProjectDetail,
  type WorkItem,
} from '@purlay/types';
import { composition } from '../../../composition';
import { createApp } from '../../../ingress/http/app';
import { NOW, aMovableClock, aRecordingLogger, testDependencies } from '../../../testing/doubles';
import { aMemoryStore } from '../../../testing/storage';
import { exportWorkspace } from '../../../modules/export/export';
import { eraseAccount } from '../../../modules/users/erasure';
import { aSignedInUser, type SignedInUser } from '../../../testing/signed-in';
import { aUniqueSlug } from '../../../testing/users';
import { checkDates } from '../events';
import { withoutRequest } from '../../../platform/logging';
import { PASSWORDS_ONLY } from '../../../testing/passwords-only';

afterAll(async () => {
  await closeIntegrationDatabase();
});

const DAY_MS = 86_400_000;

interface World {
  readonly db: Executor;
  readonly clock: ReturnType<typeof aMovableClock>;
  readonly workspaceId: string;
  readonly ada: SignedInUser;
  /** A member of the workspace beside its owner. */
  readonly ben: SignedInUser;
  readonly call: Call;
  readonly callAs: (user: SignedInUser) => Call;
}

type Call = (
  method: string,
  path: string,
  body?: unknown,
  headers?: Record<string, string>,
) => Promise<{ readonly status: number; readonly body: unknown; readonly etag: string | null }>;

const aWorld = async (db: Executor, start: Date = NOW): Promise<World> => {
  const clock = aMovableClock(start);
  const ada = await aSignedInUser(db, clock, 'ada');
  const ben = await aSignedInUser(db, clock, 'ben');
  const workspace = await db
    .insertInto('workspaces')
    .values({ name: 'Events', slug: aUniqueSlug('ev') })
    .returning('id')
    .executeTakeFirstOrThrow();
  await db
    .insertInto('workspace_members')
    .values([
      { workspace_id: workspace.id, user_id: ada.userId, role: 'owner' },
      { workspace_id: workspace.id, user_id: ben.userId, role: 'member' },
    ])
    .execute();
  const callAs =
    (user: SignedInUser): Call =>
    async (method, path, body, headers = {}) => {
      clock.advance(5);
      const app = createApp(testDependencies({ database: db, clock, composition }));
      const response = await app.handle(
        new Request(`https://purlay.test/api/workspaces/${workspace.id}${path}`, {
          method,
          headers: {
            cookie: user.cookie,
            ...headers,
            ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        }),
      );
      const text = await response.text();
      return {
        status: response.status,
        body: text === '' ? null : (JSON.parse(text) as unknown),
        etag: response.headers.get('etag'),
      };
    };
  return { db, clock, workspaceId: workspace.id, ada, ben, call: callAs(ada), callAs };
};

const aProject = async (
  world: World,
  extra: Record<string, unknown> = {},
): Promise<ProjectDetail> => {
  const made = await world.call('POST', '/projects', {
    templateId: 'simple-list',
    name: 'Kurulum',
    ...extra,
  });
  expect(made.status).toBe(201);
  return made.body as ProjectDetail;
};

const anItem = async (
  world: World,
  project: ProjectDetail,
  extra: Record<string, unknown> = {},
): Promise<WorkItem> => {
  const made = await world.call('POST', '/work-items', {
    title: 'Montaj',
    projectId: project.id,
    ...extra,
  });
  expect(made.status).toBe(201);
  return made.body as WorkItem;
};

/** A recorded line as the tests compare it: its dates as days. */
interface Line {
  readonly kind: string;
  readonly from_health: string | null;
  readonly to_health: string | null;
  readonly cause: string | null;
  readonly cause_ref: string | null;
  readonly actor_id: string | null;
  readonly dedupe_key: string | null;
  readonly from: string | null;
  readonly to: string | null;
}

const linesOf = async (world: World, projectId: string): Promise<readonly Line[]> =>
  await world.db
    .selectFrom('project_events')
    .select(['kind', 'from_health', 'to_health', 'cause', 'cause_ref', 'actor_id', 'dedupe_key'])
    .select((builder) => [
      builder.fn<string | null>('to_char', ['from_date', builder.val('YYYY-MM-DD')]).as('from'),
      builder.fn<string | null>('to_char', ['to_date', builder.val('YYYY-MM-DD')]).as('to'),
    ])
    .where('project_id', '=', projectId)
    .orderBy('occurred_at')
    .orderBy('id')
    .execute();

const statusOf = (project: ProjectDetail, category: 'open' | 'done'): string => {
  const status = project.statuses.find((each) => each.category === category);
  if (status === undefined) throw new Error(`no ${category} status`);
  return status.id;
};

describe('integration: a change writes its line in its own transaction', () => {
  test('a miss, a late finish and a reopen, each once, by who made it; a first item and a first due date are no news', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const project = await aProject(world);
      const item = await anItem(world, project);
      // No work yet to on track is not news: nothing is written.
      expect(await linesOf(world, project.id)).toEqual([]);

      expect(
        (await world.call('PATCH', `/projects/${project.id}`, { dueOn: '2026-09-05' })).status,
      ).toBe(200);
      expect(
        (await world.call('PATCH', `/work-items/${item.id}`, { status: statusOf(project, 'done') }))
          .status,
      ).toBe(200);
      expect(
        (await world.call('PATCH', `/work-items/${item.id}`, { status: statusOf(project, 'open') }))
          .status,
      ).toBe(200);
      // A retitle moves nothing.
      expect(
        (await world.call('PATCH', `/work-items/${item.id}`, { title: 'Montaj 2' })).status,
      ).toBe(200);

      const by = { actor_id: world.ada.userId, dedupe_key: null };
      // The first due date is set, not moved: only the miss it made is written (r5 PM 1).
      expect(await linesOf(world, project.id)).toEqual([
        {
          kind: 'health_changed',
          from_health: 'on_track',
          to_health: 'late',
          cause: 'project_overdue',
          cause_ref: null,
          from: null,
          to: null,
          ...by,
        },
        {
          kind: 'finished',
          from_health: 'late',
          to_health: 'done',
          cause: 'items_done',
          cause_ref: item.id,
          from: null,
          to: '2026-09-05',
          ...by,
        },
        {
          kind: 'reopened',
          from_health: 'done',
          to_health: 'late',
          cause: 'item_reopened',
          cause_ref: item.id,
          from: null,
          to: null,
          ...by,
        },
      ]);
    });
  });

  test('an archive and a restore are recorded, and an archived project records no health', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const project = await aProject(world);
      await anItem(world, project, { dueOn: '2026-09-01' });
      expect(
        (await world.call('PATCH', `/projects/${project.id}`, { archived: true })).status,
      ).toBe(200);
      expect(
        (await world.call('PATCH', `/projects/${project.id}`, { archived: false })).status,
      ).toBe(200);
      expect((await linesOf(world, project.id)).map((line) => line.kind)).toEqual([
        'health_changed',
        'archived',
        'restored',
      ]);
    });
  });

  test('a task’s moved date is a line of its own with who, which task and its two days; the health it cleared names the task, without the days again', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const project = await aProject(world);
      const item = await anItem(world, project, { dueOn: '2026-09-01' });
      const ben = world.callAs(world.ben);
      expect((await ben('PATCH', `/work-items/${item.id}`, { dueOn: '2026-09-20' })).status).toBe(
        200,
      );
      const by = { actor_id: world.ben.userId, dedupe_key: null };
      expect((await linesOf(world, project.id)).slice(-2)).toEqual([
        {
          kind: 'item_due_moved',
          from_health: null,
          to_health: null,
          cause: null,
          cause_ref: item.id,
          from: '2026-09-01',
          to: '2026-09-20',
          ...by,
        },
        {
          kind: 'health_changed',
          from_health: 'at_risk',
          to_health: 'on_track',
          cause: 'due_moved',
          cause_ref: item.id,
          from: null,
          to: null,
          ...by,
        },
      ]);
      const read = await world.call('GET', '/project-events?today=2026-09-09&zone=UTC');
      expect(Value.Check(ProjectEventPage, read.body)).toBe(true);
      // Newest first: the health the move cleared, then the move.
      expect((read.body as ProjectEventPage).events.slice(0, 2)).toMatchObject([
        { kind: 'health_changed', cause: 'due_moved', fromDate: null, toDate: null },
        {
          kind: 'item_due_moved',
          cause: null,
          subject: { id: item.id, deleted: false, number: item.number, title: 'Montaj' },
          fromDate: '2026-09-01',
          toDate: '2026-09-20',
          actorId: world.ben.userId,
        },
      ]);
    });
  });

  test('a task’s moved date that leaves the health as it was is still recorded, moved and cleared, by who did it; a first date set is not a move (G1c, r5 PM 1)', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const project = await aProject(world);
      const item = await anItem(world, project);
      const sub = await anItem(world, project, { title: 'Vida', parentId: item.id });
      const ben = world.callAs(world.ben);
      for (const [id, dueOn] of [
        [item.id, '2026-09-20'],
        [item.id, '2026-09-25'],
        [item.id, null],
        [sub.id, '2026-09-30'],
      ] as const)
        expect((await ben('PATCH', `/work-items/${id}`, { dueOn })).status).toBe(200);
      // The same date again moves nothing.
      expect((await ben('PATCH', `/work-items/${sub.id}`, { dueOn: '2026-09-30' })).status).toBe(
        200,
      );
      const moved = (from: string | null, to: string | null, ref: string): Line => ({
        kind: 'item_due_moved',
        from_health: null,
        to_health: null,
        cause: null,
        cause_ref: ref,
        actor_id: world.ben.userId,
        dedupe_key: null,
        from,
        to,
      });
      expect(await linesOf(world, project.id)).toEqual([
        moved('2026-09-20', '2026-09-25', item.id),
        moved('2026-09-25', null, item.id),
      ]);
    });
  });

  test('a deleted task and a deleted stage are still named on their lines by their number, never by a title, and never read as the project (r4 F3, r5 F4)', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const project = await aProject(world, { templateId: 'staged-delivery' });
      const stageType = project.types.find((type) => type.contains);
      if (stageType === undefined) throw new Error('no stage type');
      const task = await anItem(world, project, { dueOn: '2026-09-01' });
      const stage = await anItem(world, project, {
        title: 'Kurulum aşaması',
        typeId: stageType.id,
        dueOn: '2026-09-25',
      });
      const ben = world.callAs(world.ben);
      expect((await ben('PATCH', `/work-items/${task.id}`, { dueOn: '2026-09-20' })).status).toBe(
        200,
      );
      expect((await ben('PATCH', `/work-items/${stage.id}`, { dueOn: '2026-09-28' })).status).toBe(
        200,
      );
      // A deleted item is named by its number alone: the line keeps no title, so a rename is never undone (r5 F4).
      expect(
        (await world.call('PATCH', `/work-items/${task.id}`, { title: 'Montaj 2' })).status,
      ).toBe(200);
      expect((await world.call('DELETE', `/work-items/${task.id}`)).status).toBe(200);
      expect((await world.call('DELETE', `/work-items/${stage.id}`)).status).toBe(200);
      const read = await world.call('GET', '/project-events?today=2026-09-09&zone=UTC');
      expect(Value.Check(ProjectEventPage, read.body)).toBe(true);
      const events = (read.body as ProjectEventPage).events;
      expect(events.find((event) => event.kind === 'item_due_moved')).toMatchObject({
        subject: { id: task.id, deleted: true, number: task.number, title: null },
        fromDate: '2026-09-01',
        toDate: '2026-09-20',
      });
      expect(events.find((event) => event.cause === 'due_moved')).toMatchObject({
        kind: 'health_changed',
        subject: { id: task.id, deleted: true, number: task.number, title: null },
      });
      expect(events.find((event) => event.kind === 'stage_due_moved')).toMatchObject({
        subject: { id: stage.id, deleted: true, number: stage.number, title: null },
        fromDate: '2026-09-25',
        toDate: '2026-09-28',
      });
      // The project's own moved date names no item.
      for (const dueOn of ['2026-10-20', '2026-10-30'])
        expect((await world.call('PATCH', `/projects/${project.id}`, { dueOn })).status).toBe(200);
      const again = await world.call('GET', '/project-events?today=2026-09-09&zone=UTC');
      expect(
        (again.body as ProjectEventPage).events.find((event) => event.kind === 'due_moved'),
      ).toMatchObject({ subject: null, toDate: '2026-10-30' });
    });
  });

  test('a line names its item as it is called now while the item exists', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const project = await aProject(world);
      const item = await anItem(world, project, { dueOn: '2026-09-01' });
      expect(
        (await world.call('PATCH', `/work-items/${item.id}`, { dueOn: '2026-09-20' })).status,
      ).toBe(200);
      expect(
        (await world.call('PATCH', `/work-items/${item.id}`, { title: 'Montaj 2' })).status,
      ).toBe(200);
      const read = await world.call('GET', '/project-events?today=2026-09-09&zone=UTC');
      expect((read.body as ProjectEventPage).events[0]?.subject).toEqual({
        id: item.id,
        deleted: false,
        number: item.number,
        key: `${project.key}-${String(item.number)}`,
        title: 'Montaj 2',
      });
    });
  });

  test('an item moved to another project keeps the number it had in the old one on the old one’s lines, and the week names it by its own key, never by the old project’s key and the new number (G9.6 E1)', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const abc = await aProject(world, { name: 'Abc', key: 'ABC' });
      const xyz = await aProject(world, { name: 'Xyz', key: 'XYZ' });
      for (const title of ['Bir', 'İki', 'Üç']) await anItem(world, xyz, { title });
      await anItem(world, abc, { title: 'Başka' });
      const moved = await anItem(world, abc, { title: 'Taşınan', dueOn: '2026-09-01' });
      expect(moved.number).toBe(2);
      // A line written while it is ABC-2, then the move, which writes on both projects.
      expect(
        (await world.call('PATCH', `/work-items/${moved.id}`, { dueOn: '2026-09-05' })).status,
      ).toBe(200);
      const placed = await world.call('PATCH', `/work-items/${moved.id}`, {
        projectId: xyz.id,
        dueOn: '2026-09-07',
      });
      expect(placed.status).toBe(200);
      expect((placed.body as WorkItem).number).toBe(4);

      const numbersOn = async (projectId: string): Promise<readonly (number | null)[]> =>
        (
          await world.db
            .selectFrom('project_events')
            .select('subject_number')
            .where('project_id', '=', projectId)
            .where('cause_ref', '=', moved.id)
            .execute()
        ).map((row) => row.subject_number);
      const onAbc = await numbersOn(abc.id);
      expect(onAbc.length).toBeGreaterThanOrEqual(2);
      expect(new Set(onAbc)).toEqual(new Set([2]));
      expect(new Set(await numbersOn(xyz.id))).toEqual(new Set([4]));

      const keysOn = async (projectId: string): Promise<ReadonlySet<string | null>> => {
        const read = await world.call('GET', '/project-events?today=2026-09-09&zone=UTC');
        expect(Value.Check(ProjectEventPage, read.body)).toBe(true);
        return new Set(
          (read.body as ProjectEventPage).events
            .filter((event) => event.projectId === projectId && event.subject?.id === moved.id)
            .map((event) => event.subject?.key ?? null),
        );
      };
      // While it exists it is named as it is called now, in its own project.
      expect(await keysOn(abc.id)).toEqual(new Set(['XYZ-4']));
      expect(await keysOn(xyz.id)).toEqual(new Set(['XYZ-4']));
      // Deleted, each line names it as it was called in the line's own project.
      expect((await world.call('DELETE', `/work-items/${moved.id}`)).status).toBe(200);
      expect(await keysOn(abc.id)).toEqual(new Set(['ABC-2']));
      expect(await keysOn(xyz.id)).toEqual(new Set(['XYZ-4']));
    });
  });

  test('a restore judges the health again, by who restored it, so what the calendar did meanwhile is never the next editor’s', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const project = await aProject(world);
      const item = await anItem(world, project, { dueOn: '2026-10-15' });
      await world.call('PATCH', `/projects/${project.id}`, { dueOn: '2026-09-05' });
      await world.call('PATCH', `/projects/${project.id}`, { dueOn: '2026-09-30' });
      expect((await linesOf(world, project.id)).at(-1)?.to_health).toBe('on_track');
      expect(
        (await world.call('PATCH', `/projects/${project.id}`, { archived: true })).status,
      ).toBe(200);
      // Archived, the date check passes it by while its due date goes by.
      world.clock.advance(30 * DAY_MS);
      expect(await checkDates(db, world.clock, world.workspaceId)).toBe(0);
      const before = (await linesOf(world, project.id)).length;
      expect(
        (await world.call('PATCH', `/projects/${project.id}`, { archived: false })).status,
      ).toBe(200);
      // Another member's next change moves no health: the late is the restore's, the moved date is Ben's own line.
      const ben = world.callAs(world.ben);
      expect((await ben('PATCH', `/work-items/${item.id}`, { dueOn: '2026-10-20' })).status).toBe(
        200,
      );
      expect(await checkDates(db, world.clock, world.workspaceId)).toBe(0);
      const by = { actor_id: world.ada.userId, dedupe_key: null, from: null };
      expect((await linesOf(world, project.id)).slice(before)).toEqual([
        {
          kind: 'restored',
          from_health: null,
          to_health: null,
          cause: null,
          cause_ref: null,
          to: null,
          ...by,
        },
        {
          kind: 'health_changed',
          from_health: 'on_track',
          to_health: 'late',
          cause: 'project_overdue',
          cause_ref: null,
          to: null,
          ...by,
        },
        {
          kind: 'item_due_moved',
          from_health: null,
          to_health: null,
          cause: null,
          cause_ref: item.id,
          to: '2026-10-20',
          ...by,
          from: '2026-10-15',
          actor_id: world.ben.userId,
        },
      ]);
    });
  });

  test('an archive or a restore that moves the due date records the move; a project never judged gets no health from its restore', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const project = await aProject(world);
      const item = await anItem(world, project);
      await world.call('PATCH', `/projects/${project.id}`, { dueOn: '2026-09-30' });
      await world.call('PATCH', `/projects/${project.id}`, { archived: true, dueOn: '2026-09-25' });
      world.clock.advance(30 * DAY_MS);
      expect(
        (
          await world.call('PATCH', `/projects/${project.id}`, {
            archived: false,
            dueOn: '2026-10-30',
          })
        ).status,
      ).toBe(200);
      // Nothing recorded of its health yet: the next change is judged against its health just before it, as ever.
      const ben = world.callAs(world.ben);
      expect((await ben('PATCH', `/work-items/${item.id}`, { dueOn: '2026-10-20' })).status).toBe(
        200,
      );
      expect(
        (await linesOf(world, project.id)).map(({ kind, from, to, actor_id }) => ({
          kind,
          from,
          to,
          actor_id,
        })),
      ).toEqual([
        { kind: 'due_moved', from: '2026-09-30', to: '2026-09-25', actor_id: world.ada.userId },
        { kind: 'archived', from: null, to: null, actor_id: world.ada.userId },
        { kind: 'restored', from: null, to: null, actor_id: world.ada.userId },
        { kind: 'due_moved', from: '2026-09-25', to: '2026-10-30', actor_id: world.ada.userId },
      ]);
    });
  });
});

describe('integration: the daily date check', () => {
  test('writes what the calendar moved, with no actor and one line a day, naming the overdue item', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const project = await aProject(world);
      const item = await anItem(world, project, { dueOn: '2026-09-09' });
      expect(await checkDates(db, world.clock, world.workspaceId)).toBe(0);

      world.clock.advance(DAY_MS);
      expect(await checkDates(db, world.clock, world.workspaceId)).toBe(1);
      expect(await checkDates(db, world.clock, world.workspaceId)).toBe(0);
      expect(await linesOf(world, project.id)).toEqual([
        {
          kind: 'health_changed',
          from_health: 'on_track',
          to_health: 'at_risk',
          cause: 'item_overdue',
          cause_ref: item.id,
          actor_id: null,
          dedupe_key: `${project.id}:date_check:2026-09-10`,
          from: null,
          to: null,
        },
      ]);
    });
  });

  test('an item in the trash is not the overdue one it names, though it was due first', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const project = await aProject(world);
      const first = await anItem(world, project, { dueOn: '2026-09-09' });
      const next = await anItem(world, project, { dueOn: '2026-09-10' });
      expect((await world.call('DELETE', `/work-items/${first.id}`)).status).toBe(200);
      world.clock.advance(2 * DAY_MS);
      expect(await checkDates(db, world.clock, world.workspaceId)).toBe(1);
      expect((await linesOf(world, project.id)).map((line) => line.cause_ref)).toEqual([next.id]);
    });
  });

  test('with no workspace zone, judges every day in UTC, never in its lead’s profile zone: past Auckland’s midnight, nothing yet (r5 O1)', async () => {
    await withRollback(async (db) => {
      // 11:58 UTC is 23:58 on Sep 9 in Auckland (NZST, UTC+12).
      const world = await aWorld(db, new Date('2026-09-09T11:58:00.000Z'));
      await db
        .updateTable('users')
        .set({ time_zone: 'Pacific/Auckland' })
        .where('id', '=', world.ada.userId)
        .execute();
      const led = await aProject(world, { leadId: world.ada.userId });
      const unled = await aProject(world, { name: 'Sahipsiz' });
      await anItem(world, led, { dueOn: '2026-09-09' });
      await anItem(world, unled, { dueOn: '2026-09-09' });
      expect(await checkDates(db, world.clock, world.workspaceId)).toBe(0);

      // Sep 10 in Auckland, still Sep 9 in UTC: a led project and one with no lead alike are not overdue yet.
      world.clock.advance(3 * 60_000);
      expect(await checkDates(db, world.clock, world.workspaceId)).toBe(0);
      // UTC's midnight: both are judged at once, on one day.
      world.clock.advance(12 * 60 * 60_000);
      expect(await checkDates(db, world.clock, world.workspaceId)).toBe(2);
      for (const project of [led, unled])
        expect((await linesOf(world, project.id)).map((line) => line.dedupe_key)).toEqual([
          `${project.id}:date_check:2026-09-10`,
        ]);
    });
  });
});

describe('integration: the workspace’s zone decides the day (D-375, amended)', () => {
  const zoned = async (world: World, zone: string): Promise<void> => {
    await world.db
      .updateTable('workspaces')
      .set({ time_zone: zone })
      .where('id', '=', world.workspaceId)
      .execute();
  };

  test('the date check judges every project on the workspace’s day, over its lead’s zone: before Istanbul’s midnight nothing, after it the miss', async () => {
    await withRollback(async (db) => {
      // 20:58 UTC is 23:58 on Sep 9 in Istanbul (UTC+3) and 16:58 in New York (UTC-4).
      const world = await aWorld(db, new Date('2026-09-09T20:58:00.000Z'));
      await zoned(world, 'Europe/Istanbul');
      await db
        .updateTable('users')
        .set({ time_zone: 'America/New_York' })
        .where('id', '=', world.ada.userId)
        .execute();
      const led = await aProject(world, { leadId: world.ada.userId });
      const unled = await aProject(world, { name: 'Sahipsiz' });
      await anItem(world, led, { dueOn: '2026-09-09' });
      await anItem(world, unled, { dueOn: '2026-09-09' });
      expect(await checkDates(db, world.clock, world.workspaceId)).toBe(0);

      world.clock.advance(3 * 60_000);
      expect(await checkDates(db, world.clock, world.workspaceId)).toBe(2);
      for (const project of [led, unled])
        expect((await linesOf(world, project.id)).map((line) => line.dedupe_key)).toEqual([
          `${project.id}:date_check:2026-09-10`,
        ]);
    });
  });

  test('a change after the workspace’s midnight is judged on its day: a task still overdue there keeps the project at risk (r3 PM S1)', async () => {
    await withRollback(async (db) => {
      // 22:49 UTC on Sep 9 is 01:49 on Sep 10 in Istanbul: a task due Sep 9 is overdue there, not yet in UTC.
      const world = await aWorld(db, new Date('2026-09-09T22:49:00.000Z'));
      await zoned(world, 'Europe/Istanbul');
      const project = await aProject(world);
      const first = await anItem(world, project, { title: 'OD-1', dueOn: '2026-09-08' });
      await anItem(world, project, { title: 'OD-2', dueOn: '2026-09-09' });
      await checkDates(db, world.clock, world.workspaceId);
      expect((await linesOf(world, project.id)).map((line) => line.to_health)).toEqual(['at_risk']);

      expect(
        (
          await world.call('PATCH', `/work-items/${first.id}`, {
            status: statusOf(project, 'done'),
          })
        ).status,
      ).toBe(200);
      // In UTC OD-2 is not due yet, and finishing OD-1 would have read "back on track" naming OD-1.
      expect((await linesOf(world, project.id)).map((line) => line.to_health)).toEqual(['at_risk']);
    });
  });

  test('a task due Sep 9 made just after the workspace’s midnight is overdue there, and not yet in UTC', async () => {
    await withRollback(async (db) => {
      for (const [zone, expected] of [
        ['Europe/Istanbul', ['at_risk']],
        ['UTC', []],
      ] as const) {
        // 21:01 UTC on Sep 9 is 00:01 on Sep 10 in Istanbul.
        const world = await aWorld(db, new Date('2026-09-09T21:01:00.000Z'));
        await zoned(world, zone);
        const project = await aProject(world);
        await anItem(world, project, { dueOn: '2026-09-09' });
        // No work yet to on track is no news; to at risk is.
        expect((await linesOf(world, project.id)).map((line) => line.to_health)).toEqual([
          ...expected,
        ]);
      }
    });
  });
});

describe('integration: the week over HTTP', () => {
  test('the week’s lines newest first, with its projects, its people and when recording began; 304 until a line is added', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const project = await aProject(world);
      await anItem(world, project);
      await world.call('PATCH', `/projects/${project.id}`, { dueOn: '2026-09-05' });
      const path = '/project-events?today=2026-09-09&zone=Europe%2FIstanbul';
      const read = await world.call('GET', path);
      expect(read.status).toBe(200);
      expect(Value.Check(ProjectEventPage, read.body)).toBe(true);
      const page = read.body as ProjectEventPage;
      expect(page.events.map((line) => line.kind)).toEqual(['health_changed']);
      expect(page.events[0]).toMatchObject({
        projectId: project.id,
        fromHealth: 'on_track',
        toHealth: 'late',
        cause: 'project_overdue',
        actorId: world.ada.userId,
      });
      expect(page.projects).toEqual([
        {
          id: project.id,
          name: 'Kurulum',
          key: project.key,
          leadId: project.leadId,
          templateName: project.templateName,
          archived: false,
        },
      ]);
      expect(page.people.map((one) => one.id)).toEqual([world.ada.userId]);
      expect(page.nextCursor).toBeNull();
      expect(read.etag).toMatch(/^W\/"[0-9a-f]{32}"$/);

      const again = await world.call('GET', path, undefined, { 'if-none-match': read.etag ?? '' });
      expect(again.status).toBe(304);
      await world.call('PATCH', `/projects/${project.id}`, { dueOn: '2026-09-20' });
      const after = await world.call('GET', path, undefined, { 'if-none-match': read.etag ?? '' });
      expect(after.status).toBe(200);
      expect(after.etag).not.toBe(read.etag);
    });
  });

  test('a week of a bulk move (1 200 moved task dates) is read whole, a page after another, newest first, each line once', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const project = await aProject(world);
      const item = await anItem(world, project);
      const total = 1_200;
      await db
        .insertInto('project_events')
        .values(
          Array.from({ length: total }, (_, index) => ({
            id: messageId(new Date(NOW.getTime() - 3_600_000 + index)),
            workspace_id: world.workspaceId,
            project_id: project.id,
            occurred_at: new Date(NOW.getTime() - 3_600_000 + index),
            kind: 'item_due_moved' as const,
            cause_ref: item.id,
            subject_number: item.number,
            from_date: '2026-09-01',
            to_date: '2026-09-30',
            actor_id: world.ada.userId,
          })),
        )
        .execute();
      const seen: string[] = [];
      let before: string | null = null;
      do {
        const read = await world.call(
          'GET',
          `/project-events?today=2026-09-09&zone=UTC${before === null ? '' : `&before=${before}`}`,
        );
        expect(read.status).toBe(200);
        const page = read.body as ProjectEventPage;
        seen.push(...page.events.map((event) => event.id));
        before = page.nextCursor;
      } while (before !== null);
      expect(seen).toHaveLength(total);
      expect(new Set(seen).size).toBe(total);
      expect(seen).toEqual(seen.toSorted().toReversed());
    });
  });

  test('a zone that is not one, and a today too far from the server’s, are 400', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      expect(
        (await world.call('GET', '/project-events?today=2026-09-09&zone=Mars%2FBase')).status,
      ).toBe(400);
      expect((await world.call('GET', '/project-events?today=2026-09-20&zone=UTC')).status).toBe(
        400,
      );
    });
  });
});

/** Every file of the workspace's export as one text, to search for what must not be in it. */
const exportText = async (db: Transaction, workspaceId: string): Promise<string> => {
  const workspace = await db
    .selectFrom('workspaces')
    .select(['id', 'slug', 'name'])
    .where('id', '=', workspaceId)
    .executeTakeFirstOrThrow();
  const target = join(await mkdtemp(join(tmpdir(), 'purlay-events-export-')), workspace.slug);
  await withoutRequest(async () => {
    await exportWorkspace(
      {
        catalogue: composition.exportCatalogue,
        database: db,
        clock: aMovableClock(NOW),
        log: aRecordingLogger().log,
        storage: aMemoryStore(),
      },
      workspace,
      // Every module's own preparation, as the operator's export makes it, so this file names no other feature.
      await composition.exportCatalogue.scopeOf(db, { kind: 'all', workspaceId }),
      target,
    );
  });
  const files = await readdir(target, { recursive: true, withFileTypes: true });
  const texts = await Promise.all(
    files
      .filter((file) => file.isFile())
      .map(async (file) => await readFile(join(file.parentPath, file.name), 'utf8')),
  );
  await rm(dirname(target), { recursive: true, force: true });
  return texts.join('\n');
};

describe('integration: what the recorded week keeps of a person (r5 F4, D-375)', () => {
  test('a renamed, then deleted item never brings back an old title: the week, its rows and the workspace export keep its key alone', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const project = await aProject(world);
      const first = 'Ayşe Yılmaz TCKN 12345678901';
      const renamed = 'Kimlik kontrolü';
      const item = await anItem(world, project, { title: first, dueOn: '2026-09-20' });
      expect(
        (await world.call('PATCH', `/work-items/${item.id}`, { dueOn: '2026-09-25' })).status,
      ).toBe(200);
      expect((await world.call('PATCH', `/work-items/${item.id}`, { title: renamed })).status).toBe(
        200,
      );
      // While the item exists under its new name, nothing holds the old one.
      const rows = async (): Promise<string> =>
        JSON.stringify(
          await db
            .selectFrom('project_events')
            .selectAll()
            .where('project_id', '=', project.id)
            .execute(),
        );
      expect(await rows()).not.toContain('Ayşe');
      expect(await exportText(db, world.workspaceId)).not.toContain('Ayşe');

      expect((await world.call('DELETE', `/work-items/${item.id}`)).status).toBe(200);
      const read = await world.call('GET', '/project-events?today=2026-09-09&zone=UTC');
      expect(Value.Check(ProjectEventPage, read.body)).toBe(true);
      const page = read.body as ProjectEventPage;
      expect(page.events.find((event) => event.kind === 'item_due_moved')?.subject).toEqual({
        id: item.id,
        deleted: true,
        number: item.number,
        key: `${project.key}-${String(item.number)}`,
        title: null,
      });
      for (const text of [
        JSON.stringify(read.body),
        await rows(),
        await exportText(db, world.workspaceId),
      ])
        for (const title of [first, renamed, 'TCKN']) expect(text).not.toContain(title);
    });
  });

  test('erasing a person leaves their lines under the anonymised account, in the week and in the export', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const project = await aProject(world);
      const item = await anItem(world, project, { dueOn: '2026-09-20' });
      const ben = world.callAs(world.ben);
      expect((await ben('PATCH', `/work-items/${item.id}`, { dueOn: '2026-09-25' })).status).toBe(
        200,
      );
      const before = await db
        .selectFrom('users')
        .select(['username', 'display_name', 'email'])
        .where('id', '=', world.ben.userId)
        .executeTakeFirstOrThrow();
      await eraseAccount(
        db,
        world.clock,
        { userId: world.ben.userId, sessionId: world.ben.sessionId },
        before.username,
        composition.userErased,
        PASSWORDS_ONLY,
      );
      // The line stays the team's record, naming the account that is left.
      const line = await db
        .selectFrom('project_events')
        .select('actor_id')
        .where('project_id', '=', project.id)
        .where('kind', '=', 'item_due_moved')
        .executeTakeFirstOrThrow();
      expect(line.actor_id).toBe(world.ben.userId);
      const read = await world.call('GET', '/project-events?today=2026-09-09&zone=UTC');
      const person = (read.body as ProjectEventPage).people.find(
        (one) => one.id === world.ben.userId,
      );
      expect(person?.username.startsWith(ERASED_USERNAME_PREFIX)).toBe(true);
      expect(person?.displayName).toBe(person?.username);
      const exported = await exportText(db, world.workspaceId);
      for (const text of [JSON.stringify(read.body), exported])
        for (const said of [before.username, before.display_name, before.email])
          expect(text).not.toContain(said);
    });
  });
});
