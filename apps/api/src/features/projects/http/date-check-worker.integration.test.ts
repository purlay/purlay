/**
 * The daily date check as the build runs it (D-375, `workers.ts`): the loop projects hands the framework walks the workspaces
 * granted the module, writes the line the calendar moved in each with no actor, writes it once a day however often it looks,
 * and leaves a workspace that lost the grant alone.
 *
 * @needs-modules projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { closeIntegrationDatabase, withRollback, type Executor } from '@purlay/db';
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

afterAll(async () => {
  await closeIntegrationDatabase();
});

const DAY_MS = 86_400_000;
const QUARTER_HOUR_MS = 15 * 60_000;

const bus: EventBus = {
  publish: () => Promise.resolve(),
  subscribe: () => true,
  unsubscribe: () => undefined,
  forget: () => undefined,
};

const dateCheck = (): RunningWorker => {
  const worker = composition.workers.find(
    ({ module, name }) => module === 'projects' && name === 'check:dates',
  );
  if (worker === undefined) throw new Error('the build carries no date check of projects');
  return worker;
};

type Clock = ReturnType<typeof aMovableClock>;

/** A workspace of its owner with one project whose one item is due on `dueOn`. */
const aWorkspaceWithAnItemDue = async (
  db: Executor,
  clock: Clock,
  owner: SignedInUser,
  dueOn: string,
): Promise<{
  readonly workspaceId: string;
  readonly projectId: string;
  readonly itemId: string;
}> => {
  const workspace = await db
    .insertInto('workspaces')
    .values({ name: 'Takvim', slug: aUniqueSlug('dc') })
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
  const item = await call('/work-items', { title: 'Montaj', projectId: project.id, dueOn });
  return { workspaceId: workspace.id, projectId: project.id, itemId: item.id };
};

/** One whole pass of the loop, as the build starts it. */
const runOnce = async (
  db: Executor,
  clock: Clock,
  entitledFor = composition.entitledFor,
): Promise<readonly unknown[]> =>
  await runOnePass(dateCheck(), {
    database: db,
    clock,
    log: aRecordingLogger().log,
    bus,
    portsFor: composition.portsFor,
    entitledFor,
  });

const healthLinesOf = async (
  db: Executor,
  projectId: string,
): Promise<readonly Record<string, string | null>[]> =>
  await db
    .selectFrom('project_events')
    .select(['kind', 'from_health', 'to_health', 'cause', 'cause_ref', 'actor_id', 'dedupe_key'])
    .where('project_id', '=', projectId)
    .where('to_health', 'is not', null)
    .orderBy('occurred_at')
    .orderBy('id')
    .execute();

describe('integration: the date check projects runs in the background', () => {
  test('looks at least every quarter of an hour', () => {
    expect(dateCheck().intervalMs).toBe(QUARTER_HOUR_MS);
  });

  test('writes the health the calendar moved, with no actor, once a day however often it looks', async () => {
    await withRollback(async (db) => {
      const clock = aMovableClock();
      const ada = await aSignedInUser(db, clock, 'ada');
      const { projectId, itemId } = await aWorkspaceWithAnItemDue(db, clock, ada, '2026-09-09');

      // On the due day the item is not late yet: nothing to write.
      expect(await runOnce(db, clock)).toEqual([]);
      expect(await healthLinesOf(db, projectId)).toEqual([]);

      clock.advance(DAY_MS);
      expect(await runOnce(db, clock)).toEqual([]);
      const line = {
        kind: 'health_changed',
        from_health: 'on_track',
        to_health: 'at_risk',
        cause: 'item_overdue',
        cause_ref: itemId,
        actor_id: null,
        dedupe_key: `${projectId}:date_check:2026-09-10`,
      };
      expect(await healthLinesOf(db, projectId)).toEqual([line]);

      // The next look a quarter of an hour on finds the health already written.
      clock.advance(QUARTER_HOUR_MS);
      expect(await runOnce(db, clock)).toEqual([]);
      expect(await healthLinesOf(db, projectId)).toEqual([line]);
    });
  });

  test('leaves a workspace that lost the grant of projects alone, and checks the others', async () => {
    await withRollback(async (db) => {
      const clock = aMovableClock();
      const ada = await aSignedInUser(db, clock, 'ada');
      const granted = await aWorkspaceWithAnItemDue(db, clock, ada, '2026-09-09');
      const lost = await aWorkspaceWithAnItemDue(db, clock, ada, '2026-09-09');
      await aGrant(db, lost.workspaceId, 'projects', 'off');

      clock.advance(DAY_MS);
      expect(await runOnce(db, clock)).toEqual([]);
      expect(await healthLinesOf(db, granted.projectId)).toHaveLength(1);
      expect(await healthLinesOf(db, lost.projectId)).toEqual([]);
    });
  });
});

describe('integration: the date check and a suspended workspace (D-569)', () => {
  test('a workspace suspended between the listing and its visit gets no health line, another does, and it does once lifted', async () => {
    await withRollback(async (db) => {
      const clock = aMovableClock();
      const ada = await aSignedInUser(db, clock, 'ada');
      const closed = await aWorkspaceWithAnItemDue(db, clock, ada, '2026-09-09');
      const open = await aWorkspaceWithAnItemDue(db, clock, ada, '2026-09-09');
      clock.advance(DAY_MS);
      const listed = suspendedOnceListed(composition.entitledFor, closed.workspaceId, clock.now());
      expect(await runOnce(db, clock, listed)).toEqual([]);
      expect(await healthLinesOf(db, closed.projectId)).toEqual([]);
      expect(await healthLinesOf(db, open.projectId)).toHaveLength(1);

      await markLifted(db, closed.workspaceId, clock.now());
      expect(await runOnce(db, clock)).toEqual([]);
      expect(await healthLinesOf(db, closed.projectId)).toHaveLength(1);
    });
  });
});
