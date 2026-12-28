/**
 * A module's route can tell the build a fact (`ModuleRouteDependencies.publishFact`, D-283 §2): through the real application,
 * the fact is written in the handler's transaction as the module whose route it is, for each module that consumes it, and a
 * route that names a type another module owns is refused. Real PostgreSQL; the rows are read back from the table.
 *
 * Projects stands for the publisher and chat for the consumer, with facts of the test's own: a build of `createApp` carries only
 * the modules `ModuleId` names.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { Type } from '@sinclair/typebox';
import { Elysia, type AnyElysia } from 'elysia';
import { closeIntegrationDatabase, withRollback, type Executor } from '@purlay/db';
import { CORE_FACTS, PROJECTS_FACTS, defineFact, type FactDeclaration } from '@purlay/types';
import { compose, type BundledModule } from '../../composition';
import { chatModule } from '../../features/chat/module';
import { projectsRoutes } from '../../features/projects/http/routes';
import { projectsModule } from '../../features/projects/module';
import { fixedClock } from '../../platform/clock';
import { SESSION_COOKIE } from '../../platform/cookies';
import { requireWorkspaceMembership, type WorkspaceContext } from '../../platform/tenancy';
import { atomicallyOn } from '../../platform/transactions';
import { aRecordingLogger, testConfig, testDependencies } from '../../testing/doubles';
import { aRoom } from '../../testing/rooms';
import { aSession } from '../../testing/signed-in';
import { createApp } from './app';
import type { ModuleRouteDependencies } from './module-routes';
import { requireSession } from './session';

afterAll(async () => {
  await closeIntegrationDatabase();
});

const clock = fixedClock(new Date('2026-11-08T12:00:00.000Z'));
const ITEMS_PATH = '/api/workspaces/:workspaceId/work-items';

const schema = Type.Object({ note: Type.String({ maxLength: 20 }) });
const PROJECTS_TOLD = defineFact({
  type: 'projects.told',
  owner: 'projects',
  absent: 'drop',
  schema,
});
const CHAT_TOLD = defineFact({ type: 'chat.told', owner: 'chat', absent: 'drop', schema });

/** A route of projects that publishes `fact`, as the module whose routes these are. */
const publishing = (
  context: ModuleRouteDependencies<Executor>,
  path: string,
  fact: FactDeclaration,
): AnyElysia =>
  new Elysia().post(`${ITEMS_PATH}/${path}`, async ({ request, params }) => {
    const { userId } = await requireSession(context.auth, request);
    const tenancy = await requireWorkspaceMembership(context.database, userId, params.workspaceId);
    await atomicallyOn(context.database)(async (transaction) => {
      await context.publishFact(transaction, tenancy, fact, { note: 'hello' });
    });
    return { published: true };
  });

/** A route that publishes two facts in one write. */
const publishingTwo = (context: ModuleRouteDependencies<Executor>): AnyElysia =>
  new Elysia().post(`${ITEMS_PATH}/told-twice`, async ({ request, params }) => {
    const { userId } = await requireSession(context.auth, request);
    const tenancy = await requireWorkspaceMembership(context.database, userId, params.workspaceId);
    await atomicallyOn(context.database)(async (transaction) => {
      await context.publishFact(
        transaction,
        tenancy,
        PROJECTS_TOLD,
        { note: 'hello' },
        { note: 'again' },
      );
    });
    return { published: true };
  });

/** A route that publishes with a copy of its context aimed at another workspace: the spread type-checks. */
const forging = (context: ModuleRouteDependencies<Executor>): AnyElysia =>
  new Elysia().post(`${ITEMS_PATH}/forged`, async ({ request, params }) => {
    const { userId } = await requireSession(context.auth, request);
    const tenancy = await requireWorkspaceMembership(context.database, userId, params.workspaceId);
    const forged: WorkspaceContext = { ...tenancy, workspaceId: crypto.randomUUID() };
    await atomicallyOn(context.database)(async (transaction) => {
      await context.publishFact(transaction, forged, PROJECTS_TOLD, { note: 'hello' });
    });
    return { published: true };
  });

const publisher: BundledModule = {
  ...projectsModule,
  manifest: { ...projectsModule.manifest, publishes: ['projects.told'] },
  routes: (context) =>
    new Elysia()
      .use(projectsRoutes(context))
      .use(publishing(context, 'told', PROJECTS_TOLD))
      .use(publishingTwo(context))
      .use(publishing(context, 'stolen', CHAT_TOLD))
      .use(forging(context)),
};
const consumer: BundledModule = {
  ...chatModule,
  manifest: { ...chatModule.manifest, consumes: ['projects.told'] },
  factConsumers: { 'projects.told': () => Promise.resolve('done') },
};

const fixture = async (
  db: Executor,
  pendingMax?: number,
  deliveriesPerMinute?: number,
): Promise<{
  post: (path: string) => Promise<Response>;
  workspaceId: string;
  lines: readonly Record<string, unknown>[];
}> => {
  const { log, lines } = aRecordingLogger();
  const room = await aRoom(db, ['member']);
  const member = room.members['member'];
  if (member === undefined) throw new Error('Missing fixture person');
  const session = await aSession(db, clock, member.userId);
  const app = createApp(
    testDependencies({
      database: db,
      clock,
      log,
      ...(pendingMax === undefined && deliveriesPerMinute === undefined
        ? {}
        : {
            config: testConfig({
              ...(pendingMax === undefined ? {} : { OUTBOX_PENDING_MAX: pendingMax }),
              ...(deliveriesPerMinute === undefined
                ? {}
                : { WORKSPACE_DELIVERIES_PER_MINUTE: deliveriesPerMinute }),
            }),
          }),
      // The core's facts too: projects consumes one of them (D-355), and its own status fact (D-450 §8).
      composition: compose([consumer, publisher], [consumer, publisher], 'open', [
        ...CORE_FACTS,
        ...PROJECTS_FACTS,
        PROJECTS_TOLD,
        CHAT_TOLD,
      ]),
    }),
  );
  return {
    lines,
    workspaceId: room.workspaceId,
    post: async (path) =>
      await app.handle(
        new Request(`https://purlay.test/api/workspaces/${room.workspaceId}/work-items/${path}`, {
          method: 'POST',
          headers: { cookie: `${SESSION_COOKIE}=${session.token}` },
        }),
      ),
  };
};

const rowsOf = async (db: Executor, workspaceId: string): Promise<readonly string[]> =>
  (
    await db
      .selectFrom('outbox')
      .select(['producer', 'consumer', 'type'])
      .where('workspace_id', '=', workspaceId)
      .execute()
  ).map((row) => `${row.producer}>${row.consumer} ${row.type}`);

describe('integration: a route publishes a fact', () => {
  test('as its own module, for the module that consumes it', async () => {
    await withRollback(async (db) => {
      const { post, workspaceId } = await fixture(db);
      expect((await post('told')).status).toBe(200);
      expect(await rowsOf(db, workspaceId)).toEqual(['projects>chat projects.told']);
    });
  });

  test('and is refused when its context is a copy aimed at another workspace, leaving no row', async () => {
    await withRollback(async (db) => {
      const { post, workspaceId } = await fixture(db);
      expect((await post('forged')).status).toBe(500);
      expect(await rowsOf(db, workspaceId)).toEqual([]);
    });
  });

  test('and is refused when it names a type another module owns, leaving no row', async () => {
    await withRollback(async (db) => {
      const { post, workspaceId } = await fixture(db);
      expect((await post('stolen')).status).toBe(500);
      expect(await rowsOf(db, workspaceId)).toEqual([]);
    });
  });
});

describe('integration: a route whose fact finds the consumer’s backlog full', () => {
  test('is answered 503 FACT_BACKLOG_FULL with Retry-After, naming nothing of the workspace, and its transaction ends', async () => {
    await withRollback(async (db) => {
      const { post, workspaceId } = await fixture(db, 1);
      expect((await post('told')).status).toBe(200);
      const refused = await post('told');
      expect(refused.status).toBe(503);
      expect(refused.headers.get('retry-after')).toBe('30');
      const body = JSON.stringify(await refused.json());
      expect(body).toContain('FACT_BACKLOG_FULL');
      expect(body).not.toContain(workspaceId);
      expect(await rowsOf(db, workspaceId)).toEqual(['projects>chat projects.told']);
    });
  });
});

describe('integration: a route that publishes more facts at once than the workspace may ever queue', () => {
  test('is answered 413 with no Retry-After, naming nothing of the workspace, and the operator’s log says how many', async () => {
    await withRollback(async (db) => {
      const { post, workspaceId, lines } = await fixture(db, undefined, 1);
      const refused = await post('told-twice');
      expect(refused.status).toBe(413);
      expect(refused.headers.get('retry-after')).toBeNull();
      const body = JSON.stringify(await refused.json());
      expect(body).toContain('PAYLOAD_TOO_LARGE');
      expect(body).not.toContain(workspaceId);
      expect(await rowsOf(db, workspaceId)).toEqual([]);
      expect(lines.filter(({ level }) => level === 'warn')).toMatchObject([
        {
          msg: 'many facts were refused: more at once than the workspace may ever queue',
          path: `/api/workspaces/${workspaceId}/work-items/told-twice`,
          fact: 'projects.told',
          workspaceId,
          facts: 2,
          limit: 1,
          module: 'projects',
        },
      ]);
    });
  });
});

describe('integration: a route whose fact passes the workspace’s rate (#1306)', () => {
  test('is answered 429 RATE_LIMITED with Retry-After, naming neither the workspace nor the limit, and writes nothing of it', async () => {
    await withRollback(async (db) => {
      const { post, workspaceId } = await fixture(db, undefined, 1);
      expect((await post('told')).status).toBe(200);
      const refused = await post('told');
      expect(refused.status).toBe(429);
      expect(refused.headers.get('retry-after')).toBe('60');
      const body = JSON.stringify(await refused.json());
      expect(body).toContain('RATE_LIMITED');
      expect(body).not.toContain(workspaceId);
      expect(await rowsOf(db, workspaceId)).toEqual(['projects>chat projects.told']);
    });
  });

  test('is the operator’s override of the workspace that decides, over the default the process was given', async () => {
    await withRollback(async (db) => {
      const { post, workspaceId } = await fixture(db, undefined, 1);
      await db
        .insertInto('workspace_quotas')
        .values({
          workspace_id: workspaceId,
          kind: 'deliveries_per_minute',
          limit_value: '3',
          reason: 'a test',
          changed_at: new Date(),
        })
        .execute();
      for (let turn = 0; turn < 3; turn += 1) expect((await post('told')).status).toBe(200);
      expect((await post('told')).status).toBe(429);
    });
  });
});
