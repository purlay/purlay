/**
 * The notice that an administrator's link chose the password of somebody's account (D-503 §12), through the real application:
 * who is told, what of, until when, and who never is. What a link does is `password-links.integration.test.ts`.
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
import { MeResponse, MySignIn, type PasswordByLink, type PasswordLinkNotice } from '@purlay/types';
import { Value } from '@sinclair/typebox/value';
import { PASSWORD_LINK_EARLIER_USES_MAX } from '../../modules/administration/password-link-notice';
import { SESSION_COOKIE } from '../../platform/cookies';
import {
  aLinkPerson,
  aLinkServer,
  aPersonToken,
  aToken,
  call,
  consume,
  errorOf,
  makeLink,
  NEW,
  signsIn,
  type LinkPerson,
  type LinkTestServer,
} from '../../testing/password-link-server';
import { aSession } from '../../testing/signed-in';

setDefaultTimeout(60_000);

const MINUTE = 60_000;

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

/** The person signed in anew: a link's use ended the sessions they had. */
const signedIn = async (server: LinkTestServer, userId: string): Promise<string> =>
  `${SESSION_COOKIE}=${(await aSession(db, server.clock, userId)).token}`;

const toldTo = async (
  server: LinkTestServer,
  cookie: string,
): Promise<PasswordLinkNotice | undefined> => {
  const answer: unknown = await (await call(server, 'GET', '/api/me', { cookie })).json();
  if (!Value.Check(MeResponse, answer)) throw new Error('not who is signed in');
  return answer.passwordLinkNotice;
};

/** What stays with the ways in, whatever became of the notice. */
const stays = async (
  server: LinkTestServer,
  cookie: string,
): Promise<PasswordByLink | undefined> => {
  const answer: unknown = await (await call(server, 'GET', '/api/me/sign-in', { cookie })).json();
  if (!Value.Check(MySignIn, answer)) throw new Error('not how they sign in');
  return answer.passwordByLink;
};

const dismiss = async (
  server: LinkTestServer,
  cookie: string,
  usedAt: unknown,
): Promise<Response> =>
  await call(server, 'POST', '/api/me/password-link/seen', { cookie, body: { usedAt } });

/** A link of `maker`'s, used a minute after it was made; answers when. */
const chosenBy = async (
  server: LinkTestServer,
  maker: LinkPerson,
  { userId }: { readonly userId: string },
): Promise<string> => {
  const token = await aToken(server, maker, userId);
  server.clock.advance(MINUTE);
  expect((await consume(server, token)).status).toBe(204);
  const usedAt = server.clock.now().toISOString();
  server.clock.advance(MINUTE);
  return usedAt;
};

const nameOf = async (userId: string): Promise<string> =>
  (
    await db
      .selectFrom('users')
      .select('display_name')
      .where('id', '=', userId)
      .executeTakeFirstOrThrow()
  ).display_name;

describe('integration: whom an administrator’s link chose a password for', () => {
  test.each([true, false])(
    'is told who made it and when it was used, on a server that mails: %p, until they say they have read it',
    async (mail) => {
      const server = aLinkServer(db, { mail });
      const admin = await aLinkPerson(server, 'pw-root', { administers: true });
      const person = await aLinkPerson(server, 'pw-told');
      expect(await toldTo(server, person.cookie)).toBeUndefined();

      const usedAt = await chosenBy(server, admin, person);
      const [cookie, elsewhere] = [
        await signedIn(server, person.userId),
        await signedIn(server, person.userId),
      ];
      // Only a server that mails has a way to another password for somebody who does not know this one.
      const notice = {
        usedAt,
        madeBy: await nameOf(admin.userId),
        resetByMail: mail,
        earlier: [],
      };
      expect(await toldTo(server, cookie)).toEqual(notice);
      // Read, and not only shown once: it stands in every session until it is dismissed in one.
      expect(await toldTo(server, elsewhere)).toEqual(notice);

      expect((await dismiss(server, cookie, usedAt)).status).toBe(204);
      expect(await toldTo(server, cookie)).toBeUndefined();
      expect(await toldTo(server, elsewhere)).toBeUndefined();
      expect((await dismiss(server, elsewhere, usedAt)).status).toBe(204);
      expect(await toldTo(server, elsewhere)).toBeUndefined();
    },
  );

  test('is told of the next use too, with the ones before it, dismissed or not, each by its own maker', async () => {
    const server = aLinkServer(db);
    const first = await aLinkPerson(server, 'pw-first', { administers: true });
    const second = await aLinkPerson(server, 'pw-second', { administers: true });
    const person = await aLinkPerson(server, 'pw-again');
    const [one, two] = [await nameOf(first.userId), await nameOf(second.userId)];

    const dismissed = await chosenBy(server, first, person);
    await dismiss(server, await signedIn(server, person.userId), dismissed);
    // One that was replaced before its use is nobody's: the link used is the second administrator's.
    expect((await makeLink(server, first, person.userId)).status).toBe(201);
    server.clock.advance(MINUTE);
    const last = await chosenBy(server, second, person);
    expect(await toldTo(server, await signedIn(server, person.userId))).toEqual({
      usedAt: last,
      madeBy: two,
      resetByMail: true,
      earlier: [{ usedAt: dismissed, madeBy: one }],
    });

    await sql`delete from rate_limits`.execute(db);
    for (let more = 0; more < PASSWORD_LINK_EARLIER_USES_MAX; more += 1)
      await chosenBy(server, first, person);
    const notice = await toldTo(server, await signedIn(server, person.userId));
    expect(notice?.earlier.map(({ madeBy }) => madeBy)).toEqual([one, one, two]);
  });

  test('is still told of a use that came after the notice they dismiss was drawn', async () => {
    const server = aLinkServer(db);
    const admin = await aLinkPerson(server, 'pw-later', { administers: true });
    const person = await aLinkPerson(server, 'pw-late');
    const drawn = await chosenBy(server, admin, person);
    const last = await chosenBy(server, admin, person);
    const cookie = await signedIn(server, person.userId);
    expect((await dismiss(server, cookie, drawn)).status).toBe(204);
    expect((await toldTo(server, cookie))?.usedAt).toBe(last);
    // Nor does the older one, from a tab that still shows it, bring back the one they have read.
    expect((await dismiss(server, cookie, last)).status).toBe(204);
    expect((await dismiss(server, cookie, drawn)).status).toBe(204);
    expect(await toldTo(server, cookie)).toBeUndefined();
  });

  test('is told of a later use though the node that served it is behind the one before', async () => {
    const server = aLinkServer(db);
    const first = await aLinkPerson(server, 'pw-fast', { administers: true });
    const second = await aLinkPerson(server, 'pw-slow', { administers: true });
    const person = await aLinkPerson(server, 'pw-skewed');
    const dismissed = await chosenBy(server, first, person);
    const next = await aToken(server, second, person.userId);
    const cookie = await signedIn(server, person.userId);
    expect((await dismiss(server, cookie, dismissed)).status).toBe(204);

    server.clock.advance(-MINUTE - 3_000);
    expect((await consume(server, next)).status).toBe(204);
    const usedAt = server.clock.now().toISOString();
    expect(usedAt < dismissed).toBe(true);
    server.clock.advance(5 * MINUTE);
    // By its own maker, though the link before it was the last one made by the time it says.
    expect(await toldTo(server, await signedIn(server, person.userId))).toMatchObject({
      usedAt,
      madeBy: await nameOf(second.userId),
      earlier: [{ usedAt: dismissed, madeBy: await nameOf(first.userId) }],
    });
  });

  test('is told no more, though the clock of the node that wrote the dismissal is behind', async () => {
    const server = aLinkServer(db);
    const admin = await aLinkPerson(server, 'pw-ahead', { administers: true });
    const person = await aLinkPerson(server, 'pw-behind');
    const usedAt = await chosenBy(server, admin, person);
    const cookie = await signedIn(server, person.userId);
    server.clock.advance(-5 * MINUTE);
    expect((await dismiss(server, cookie, usedAt)).status).toBe(204);
    server.clock.advance(5 * MINUTE);
    expect(await toldTo(server, cookie)).toBeUndefined();
  });

  test('is told of an administrator who is suspended by name, and of one who is gone without', async () => {
    const server = aLinkServer(db);
    const maker = await aLinkPerson(server, 'pw-gone', { administers: true });
    const other = await aLinkPerson(server, 'pw-stays', { administers: true });
    const person = await aLinkPerson(server, 'pw-orphan');
    const usedAt = await chosenBy(server, maker, person);
    const cookie = await signedIn(server, person.userId);
    const name = await nameOf(maker.userId);

    const act = async (path: string, body: unknown, by: string): Promise<void> => {
      const answer = await call(server, 'POST', path, { cookie: by, body });
      expect([answer.status, await answer.text()]).toEqual([204, '']);
    };
    expect(await stays(server, cookie)).toMatchObject({ usedAt, madeBy: name });
    await act(`/api/server/users/${maker.userId}/admin`, { isServerAdmin: false }, other.cookie);
    await db
      .updateTable('users')
      .set({ suspended_at: server.clock.now() })
      .where('id', '=', maker.userId)
      .execute();
    expect(await toldTo(server, cookie)).toMatchObject({ usedAt, madeBy: name });

    await db
      .updateTable('users')
      .set({ deleted_at: server.clock.now(), display_name: 'deleted-user-1' })
      .where('id', '=', maker.userId)
      .execute();
    expect(await toldTo(server, cookie)).toMatchObject({ usedAt, madeBy: null, earlier: [] });
  });
});

describe('integration: what the notice leans on', () => {
  test('a trail without the use takes the names away, and never the notice or what stays', async () => {
    const server = aLinkServer(db);
    const admin = await aLinkPerson(server, 'pw-trail', { administers: true });
    const person = await aLinkPerson(server, 'pw-untrailed');
    const name = await nameOf(admin.userId);
    const before = await chosenBy(server, admin, person);
    const last = await chosenBy(server, admin, person);
    const cookie = await signedIn(server, person.userId);
    const trail = db.deleteFrom('server_audit_log').where('target_user_id', '=', person.userId);

    // The last use alone: it is not taken for the one before it.
    await trail.where('created_at', '=', new Date(last)).execute();
    expect(await toldTo(server, cookie)).toMatchObject({
      usedAt: last,
      madeBy: null,
      earlier: [{ usedAt: before, madeBy: name }],
    });
    await trail.execute();
    expect(await toldTo(server, cookie)).toMatchObject({ usedAt: last, madeBy: null, earlier: [] });
    expect(await stays(server, cookie)).toMatchObject({ usedAt: last, madeBy: null });
    expect((await dismiss(server, cookie, last)).status).toBe(204);
    expect(await toldTo(server, cookie)).toBeUndefined();
  });

  test('a reset is offered only where it would be mailed: not to an address nobody has proved, nor with passwords off', async () => {
    const server = aLinkServer(db);
    const admin = await aLinkPerson(server, 'pw-reset', { administers: true });
    const person = await aLinkPerson(server, 'pw-unproved');
    await chosenBy(server, admin, person);
    const cookie = await signedIn(server, person.userId);
    const offered = async (on: LinkTestServer): Promise<boolean | undefined> =>
      (await toldTo(on, cookie))?.resetByMail;
    expect(await offered(server)).toBe(true);
    expect(await offered(aLinkServer(db, { passwords: false }))).toBe(false);
    await db
      .updateTable('users')
      .set({ email_verified: false })
      .where('id', '=', person.userId)
      .execute();
    expect(await offered(server)).toBe(false);
  });
});

describe('integration: what stays when the notice is dismissed', () => {
  test('whoever used the link dismisses it, and the owner still finds it on a server without mail', async () => {
    const server = aLinkServer(db, { mail: false });
    const admin = await aLinkPerson(server, 'pw-root2', { administers: true });
    const owner = await aLinkPerson(server, 'pw-owner');
    expect(await stays(server, owner.cookie)).toBeUndefined();
    const usedAt = await chosenBy(server, admin, owner);
    expect(await signsIn(server, owner.email, NEW)).toBe(true);
    expect((await dismiss(server, await signedIn(server, owner.userId), usedAt)).status).toBe(204);

    const theirs = await signedIn(server, owner.userId);
    expect(await toldTo(server, theirs)).toBeUndefined();
    expect(await stays(server, theirs)).toEqual({
      usedAt,
      madeBy: await nameOf(admin.userId),
      resetByMail: false,
    });
  });

  test('until the person chooses another: by changing it, or by a reset', async () => {
    const server = aLinkServer(db);
    const admin = await aLinkPerson(server, 'pw-root3', { administers: true });
    const changes = await aLinkPerson(server, 'pw-changes');
    await chosenBy(server, admin, changes);
    const cookie = await signedIn(server, changes.userId);
    expect(await stays(server, cookie)).toMatchObject({ resetByMail: true });
    const changed = await call(server, 'POST', '/auth/change-password', {
      cookie,
      body: { currentPassword: NEW, newPassword: 'a password of their own 9' },
    });
    expect(changed.status).toBe(200);
    expect(await stays(server, cookie)).toBeUndefined();

    const resets = await aLinkPerson(server, 'pw-resets');
    await chosenBy(server, admin, resets);
    await call(server, 'POST', '/auth/password-reset', {
      body: { email: resets.email, locale: 'en' },
    });
    await server.app.settled();
    const token = /#([\w-]+)/.exec(server.letters.at(-1)?.text ?? '')?.[1];
    const reset = await call(server, 'POST', '/auth/password-reset/consume', {
      body: { token, password: 'a password of their own 9' },
    });
    expect(reset.status).toBe(204);
    expect(await stays(server, await signedIn(server, resets.userId))).toBeUndefined();

    // Another link says it anew.
    const usedAt = await chosenBy(server, admin, resets);
    expect(await stays(server, await signedIn(server, resets.userId))).toMatchObject({ usedAt });
  });
});

describe('integration: who is not told', () => {
  test('somebody who has just made their own account by a link, until another chooses its password', async () => {
    const server = aLinkServer(db);
    const admin = await aLinkPerson(server, 'pw-adding', { administers: true });
    const token = await aPersonToken(server, admin, 'pw-new@example.test');
    expect((await consume(server, token)).status).toBe(204);
    const made = await db
      .selectFrom('users')
      .select(['id', 'password_link_used_at', 'password_link_seen_at'])
      .where('email', '=', 'pw-new@example.test')
      .executeTakeFirstOrThrow();
    expect([made.password_link_used_at, made.password_link_seen_at]).toEqual([null, null]);
    expect(await toldTo(server, await signedIn(server, made.id))).toBeUndefined();
    expect(await stays(server, await signedIn(server, made.id))).toBeUndefined();

    server.clock.advance(MINUTE);
    const usedAt = await chosenBy(server, admin, { userId: made.id });
    // Making the account was their own act and is no earlier use.
    expect(await toldTo(server, await signedIn(server, made.id))).toMatchObject({
      usedAt,
      madeBy: await nameOf(admin.userId),
      earlier: [],
    });
  });

  test('anybody else: the maker, a stranger, and a link nobody has used', async () => {
    const server = aLinkServer(db);
    const admin = await aLinkPerson(server, 'pw-maker', { administers: true });
    const person = await aLinkPerson(server, 'pw-target');
    const stranger = await aLinkPerson(server, 'pw-stranger');
    await aToken(server, admin, person.userId);
    expect(await toldTo(server, person.cookie)).toBeUndefined();
    const usedAt = await chosenBy(server, admin, person);
    expect(await toldTo(server, admin.cookie)).toBeUndefined();
    expect(await toldTo(server, stranger.cookie)).toBeUndefined();
    // Nor does anybody dismiss what another is to be told.
    expect((await dismiss(server, stranger.cookie, usedAt)).status).toBe(204);
    expect(await toldTo(server, await signedIn(server, person.userId))).toBeDefined();
  });

  test('a dismissal needs a session and names a use', async () => {
    const server = aLinkServer(db);
    const person = await aLinkPerson(server, 'pw-refused');
    expect((await dismiss(server, '', server.clock.now().toISOString())).status).toBe(401);
    for (const usedAt of [undefined, null, 'yesterday', 0]) {
      const refused = await dismiss(server, person.cookie, usedAt);
      expect([refused.status, (await errorOf(refused)).code]).toEqual([400, 'VALIDATION_FAILED']);
    }
    // Of a person never told anything it changes nothing.
    expect((await dismiss(server, person.cookie, server.clock.now().toISOString())).status).toBe(
      204,
    );
    expect(await toldTo(server, person.cookie)).toBeUndefined();
  });
});
