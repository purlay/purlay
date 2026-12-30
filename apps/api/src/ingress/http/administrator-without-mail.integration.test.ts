/**
 * Making somebody a server administrator on a server that sends no mail (D-503 §14): a person an administrator added, who
 * chose their password by the link, may be given the role although nobody proved their address. Everything else that is
 * asked of the role stays, and a server with mail goes on asking for a proved address.
 */
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  setDefaultTimeout,
  test,
} from 'bun:test';
import {
  cloneIntegrationDatabase,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  sql,
  type ClonedDatabase,
  type Executor,
} from '@purlay/db';
import type { ServerUserDetail, ServerUserPage } from '@purlay/types';
import {
  aLinkPerson,
  aLinkServer,
  aPersonToken,
  aToken,
  call,
  consume,
  errorOf,
  trailOf,
  type LinkPerson,
  type LinkTestServer,
} from '../../testing/password-link-server';

setDefaultTimeout(60_000);

let cloned: ClonedDatabase;
let db: Executor;
beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
  db = cloned.db;
}, CLONE_HOOK_MS);
afterAll(async () => {
  await cloned.drop();
}, DROP_HOOK_MS);
beforeEach(async () => {
  await sql`delete from rate_limits`.execute(db);
});

const anAdmin = async (server: LinkTestServer): Promise<LinkPerson> =>
  await aLinkPerson(server, 'awm-root', { administers: true });

let people = 0;
/** Somebody added by a link that was passed on by hand, who chose their password with it. */
const anAddedPerson = async (server: LinkTestServer, admin: LinkPerson): Promise<string> => {
  people += 1;
  const email = `awm-${String(people)}@example.test`;
  expect((await consume(server, await aPersonToken(server, admin, email))).status).toBe(204);
  const added = await db
    .selectFrom('users')
    .select(['id', 'email_verified'])
    .where('email', '=', email)
    .executeTakeFirstOrThrow();
  expect(added.email_verified).toBe(false);
  return added.id;
};

const grant = async (
  server: LinkTestServer,
  admin: LinkPerson,
  userId: string,
): Promise<Response> =>
  await call(server, 'POST', `/api/server/users/${userId}/admin`, {
    body: { isServerAdmin: true },
    cookie: admin.cookie,
  });

const administers = async (userId: string): Promise<boolean> =>
  (
    await db
      .selectFrom('users')
      .select('is_server_admin')
      .where('id', '=', userId)
      .executeTakeFirstOrThrow()
  ).is_server_admin;

/** What the console is told of the account, alone and in the list: the two never differ. */
const mayAdministrate = async (
  server: LinkTestServer,
  admin: LinkPerson,
  userId: string,
): Promise<boolean | undefined> => {
  const read = async (path: string): Promise<unknown> =>
    await (await call(server, 'GET', path, { cookie: admin.cookie })).json();
  const { user } = (await read(`/api/server/users/${userId}`)) as ServerUserDetail;
  const { data } = (await read('/api/server/users?limit=50')) as ServerUserPage;
  expect(data.find(({ id }) => id === userId)?.mayAdministrate).toBe(user.mayAdministrate);
  return user.mayAdministrate;
};

const refused = async (
  server: LinkTestServer,
  admin: LinkPerson,
  userId: string,
): Promise<void> => {
  expect(await mayAdministrate(server, admin, userId)).toBe(false);
  const answer = await grant(server, admin, userId);
  expect([answer.status, (await errorOf(answer)).code]).toEqual([403, 'FORBIDDEN']);
  expect(await administers(userId)).toBe(false);
  expect((await trailOf(db, userId)).map(({ action }) => action)).not.toContain(
    'server.admin_granted',
  );
};

describe('integration: an administrator on a server without mail', () => {
  test('a person who was added and chose their password is given the role, and the trail says by whom', async () => {
    const server = aLinkServer(db, { mail: false });
    const admin = await anAdmin(server);
    const userId = await anAddedPerson(server, admin);
    expect(await mayAdministrate(server, admin, userId)).toBe(true);
    expect((await grant(server, admin, userId)).status).toBe(204);
    expect(await administers(userId)).toBe(true);
    expect(await trailOf(db, userId)).toContainEqual({
      action: 'server.admin_granted',
      actor_user_id: admin.userId,
    });
    const { email_verified } = await db
      .selectFrom('users')
      .select('email_verified')
      .where('id', '=', userId)
      .executeTakeFirstOrThrow();
    expect(email_verified).toBe(false);
  });

  test('not one whose link was not used yet', async () => {
    const server = aLinkServer(db, { mail: false });
    const admin = await anAdmin(server);
    const person = await aLinkPerson(server, 'awm-waiting', { password: false, verified: false });
    await aToken(server, admin, person.userId);
    await refused(server, admin, person.userId);
  });

  test('not where the server sends mail: there the address is proved first', async () => {
    const admin = await anAdmin(aLinkServer(db));
    const userId = await anAddedPerson(aLinkServer(db, { mail: false }), admin);
    await refused(aLinkServer(db), admin, userId);
  });

  test('not one who is suspended, not approved, or held until their address is proved', async () => {
    const server = aLinkServer(db, { mail: false });
    const admin = await anAdmin(server);
    for (const held of [
      { suspended_at: server.clock.now() },
      { admission_state: 'pending' },
      { admission_requires_verified_email: true },
    ]) {
      const userId = await anAddedPerson(server, admin);
      await db.updateTable('users').set(held).where('id', '=', userId).execute();
      await refused(server, admin, userId);
    }
  });

  test('not one a provider of the company signs in, password or not', async () => {
    const server = aLinkServer(db, { mail: false });
    const admin = await anAdmin(server);
    const userId = await anAddedPerson(server, admin);
    await db
      .insertInto('accounts')
      .values({ user_id: userId, provider_id: 'oidc', account_id: `awm-${userId}` })
      .execute();
    await refused(server, admin, userId);
  });

  test('not from an older sign-in', async () => {
    const server = aLinkServer(db, { mail: false });
    const admin = await anAdmin(server);
    const userId = await anAddedPerson(server, admin);
    server.clock.advance(16 * 60_000);
    const answer = await grant(server, admin, userId);
    expect([answer.status, (await errorOf(answer)).code]).toEqual([
      403,
      'REAUTHENTICATION_REQUIRED',
    ]);
    expect(await administers(userId)).toBe(false);
  });

  test('with a proved address nothing changed: with mail or without, whatever else signs in', async () => {
    for (const mail of [true, false]) {
      const server = aLinkServer(db, { mail });
      const admin = await anAdmin(server);
      const person = await aLinkPerson(server, `awm-proved-${String(mail)}`, { password: false });
      await db
        .insertInto('accounts')
        .values({ user_id: person.userId, provider_id: 'oidc', account_id: person.userId })
        .execute();
      expect(await mayAdministrate(server, admin, person.userId)).toBe(true);
      expect((await grant(server, admin, person.userId)).status).toBe(204);
    }
  });
});
