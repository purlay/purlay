/**
 * Administration → Server → Workspaces over HTTP (D-567, #2518): one workspace's page, and a workspace the
 * administrator makes for somebody. The mounted application on a cloned database: only the server's
 * administrator is answered, only an account that may sign in is made an owner, the administrator is made no
 * member and reads nothing inside, and a request sent twice makes one workspace.
 */
import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test';
import {
  cloneIntegrationDatabase,
  createDatabase,
  type ClonedDatabase,
  type Executor,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
} from '@purlay/db';
import { ServerWorkspace, type Workspace } from '@purlay/types';
import { Value } from '@sinclair/typebox/value';
import * as events from '../../platform/events';
import { systemClock } from '../../platform/clock';
import { SESSION_COOKIE } from '../../platform/cookies';
import { comesToWait } from '../../testing/in-turn';
import { aRecordingLogger, testConfig, testDependencies } from '../../testing/doubles';
import { testNeeding } from '../../testing/needs';
import { aSession } from '../../testing/signed-in';
import { aKeptPassword, aUniqueSlug, aUserRow, type TestUser } from '../../testing/users';
import { createApp, type HttpApplication } from './app';

const ORIGIN = 'https://purlay.test';
const NOBODY = '01890000-0000-7000-8000-000000000000';

let cloned: ClonedDatabase;
let db: Executor;
let pool: ReturnType<typeof createDatabase>;
let app: HttpApplication;
const recorded = aRecordingLogger();

interface Person extends TestUser {
  readonly cookie: string;
}

const signedIn = async (name: string): Promise<Person> => {
  const user = await aUserRow(db, name);
  await aKeptPassword(db, user.userId);
  const { token } = await aSession(db, systemClock, user.userId);
  return { ...user, cookie: `${SESSION_COOKIE}=${token}` };
};

let admin: Person;
let stranger: Person;

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
  db = cloned.db;
  pool = createDatabase({ connectionString: cloned.connectionString, poolSize: 6 });
  app = createApp(
    testDependencies({
      database: pool,
      config: testConfig({ APP_URL: ORIGIN }),
      clock: systemClock,
      log: recorded.log,
    }),
  );
  admin = await signedIn('ada-admin');
  await db
    .updateTable('users')
    .set({ is_server_admin: true })
    .where('id', '=', admin.userId)
    .execute();
  stranger = await signedIn('sam-stranger');
}, CLONE_HOOK_MS);

afterAll(async () => {
  await pool.destroy();
  await cloned.drop();
}, DROP_HOOK_MS);

const send = async (
  cookie: string | undefined,
  method: string,
  path: string,
  body?: unknown,
): Promise<Response> =>
  await app.handle(
    new Request(`${ORIGIN}${path}`, {
      method,
      headers: {
        origin: ORIGIN,
        ...(cookie === undefined ? {} : { cookie }),
        'content-type': 'application/json',
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  );

const asked = (
  owner: TestUser,
  slug = aUniqueSlug('made'),
): { readonly name: string; readonly slug: string; readonly ownerEmail: string } => ({
  name: 'Akasya Mimarlık',
  slug,
  ownerEmail: owner.email,
});

const create = async (body: unknown, cookie: string = admin.cookie): Promise<Response> =>
  await send(cookie, 'POST', '/api/server/workspaces', body);

const refusalOf = async (
  response: Response,
): Promise<{ readonly status: number; readonly code: string; readonly reason?: string }> => {
  const { error } = (await response.json()) as {
    error: { code: string; details?: { reason?: string } };
  };
  return {
    status: response.status,
    code: error.code,
    ...(error.details?.reason === undefined ? {} : { reason: error.details.reason }),
  };
};

const workspacesAt = async (slug: string): Promise<readonly { readonly id: string }[]> =>
  await db.selectFrom('workspaces').select('id').where('slug', '=', slug).execute();

const trailOf = async (
  workspaceId: string,
): Promise<
  readonly {
    readonly action: string;
    readonly actor_user_id: string | null;
    readonly target_user_id: string | null;
  }[]
> =>
  await db
    .selectFrom('server_audit_log')
    .select(['action', 'actor_user_id', 'target_user_id'])
    .where('target_workspace_id', '=', workspaceId)
    .execute();

const made = async (response: Response): Promise<ServerWorkspace> => {
  const body: unknown = await response.json();
  if (!Value.Check(ServerWorkspace, body)) throw new Error('not a workspace of the console');
  return body;
};

describe('integration: Administration → Server — a workspace made for somebody (D-567)', () => {
  test('whoever is not the administrator is told there is no such route, and nothing is made', async () => {
    const owner = await signedIn('olive');
    const body = asked(owner);
    for (const cookie of [undefined, stranger.cookie, owner.cookie]) {
      const created = await send(cookie, 'POST', '/api/server/workspaces', body);
      expect(await refusalOf(created)).toEqual({ status: 404, code: 'ROUTE_NOT_FOUND' });
      const read = await send(cookie, 'GET', `/api/server/workspaces/${NOBODY}`);
      expect(await refusalOf(read)).toEqual({ status: 404, code: 'ROUTE_NOT_FOUND' });
    }
    expect(await workspacesAt(body.slug)).toEqual([]);
  });

  testNeeding('chat')('it starts with the channel every new workspace starts with', async () => {
    const workspace = await made(await create(asked(await signedIn('defne'))));
    expect(
      await db
        .selectFrom('channels')
        .select('name')
        .where('workspace_id', '=', workspace.id)
        .execute(),
    ).toEqual([{ name: 'general' }]);
  });

  test('the owner has it, and the administrator is no member of it', async () => {
    const told = spyOn(events, 'publishWorkspaceUpdated');
    const owner = await signedIn('defne');
    const body = asked(owner);
    const response = await create(body);
    expect(response.status).toBe(201);
    const workspace = await made(response);
    expect(workspace).toMatchObject({
      name: body.name,
      slug: body.slug,
      memberCount: 1,
      ownerCount: 1,
      owners: [{ id: owner.userId, suspended: false, canSignIn: true }],
      hasUsableOwner: true,
      deletedAt: null,
    });
    expect(
      await db
        .selectFrom('workspace_members')
        .select(['user_id', 'role'])
        .where('workspace_id', '=', workspace.id)
        .execute(),
    ).toEqual([{ user_id: owner.userId, role: 'owner' }]);
    // The session the owner already holds reads it.
    const theirs = (await (await send(owner.cookie, 'GET', '/api/workspaces')).json()) as readonly {
      workspace: Workspace;
    }[];
    expect(theirs.map((membership) => membership.workspace.id)).toEqual([workspace.id]);
    expect(told.mock.calls.map(([, , userIds, id]) => [userIds, id])).toEqual([
      [[owner.userId], workspace.id],
    ]);
    told.mockRestore();
    for (const path of ['', '/members', '/channels']) {
      const inside = await send(admin.cookie, 'GET', `/api/workspaces/${workspace.id}${path}`);
      expect(await refusalOf(inside)).toMatchObject({ status: 404 });
    }
    expect(await trailOf(workspace.id)).toEqual([
      {
        action: 'server.workspace_created',
        actor_user_id: admin.userId,
        target_user_id: owner.userId,
      },
    ]);
    expect(JSON.stringify(recorded.lines)).not.toContain(owner.email);
  });

  test('the address is found however it is typed', async () => {
    const owner = await signedIn('kaan');
    const response = await create({ ...asked(owner), ownerEmail: owner.email.toUpperCase() });
    expect(response.status).toBe(201);
    expect((await made(response)).owners.map(({ id }) => id)).toEqual([owner.userId]);
  });

  test('an address no account holds is answered as that', async () => {
    const body = { ...asked(stranger), ownerEmail: 'nobody-here@example.test' };
    expect(await refusalOf(await create(body))).toEqual({ status: 404, code: 'USER_NOT_FOUND' });
    expect(await workspacesAt(body.slug)).toEqual([]);
  });

  test.each([
    ['suspended', { suspended_at: new Date() }],
    ['waiting', { admission_state: 'pending' }],
    ['denied', { admission_state: 'denied' }],
    ['not yet proven', { admission_requires_verified_email: true }],
  ] as const)('an account that is %s is made the owner of nothing', async (_label, state) => {
    const owner = await signedIn('nobodyyet');
    await db.updateTable('users').set(state).where('id', '=', owner.userId).execute();
    const body = asked(owner);
    expect(await refusalOf(await create(body))).toEqual({
      status: 403,
      code: 'FORBIDDEN',
      reason: 'owner-unavailable',
    });
    expect(await workspacesAt(body.slug)).toEqual([]);
  });

  test('a taken short name is answered as that, and the workspace that holds it is untouched', async () => {
    const first = await signedIn('ilker');
    const second = await signedIn('selin');
    const body = asked(first);
    const held = await made(await create(body));
    for (const again of [
      { ...body, ownerEmail: second.email },
      { ...body, name: 'Gökçe Yazılım' },
    ]) {
      expect(await refusalOf(await create(again))).toEqual({
        status: 409,
        code: 'WORKSPACE_SLUG_TAKEN',
      });
    }
    expect(await workspacesAt(body.slug)).toEqual([{ id: held.id }]);
  });

  test('a workspace somebody made themselves is not answered as one the console made', async () => {
    const owner = await signedIn('elif');
    const body = asked(owner);
    const own = await send(owner.cookie, 'POST', '/api/workspaces', {
      name: body.name,
      slug: body.slug,
    });
    expect(own.status).toBe(201);
    expect(await refusalOf(await create(body))).toEqual({
      status: 409,
      code: 'WORKSPACE_SLUG_TAKEN',
    });
  });

  test('a request sent twice, one after the other or at once, makes one workspace', async () => {
    const owner = await signedIn('poyraz');
    const body = asked(owner);
    const both = await Promise.all([create(body), create(body)]);
    expect(both.map((response) => response.status).sort()).toEqual([200, 201]);
    const answers = await Promise.all(both.map(made));
    const third = await create(body);
    expect(third.status).toBe(200);
    const id = (await made(third)).id;
    expect(answers.map((answer) => answer.id)).toEqual([id, id]);
    expect(await workspacesAt(body.slug)).toEqual([{ id }]);
    expect(await trailOf(id)).toHaveLength(1);
  });

  test('the short name taken by somebody else while it is being made is the same plain answer', async () => {
    const owner = await signedIn('liman');
    const body = asked(owner);
    const holding = createDatabase({ connectionString: cloned.connectionString, poolSize: 1 });
    try {
      const sent: Promise<Response>[] = [];
      await holding.transaction().execute(async (tx) => {
        await tx
          .insertInto('workspaces')
          .values({ name: 'Liman', slug: body.slug, created_by: stranger.userId })
          .execute();
        const response = create(body);
        sent.push(response);
        // Until the request waits on the uncommitted row, which is the moment under test.
        expect(
          await comesToWait(
            cloned,
            response.then(() => 'answered'),
          ),
        ).toBe(true);
      });
      expect(await Promise.all((await Promise.all(sent)).map(refusalOf))).toEqual([
        { status: 409, code: 'WORKSPACE_SLUG_TAKEN' },
      ]);
    } finally {
      await holding.destroy();
    }
  });

  test('a request that is not one is refused before anything is looked up', async () => {
    const owner = await signedIn('cinar');
    for (const body of [
      {},
      { ...asked(owner), slug: 'Not A Slug' },
      { ...asked(owner), name: '' },
      { ...asked(owner), name: 'x'.repeat(65) },
      { ...asked(owner), ownerEmail: 'not an address' },
    ]) {
      expect(await refusalOf(await create(body))).toMatchObject({
        status: 400,
        code: 'VALIDATION_FAILED',
      });
    }
  });

  test('one workspace is read with its owners and whether each can sign in, and an unknown one is not there', async () => {
    const owner = await signedIn('gokce');
    const { id } = await made(await create(asked(owner)));
    await db
      .updateTable('users')
      .set({ suspended_at: new Date() })
      .where('id', '=', owner.userId)
      .execute();
    const response = await send(admin.cookie, 'GET', `/api/server/workspaces/${id}`);
    expect(response.status).toBe(200);
    const workspace = await made(response);
    expect(workspace).toMatchObject({
      id,
      hasUsableOwner: false,
      owners: [{ id: owner.userId, suspended: true, canSignIn: false }],
    });
    // The console's own fields and no other: nothing of what is inside (D-278).
    expect(Object.keys(workspace).sort()).toEqual(Object.keys(ServerWorkspace.properties).sort());
    const unknown = await send(admin.cookie, 'GET', `/api/server/workspaces/${NOBODY}`);
    expect(await refusalOf(unknown)).toEqual({ status: 404, code: 'WORKSPACE_NOT_FOUND' });
    const odd = await send(admin.cookie, 'GET', '/api/server/workspaces/not-a-uuid');
    expect(await refusalOf(odd)).toMatchObject({ status: 400 });
  });
});
