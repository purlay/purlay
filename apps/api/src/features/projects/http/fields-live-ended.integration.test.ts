/**
 * A socket open when its person's access ends hears nothing of a project afterwards (D-514), ended the way it is ended: by the
 * endpoint a person or an administrator calls. A field written after it reaches another open socket, the proof that it was told.
 *
 * @needs-modules chat, projects
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  cloneIntegrationDatabase,
  closeIntegrationDatabase,
  type ClonedDatabase,
  type Executor,
} from '@purlay/db';
import { messageId, parseServerMessage, type ProjectDetail } from '@purlay/types';
import { createApp, type HttpApplication } from '../../../ingress/http/app';
import { systemClock } from '../../../platform/clock';
import { testDependencies } from '../../../testing/doubles';
import { aSession, aSignedInUser, type SignedInUser } from '../../../testing/signed-in';
import { aUniqueSlug } from '../../../testing/users';
import { SESSION_COOKIE } from '../../../platform/cookies';

const ORIGIN = 'https://purlay.test';
const WAIT_MS = 5_000;

let cloned: ClonedDatabase;
let db: Executor;
let app: HttpApplication;
let port: number;

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
  db = cloned.db;
  app = createApp(testDependencies({ database: db, clock: systemClock }));
  port = app.listen(0);
}, CLONE_HOOK_MS);

afterAll(async () => {
  await app.stop(true);
  await cloned.drop();
  await closeIntegrationDatabase();
}, DROP_HOOK_MS);

const call = async (
  method: string,
  path: string,
  cookie: string,
  body?: unknown,
): Promise<Response> =>
  await app.handle(
    new Request(`${ORIGIN}${path}`, {
      method,
      headers: {
        cookie,
        origin: ORIGIN,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  );

interface Ear {
  /** The names of the frames written to the socket, once it is closed or has answered a ping. */
  readonly heard: () => Promise<readonly string[]>;
  readonly close: () => void;
}

const listenAs = async (cookie: string): Promise<Ear> => {
  // Bun's header-bearing overload is absent from the DOM WebSocket type, as in the existing socket suites.
  const socket = new WebSocket(`ws://localhost:${String(port)}/ws`, {
    headers: { cookie, origin: ORIGIN },
  } as unknown as string[]);
  const events: string[] = [];
  let answered: (() => void) | undefined;
  let closed = false;
  socket.addEventListener('message', (message) => {
    const parsed = parseServerMessage(String(message.data));
    if (parsed.kind !== 'frame') return;
    if (parsed.frame.event === 'PONG') answered?.();
    else events.push(parsed.frame.event);
  });
  socket.addEventListener('close', () => {
    closed = true;
    answered?.();
  });
  await new Promise<void>((resolve, reject) => {
    socket.addEventListener('open', () => {
      resolve();
    });
    socket.addEventListener('error', () => {
      reject(new Error('the socket did not open'));
    });
  });
  const ping = async (): Promise<void> => {
    if (closed) return;
    await new Promise<void>((resolve, reject) => {
      const late = setTimeout(() => {
        reject(new Error('neither a pong nor a close'));
      }, WAIT_MS);
      answered = (): void => {
        clearTimeout(late);
        resolve();
      };
      socket.send(JSON.stringify({ id: messageId(systemClock.now()), op: 'PING', payload: {} }));
    });
  };
  await ping();
  return {
    heard: async (): Promise<readonly string[]> => {
      await ping();
      return events;
    },
    close: (): void => {
      socket.close();
    },
  };
};

interface World {
  readonly workspace: string;
  readonly owner: SignedInUser;
  readonly member: SignedInUser;
  readonly fields: string;
}

const aWorld = async (): Promise<World> => {
  const owner = await aSignedInUser(db, systemClock, 'sahip');
  const member = await aSignedInUser(db, systemClock, 'üye');
  await db
    .updateTable('users')
    .set({ is_server_admin: true })
    .where('id', '=', owner.userId)
    .execute();
  const { id: workspace } = await db
    .insertInto('workspaces')
    .values({ name: 'Biten', slug: aUniqueSlug('ended') })
    .returning('id')
    .executeTakeFirstOrThrow();
  await db
    .insertInto('workspace_members')
    .values([
      { workspace_id: workspace, user_id: owner.userId, role: 'owner' },
      { workspace_id: workspace, user_id: member.userId, role: 'member' },
    ])
    .execute();
  const made = await call('POST', `/api/workspaces/${workspace}/projects`, owner.cookie, {
    templateId: 'simple-list',
    name: 'Depo',
  });
  expect(made.status).toBe(201);
  const project = ((await made.json()) as ProjectDetail).id;
  return {
    workspace,
    owner,
    member,
    fields: `/api/workspaces/${workspace}/projects/${project}/fields`,
  };
};

/** Every way a person’s access ends while their socket is open, each through its own endpoint. */
const ENDINGS: readonly (readonly [string, (world: World) => Promise<Response>])[] = [
  [
    'signs out',
    async ({ member }): Promise<Response> => await call('POST', '/auth/logout', member.cookie),
  ],
  [
    'signs out everywhere from another session',
    async ({ member }): Promise<Response> => {
      const other = await aSession(db, systemClock, member.userId);
      return await call('POST', '/auth/logout-all', `${SESSION_COOKIE}=${other.token}`);
    },
  ],
  [
    'ends the session from another one',
    async ({ member }): Promise<Response> => {
      const other = await aSession(db, systemClock, member.userId);
      return await call(
        'DELETE',
        `/api/me/sessions/${member.sessionId}`,
        `${SESSION_COOKIE}=${other.token}`,
      );
    },
  ],
  [
    'has their sessions ended by an administrator',
    async ({ owner, member }): Promise<Response> =>
      await call('POST', `/api/server/users/${member.userId}/revoke-sessions`, owner.cookie, {}),
  ],
  [
    'is suspended',
    async ({ owner, member }): Promise<Response> =>
      await call('PUT', `/api/server/accounts/${member.userId}/suspension`, owner.cookie),
  ],
  [
    'is removed from the workspace',
    async ({ workspace, owner, member }): Promise<Response> =>
      await call('DELETE', `/api/workspaces/${workspace}/members/${member.userId}`, owner.cookie),
  ],
  [
    'leaves the workspace',
    async ({ workspace, member }): Promise<Response> =>
      await call('DELETE', `/api/workspaces/${workspace}/membership`, member.cookie),
  ],
];

describe('integration: a socket whose access has ended hears nothing of a project', () => {
  test.each(ENDINGS)('the person %s', async (_how, end) => {
    const world = await aWorld();
    const theirs = await listenAs(world.member.cookie);
    const witness = await listenAs(world.owner.cookie);
    try {
      const ended = await end(world);
      expect(ended.status).toBeLessThan(300);
      const made = await call('POST', world.fields, world.owner.cookie, {
        id: messageId(systemClock.now()),
        name: 'Aşama',
        kind: 'text',
      });
      expect(made.status).toBe(201);
      expect(await witness.heard()).toContain('PROJECT_CHANGED');
      expect(await theirs.heard()).not.toContain('PROJECT_CHANGED');
    } finally {
      theirs.close();
      witness.close();
    }
  });
});
