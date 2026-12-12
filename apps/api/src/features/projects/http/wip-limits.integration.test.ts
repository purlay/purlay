/**
 * A status's work-in-progress limit over HTTP, on a real database (D-396): set, kept and cleared through the whole list of
 * statuses; a soft one only counts, a hard one refuses every write that would put one more card into its status — a make there,
 * a change of status or of state, a move from another project — with `409 WIP_LIMIT_REACHED`, its limit and its count. A card
 * is an item that holds no others: a stage is no card on the Board, so it is neither counted nor refused.
 *
 * @needs-modules projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { closeIntegrationDatabase, withRollback, type Executor } from '@purlay/db';
import type { ProjectDetail, ProjectStatus, UserRole, WorkItem } from '@purlay/types';
import { composition } from '../../../composition';
import { fixedClock } from '../../../platform/clock';
import { NOW, testDependencies } from '../../../testing/doubles';
import { aSignedInUser, type SignedInUser } from '../../../testing/signed-in';
import { aUniqueSlug } from '../../../testing/users';
import { createApp } from '../../../ingress/http/app';

afterAll(async () => {
  await closeIntegrationDatabase();
});

const ORIGIN = 'https://purlay.test';
let tick = 0;
const nextClock = (): ReturnType<typeof fixedClock> =>
  fixedClock(new Date(NOW.getTime() + (tick += 5)));

interface Answer {
  readonly status: number;
  readonly body: unknown;
}

const caller =
  (db: Executor) =>
  async (method: string, path: string, who: SignedInUser, body?: unknown): Promise<Answer> => {
    const app = createApp(testDependencies({ database: db, clock: nextClock(), composition }));
    const headers: Record<string, string> = { cookie: who.cookie };
    if (body !== undefined) headers['content-type'] = 'application/json';
    const response = await app.handle(
      new Request(`${ORIGIN}${path}`, {
        method,
        headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
    const text = await response.text();
    return { status: response.status, body: text === '' ? null : (JSON.parse(text) as unknown) };
  };

type Call = ReturnType<typeof caller>;

const refusal = (answer: Answer): unknown => {
  const error = (answer.body as { error?: { code?: string; details?: unknown } }).error;
  return { status: answer.status, code: error?.code, details: error?.details };
};

interface World {
  readonly call: Call;
  readonly workspaceId: string;
  readonly projects: string;
  readonly items: string;
  readonly ada: SignedInUser;
  readonly people: Readonly<Record<string, SignedInUser>>;
}

const aWorld = async (
  db: Executor,
  roles: Readonly<Record<string, UserRole>> = {},
): Promise<World> => {
  const workspace = await db
    .insertInto('workspaces')
    .values({ name: 'WIP', slug: aUniqueSlug('wip') })
    .returning('id')
    .executeTakeFirstOrThrow();
  const people: Record<string, SignedInUser> = {};
  for (const [name, role] of Object.entries({ ada: 'owner' as const, ...roles })) {
    const person = await aSignedInUser(db, nextClock(), name);
    people[name] = person;
    await db
      .insertInto('workspace_members')
      .values({ workspace_id: workspace.id, user_id: person.userId, role })
      .execute();
  }
  const ada = people['ada'];
  if (ada === undefined) throw new Error('no ada');
  return {
    call: caller(db),
    workspaceId: workspace.id,
    projects: `/api/workspaces/${workspace.id}/projects`,
    items: `/api/workspaces/${workspace.id}/work-items`,
    ada,
    people,
  };
};

const aProject = async (
  world: World,
  templateId = 'simple-list',
  name = 'Launch',
): Promise<ProjectDetail> => {
  const made = await world.call('POST', world.projects, world.ada, { templateId, name });
  expect(made.status).toBe(201);
  return made.body as ProjectDetail;
};

const statusNamed = (project: ProjectDetail, name: string): ProjectStatus => {
  const found = project.statuses.find((status) => status.name === name);
  if (found === undefined) throw new Error(`no status ${name}`);
  return found;
};

/** The project's statuses again, with the limit given on the one named and every other kept as it is (no limit fields). */
const limited = async (
  world: World,
  project: ProjectDetail,
  name: string,
  limit: { readonly wipLimit?: number | null; readonly wipMode?: string },
  who: SignedInUser = world.ada,
): Promise<Answer> =>
  await world.call('PUT', `${world.projects}/${project.id}/statuses`, who, {
    statuses: project.statuses.map(({ id, name: own, category }) =>
      own === name ? { id, name: own, category, ...limit } : { id, name: own, category },
    ),
  });

const make = async (world: World, body: Readonly<Record<string, unknown>>): Promise<Answer> =>
  await world.call('POST', world.items, world.ada, { title: 'Kart', ...body });

const made = async (world: World, body: Readonly<Record<string, unknown>>): Promise<WorkItem> => {
  const answer = await make(world, body);
  expect(answer.status).toBe(201);
  return answer.body as WorkItem;
};

const change = async (
  world: World,
  itemId: string,
  body: Readonly<Record<string, unknown>>,
): Promise<Answer> => await world.call('PATCH', `${world.items}/${itemId}`, world.ada, body);

const reached = (statusId: string, limit: number, count: number): unknown => ({
  status: 409,
  code: 'WIP_LIMIT_REACHED',
  details: { statusId, limit, count },
});

describe('integration: a status’s work-in-progress limit, set through its project’s statuses (D-396)', () => {
  test('a status has no limit and a soft mode until one is given; a PUT that leaves the fields out keeps them; null clears the limit', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const project = await aProject(world);
      expect(project.statuses.map(({ wipLimit, wipMode }) => [wipLimit, wipMode])).toEqual([
        [null, 'soft'],
        [null, 'soft'],
      ]);
      const set = await limited(world, project, 'To do', { wipLimit: 3, wipMode: 'hard' });
      expect(set.status).toBe(200);
      const after = set.body as ProjectDetail;
      expect(statusNamed(after, 'To do')).toMatchObject({ wipLimit: 3, wipMode: 'hard' });
      expect(statusNamed(after, 'Done')).toMatchObject({ wipLimit: null, wipMode: 'soft' });
      // A rename that names no limit, as the Board's column menu sends it, keeps the limit and its mode.
      const renamed = await world.call(
        'PUT',
        `${world.projects}/${project.id}/statuses`,
        world.ada,
        {
          statuses: after.statuses.map(({ id, name, category }) => ({
            id,
            name: name === 'To do' ? 'Sırada' : name,
            category,
          })),
        },
      );
      expect(statusNamed(renamed.body as ProjectDetail, 'Sırada')).toMatchObject({
        wipLimit: 3,
        wipMode: 'hard',
      });
      // A mode alone keeps the limit; null clears the limit and keeps the mode.
      const soft = await limited(world, renamed.body as ProjectDetail, 'Sırada', {
        wipMode: 'soft',
      });
      expect(statusNamed(soft.body as ProjectDetail, 'Sırada')).toMatchObject({
        wipLimit: 3,
        wipMode: 'soft',
      });
      const cleared = await limited(world, soft.body as ProjectDetail, 'Sırada', {
        wipLimit: null,
      });
      expect(statusNamed(cleared.body as ProjectDetail, 'Sırada')).toMatchObject({
        wipLimit: null,
        wipMode: 'soft',
      });
      // A new status with a limit takes it.
      const added = await world.call('PUT', `${world.projects}/${project.id}/statuses`, world.ada, {
        statuses: [
          ...(cleared.body as ProjectDetail).statuses.map(({ id, name, category }) => ({
            id,
            name,
            category,
          })),
          { name: 'İncelemede', category: 'open', wipLimit: 2, wipMode: 'hard' },
        ],
      });
      expect(added.status).toBe(200);
      expect(statusNamed(added.body as ProjectDetail, 'İncelemede')).toMatchObject({
        wipLimit: 2,
        wipMode: 'hard',
      });
    });
  });

  test('a limit is a whole number from 1 to 99 and a mode soft or hard; anything else is refused and nothing changes', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const project = await aProject(world);
      for (const wrong of [
        { wipLimit: 0 },
        { wipLimit: 100 },
        { wipLimit: -1 },
        { wipLimit: 2.5 },
        { wipLimit: '3' },
        { wipMode: 'strict' },
        { wipMode: null },
      ]) {
        const answer = await limited(world, project, 'To do', wrong as never);
        expect({ wrong, status: answer.status }).toEqual({ wrong, status: 400 });
      }
      const read = await world.call('GET', `${world.projects}/${project.id}`, world.ada);
      expect(
        (read.body as ProjectDetail).statuses.map(({ wipLimit, wipMode }) => [wipLimit, wipMode]),
      ).toEqual([
        [null, 'soft'],
        [null, 'soft'],
      ]);
      expect(
        (await limited(world, project, 'To do', { wipLimit: 1, wipMode: 'hard' })).status,
      ).toBe(200);
      expect(
        (await limited(world, project, 'To do', { wipLimit: 99, wipMode: 'hard' })).status,
      ).toBe(200);
    });
  });

  test('a guest sets no limit: the write of the statuses is a member’s, as before', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db, { gus: 'member' });
      const project = await aProject(world);
      const gus = world.people['gus'];
      if (gus === undefined) throw new Error('no gus');
      await db
        .updateTable('workspace_members')
        .set({
          access_kind: 'guest',
          guest_since: new Date(0),
          guest_expires_at: null,
          guest_modules: ['projects'],
        })
        .where('workspace_id', '=', world.workspaceId)
        .where('user_id', '=', gus.userId)
        .execute();
      const answer = await limited(world, project, 'To do', { wipLimit: 1, wipMode: 'hard' }, gus);
      expect(answer.status).toBe(403);
      const row = await db
        .selectFrom('project_statuses')
        .select(['wip_limit', 'wip_mode'])
        .where('project_id', '=', project.id)
        .where('name', '=', 'To do')
        .executeTakeFirstOrThrow();
      expect(row).toEqual({ wip_limit: null, wip_mode: 'soft' });
    });
  });
});

describe('integration: a hard limit refuses one card more on every path into its status (D-396)', () => {
  test('a make in a full status is refused, named or by default, with the limit and the count; one in another status is not', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const project = await aProject(world);
      const toDo = statusNamed(project, 'To do');
      const done = statusNamed(project, 'Done');
      await limited(world, project, 'To do', { wipLimit: 2, wipMode: 'hard' });
      await made(world, { projectId: project.id });
      await made(world, { projectId: project.id, statusId: toDo.id });
      expect(refusal(await make(world, { projectId: project.id }))).toEqual(reached(toDo.id, 2, 2));
      expect(refusal(await make(world, { projectId: project.id, statusId: toDo.id }))).toEqual(
        reached(toDo.id, 2, 2),
      );
      await made(world, { projectId: project.id, statusId: done.id });
      const held = await db
        .selectFrom('work_items')
        .select(['status_id'])
        .where('project_id', '=', project.id)
        .execute();
      expect(held.filter((row) => row.status_id === toDo.id)).toHaveLength(2);
    });
  });

  test('a change of status, of state or of project into a full status is refused and leaves the item as it was', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const project = await aProject(world);
      const other = await aProject(world, 'simple-list', 'Other');
      const toDo = statusNamed(project, 'To do');
      const done = statusNamed(project, 'Done');
      await made(world, { projectId: project.id });
      const finished = await made(world, { projectId: project.id, statusId: done.id });
      const elsewhere = await made(world, { projectId: other.id });
      await limited(world, project, 'To do', { wipLimit: 1, wipMode: 'hard' });

      expect(refusal(await change(world, finished.id, { status: toDo.id }))).toEqual(
        reached(toDo.id, 1, 1),
      );
      // A reopen by state lands in the first open status: the same refusal.
      expect(refusal(await change(world, finished.id, { state: 'open' }))).toEqual(
        reached(toDo.id, 1, 1),
      );
      // A move from another project lands in its first open status: the same refusal.
      expect(refusal(await change(world, elsewhere.id, { projectId: project.id }))).toEqual(
        reached(toDo.id, 1, 1),
      );
      const rows = await db
        .selectFrom('work_items')
        .select(['id', 'project_id', 'status_id', 'state'])
        .where('id', 'in', [finished.id, elsewhere.id])
        .orderBy('id')
        .execute();
      expect(rows).toEqual([
        { id: finished.id, project_id: project.id, status_id: done.id, state: 'done' },
        {
          id: elsewhere.id,
          project_id: other.id,
          status_id: statusNamed(other, 'To do').id,
          state: 'open',
        },
      ]);
    });
  });

  test('a card already in a full status changes freely, and one leaving it makes room for the next', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const project = await aProject(world);
      const toDo = statusNamed(project, 'To do');
      const done = statusNamed(project, 'Done');
      const first = await made(world, { projectId: project.id });
      const second = await made(world, { projectId: project.id, statusId: done.id });
      await limited(world, project, 'To do', { wipLimit: 1, wipMode: 'hard' });
      // Its own status named again, a title, a reorder: no card more, so no refusal.
      expect((await change(world, first.id, { status: toDo.id, title: 'Yeni ad' })).status).toBe(
        200,
      );
      expect((await change(world, first.id, { after: null })).status).toBe(200);
      expect((await change(world, first.id, { status: done.id })).status).toBe(200);
      expect((await change(world, second.id, { status: toDo.id })).status).toBe(200);
    });
  });

  test('a limit lowered below its count is taken; the status stays over it and refuses the next card', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const project = await aProject(world);
      const toDo = statusNamed(project, 'To do');
      for (let at = 0; at < 3; at += 1) await made(world, { projectId: project.id });
      const lowered = await limited(world, project, 'To do', { wipLimit: 1, wipMode: 'hard' });
      expect(lowered.status).toBe(200);
      expect(refusal(await make(world, { projectId: project.id }))).toEqual(reached(toDo.id, 1, 3));
    });
  });

  test('a soft limit refuses nothing: the status goes past it', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const project = await aProject(world);
      const done = statusNamed(project, 'Done');
      await limited(world, project, 'To do', { wipLimit: 1, wipMode: 'soft' });
      await made(world, { projectId: project.id });
      await made(world, { projectId: project.id });
      const finished = await made(world, { projectId: project.id, statusId: done.id });
      expect((await change(world, finished.id, { state: 'open' })).status).toBe(200);
    });
  });

  test('a stage is no card: it is not counted, and one put into a full status is not refused', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      // Five stages, all in Not started.
      const project = await aProject(world, 'staged-delivery', 'Teslim');
      const notStarted = statusNamed(project, 'Not started');
      const stage = project.types.find((type) => type.contains);
      if (stage === undefined) throw new Error('no stage type');
      await limited(world, project, 'Not started', { wipLimit: 1, wipMode: 'hard' });
      await made(world, { projectId: project.id });
      expect(refusal(await make(world, { projectId: project.id }))).toEqual(
        reached(notStarted.id, 1, 1),
      );
      await made(world, { projectId: project.id, typeId: stage.id, title: 'Bir aşama daha' });
    });
  });
});
