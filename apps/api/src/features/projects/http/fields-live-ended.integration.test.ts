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
import { messageId, type ProjectDetail } from '@purlay/types';
import { createApp, type HttpApplication } from '../../../ingress/http/app';
import { systemClock } from '../../../platform/clock';
import { testDependencies } from '../../../testing/doubles';
import { listenAs, type Ear } from '../../../testing/live-ear';
import { aSession, aSignedInUser, type SignedInUser } from '../../../testing/signed-in';
import { aUniqueSlug } from '../../../testing/users';
import { SESSION_COOKIE } from '../../../platform/cookies';

const ORIGIN = 'https://purlay.test';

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

const eventsOf = async (ear: Ear): Promise<readonly string[]> =>
  (await ear.heard()).map(({ event }) => event);

describe('integration: a socket whose access has ended hears nothing of a project', () => {
  test.each(ENDINGS)('the person %s', async (_how, end) => {
    const world = await aWorld();
    const [theirs, witness] = await listenAs(app, port, [world.member.cookie, world.owner.cookie]);
    try {
      const ended = await end(world);
      expect(ended.status).toBeLessThan(300);
      const made = await call('POST', world.fields, world.owner.cookie, {
        id: messageId(systemClock.now()),
        name: 'Aşama',
        kind: 'text',
      });
      expect(made.status).toBe(201);
      expect(await eventsOf(witness)).toContain('PROJECT_CHANGED');
      expect(await eventsOf(theirs)).not.toContain('PROJECT_CHANGED');
    } finally {
      theirs.close();
      witness.close();
    }
  });
});
