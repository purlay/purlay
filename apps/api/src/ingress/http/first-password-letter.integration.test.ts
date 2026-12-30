/**
 * The first password of an account GitHub or Google made (D-540), through the real application: the mailbox is proved by a
 * letter first, what the letter carries counts in a session of the same person alone, and nobody an organisation signs in
 * is given one. What every first password shares is `first-password.integration.test.ts`.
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
  FIRST_PASSWORD_SIGN_IN_MINUTES,
  PASSWORD_RESET_TTL_MINUTES,
  type MySignIn,
} from '@purlay/types';
import {
  FIRST_PASSWORD_LETTERS_PER_HOUR,
  firstPasswordLetterKey,
} from '../../modules/auth/first-password';
import { SESSION_COOKIE } from '../../platform/cookies';
import {
  aLinkPerson,
  aLinkServer,
  aToken,
  call,
  consume,
  errorOf,
  NEW,
  OLD,
  ORIGIN,
  signsIn,
  trailOf,
  type LinkPerson,
  type LinkTestServer,
} from '../../testing/password-link-server';
import { aSession } from '../../testing/signed-in';

setDefaultTimeout(60_000);

const LETTER = '/api/me/password/letter';
const PASSWORD = '/api/me/password';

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

let made = 0;
/** Somebody whose account GitHub or Google made, signed in now, without a password. */
const aPerson = async (
  server: LinkTestServer,
  by: 'github' | 'google',
  verified = true,
): Promise<LinkPerson> => {
  made += 1;
  const person = await aLinkPerson(server, `fpl-${by}`, { password: false, verified });
  await db
    .updateTable('users')
    .set(
      by === 'github'
        ? { github_id: String(810_000_000 + made), github_login: `fpl-${String(made)}` }
        : { google_made: true },
    )
    .where('id', '=', person.userId)
    .execute();
  await linked(person.userId, by);
  return person;
};

const linked = async (userId: string, provider: string): Promise<void> => {
  await db
    .insertInto('accounts')
    .values({ user_id: userId, provider_id: provider, account_id: `${provider}-${userId}` })
    .execute();
};

const ask = async (server: LinkTestServer, { cookie }: LinkPerson): Promise<Response> =>
  await call(server, 'POST', LETTER, { cookie });

/** The token of a letter asked for now, read where the person reads it. */
const aProof = async (server: LinkTestServer, person: LinkPerson): Promise<string> => {
  expect((await ask(server, person)).status).toBe(204);
  const letter = server.letters.at(-1);
  expect(letter?.to).toBe(person.email);
  const token = /\/sign-in\/first-password#([0-9a-f]{64})/.exec(letter?.text ?? '')?.[1];
  if (token === undefined) throw new Error('no link in the letter');
  return token;
};

const set = async (
  server: LinkTestServer,
  { cookie }: Pick<LinkPerson, 'cookie'>,
  proof?: string,
): Promise<Response> =>
  await call(server, 'POST', PASSWORD, {
    cookie,
    body: { password: NEW, ...(proof === undefined ? {} : { proof }) },
  });

const signInRead = async (server: LinkTestServer, { cookie }: LinkPerson): Promise<MySignIn> =>
  (await (await call(server, 'GET', '/api/me/sign-in', { cookie })).json()) as MySignIn;

const hasPassword = async (userId: string): Promise<boolean> =>
  (await db
    .selectFrom('accounts')
    .select('id')
    .where('user_id', '=', userId)
    .where('provider_id', '=', 'credential')
    .executeTakeFirst()) !== undefined;

const expectLetterNeeded = async (answer: Response, userId: string): Promise<void> => {
  expect([answer.status, await errorOf(answer)]).toMatchObject([
    409,
    { code: 'PASSWORD_NOT_OFFERED', details: { reason: 'letter-needed' } },
  ]);
  expect(await hasPassword(userId)).toBe(false);
};

const openLetters = async (userId: string): Promise<number> =>
  (
    await db
      .selectFrom('verifications')
      .select('id')
      .where('identifier', 'like', 'purlay-first-password:%')
      .where('value', '=', userId)
      .execute()
  ).length;

/** A company's directory names the person; the directory itself is of no interest here, so its key is not asked for. */
const inDirectory = async (userId: string): Promise<void> => {
  const { rows } = await sql<{ id: string }>`insert into workspaces (name, slug)
    values ('Directory', ${`fpl-${crypto.randomUUID().slice(0, 8)}`}) returning id`.execute(db);
  await db.transaction().execute(async (transaction) => {
    await sql`set local session_replication_role = replica`.execute(transaction);
    await transaction
      .insertInto('workspace_directory_identity_links')
      .values({
        workspace_id: rows[0]?.id ?? '',
        directory_id: crypto.randomUUID(),
        user_id: userId,
        external_id: `fpl-${userId}`,
        origin: 'directory_created',
      })
      .execute();
  });
};

describe('integration: an account GitHub or Google made', () => {
  test.each([
    ['github', true],
    ['google', true],
    ['google', false],
  ] as const)('%s, its address verified %p: a letter, then a password', async (by, verified) => {
    const server = aLinkServer(db);
    const person = await aPerson(server, by, verified);
    expect(await signInRead(server, person)).toMatchObject({
      canSetPassword: false,
      passwordAfterLetter: true,
    });
    await expectLetterNeeded(await set(server, person), person.userId);
    const other = await aSession(db, server.clock, person.userId);

    const proof = await aProof(server, person);
    // Opening the page is a read of ours and spends nothing: the same token is used after it.
    for (const method of ['GET', 'HEAD'])
      await call(server, method, '/sign-in/first-password', { cookie: person.cookie });
    expect(await openLetters(person.userId)).toBe(1);

    expect((await set(server, person, proof)).status).toBe(204);
    expect(await openLetters(person.userId)).toBe(0);
    expect(await signsIn(server, person.email, NEW)).toBe(true);
    expect(await signInRead(server, person)).toMatchObject({
      hasPassword: true,
      canSetPassword: false,
      passwordAfterLetter: false,
    });
    const { email_verified } = await db
      .selectFrom('users')
      .select('email_verified')
      .where('id', '=', person.userId)
      .executeTakeFirstOrThrow();
    expect(email_verified).toBe(true);
    // The rest is D-481's: the other session ends, the trail and a letter say it.
    const ended = await call(server, 'GET', '/api/me', {
      cookie: `${SESSION_COOKIE}=${other.token}`,
    });
    expect(ended.status).toBe(401);
    expect(await trailOf(db, person.userId)).toEqual([
      { action: 'account.password_set', actor_user_id: person.userId },
    ]);
    expect(server.letters.at(-1)?.text).toContain(`${ORIGIN}/sign-in/reset`);
    expect(server.logged()).not.toContain(proof);
  });

  test('the letter is in the person’s language, and a new one ends the one before', async () => {
    const server = aLinkServer(db);
    const person = await aPerson(server, 'github');
    await db.updateTable('users').set({ locale: 'tr' }).where('id', '=', person.userId).execute();
    const first = await aProof(server, person);
    expect(server.letters.at(-1)?.subject).toBe('Purlay için parola belirleyin');
    const second = await aProof(server, person);
    await expectLetterNeeded(await set(server, person, first), person.userId);
    expect((await set(server, person, second)).status).toBe(204);
  });

  test('a letter to an address that is somebody else’s by now allows them nothing', async () => {
    const server = aLinkServer(db);
    const [ada, bob] = [await aPerson(server, 'github'), await aPerson(server, 'github')];
    const proof = await aProof(server, ada);
    for (const [userId, email] of [
      [ada.userId, `left-${ada.email}`],
      [bob.userId, ada.email],
    ] as const)
      await db.updateTable('users').set({ email }).where('id', '=', userId).execute();
    await expectLetterNeeded(await set(server, bob, proof), bob.userId);
  });

  test('without a session the letter opens nothing', async () => {
    const server = aLinkServer(db);
    const person = await aPerson(server, 'github');
    const proof = await aProof(server, person);
    expect((await set(server, { cookie: '' }, proof)).status).toBe(401);
    expect(await openLetters(person.userId)).toBe(1);
  });

  test('it ends with its time, with another address, with a suspension and with the account', async () => {
    const server = aLinkServer(db);
    const admin = await aLinkPerson(server, 'fpl-root', { administers: true });
    const again = async (person: LinkPerson): Promise<LinkPerson> => {
      const { token } = await aSession(db, server.clock, person.userId);
      return { ...person, cookie: `${SESSION_COOKIE}=${token}` };
    };

    const moved = await aPerson(server, 'github');
    const toTheOld = await aProof(server, moved);
    await db
      .updateTable('users')
      .set({ email: `moved-${moved.email}` })
      .where('id', '=', moved.userId)
      .execute();
    await expectLetterNeeded(await set(server, moved, toTheOld), moved.userId);

    const suspended = await aPerson(server, 'github');
    const before = await aProof(server, suspended);
    const path = `/api/server/accounts/${suspended.userId}/suspension`;
    for (const method of ['PUT', 'DELETE'])
      expect((await call(server, method, path, { cookie: admin.cookie })).status).toBe(204);
    await expectLetterNeeded(await set(server, await again(suspended), before), suspended.userId);

    const erased = await aPerson(server, 'github');
    await aProof(server, erased);
    const erasing = await call(server, 'POST', '/api/me/erase', {
      cookie: erased.cookie,
      body: { confirm: erased.username },
    });
    expect(erasing.status).toBe(204);
    expect(await openLetters(erased.userId)).toBe(0);
    const counters = await sql`select key from rate_limits
      where key = ${firstPasswordLetterKey(erased.userId)}`.execute(db);
    expect(counters.rows).toEqual([]);

    const late = await aPerson(server, 'github');
    const old = await aProof(server, late);
    server.clock.advance(PASSWORD_RESET_TTL_MINUTES * 60_000);
    await expectLetterNeeded(await set(server, await again(late), old), late.userId);
  });

  test('a password set another way ends it', async () => {
    const server = aLinkServer(db);
    const admin = await aLinkPerson(server, 'fpl-other-way', { administers: true });
    const person = await aPerson(server, 'github');
    await aProof(server, person);
    await db
      .insertInto('accounts')
      .values({
        user_id: person.userId,
        provider_id: 'credential',
        account_id: person.userId,
        password: 'an older hash',
      })
      .execute();
    expect((await consume(server, await aToken(server, admin, person.userId))).status).toBe(204);
    expect(await openLetters(person.userId)).toBe(0);
  });

  test('neither the letter nor the password from an older sign-in', async () => {
    const server = aLinkServer(db);
    const person = await aPerson(server, 'google');
    const proof = await aProof(server, person);
    server.clock.advance(FIRST_PASSWORD_SIGN_IN_MINUTES * 60_000 + 1_000);
    const sent = server.letters.length;
    for (const answer of [await ask(server, person), await set(server, person, proof)])
      expect([answer.status, (await errorOf(answer)).code]).toEqual([
        403,
        'REAUTHENTICATION_REQUIRED',
      ]);
    expect(server.letters).toHaveLength(sent);
    const asked = await sql`select key from rate_limits
      where key = ${firstPasswordLetterKey(person.userId)} and count > 1`.execute(db);
    expect(asked.rows).toEqual([]);
  });

  test('past five letters in an hour it is 429, and none is sent', async () => {
    const server = aLinkServer(db);
    const person = await aPerson(server, 'github');
    for (let n = 0; n < FIRST_PASSWORD_LETTERS_PER_HOUR; n += 1) await aProof(server, person);
    const refused = await ask(server, person);
    expect([refused.status, (await errorOf(refused)).code]).toEqual([429, 'RATE_LIMITED']);
    expect(Number(refused.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(server.letters).toHaveLength(FIRST_PASSWORD_LETTERS_PER_HOUR);
  });

  test('not where the server sends no mail or takes no passwords', async () => {
    for (const [options, reason] of [
      [{ mail: false }, 'no-mail'],
      [{ passwords: false }, 'passwords-off'],
    ] as const) {
      const server = aLinkServer(db, options);
      const person = await aPerson(server, 'github');
      expect((await signInRead(server, person)).passwordAfterLetter).toBe(false);
      expect((await errorOf(await ask(server, person))).details?.reason).toBe(reason);
      expect(server.letters).toEqual([]);
    }
  });
});

describe('integration: an account an organisation signs in', () => {
  const ORGANISATIONS: [string, (person: LinkPerson) => Promise<void>][] = [
    [
      'single sign-on',
      async ({ userId }): Promise<void> => {
        await linked(userId, 'oidc');
      },
    ],
    [
      'a company’s provider',
      async ({ userId }): Promise<void> => {
        await linked(userId, 'company:one');
      },
    ],
    [
      'a company’s directory',
      async ({ userId }): Promise<void> => {
        await inDirectory(userId);
      },
    ],
  ];

  test.each(ORGANISATIONS)('%s: no first password, however it was made', async (_who, join) => {
    const server = aLinkServer(db);
    for (const person of [
      await aPerson(server, 'github'),
      await aLinkPerson(server, 'fpl-by-mail', { password: false }),
    ]) {
      await join(person);
      expect(await signInRead(server, person)).toMatchObject({
        canSetPassword: false,
        passwordAfterLetter: false,
      });
      for (const answer of [await ask(server, person), await set(server, person)])
        expect([answer.status, (await errorOf(answer)).details?.reason]).toEqual([
          409,
          'other-sign-in',
        ]);
      expect(await hasPassword(person.userId)).toBe(false);
    }
    expect(server.letters).toEqual([]);
  });

  test.each(ORGANISATIONS)(
    '%s: a password there is stays, is changed and is reset',
    async (_who, join) => {
      const server = aLinkServer(db);
      const person = await aLinkPerson(server, 'fpl-keeps');
      await join(person);
      expect(await signsIn(server, person.email, OLD)).toBe(true);
      const changed = await call(server, 'POST', '/auth/change-password', {
        cookie: person.cookie,
        body: { currentPassword: OLD, newPassword: NEW },
      });
      expect(changed.status).toBe(200);
      expect(await signsIn(server, person.email, NEW)).toBe(true);
      await call(server, 'POST', '/auth/password-reset', {
        body: { email: person.email, locale: 'en' },
      });
      await server.app.settled();
      const token = /\/sign-in\/reset#([0-9a-f]{64})/.exec(server.letters.at(-1)?.text ?? '')?.[1];
      const reset = await call(server, 'POST', '/auth/password-reset/consume', {
        body: { token, password: OLD },
      });
      expect(reset.status).toBe(204);
      expect(await signsIn(server, person.email, OLD)).toBe(true);
    },
  );
});
