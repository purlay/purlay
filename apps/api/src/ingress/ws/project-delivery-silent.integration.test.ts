/** A connection that goes silent under the question of who may have a project's frame (D-514, D-266). */
import net from 'node:net';
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  cloneIntegrationDatabase,
  closeIntegrationDatabase,
  createDatabase,
  leasingExecutor,
  sql,
  type ClonedDatabase,
  type Executor,
} from '@purlay/db';
import { projectFrames } from '../../features/chat/channels/workspace-audience';
import { workspaceFrameProjector } from '../../features/chat/channels/workspace-delivery';
import { systemClock } from '../../platform/clock';
import { moduleConnections } from '../../platform/module-budget';
import { aSignedInUser } from '../../testing/signed-in';
import { aUniqueSlug } from '../../testing/users';

let cloned: ClonedDatabase;
let db: Executor;

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
  db = cloned.db;
}, CLONE_HOOK_MS);

afterAll(async () => {
  await cloned.drop();
  await closeIntegrationDatabase();
}, DROP_HOOK_MS);

const noLifetime = (): never => {
  throw new Error('a workspace without a sign-in policy reads no session lifetime');
};

const aMember = async (): Promise<{ readonly workspaceId: string; readonly userId: string }> => {
  const { userId } = await aSignedInUser(db, systemClock, 'soran');
  const { id: workspaceId } = await db
    .insertInto('workspaces')
    .values({ name: 'Sessiz', slug: aUniqueSlug('silent') })
    .returning('id')
    .executeTakeFirstOrThrow();
  await db
    .insertInto('workspace_members')
    .values({ workspace_id: workspaceId, user_id: userId, role: 'member' })
    .execute();
  return { workspaceId, userId };
};

/**
 * The database behind a relay that can go silent: whichever connection carries the next statement passes nothing from then on,
 * either way, and every other passes. The statement is the one that asks who may have a frame.
 */
const aRelay = async (): Promise<{
  readonly url: string;
  readonly silenceNext: () => void;
  /** Passes on what was held, so that every connection can be ended as any other. */
  readonly speakAgain: () => void;
  readonly close: () => void;
}> => {
  const { rows } = await sql<{ name: string }>`select current_database() as name`.execute(db);
  const url = new URL(process.env['DATABASE_URL'] ?? '');
  const { hostname, port } = url;
  let armed = false;
  const open = new Set<net.Socket>();
  const held: (() => void)[] = [];
  const relay = net.createServer((inbound) => {
    const outbound = net.connect(Number(port), hostname);
    let silent = false;
    for (const socket of [inbound, outbound]) {
      open.add(socket);
      socket.on('error', () => undefined);
    }
    inbound.on('data', (bytes) => {
      if (armed && bytes.includes('access_policy_epoch')) {
        silent = true;
        armed = false;
      }
      if (silent)
        held.push(() => {
          silent = false;
          outbound.write(bytes);
        });
      else outbound.write(bytes);
    });
    outbound.on('data', (bytes) => {
      if (!silent) inbound.write(bytes);
    });
  });
  await new Promise<void>((resolve) => {
    relay.listen(0, '127.0.0.1', resolve);
  });
  url.hostname = '127.0.0.1';
  url.port = String((relay.address() as net.AddressInfo).port);
  url.pathname = `/${rows[0]?.name ?? ''}`;
  return {
    url: url.toString(),
    silenceNext: (): void => {
      armed = true;
    },
    speakAgain: (): void => {
      for (const pass of held.splice(0)) pass();
    },
    close: (): void => {
      for (const socket of open) socket.destroy();
      relay.close();
    },
  };
};

describe('integration: a silent connection under a frame’s delivery', () => {
  test('silent connections fail their own askers by the clock, and the next are answered', async () => {
    const { workspaceId, userId } = await aMember();
    const relay = await aRelay();
    const pool = createDatabase({
      connectionString: relay.url,
      poolSize: 10,
      onPoolError: (): void => undefined,
    });
    const leased = leasingExecutor(pool, moduleConnections([], 10));
    const atOnce = projectFrames(
      leased,
      systemClock,
      noLifetime,
      workspaceFrameProjector(leased, systemClock, noLifetime),
    );
    const ask = async (): Promise<string> =>
      await Promise.resolve(
        atOnce(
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
        (answer) => ('frame' in answer ? 'given' : 'refused'),
        (error: unknown) => (error instanceof Error ? error.name : 'failed'),
      );
    try {
      expect(await ask()).toBe('given');
      // As many as the share holds: neither a slot nor the queue of the workspace is left behind.
      for (let silences = 0; silences < 2; silences += 1) {
        relay.silenceNext();
        expect(await ask()).toBe('TimeoutError');
      }
      expect(await ask()).toBe('given');
    } finally {
      relay.speakAgain();
      // The executor that asked is the one that ends the pool: the other never took a connection.
      await leased.destroy();
      relay.close();
    }
  }, 30_000);
});
