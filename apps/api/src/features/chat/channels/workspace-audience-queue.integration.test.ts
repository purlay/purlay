/**
 * Everybody a project's frame is for is asked about in one statement, and nobody waits longer than one delivery may take
 * (D-514); the rules of the waiting are `platform/asked-together.test.ts`'s. Where the workspace asks nothing of how people sign in, a session is told apart by its member alone, so
 * sessions here are many ids of one member.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  cloneIntegrationDatabase,
  closeIntegrationDatabase,
  sql,
  type ClonedDatabase,
  type Executor,
} from '@purlay/db';
import type { ServerFrame } from '@purlay/types';
import { systemClock } from '../../../platform/clock';
import type { DeliveryLimits } from '../../../platform/asked-together';
import { aSignedInUser } from '../../../testing/signed-in';
import { countStatements } from '../../../testing/statement-counter';
import { aUniqueSlug } from '../../../testing/users';
import { workspaceFrameProjector } from './workspace-delivery';

let cloned: ClonedDatabase;
let db: Executor;
let workspaceId: string;
let userId: string;

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
  db = cloned.db;
  ({ userId } = await aSignedInUser(db, systemClock, 'sirada'));
  ({ id: workspaceId } = await db
    .insertInto('workspaces')
    .values({ name: 'Kalabalık', slug: aUniqueSlug('crowded') })
    .returning('id')
    .executeTakeFirstOrThrow());
  await db
    .insertInto('workspace_members')
    .values({ workspace_id: workspaceId, user_id: userId, role: 'member' })
    .execute();
}, CLONE_HOOK_MS);

afterAll(async () => {
  await cloned.drop();
  await closeIntegrationDatabase();
}, DROP_HOOK_MS);

const audienceOf = (database: Executor, limits?: DeliveryLimits) => {
  const projector = workspaceFrameProjector(
    database,
    systemClock,
    () => {
      throw new Error('a workspace without a sign-in policy reads no session lifetime');
    },
    limits,
  );
  return async (): Promise<string> => {
    return await Promise.resolve(
      projector(
        { sessionId: crypto.randomUUID(), userId },
        [],
        {
          event: 'PROJECT_CHANGED',
          data: { workspaceId, projectId: crypto.randomUUID(), what: 'fields' },
          ts: 1,
        },
        AbortSignal.timeout(20_000),
      ),
    ).then(
      (answer) => ('frame' in answer ? 'told' : 'closed'),
      (error: unknown) => (error instanceof Error ? error.name : 'failed'),
    );
  };
};

const many = async (count: number, ask: () => Promise<string>): Promise<readonly string[]> =>
  await Promise.all(Array.from({ length: count }, async () => await ask()));

/** Holds the table every read starts from until the returned function is called. */
const holdWorkspaces = async (): Promise<() => Promise<void>> => {
  const held = Promise.withResolvers<undefined>();
  const release = Promise.withResolvers<undefined>();
  const holder = db.transaction().execute(async (transaction) => {
    await sql`lock table workspaces in access exclusive mode`.execute(transaction);
    held.resolve(undefined);
    await release.promise;
  });
  await held.promise;
  return async () => {
    release.resolve(undefined);
    await holder;
  };
};

describe('integration: who waits for a project’s frame', () => {
  test('is asked together, however many they are', async () => {
    const counted = countStatements(db);
    const answers = await many(250, audienceOf(counted.db));

    expect(answers).toHaveLength(250);
    expect(new Set(answers)).toEqual(new Set(['told']));
    expect(counted.count()).toBe(1);
  });

  test('so is who is online: whom each shares a workspace with, and once whether it admits them', async () => {
    const counted = countStatements(db);
    const projector = workspaceFrameProjector(counted.db, systemClock, () => {
      throw new Error('a workspace without a sign-in policy reads no session lifetime');
    });
    const frame: ServerFrame = {
      event: 'PRESENCE',
      data: { changes: [{ userId, online: true, away: false, version: 1 }] },
      ts: 1,
    };
    const answers = await Promise.all(
      Array.from(
        { length: 250 },
        async () =>
          await projector(
            { sessionId: crypto.randomUUID(), userId },
            [],
            frame,
            AbortSignal.timeout(20_000),
          ),
      ),
    );
    expect(answers).toEqual(Array.from({ length: 250 }, () => ({ frame })));
    expect(counted.count()).toBe(2);
  });

  test('with the table held, everybody is refused when the read’s time is up, and the next is answered', async () => {
    const ask = audienceOf(db, { readMs: 200, waitMs: 5_000 });
    const release = await holdWorkspaces();
    try {
      expect(new Set(await many(250, ask))).toEqual(new Set(['TimeoutError']));
    } finally {
      await release();
    }
    expect(await ask()).toBe('told');
  });
});
