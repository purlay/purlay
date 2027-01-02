/**
 * The sweep of the attempts to open a GitHub issue as the build runs it (D-454, `workers.ts`): `sweep:github-operations` walks
 * the workspaces granted projects, takes a backlog of more than a batch whole in one look, a batch a transaction, keeps what is
 * within its thirty days and leaves a workspace that lost the grant alone.
 *
 * @needs-modules projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { closeIntegrationDatabase, sql, withRollback, type Executor } from '@purlay/db';
import { markLifted, suspendedOnceListed } from '../../../testing/suspension-world';
import type { ProjectDetail } from '@purlay/types';
import { composition } from '../../../composition';
import { createApp } from '../../../ingress/http/app';
import type { EventBus } from '../../../platform/events';
import type { RunningWorker } from '../../../modules/workers/module-workers';
import { aMovableClock, aRecordingLogger, testDependencies } from '../../../testing/doubles';
import { aGrant } from '../../../testing/facts';
import { aSignedInUser, type SignedInUser } from '../../../testing/signed-in';
import { aUniqueSlug } from '../../../testing/users';
import { runOnePass } from '../../../testing/worker-pass';
import { GITHUB_OPERATIONS_KEPT_DAYS, GITHUB_OPERATIONS_SWEEP_BATCH } from '../work-item-github';

afterAll(async () => {
  await closeIntegrationDatabase();
});

const DAY_MS = 86_400_000;
const HOUR_MS = 60 * 60_000;

const bus: EventBus = {
  publish: () => Promise.resolve(),
  subscribe: () => true,
  unsubscribe: () => undefined,
  forget: () => undefined,
};

const sweep = (): RunningWorker => {
  const worker = composition.workers.find(
    ({ module, name }) => module === 'projects' && name === 'sweep:github-operations',
  );
  if (worker === undefined) throw new Error('the build carries no sweep of GitHub attempts');
  return worker;
};

type Clock = ReturnType<typeof aMovableClock>;

/** A workspace of its owner with one project and one item: the item's and the workspace's ids. */
const aWorkspaceWithAnItem = async (
  db: Executor,
  clock: Clock,
  owner: SignedInUser,
): Promise<{ readonly workspaceId: string; readonly itemId: string }> => {
  const workspace = await db
    .insertInto('workspaces')
    .values({ name: 'Süpürge', slug: aUniqueSlug('gs') })
    .returning('id')
    .executeTakeFirstOrThrow();
  await db
    .insertInto('workspace_members')
    .values({ workspace_id: workspace.id, user_id: owner.userId, role: 'owner' })
    .execute();
  const call = async (path: string, body: unknown): Promise<{ id: string }> => {
    clock.advance(5);
    const app = createApp(testDependencies({ database: db, clock, composition }));
    const response = await app.handle(
      new Request(`https://purlay.test/api/workspaces/${workspace.id}${path}`, {
        method: 'POST',
        headers: { cookie: owner.cookie, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
    );
    expect(response.status).toBe(201);
    return (await response.json()) as { id: string };
  };
  const project = (await call('/projects', {
    templateId: 'simple-list',
    name: 'Kurulum',
  })) as ProjectDetail;
  const item = await call('/work-items', { title: 'Montaj', projectId: project.id });
  return { workspaceId: workspace.id, itemId: item.id };
};

/** `count` refused attempts on the item by its owner, last changed at `at`. */
const someAttempts = async (
  db: Executor,
  place: { readonly workspaceId: string; readonly itemId: string },
  actorId: string,
  count: number,
  at: Date,
): Promise<void> => {
  await sql`
    insert into work_item_github_operations (id, workspace_id, work_item_id, actor_id, client_request_id, content_digest,
                                             repository_id, repository_full_name, marker, status, reason, created_at, updated_at)
    select gen_random_uuid(), ${place.workspaceId}::uuid, ${place.itemId}::uuid, ${actorId}::uuid, request, ${'a'.repeat(64)},
           77, 'acme/api', '<!-- purlay:' || request || ' -->', 'refused', 'no-access', ${at}, ${at}
      from (select gen_random_uuid() as request from generate_series(1, ${count}::int)) as requests`.execute(
    db,
  );
};

const attemptsIn = async (db: Executor, workspaceId: string): Promise<number> => {
  const row = await db
    .selectFrom('work_item_github_operations')
    .select((eb) => eb.fn.countAll<string>().as('count'))
    .where('workspace_id', '=', workspaceId)
    .executeTakeFirstOrThrow();
  return Number(row.count);
};

/** One whole pass of the loop, as the build starts it. */
const runOnce = async (
  db: Executor,
  clock: Clock,
  entitledFor = composition.entitledFor,
): Promise<readonly unknown[]> =>
  await runOnePass(sweep(), {
    database: db,
    clock,
    log: aRecordingLogger().log,
    bus,
    portsFor: composition.portsFor,
    entitledFor,
  });

describe('integration: the sweep of the attempts to open a GitHub issue, as the build runs it', () => {
  test('looks every hour', () => {
    expect(sweep().intervalMs).toBe(HOUR_MS);
  });

  test('takes a backlog of more than a batch whole in one look, keeps what is within its thirty days, and leaves a workspace that lost the grant alone', async () => {
    await withRollback(async (db) => {
      const clock = aMovableClock();
      const ada = await aSignedInUser(db, clock, 'ada');
      const granted = await aWorkspaceWithAnItem(db, clock, ada);
      const lost = await aWorkspaceWithAnItem(db, clock, ada);
      await aGrant(db, lost.workspaceId, 'projects', 'off');
      const old = new Date(clock.now().getTime() - (GITHUB_OPERATIONS_KEPT_DAYS + 1) * DAY_MS);
      const recent = new Date(clock.now().getTime() - (GITHUB_OPERATIONS_KEPT_DAYS - 1) * DAY_MS);
      await someAttempts(db, granted, ada.userId, GITHUB_OPERATIONS_SWEEP_BATCH + 1, old);
      await someAttempts(db, granted, ada.userId, 1, recent);
      await someAttempts(db, lost, ada.userId, 1, old);

      expect(await runOnce(db, clock)).toEqual([]);
      expect(await attemptsIn(db, granted.workspaceId)).toBe(1);
      expect(await attemptsIn(db, lost.workspaceId)).toBe(1);

      // Two days on, the recent one is past its thirty days too.
      clock.advance(2 * DAY_MS);
      expect(await runOnce(db, clock)).toEqual([]);
      expect(await attemptsIn(db, granted.workspaceId)).toBe(0);
    });
  });
});

describe('integration: the sweep of GitHub attempts and a suspended workspace (D-569)', () => {
  test('nothing of a workspace suspended between the listing and its visit is swept, another’s is, and it is once lifted', async () => {
    await withRollback(async (db) => {
      const clock = aMovableClock();
      const ada = await aSignedInUser(db, clock, 'ada');
      const closed = await aWorkspaceWithAnItem(db, clock, ada);
      const open = await aWorkspaceWithAnItem(db, clock, ada);
      const old = new Date(clock.now().getTime() - (GITHUB_OPERATIONS_KEPT_DAYS + 1) * DAY_MS);
      for (const place of [closed, open]) await someAttempts(db, place, ada.userId, 1, old);
      const listed = suspendedOnceListed(composition.entitledFor, closed.workspaceId, clock.now());
      expect(await runOnce(db, clock, listed)).toEqual([]);
      expect(await attemptsIn(db, closed.workspaceId)).toBe(1);
      expect(await attemptsIn(db, open.workspaceId)).toBe(0);

      await markLifted(db, closed.workspaceId, clock.now());
      expect(await runOnce(db, clock)).toEqual([]);
      expect(await attemptsIn(db, closed.workspaceId)).toBe(0);
    });
  });
});
