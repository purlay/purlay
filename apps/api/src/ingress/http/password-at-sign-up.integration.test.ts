/**
 * A password chosen as an account is made by its address (D-540 §9), through the real application: the page of the letter
 * learns whether to offer it, and it is set by the session the letter opened, never before the mailbox is proved.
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
import {
  aLinkPerson,
  aLinkServer,
  call,
  errorOf,
  NEW,
  signsIn,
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
  await approval(false);
});

const approval = async (required: boolean): Promise<void> => {
  const set = { require_account_approval: required };
  await db
    .insertInto('server_settings')
    .values({ id: true, updated_at: new Date(), ...set })
    .onConflict((conflict) => conflict.column('id').doUpdateSet(set))
    .execute();
};

/** The token of a sign-in letter to the address, read in its mailbox. */
const letterTo = async (server: LinkTestServer, email: string): Promise<string> => {
  await call(server, 'POST', '/auth/email', { body: { email, locale: 'en' } });
  await server.app.settled();
  const letter = server.letters.findLast(({ to }) => to === email);
  const token = /\/sign-in\/email#([0-9a-f]{64})/.exec(letter?.text ?? '')?.[1];
  if (token === undefined) throw new Error('no link came');
  return token;
};

const shown = async (server: LinkTestServer, token: string): Promise<unknown> =>
  await (await call(server, 'POST', '/auth/email/preview', { body: { token } })).json();

let made = 0;
const aNewAddress = (): string => {
  made += 1;
  return `yeni-${String(made)}-${crypto.randomUUID().slice(0, 6)}@example.test`;
};

const accountOf = async (
  email: string,
): Promise<{ readonly id: string; readonly email_verified: boolean } | undefined> =>
  await db
    .selectFrom('users')
    .select(['id', 'email_verified'])
    .where('email', '=', email)
    .executeTakeFirst();

describe('integration: a password beside the link that makes the account', () => {
  test('is offered on the letter’s page, and set by the session the letter opened', async () => {
    const server = aLinkServer(db, { signUp: 'open' });
    const email = aNewAddress();
    const token = await letterTo(server, email);
    expect(await shown(server, token)).toEqual({ email, mayChoosePassword: true });
    // Neither asking nor reading makes an account, and none is a way in without the mailbox.
    expect(await accountOf(email)).toBeUndefined();
    const before = await call(server, 'POST', '/api/me/password', { body: { password: NEW } });
    expect(before.status).toBe(401);

    const used = await call(server, 'POST', '/auth/email/consume', { body: { token } });
    expect(used.status).toBe(204);
    const cookie = (used.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
    const set = await call(server, 'POST', '/api/me/password', { cookie, body: { password: NEW } });
    expect(set.status).toBe(204);
    expect(await signsIn(server, email, NEW)).toBe(true);
    expect((await accountOf(email))?.email_verified).toBe(true);
  });

  test('a password sent with the asking or with the link is no password of the account', async () => {
    const server = aLinkServer(db, { signUp: 'open' });
    const email = aNewAddress();
    // Whoever knows the address, at the page that asks for a letter.
    await call(server, 'POST', '/auth/email', { body: { email, locale: 'en', password: NEW } });
    const token = await letterTo(server, email);
    await call(server, 'POST', '/auth/email/consume', { body: { token, password: NEW } });
    expect(await signsIn(server, email, NEW)).toBe(false);
    expect(
      await db
        .selectFrom('accounts')
        .innerJoin('users', 'users.id', 'accounts.user_id')
        .select('accounts.id')
        .where('users.email', '=', email)
        .where('accounts.password', 'is not', null)
        .execute(),
    ).toEqual([]);
  });

  test('is not offered to somebody who has an account, with a password or without', async () => {
    const server = aLinkServer(db, { signUp: 'open' });
    for (const password of [true, false]) {
      const { email } = await aLinkPerson(server, 'psu-known', { password });
      const token = await letterTo(server, email);
      expect(await shown(server, token)).toEqual({ email, mayChoosePassword: false });
    }
  });

  test('is not offered where no password signs in, nor where a new account waits for approval', async () => {
    const off = aLinkServer(db, { signUp: 'open', passwords: false });
    const first = aNewAddress();
    expect(await shown(off, await letterTo(off, first))).toEqual({
      email: first,
      mayChoosePassword: false,
    });
    await approval(true);
    const server = aLinkServer(db, { signUp: 'open' });
    const second = aNewAddress();
    expect(await shown(server, await letterTo(server, second))).toEqual({
      email: second,
      mayChoosePassword: false,
    });
  });

  test('a password the policy refuses leaves the person in, and another may follow', async () => {
    const server = aLinkServer(db, { signUp: 'open' });
    const email = aNewAddress();
    const used = await call(server, 'POST', '/auth/email/consume', {
      body: { token: await letterTo(server, email) },
    });
    const cookie = (used.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
    const refused = await call(server, 'POST', '/api/me/password', {
      cookie,
      body: { password: 'kisa' },
    });
    expect([refused.status, (await errorOf(refused)).code]).toEqual([400, 'PASSWORD_REJECTED']);
    expect((await call(server, 'GET', '/api/me', { cookie })).status).toBe(200);
    const again = await call(server, 'POST', '/api/me/password', {
      cookie,
      body: { password: NEW },
    });
    expect(again.status).toBe(204);
  });
});
