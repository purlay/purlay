/**
 * A project's snapshot over HTTP (D-366, design §6.20, §6.25): every item of the project in its compact shape, in one answer,
 * with a validator, and `304` while nothing in it changed — and `200` after any change that reaches a row of it, including the
 * changes that leave `updated_at` behind (an erasure's sweep, a fact delivered late, a write that commits after a later one).
 *
 * @needs-modules projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { gzipSync } from 'node:zlib';
import { Value } from '@sinclair/typebox/value';
import { closeIntegrationDatabase, sql, withRollback, type Executor } from '@purlay/db';
import {
  ProjectSnapshot,
  WORK_ITEMS_PER_PROJECT_MAX,
  type ProjectDetail,
  type UserRole,
  type WorkItem,
} from '@purlay/types';
import { composition } from '../../../composition';
import { fixedClock } from '../../../platform/clock';
import { NOW, testDependencies } from '../../../testing/doubles';
import { aSignedInUser, type SignedInUser } from '../../../testing/signed-in';
import { aLinkGraph, aProjectWorld, PROJECT_WORLDS } from '../../../testing/projects-volume';
import { aUniqueSlug } from '../../../testing/users';
import { createApp } from '../../../ingress/http/app';
import { requireWorkspaceMembership } from '../../../platform/tenancy';
import { projectSnapshot } from '../snapshot';

afterAll(async () => {
  await closeIntegrationDatabase();
});

const ORIGIN = 'https://purlay.test';
/** Design §6.23 (plan G2.4): the large project's snapshot is held to its lines with this many links in it. */
const VOLUME_LINKS = 2_000;
/** Generous for a shared, loaded machine, as the dashboard's volume test; the measured times are printed beside it. */
const SNAPSHOT_BUDGET_MS = 2_000;
let tick = 0;
const nextClock = (): ReturnType<typeof fixedClock> =>
  fixedClock(new Date(NOW.getTime() + (tick += 5)));

interface Answer {
  readonly status: number;
  readonly body: unknown;
  readonly etag: string | null;
  readonly cacheControl: string | null;
  readonly text: string;
}

const caller = (db: Executor) => {
  // One application for the caller, so a timing is the request's and not the application's making.
  const app = createApp(testDependencies({ database: db, clock: nextClock(), composition }));
  return async (
    method: string,
    path: string,
    who: SignedInUser | null,
    options: { readonly body?: unknown; readonly ifNoneMatch?: string } = {},
  ): Promise<Answer> => {
    const headers: Record<string, string> = who === null ? {} : { cookie: who.cookie };
    if (options.body !== undefined) headers['content-type'] = 'application/json';
    if (options.ifNoneMatch !== undefined) headers['if-none-match'] = options.ifNoneMatch;
    const response = await app.handle(
      new Request(`${ORIGIN}${path}`, {
        method,
        headers,
        ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
      }),
    );
    const text = await response.text();
    return {
      status: response.status,
      body: text === '' ? null : (JSON.parse(text) as unknown),
      etag: response.headers.get('etag'),
      cacheControl: response.headers.get('cache-control'),
      text,
    };
  };
};

const code = (answer: Answer): unknown =>
  (answer.body as { error?: { code?: string } } | null)?.error?.code;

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
    .values({ name: 'Snapshot', slug: aUniqueSlug('snap') })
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

/** A Staged delivery project, five stages in it, a task under the first and a sub-task under that. */
const aWorld = async (
  db: Executor,
): Promise<{
  readonly call: ReturnType<typeof caller>;
  readonly w: Workspace;
  readonly ada: SignedInUser;
  readonly project: ProjectDetail;
  readonly path: string;
  readonly items: string;
  readonly task: WorkItem;
  readonly sub: WorkItem;
}> => {
  const call = caller(db);
  const w = await aWorkspace(db, { ada: 'owner', bob: 'member' });
  const ada = person(w, 'ada');
  const project = (
    await call('POST', `/api/workspaces/${w.id}/projects`, ada, {
      body: { templateId: 'staged-delivery', name: 'Kurulum', startsOn: '2026-11-29' },
    })
  ).body as ProjectDetail;
  const items = `/api/workspaces/${w.id}/work-items`;
  const [stage] = (
    await db
      .selectFrom('work_items')
      .select('id')
      .where('project_id', '=', project.id)
      .orderBy('due_on')
      .execute()
  ).map((row) => row.id);
  const task = (
    await call('POST', items, ada, {
      body: { title: 'İş 1', projectId: project.id, parentId: stage },
    })
  ).body as WorkItem;
  const sub = (
    await call('POST', items, ada, {
      body: { title: 'ışık testi', projectId: project.id, parentId: task.id },
    })
  ).body as WorkItem;
  return {
    call,
    w,
    ada,
    project,
    path: `/api/workspaces/${w.id}/projects/${project.id}/items`,
    items,
    task,
    sub,
  };
};

describe('integration: a project’s snapshot', () => {
  test('every item of the project in the compact shape, by id, with no body; a weak validator the browser revalidates', async () => {
    await withRollback(async (db) => {
      const { call, ada, project, path, task, sub } = await aWorld(db);
      const read = await call('GET', path, ada);
      expect(read.status).toBe(200);
      expect(Value.Check(ProjectSnapshot, read.body)).toBe(true);
      const snapshot = read.body as ProjectSnapshot;
      expect(snapshot.projectId).toBe(project.id);
      expect(snapshot.items).toHaveLength(7);
      expect(snapshot.items.map((item) => item.id)).toEqual(
        snapshot.items.map((item) => item.id).toSorted(),
      );
      expect(snapshot.items.find((item) => item.id === sub.id)).toEqual({
        id: sub.id,
        number: sub.number ?? 0,
        priority: 'none',
        commentCount: 0,
        parentId: task.id,
        depth: 3,
        rank: sub.rank ?? '',
        typeId: sub.typeId ?? '',
        title: 'ışık testi',
        state: 'open',
        statusId: sub.statusId ?? '',
        assigneeId: null,
        startsOn: null,
        dueOn: null,
        estimateMinutes: null,
        remainingMinutes: null,
        completedAt: null,
        updatedAt: sub.updatedAt,
        updatedBy: ada.userId,
        createdBy: ada.userId,
      });
      expect(read.text).not.toContain('"body"');
      expect(read.etag).toMatch(/^W\/"[0-9a-f]{32}"$/);
      // The browser may keep it, but asks every time before it uses it; no shared cache keeps it.
      expect(read.cacheControl).toBe('private, no-cache');
    });
  });

  test('304 with no body while nothing changed; 200 with a new validator after any write, a move out included', async () => {
    await withRollback(async (db) => {
      const { call, w, ada, path, items, task, sub } = await aWorld(db);
      let etag = (await call('GET', path, ada)).etag ?? '';
      const again = await call('GET', path, ada, { ifNoneMatch: etag });
      expect([again.status, again.text, again.etag]).toEqual([304, '', etag]);
      // A save of what the item already holds changes nothing, and is answered 304 still.
      await call('PATCH', `${items}/${sub.id}`, ada, { body: { title: 'ışık testi' } });
      expect((await call('GET', path, ada, { ifNoneMatch: etag })).status).toBe(304);
      const changes: readonly (readonly [string, () => Promise<unknown>])[] = [
        [
          'a title',
          (): Promise<unknown> =>
            call('PATCH', `${items}/${sub.id}`, ada, { body: { title: 'Işık' } }),
        ],
        [
          'a state',
          (): Promise<unknown> =>
            call('PATCH', `${items}/${sub.id}`, ada, { body: { state: 'done' } }),
        ],
        [
          'a new item',
          (): Promise<unknown> =>
            call('POST', items, ada, { body: { title: 'Yeni', projectId: sub.projectId } }),
        ],
        ['a delete', (): Promise<unknown> => call('DELETE', `${items}/${sub.id}`, ada)],
        [
          'a move out of the project',
          (): Promise<unknown> =>
            call('PATCH', `${items}/${task.id}`, ada, { body: { projectId: null } }),
        ],
      ];
      for (const [what, change] of changes) {
        await change();
        const after = await call('GET', path, ada, { ifNoneMatch: etag });
        expect({ what, status: after.status }).toEqual({ what, status: 200 });
        expect(after.etag).not.toBe(etag);
        etag = after.etag ?? '';
      }
      expect(w.id).toBeDefined();
    });
  });

  test('a change that leaves `updated_at` behind still changes the validator: a sweep, a late fact, a write that commits after a later one, only who changed it, a reorder, one out and one in', async () => {
    await withRollback(async (db) => {
      const { call, ada, project, path, task, sub } = await aWorld(db);
      await db
        .updateTable('work_items')
        .set({ assignee_id: ada.userId })
        .where('id', '=', sub.id)
        .execute();
      let etag = (await call('GET', path, ada)).etag ?? '';
      const before = await db
        .selectFrom('work_items')
        .select('updated_at')
        .where('id', '=', sub.id)
        .executeTakeFirstOrThrow();
      const changes: readonly (readonly [string, () => Promise<unknown>])[] = [
        // The erasure hook takes an assignee off and leaves the time of change as it was.
        [
          'an assignee cleared by a sweep',
          (): Promise<unknown> =>
            db
              .updateTable('work_items')
              .set({ assignee_id: null })
              .where('id', '=', sub.id)
              .execute(),
        ],
        // A departure's fact stamps the time it was delivered, which may be earlier than the latest write.
        [
          'a change stamped earlier than the latest',
          (): Promise<unknown> =>
            db
              .updateTable('work_items')
              .set({
                title: 'Geç gelen',
                updated_at: new Date(before.updated_at.getTime() - 60_000),
              })
              .where('id', '=', task.id)
              .execute(),
        ],
        // Who last changed it, and nothing else: an older image's write, or a change of hands no time records.
        [
          'only who last changed it',
          (): Promise<unknown> =>
            db
              .updateTable('work_items')
              .set({ updated_by: null })
              .where('id', '=', task.id)
              .execute(),
        ],
        // A reorder is the item's place, not its content: its time of change stays (design §6.28).
        [
          'a reorder alone',
          (): Promise<unknown> =>
            db.updateTable('work_items').set({ rank: 'zz' }).where('id', '=', task.id).execute(),
        ],
        // One out and one in, the count the same and no time later than the latest.
        [
          'one deleted and one made with an old time',
          async (): Promise<void> => {
            await db.deleteFrom('work_items').where('id', '=', sub.id).execute();
            await sql`insert into work_items (id, workspace_id, title, project_id, type_id, status_id, parent_id,
                        depth, parent_depth, created_at, updated_at, number, rank)
                      select ${crypto.randomUUID()}, workspace_id, 'Yerine', project_id, type_id, status_id, id,
                        depth + 1, depth, ${before.updated_at}, ${before.updated_at}, 9999, 'V'
                      from work_items where id = ${task.id}`.execute(db);
          },
        ],
      ];
      for (const [what, change] of changes) {
        await change();
        const after = await call('GET', path, ada, { ifNoneMatch: etag });
        expect({ what, status: after.status }).toEqual({ what, status: 200 });
        etag = after.etag ?? '';
      }
      expect(project.id).toBeDefined();
    });
  });

  test('an archived project’s snapshot is read; another workspace’s project, or none, is not found, whatever validator is sent', async () => {
    await withRollback(async (db) => {
      const { call, w, ada, project, path } = await aWorld(db);
      const etag = (await call('GET', path, ada)).etag ?? '';
      await call('PATCH', `/api/workspaces/${w.id}/projects/${project.id}`, ada, {
        body: { archived: true },
      });
      const archived = await call('GET', path, ada);
      expect([archived.status, (archived.body as ProjectSnapshot).items.length]).toEqual([200, 7]);
      const other = await aWorld(db);
      const crossed = await call(
        'GET',
        `/api/workspaces/${w.id}/projects/${other.project.id}/items`,
        ada,
        {
          ifNoneMatch:
            other.path === '' ? '' : ((await other.call('GET', other.path, other.ada)).etag ?? ''),
        },
      );
      expect([crossed.status, code(crossed)]).toEqual([404, 'PROJECT_NOT_FOUND']);
      for (const missing of [crypto.randomUUID(), 'not-a-uuid']) {
        const none = await call('GET', `/api/workspaces/${w.id}/projects/${missing}/items`, ada, {
          ifNoneMatch: etag,
        });
        expect([none.status, code(none)]).toEqual([404, 'PROJECT_NOT_FOUND']);
      }
      // A stranger to the workspace is told nothing of it.
      const stranger = await aSignedInUser(db, nextClock(), 'stranger');
      const refused = await call('GET', path, stranger, { ifNoneMatch: etag });
      expect([refused.status, code(refused)]).toEqual([404, 'WORKSPACE_NOT_FOUND']);
    });
  });

  test(`a project of ${String(WORK_ITEMS_PER_PROJECT_MAX)} items and ${String(VOLUME_LINKS)} links in one answer within the design’s bounds, and its 304`, async () => {
    await withRollback(async (db) => {
      const world = await aProjectWorld(db, PROJECT_WORLDS.large);
      // Every link to another project's item, so each far end is named too: the heaviest snapshot those links make.
      const before = await aProjectWorld(db, PROJECT_WORLDS.large, {
        workspaceId: world.workspaceId,
        ownerId: world.ownerId,
      });
      await aLinkGraph(db, [before, world], VOLUME_LINKS);
      const owner = await aSignedInUser(db, nextClock(), 'owner');
      await db
        .insertInto('workspace_members')
        .values({ workspace_id: world.workspaceId, user_id: owner.userId, role: 'owner' })
        .execute();
      const call = caller(db);
      const path = `/api/workspaces/${world.workspaceId}/projects/${world.projectId}/items`;
      const times: number[] = [];
      let answer: Answer | undefined;
      for (let run = 0; run < 5; run += 1) {
        const started = performance.now();
        answer = await call('GET', path, owner);
        times.push(performance.now() - started);
      }
      if (answer === undefined) throw new Error('no answer');
      expect(answer.status).toBe(200);
      const snapshot = answer.body as ProjectSnapshot;
      expect(snapshot.items).toHaveLength(WORK_ITEMS_PER_PROJECT_MAX);
      expect(snapshot.links).toHaveLength(VOLUME_LINKS);
      expect(snapshot.linkedItems?.length).toBeGreaterThan(0);
      const raw = Buffer.byteLength(answer.text);
      const gzipped = gzipSync(answer.text).length;
      expect(gzipped).toBeLessThan(600 * 1024);
      const unchanged: number[] = [];
      for (let run = 0; run < 5; run += 1) {
        const started = performance.now();
        const same = await call('GET', path, owner, { ifNoneMatch: answer.etag ?? '' });
        unchanged.push(performance.now() - started);
        expect(same.status).toBe(304);
      }
      const median = (values: readonly number[]): number =>
        values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
      process.stdout.write(
        `snapshot of ${String(WORK_ITEMS_PER_PROJECT_MAX)} items, ${String(VOLUME_LINKS)} links and ${String(snapshot.linkedItems?.length)} far items: ${(raw / 1024).toFixed(0)} KB raw, ${(gzipped / 1024).toFixed(0)} KB gzipped; ` +
          `200 median ${median(times).toFixed(0)} ms (max ${Math.max(...times).toFixed(0)}), 304 median ${median(unchanged).toFixed(1)} ms (max ${Math.max(...unchanged).toFixed(1)})\n`,
      );
      // Design §6.23's lines at 5 000 items (400 ms whole, 20 ms unchanged) are held by `budget:latency`'s reference run (D-49);
      // here a loaded machine's bound, and the shape that keeps the 304 cheap: three statements whatever the links (audit F7).
      expect(median(times)).toBeLessThan(SNAPSHOT_BUDGET_MS);
      expect(median(unchanged)).toBeLessThan(SNAPSHOT_BUDGET_MS);
      const context = await requireWorkspaceMembership(db, owner.userId, world.workspaceId);
      let statements = 0;
      const counted = db.withPlugin({
        transformQuery: (args) => args.node,
        transformResult: (args) => {
          statements += 1;
          return Promise.resolve(args.result);
        },
      });
      const read = await projectSnapshot(counted, context, world.projectId, () => true);
      expect([read.unchanged, statements]).toEqual([true, 3]);
    });
  }, 60_000);
});
