/**
 * What the second step protects (D-504), through the real application: turning it off and making new backup codes
 * take a code beside the password, once each and a bounded number of times; a sign-in through a mailed link asks for
 * it, in the browser and on the way to the native application; an administrator turns it off for somebody who lost
 * both; and the person is told by a letter, where the server can send one.
 *
 * On a database of its own: the library commits through its own connection, and two requests at once meet at real
 * row locks.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { hashPassword } from 'better-auth/crypto';
import {
  cloneIntegrationDatabase,
  createDatabase,
  sql,
  type ClonedDatabase,
  type Executor,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
} from '@purlay/db';
import { TWO_FACTOR_CHANGE_FAILURES, type ServerUserPage } from '@purlay/types';
import { createHash, randomBytes } from 'node:crypto';
import { SESSION_COOKIE, TWO_FACTOR_COOKIE } from '../../platform/cookies';
import { systemClock } from '../../platform/clock';
import {
  aRecordingLogger,
  aRecordingOutbox,
  testConfig,
  testDependencies,
} from '../../testing/doubles';
import { aSession, aTestAuth } from '../../testing/signed-in';
import { aWrongCode, codeAt, keyOf, withDistinctCodes } from '../../testing/totp';
import { aUserRow, type TestUser } from '../../testing/users';
import { createApp, type HttpApplication } from './app';

const ORIGIN = 'https://purlay.test';
const PASSWORD = 'analytical engine 1843';
const WRONG_PASSWORD = 'not the password at all';
const ENABLE = '/auth/two-factor/enable';
const DISABLE = '/auth/two-factor/disable';
const NEW_CODES = '/auth/two-factor/generate-backup-codes';
const VERIFY_APP = '/auth/two-factor/verify-totp';
const VERIFY_BACKUP = '/auth/two-factor/verify-backup-code';

/** The wall clock, as the library reads it when it weighs a code. */
const now = (): number => systemClock.now().getTime();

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

interface Server {
  readonly app: HttpApplication;
  readonly mail: ReturnType<typeof aRecordingOutbox>;
  readonly lines: Record<string, unknown>[];
}

const aServer = ({
  relay = true,
  database = db,
}: { readonly relay?: boolean | 'refuses'; readonly database?: Executor } = {}): Server => {
  const mail = aRecordingOutbox();
  const { log, lines } = aRecordingLogger();
  const refusing = {
    ...mail,
    post: (): never => {
      throw new Error('the outbox takes no letter');
    },
  };
  const mailer = relay === 'refuses' ? refusing : relay ? mail : undefined;
  const auth = aTestAuth(database, { baseUrl: ORIGIN, log, mailer });
  // Behind a proxy, so each request names its client: the library's own limit is three codes in ten seconds.
  const config = testConfig({ APP_URL: ORIGIN, TRUST_PROXY: true });
  return { app: createApp(testDependencies({ database, config, auth, log })), mail, lines };
};

let clientCounter = 0;
const aClient = (): string => {
  clientCounter += 1;
  return `198.51.${String(Math.floor(clientCounter / 250))}.${String((clientCounter % 250) + 1)}`;
};

const post = async (
  server: Server,
  path: string,
  body: unknown,
  cookie?: string,
  client = aClient(),
): Promise<Response> => {
  const text = JSON.stringify(body);
  return await server.app.handle(
    new Request(`${ORIGIN}${path}`, {
      method: 'POST',
      headers: {
        origin: ORIGIN,
        'content-type': 'application/json',
        'content-length': String(Buffer.byteLength(text)),
        'x-forwarded-for': client,
        ...(cookie === undefined ? {} : { cookie }),
      },
      body: text,
    }),
  );
};

const get = async (server: Server, path: string, cookie: string): Promise<Response> =>
  await server.app.handle(new Request(`${ORIGIN}${path}`, { headers: { origin: ORIGIN, cookie } }));

/** The `name=value` a response sets for a cookie, unless it clears it. */
const cookieOf = (response: Response, name: string): string | undefined =>
  response.headers
    .getSetCookie()
    .find((line) => line.startsWith(`${name}=`) && !/Max-Age=0/i.test(line))
    ?.split(';')[0];

const clears = (response: Response, name: string): boolean =>
  response.headers
    .getSetCookie()
    .some((line) => line.startsWith(`${name}=`) && /Max-Age=0/i.test(line));

const codeOf = async (response: Response): Promise<unknown> => {
  const body = (await response.clone().json()) as { code?: unknown; error?: { code?: unknown } };
  return body.code ?? body.error?.code;
};

/** An account whose address is proven, with a password. */
const aPasswordAccount = async (name: string): Promise<TestUser> => {
  const user = await aUserRow(db, name);
  await db
    .updateTable('users')
    .set({ email_verified: true })
    .where('id', '=', user.userId)
    .execute();
  await db
    .insertInto('accounts')
    .values({
      user_id: user.userId,
      provider_id: 'credential',
      account_id: user.userId,
      password: await hashPassword(PASSWORD),
    })
    .execute();
  return user;
};

interface Enrolled {
  readonly user: TestUser;
  readonly cookie: string;
  readonly key: Buffer;
  readonly backupCodes: readonly string[];
}

const signedInByPassword = async (server: Server, user: TestUser): Promise<string> => {
  const signedIn = await post(server, '/auth/sign-in/email', {
    email: user.email,
    password: PASSWORD,
  });
  return cookieOf(signedIn, SESSION_COOKIE) ?? '';
};

/** Two-step verification begun: its key and backup codes are made, and nothing asks for them yet. */
const begun = async (
  server: Server,
  cookie: string,
): Promise<Pick<Enrolled, 'key' | 'backupCodes'>> =>
  await withDistinctCodes(async () => {
    const started = await post(server, ENABLE, { password: PASSWORD }, cookie);
    expect(started.status).toBe(200);
    return (await started.json()) as { totpURI: string; backupCodes: string[] };
  }, now());

/** Waits until another connection waits for a lock this one holds. */
const waitedFor = async (holder: number): Promise<void> => {
  const deadline = performance.now() + 5_000;
  for (;;) {
    const { rows } = await sql<{ waiting: boolean }>`
      select exists(
        select 1 from pg_stat_activity
         where datname = current_database() and ${holder} = any(pg_blocking_pids(pid))
      ) as waiting`.execute(db);
    if (rows[0]?.waiting === true) return;
    if (performance.now() > deadline) throw new Error('nothing waited for the lock');
  }
};

/** What the confirming code does, held open until `other` waits for it; then committed. */
const confirmedUnder = async (
  userId: string,
  other: () => Promise<Response>,
): Promise<Response> => {
  let waiting: Promise<Response> | undefined;
  await db.transaction().execute(async (confirming) => {
    const {
      rows: [holder],
    } = await sql<{ pid: number }>`select pg_backend_pid() as pid`.execute(confirming);
    await confirming
      .updateTable('users')
      .set({ two_factor_enabled: true })
      .where('id', '=', userId)
      .execute();
    await confirming
      .updateTable('two_factors')
      .set({ verified: true })
      .where('user_id', '=', userId)
      .execute();
    waiting = other();
    await waitedFor(holder?.pid ?? 0);
  });
  if (waiting === undefined) throw new Error('nothing was asked');
  return await waiting;
};

/** Two-step verification on, through the routes, by the code of this period: the next one is unused. */
const anEnrolledAccount = async (server: Server, name: string): Promise<Enrolled> => {
  const user = await aPasswordAccount(name);
  const cookie = await signedInByPassword(server, user);
  const { key, backupCodes } = await begun(server, cookie);
  const confirmed = await post(server, VERIFY_APP, { code: codeAt(key, now()) }, cookie);
  expect(confirmed.status).toBe(200);
  return { user, cookie, key, backupCodes };
};

/** The app's code of the next period: accepted already, and not the one that turned the step on. */
const unusedCode = (account: Enrolled): string => codeAt(account.key, now(), 1);

const backupCodeOf = (account: Enrolled, at = 0): string => account.backupCodes[at] ?? '';

const enabled = async (userId: string): Promise<boolean> =>
  (
    await db
      .selectFrom('users')
      .select('two_factor_enabled')
      .where('id', '=', userId)
      .executeTakeFirstOrThrow()
  ).two_factor_enabled;

const sessionIds = async (userId: string): Promise<string[]> =>
  (
    await db
      .selectFrom('sessions')
      .select('id')
      .where('user_id', '=', userId)
      .orderBy('id')
      .execute()
  ).map((row) => row.id);

/** The sealed backup codes as they are kept: unchanged means none was spent and none was made. */
const keptCodes = async (userId: string): Promise<string> =>
  (
    await db
      .selectFrom('two_factors')
      .select('backup_codes')
      .where('user_id', '=', userId)
      .executeTakeFirstOrThrow()
  ).backup_codes;

const subjectsTo = (server: Server, user: TestUser): string[] =>
  server.mail.posted
    .filter((message) => message.to === user.email)
    .map((message) => message.subject);

/** The token of the link the person was last sent. */
const askForLink = async (server: Server, user: TestUser): Promise<string> => {
  const asked = await post(server, '/auth/email', { email: user.email, locale: 'en' });
  expect(asked.status).toBe(202);
  await server.app.settled();
  const letter = server.mail.posted.findLast((message) => message.to === user.email);
  const token = /\/sign-in\/email#([0-9a-f]{64})/.exec(letter?.text ?? '')?.[1];
  if (token === undefined) throw new Error('no link was sent');
  return token;
};

/** The link spent, and the second step asked for: its cookie, and no session. */
const linkChallenge = async (server: Server, user: TestUser, cookie?: string): Promise<string> => {
  const spent = await post(
    server,
    '/auth/email/consume',
    { token: await askForLink(server, user) },
    cookie,
  );
  expect(spent.status).toBe(200);
  expect(await spent.clone().json()).toEqual({ twoFactorRedirect: true });
  expect(cookieOf(spent, SESSION_COOKIE)).toBeUndefined();
  const challenge = cookieOf(spent, TWO_FACTOR_COOKIE);
  if (challenge === undefined) throw new Error('no challenge cookie');
  return challenge;
};

for (const [what, path] of [
  ['turning it off', DISABLE],
  ['new backup codes', NEW_CODES],
] as const) {
  describe(`integration: ${what} takes a code beside the password (D-504)`, () => {
    const name = path === DISABLE ? 'off' : 'new';
    const unchanged = async (account: Enrolled, kept: string): Promise<void> => {
      expect(await enabled(account.user.userId)).toBe(true);
      expect(await keptCodes(account.user.userId)).toBe(kept);
    };

    test('refused without a code, with a wrong one and with one whose time has passed; nothing changes', async () => {
      const server = aServer();
      const account = await anEnrolledAccount(server, `ss-${name}-wrong`);
      const kept = await keptCodes(account.user.userId);
      for (const code of [
        undefined,
        '',
        aWrongCode(account.key, now()),
        codeAt(account.key, now(), -3),
        'aaaaa-bbbbb',
      ]) {
        const refused = await post(server, path, { password: PASSWORD, code }, account.cookie);
        expect({ code, status: refused.status, says: await codeOf(refused) }).toEqual({
          code,
          status: 400,
          says: 'INVALID_CODE',
        });
      }
      await unchanged(account, kept);
      expect((await get(server, '/api/me', account.cookie)).status).toBe(200);
    });

    test('an unused code of the app does it, on the same session', async () => {
      const server = aServer();
      const account = await anEnrolledAccount(server, `ss-${name}-app`);
      const before = await sessionIds(account.user.userId);
      const kept = await keptCodes(account.user.userId);
      const done = await post(
        server,
        path,
        { password: PASSWORD, code: unusedCode(account) },
        account.cookie,
      );
      expect(done.status).toBe(200);
      expect(await sessionIds(account.user.userId)).toEqual(before);
      if (path === DISABLE) expect(await enabled(account.user.userId)).toBe(false);
      else expect(await keptCodes(account.user.userId)).not.toBe(kept);
    });

    test('a backup code does it; the password still has to be right, and a wrong one spends no code', async () => {
      const server = aServer();
      const account = await anEnrolledAccount(server, `ss-${name}-backup`);
      const kept = await keptCodes(account.user.userId);
      const code = backupCodeOf(account);
      const wrong = await post(server, path, { password: WRONG_PASSWORD, code }, account.cookie);
      expect([wrong.status, await codeOf(wrong)]).toEqual([400, 'INVALID_PASSWORD']);
      await unchanged(account, kept);
      const done = await post(server, path, { password: PASSWORD, code }, account.cookie);
      expect(done.status).toBe(200);
    });

    test('a code that was used already is refused: at a sign-in, and a backup code at one', async () => {
      const server = aServer();
      const account = await anEnrolledAccount(server, `ss-${name}-reused`);
      const { user, cookie } = account;
      const used = unusedCode(account);
      const signIn = async (verify: string, code: string): Promise<void> => {
        const first = await post(server, '/auth/sign-in/email', {
          email: user.email,
          password: PASSWORD,
        });
        const challenge = cookieOf(first, TWO_FACTOR_COOKIE) ?? '';
        expect((await post(server, verify, { code }, challenge)).status).toBe(200);
      };
      await signIn(VERIFY_APP, used);
      await signIn(VERIFY_BACKUP, backupCodeOf(account));
      const kept = await keptCodes(user.userId);
      for (const code of [used, backupCodeOf(account)]) {
        const refused = await post(server, path, { password: PASSWORD, code }, cookie);
        expect([refused.status, await codeOf(refused)]).toEqual([400, 'INVALID_CODE']);
      }
      await unchanged(account, kept);
    });

    test('two requests at once with one code: it counts once', async () => {
      const server = aServer();
      for (const kind of ['app', 'backup'] as const) {
        const account = await anEnrolledAccount(server, `ss-${name}-race-${kind}`);
        const code = kind === 'app' ? unusedCode(account) : backupCodeOf(account);
        server.mail.posted.splice(0);
        const answers = await Promise.all(
          [0, 1].map(
            async () => await post(server, path, { password: PASSWORD, code }, account.cookie),
          ),
        );
        if (path === NEW_CODES) {
          expect(answers.map((answer) => answer.status).sort()).toEqual([200, 400]);
        } else {
          // Off already, the second has nothing to turn off and nothing to prove.
          expect(await enabled(account.user.userId)).toBe(false);
        }
        expect(subjectsTo(server, account.user)).toHaveLength(1);
      }
    });

    test('wrong codes are counted for the account, from one client or from many, and never lock its sign-in', async () => {
      const server = aServer();
      const account = await anEnrolledAccount(server, `ss-${name}-limit`);
      const wrong = { password: PASSWORD, code: aWrongCode(account.key, now()) };
      const one = aClient();
      for (let n = 0; n < TWO_FACTOR_CHANGE_FAILURES; n += 1) {
        // More than half of them at once from one client, the rest each from its own.
        const from = n < TWO_FACTOR_CHANGE_FAILURES * 0.6 ? one : undefined;
        expect((await post(server, path, wrong, account.cookie, from)).status).toBe(400);
      }
      const held = await post(
        server,
        path,
        { password: PASSWORD, code: unusedCode(account) },
        account.cookie,
      );
      expect([held.status, await codeOf(held)]).toEqual([429, 'RATE_LIMITED']);
      expect(Number(held.headers.get('retry-after'))).toBeGreaterThan(0);
      expect(await enabled(account.user.userId)).toBe(true);
      // A code refused is no guess at the password: its allowance is whole.
      const again = await post(server, '/auth/sign-in/email', {
        email: account.user.email,
        password: PASSWORD,
      });
      const challenge = cookieOf(again, TWO_FACTOR_COOKIE) ?? '';
      const through = await post(server, VERIFY_APP, { code: unusedCode(account) }, challenge);
      expect(through.status).toBe(200);
    });
  });
}

describe('integration: whether a code is asked is read where the change is made (D-504)', () => {
  test('a change that meets the confirming code is asked for a code of its own', async () => {
    const server = aServer();
    for (const [name, path] of [
      ['ss-meets-disable', DISABLE],
      ['ss-meets-new-codes', NEW_CODES],
    ] as const) {
      const user = await aPasswordAccount(name);
      const cookie = await signedInByPassword(server, user);
      const { key } = await begun(server, cookie);
      for (const code of [undefined, codeAt(key, now())]) {
        await db
          .updateTable('users')
          .set({ two_factor_enabled: false })
          .where('id', '=', user.userId)
          .execute();
        const kept = await keptCodes(user.userId);
        const refused = await confirmedUnder(
          user.userId,
          async () => await post(server, path, { password: PASSWORD, code }, cookie),
        );
        expect([refused.status, await codeOf(refused)]).toEqual([400, 'INVALID_CODE']);
        expect(await enabled(user.userId)).toBe(true);
        expect(await keptCodes(user.userId)).toBe(kept);
      }
    }
    expect(server.mail.posted).toEqual([]);
  });

  test('forty at once on a pool of ten are all answered', async () => {
    const database = createDatabase({ connectionString: cloned.connectionString, poolSize: 10 });
    try {
      const server = aServer({ database });
      const accounts = await Promise.all(
        [0, 1, 2, 3].map(async (n) => await anEnrolledAccount(server, `ss-pool-on-${String(n)}`)),
      );
      const others = await Promise.all(
        [0, 1, 2, 3].map(async (n) => {
          const user = await aPasswordAccount(`ss-pool-off-${String(n)}`);
          return { user, cookie: await signedInByPassword(server, user) };
        }),
      );
      const statuses = async (asks: readonly (() => Promise<Response>)[]): Promise<number[]> =>
        (await Promise.all(asks.map(async (ask) => await ask()))).map((answer) => answer.status);
      const forty = Array.from({ length: 40 }, (_, n) => n);
      expect(
        await statuses(
          forty.map(
            (n) => async (): Promise<Response> =>
              await post(server, ENABLE, { password: PASSWORD }, others[n % 4]?.cookie),
          ),
        ),
      ).toEqual(forty.map(() => 200));
      // One right code each: the first of an account's ten takes it, and the rest are refused.
      const changed = await statuses(
        forty.map((n) => async (): Promise<Response> => {
          const account = accounts[n % 4];
          if (account === undefined) throw new Error('no account');
          return await post(
            server,
            NEW_CODES,
            { password: PASSWORD, code: backupCodeOf(account) },
            account.cookie,
          );
        }),
      );
      expect(changed.filter((status) => status === 200)).toHaveLength(4);
      expect(changed.filter((status) => status === 400)).toHaveLength(36);
    } finally {
      await database.destroy();
    }
  }, 30_000);
});

describe('integration: the app’s code signs in once (D-504)', () => {
  test('used for a change or a sign-in, it signs nobody in again; the challenge takes another code', async () => {
    const server = aServer();
    const account = await anEnrolledAccount(server, 'ss-once');
    const used = unusedCode(account);
    const made = await post(server, NEW_CODES, { password: PASSWORD, code: used }, account.cookie);
    expect(made.status).toBe(200);
    const { backupCodes } = (await made.json()) as { backupCodes: string[] };
    const before = await sessionIds(account.user.userId);
    const challenge = await linkChallenge(server, account.user);
    const refused = await post(server, VERIFY_APP, { code: used }, challenge);
    expect([refused.status, await codeOf(refused)]).toEqual([401, 'INVALID_CODE']);
    expect(await sessionIds(account.user.userId)).toEqual(before);
    const through = await post(server, VERIFY_BACKUP, { code: backupCodes[0] }, challenge);
    expect(cookieOf(through, SESSION_COOKIE)).toBeDefined();
  });

  test('two sign-ins at once with one code: one of them', async () => {
    const server = aServer();
    const account = await anEnrolledAccount(server, 'ss-once-race');
    const challenges = [
      await linkChallenge(server, account.user),
      await linkChallenge(server, account.user),
    ];
    const answers = await Promise.all(
      challenges.map(
        async (challenge) =>
          await post(server, VERIFY_APP, { code: unusedCode(account) }, challenge),
      ),
    );
    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 401]);
  });
});

/** The factor's whole row, as it is kept. */
const keptFactor = async (userId: string): Promise<unknown> =>
  await db.selectFrom('two_factors').selectAll().where('user_id', '=', userId).executeTakeFirst();

describe('integration: turning it on is no way past a code while it is on (D-504)', () => {
  test('begun again while on, it is refused: the row, the key and the backup codes stay as they were', async () => {
    const server = aServer();
    const account = await anEnrolledAccount(server, 'ss-on-again');
    const before = await keptFactor(account.user.userId);
    for (const body of [
      { password: PASSWORD },
      { password: PASSWORD, method: 'otp' },
      { password: PASSWORD, code: unusedCode(account) },
    ]) {
      const refused = await post(server, ENABLE, body, account.cookie);
      expect([refused.status, await codeOf(refused)]).toEqual([400, 'TOTP_ALREADY_ENABLED']);
      expect(await refused.text()).not.toMatch(/otpauth|backupCodes/);
    }
    expect(await keptFactor(account.user.userId)).toEqual(before);
    expect(await enabled(account.user.userId)).toBe(true);
    const challenge = await linkChallenge(server, account.user);
    const through = await post(server, VERIFY_APP, { code: unusedCode(account) }, challenge);
    expect(cookieOf(through, SESSION_COOKIE)).toBeDefined();
  });

  test('begun and not confirmed, it starts over: only the last key confirms it', async () => {
    const server = aServer();
    const user = await aPasswordAccount('ss-start-over');
    const cookie = await signedInByPassword(server, user);
    const [first, second] = [await begun(server, cookie), await begun(server, cookie)];
    const old = await post(server, VERIFY_APP, { code: codeAt(first.key, now()) }, cookie);
    expect(await codeOf(old)).toBe('INVALID_CODE');
    const confirmed = await post(server, VERIFY_APP, { code: codeAt(second.key, now()) }, cookie);
    expect(confirmed.status).toBe(200);
  });

  test('begun again while the first code confirms it, it finds the step on and changes nothing', async () => {
    const server = aServer();
    const user = await aPasswordAccount('ss-on-overlap');
    const cookie = await signedInByPassword(server, user);
    await begun(server, cookie);
    const refused = await confirmedUnder(
      user.userId,
      async () => await post(server, ENABLE, { password: PASSWORD }, cookie),
    );
    expect([refused.status, await codeOf(refused)]).toEqual([400, 'TOTP_ALREADY_ENABLED']);
    expect(await keptFactor(user.userId)).toMatchObject({ verified: true });
  });

  test('on, it is not begun again whatever its row says: an administrator is the way back', async () => {
    const server = aServer();
    for (const row of ['not verified', 'missing'] as const) {
      const account = await anEnrolledAccount(server, `ss-on-${row.replace(' ', '-')}`);
      const { userId } = account.user;
      if (row === 'missing') {
        await db.deleteFrom('two_factors').where('user_id', '=', userId).execute();
      } else {
        await db
          .updateTable('two_factors')
          .set({ verified: false })
          .where('user_id', '=', userId)
          .execute();
      }
      const before = await keptFactor(userId);
      const refused = await post(server, ENABLE, { password: PASSWORD }, account.cookie);
      expect([row, refused.status, await codeOf(refused)]).toEqual([
        row,
        400,
        'TOTP_ALREADY_ENABLED',
      ]);
      expect(await keptFactor(userId)).toEqual(before);
      expect(await enabled(userId)).toBe(true);
    }
  });

  test('begun twice at once, both are answered and one key is kept', async () => {
    const server = aServer();
    const user = await aPasswordAccount('ss-on-twice');
    const cookie = await signedInByPassword(server, user);
    const both = await Promise.all([begun(server, cookie), begun(server, cookie)]);
    const confirmed: number[] = [];
    for (const { key } of both) {
      const answer = await post(server, VERIFY_APP, { code: codeAt(key, now()) }, cookie);
      confirmed.push(answer.status);
    }
    expect(confirmed).toContain(200);
    expect(await enabled(user.userId)).toBe(true);
  });
});

describe('integration: what a change of the step does when something else fails (D-504)', () => {
  const errorsOf = (server: Server): Record<string, unknown>[] =>
    server.lines.filter((line) => line['level'] === 'error');

  test('a key that opens no more, as after another `ENCRYPTION_KEY`: no code is right, and the log says so without one', async () => {
    const server = aServer();
    const account = await anEnrolledAccount(server, 'ss-unsealed');
    await db
      .updateTable('two_factors')
      .set({ secret: 'sealed-under-another-key', backup_codes: 'sealed-under-another-key' })
      .where('user_id', '=', account.user.userId)
      .execute();
    for (const code of [unusedCode(account), backupCodeOf(account)]) {
      const refused = await post(server, DISABLE, { password: PASSWORD, code }, account.cookie);
      expect([refused.status, await codeOf(refused)]).toEqual([400, 'INVALID_CODE']);
      const written = JSON.stringify(server.lines);
      expect(written).not.toContain(code);
      expect(written).not.toContain('sealed-under-another-key');
    }
    expect(errorsOf(server).map((line) => line['msg'])).toEqual([
      'a second step could not be opened, so no code is right for it',
      'a second step could not be opened, so no code is right for it',
    ]);
    expect(await enabled(account.user.userId)).toBe(true);
  });

  test('a letter that cannot be handed over: the change stands, and the log says so without the address', async () => {
    const server = aServer({ relay: 'refuses' });
    const account = await anEnrolledAccount(server, 'ss-no-letter');
    const done = await post(
      server,
      DISABLE,
      { password: PASSWORD, code: unusedCode(account) },
      account.cookie,
    );
    expect(done.status).toBe(200);
    expect(await enabled(account.user.userId)).toBe(false);
    // One for turning it on, one for turning it off.
    expect(errorsOf(server).map((line) => line['msg'])).toEqual([
      'a change of how a person signs in could not be told by mail',
      'a change of how a person signs in could not be told by mail',
    ]);
    expect(JSON.stringify(server.lines)).not.toContain(account.user.email);
  });

  test('a body that is no object holds no code: refused, and nothing changes', async () => {
    const server = aServer();
    const account = await anEnrolledAccount(server, 'ss-no-object');
    for (const body of ['a word', null, 7]) {
      const refused = await post(server, DISABLE, body, account.cookie);
      expect(refused.status).toBe(400);
    }
    expect(await enabled(account.user.userId)).toBe(true);
  });
});

describe('integration: codes weighed on an open session are counted too (D-504)', () => {
  test('past the allowance the sign-in’s own routes weigh no more of them, with a session', async () => {
    const server = aServer();
    const account = await anEnrolledAccount(server, 'ss-session-guess');
    for (let n = 0; n < TWO_FACTOR_CHANGE_FAILURES; n += 1) {
      const path = n % 2 === 0 ? VERIFY_APP : VERIFY_BACKUP;
      const code = n % 2 === 0 ? aWrongCode(account.key, now()) : 'aaaaa-bbbbb';
      expect((await post(server, path, { code }, account.cookie)).status).toBe(401);
    }
    const held = await post(server, VERIFY_APP, { code: unusedCode(account) }, account.cookie);
    expect(held.status).toBe(429);
  });

  test('erasing the account takes its count with it', async () => {
    const server = aServer();
    const account = await anEnrolledAccount(server, 'ss-erased');
    const wrong = { password: PASSWORD, code: aWrongCode(account.key, now()) };
    await post(server, DISABLE, wrong, account.cookie);
    const counters = async (): Promise<number> =>
      (
        await db
          .selectFrom('rate_limits')
          .select('key')
          .where('key', 'like', `%${account.user.userId}%`)
          .execute()
      ).length;
    expect(await counters()).toBe(1);
    const gone = await post(
      server,
      '/api/me/erase',
      { confirm: account.user.username },
      account.cookie,
    );
    expect(gone.status).toBe(204);
    expect(await counters()).toBe(0);
  });
});

describe('integration: a mailed link asks for the second step (D-504)', () => {
  test('the link opens no session of an account with it on; the code does, once', async () => {
    const server = aServer();
    const account = await anEnrolledAccount(server, 'ss-link');
    const before = await sessionIds(account.user.userId);
    const token = await askForLink(server, account.user);
    const spent = await post(server, '/auth/email/consume', { token });
    expect(spent.status).toBe(200);
    expect(await spent.clone().json()).toEqual({ twoFactorRedirect: true });
    expect(cookieOf(spent, SESSION_COOKIE)).toBeUndefined();
    expect(await sessionIds(account.user.userId)).toEqual(before);
    const challenge = cookieOf(spent, TWO_FACTOR_COOKIE) ?? '';
    expect((await get(server, '/api/me', challenge)).status).toBe(401);

    // The link is spent by it: a second press finds nothing.
    expect((await post(server, '/auth/email/consume', { token })).status).toBe(404);

    const wrong = await post(
      server,
      VERIFY_APP,
      { code: aWrongCode(account.key, now()) },
      challenge,
    );
    expect([wrong.status, await codeOf(wrong)]).toEqual([401, 'INVALID_CODE']);
    const right = await post(server, VERIFY_APP, { code: unusedCode(account) }, challenge);
    expect(right.status).toBe(200);
    const session = cookieOf(right, SESSION_COOKIE) ?? '';
    expect((await get(server, '/api/me', session)).status).toBe(200);
    const [made] = (await sessionIds(account.user.userId)).filter((id) => !before.includes(id));
    const evidence = await db
      .selectFrom('session_authentication_evidence')
      .select(['method', 'authenticated_at', 'global_mfa_method'])
      .where('session_id', '=', made ?? '')
      .executeTakeFirstOrThrow();
    expect(evidence).toMatchObject({ method: 'email_link', global_mfa_method: 'totp' });
    expect(evidence.authenticated_at).not.toBeNull();

    const replayed = await post(server, VERIFY_APP, { code: unusedCode(account) }, challenge);
    expect(await codeOf(replayed)).toBe('INVALID_TWO_FACTOR_COOKIE');
  });

  test('a backup code signs in after the link; five wrong codes end the challenge', async () => {
    const server = aServer();
    const account = await anEnrolledAccount(server, 'ss-link-backup');
    const first = await linkChallenge(server, account.user);
    const through = await post(server, VERIFY_BACKUP, { code: backupCodeOf(account) }, first);
    expect(cookieOf(through, SESSION_COOKIE)).toBeDefined();
    const second = await linkChallenge(server, account.user);
    for (let n = 0; n < 5; n += 1) {
      await post(server, VERIFY_APP, { code: aWrongCode(account.key, now()) }, second);
    }
    const over = await post(server, VERIFY_APP, { code: unusedCode(account) }, second);
    expect(await codeOf(over)).toBe('TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE');
  });

  test('an account without it signs in by the link as before', async () => {
    const server = aServer();
    const user = await aPasswordAccount('ss-link-plain');
    const spent = await post(server, '/auth/email/consume', {
      token: await askForLink(server, user),
    });
    expect(spent.status).toBe(204);
    expect(cookieOf(spent, SESSION_COOKIE)).toBeDefined();
    expect(cookieOf(spent, TWO_FACTOR_COOKIE)).toBeUndefined();
  });

  test('in a browser signed in as somebody else the code is weighed for the link’s account', async () => {
    const server = aServer();
    const account = await anEnrolledAccount(server, 'ss-link-over');
    const other = await aPasswordAccount('ss-link-other');
    const { token } = await aSession(db, systemClock, other.userId);
    const spent = await post(
      server,
      '/auth/email/consume',
      { token: await askForLink(server, account.user) },
      `${SESSION_COOKIE}=${token}`,
    );
    // The browser holds one or the other: the session it had is let go of as the step is asked for.
    expect(clears(spent, SESSION_COOKIE)).toBe(true);
    const challenge = cookieOf(spent, TWO_FACTOR_COOKIE) ?? '';
    const right = await post(server, VERIFY_APP, { code: unusedCode(account) }, challenge);
    const me = (await (
      await get(server, '/api/me', cookieOf(right, SESSION_COOKIE) ?? '')
    ).json()) as { user: { id: string } };
    expect(me.user.id).toBe(account.user.userId);
  });

  test('one link pressed twice at once asks once', async () => {
    const server = aServer();
    const account = await anEnrolledAccount(server, 'ss-link-race');
    const token = await askForLink(server, account.user);
    const answers = await Promise.all(
      [0, 1].map(async () => await post(server, '/auth/email/consume', { token })),
    );
    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 404]);
  });

  test('the native application gets its session only once the code was right', async () => {
    const server = aServer();
    const account = await anEnrolledAccount(server, 'ss-link-native');
    const verifier = randomBytes(32).toString('base64url');
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const ask = { challenge, state: randomBytes(32).toString('base64url') };
    const step = await linkChallenge(server, account.user);
    expect((await post(server, '/api/native/authorize', ask, step)).status).toBe(401);
    const right = await post(server, VERIFY_APP, { code: unusedCode(account) }, step);
    const session = cookieOf(right, SESSION_COOKIE) ?? '';
    const allowed = await post(server, '/api/native/authorize', ask, session);
    expect(allowed.status).toBe(200);
    const { redirect } = (await allowed.json()) as { redirect: string };
    const exchanged = await post(server, '/api/native/token', {
      code: new URL(redirect).searchParams.get('code') ?? '',
      verifier,
      device: { name: 'A Mac' },
    });
    expect(exchanged.status).toBe(204);
    const native = cookieOf(exchanged, SESSION_COOKIE) ?? '';
    expect((await get(server, '/api/me', native)).status).toBe(200);
    const methods = await db
      .selectFrom('session_authentication_evidence')
      .innerJoin('sessions', 'sessions.id', 'session_authentication_evidence.session_id')
      .select(['method', 'global_mfa_method'])
      .where('sessions.user_id', '=', account.user.userId)
      .where('method', '=', 'email_link')
      .execute();
    expect(methods).toEqual([
      { method: 'email_link', global_mfa_method: 'totp' },
      { method: 'email_link', global_mfa_method: 'totp' },
    ]);
  });

  test('an account with it on and no password is asked by a link as well', async () => {
    const server = aServer();
    const account = await anEnrolledAccount(server, 'ss-link-no-password');
    await db.deleteFrom('accounts').where('user_id', '=', account.user.userId).execute();
    const step = await linkChallenge(server, account.user);
    const right = await post(server, VERIFY_APP, { code: unusedCode(account) }, step);
    expect(cookieOf(right, SESSION_COOKIE)).toBeDefined();
  });
});

/** The password taken away, as single sign-on linked to the account takes it (D-481 §3). */
const withoutPassword = async (userId: string): Promise<void> => {
  await db
    .deleteFrom('accounts')
    .where('user_id', '=', userId)
    .where('provider_id', '=', 'credential')
    .execute();
};

describe('integration: a first password beside a second step that is on (D-481, D-504)', () => {
  test('single sign-on took the password: none is offered or taken, and the step stays on', async () => {
    const server = aServer();
    const { user, cookie } = await anEnrolledAccount(server, 'ss-first-sso');
    await db
      .insertInto('accounts')
      .values({
        user_id: user.userId,
        provider_id: 'oidc',
        account_id: 'https://idp.example.test|ss-first',
      })
      .execute();
    await withoutPassword(user.userId);
    expect(await (await get(server, '/api/me/sign-in', cookie)).json()).toMatchObject({
      hasPassword: false,
      canSetPassword: false,
      twoFactor: true,
    });
    const refused = await post(server, '/api/me/password', { password: PASSWORD }, cookie);
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({
      error: { code: 'PASSWORD_NOT_OFFERED', details: { reason: 'other-sign-in' } },
    });
    expect(await enabled(user.userId)).toBe(true);
  });

  test('where one may be chosen, the step stays on and each change of it still takes a code', async () => {
    const server = aServer();
    const account = await anEnrolledAccount(server, 'ss-first-own');
    const { user, cookie } = account;
    await withoutPassword(user.userId);
    expect((await post(server, '/api/me/password', { password: PASSWORD }, cookie)).status).toBe(
      204,
    );
    expect(await enabled(user.userId)).toBe(true);
    for (const path of [DISABLE, NEW_CODES]) {
      const alone = await post(server, path, { password: PASSWORD }, cookie);
      expect([alone.status, await codeOf(alone)]).toEqual([400, 'INVALID_CODE']);
    }
    // Nor does the new password sign in alone.
    expect(await signedInByPassword(server, user)).toBe('');
    const off = await post(
      server,
      DISABLE,
      { password: PASSWORD, code: unusedCode(account) },
      cookie,
    );
    expect(off.status).toBe(200);
  });
});

const anAdministrator = async (name: string): Promise<{ cookie: string; user: TestUser }> => {
  const user = await aPasswordAccount(name);
  await db
    .updateTable('users')
    .set({ is_server_admin: true })
    .where('id', '=', user.userId)
    .execute();
  const { token } = await aSession(db, systemClock, user.userId);
  return { user, cookie: `${SESSION_COOKIE}=${token}` };
};

const offFor = (userId: string): string => `/api/server/users/${userId}/two-factor/off`;

describe('integration: an administrator turns it off for somebody who lost both (D-504)', () => {
  test('it is off, the sessions stay, the trail says who, and the password or a link signs in again', async () => {
    const server = aServer();
    const admin = await anAdministrator('ss-admin');
    const account = await anEnrolledAccount(server, 'ss-lost');
    const before = await sessionIds(account.user.userId);
    const listed = (await (
      await get(server, `/api/server/users?q=${account.user.username}`, admin.cookie)
    ).json()) as ServerUserPage;
    expect(listed.data[0]?.twoFactor).toBe(true);
    const done = await post(server, offFor(account.user.userId), {}, admin.cookie);
    expect(done.status).toBe(204);
    expect(await enabled(account.user.userId)).toBe(false);
    expect(
      await db.selectFrom('two_factors').where('user_id', '=', account.user.userId).execute(),
    ).toEqual([]);
    expect(await sessionIds(account.user.userId)).toEqual(before);
    const trail = async (): Promise<unknown[]> =>
      await db
        .selectFrom('server_audit_log')
        .select(['action', 'actor_user_id'])
        .where('target_user_id', '=', account.user.userId)
        .execute();
    const row = { action: 'server.two_factor_turned_off', actor_user_id: admin.user.userId };
    expect(await trail()).toEqual([row]);
    // Off already: said again it changes nothing and tells nobody.
    server.mail.posted.splice(0);
    expect((await post(server, offFor(account.user.userId), {}, admin.cookie)).status).toBe(204);
    expect(await trail()).toEqual([row]);
    expect(server.mail.posted).toEqual([]);
    const spent = await post(server, '/auth/email/consume', {
      token: await askForLink(server, account.user),
    });
    expect(spent.status).toBe(204);
  });

  test('nobody else: a member and a stranger find no such route, an administrator not their own account', async () => {
    const server = aServer();
    const account = await anEnrolledAccount(server, 'ss-kept');
    const member = await aPasswordAccount('ss-member');
    const { token } = await aSession(db, systemClock, member.userId);
    for (const cookie of [undefined, `${SESSION_COOKIE}=${token}`, account.cookie]) {
      expect((await post(server, offFor(account.user.userId), {}, cookie)).status).toBe(404);
    }
    await db
      .updateTable('users')
      .set({ is_server_admin: true })
      .where('id', '=', account.user.userId)
      .execute();
    const own = await post(server, offFor(account.user.userId), {}, account.cookie);
    expect([own.status, await codeOf(own)]).toEqual([403, 'FORBIDDEN']);
    expect(await enabled(account.user.userId)).toBe(true);
    const missing = await post(server, offFor(crypto.randomUUID()), {}, account.cookie);
    expect([missing.status, await codeOf(missing)]).toEqual([404, 'USER_NOT_FOUND']);
    expect((await post(server, offFor('not-an-id'), {}, account.cookie)).status).toBe(400);
  });
});

describe('integration: the person is told by a letter (D-504)', () => {
  test('on, new codes, off: one letter each, in their language, with nothing secret in it', async () => {
    const server = aServer();
    const user = await aPasswordAccount('ss-letters');
    await db.updateTable('users').set({ locale: 'tr' }).where('id', '=', user.userId).execute();
    const signedIn = await post(server, '/auth/sign-in/email', {
      email: user.email,
      password: PASSWORD,
    });
    const cookie = cookieOf(signedIn, SESSION_COOKIE) ?? '';
    const started = await post(server, '/auth/two-factor/enable', { password: PASSWORD }, cookie);
    const { totpURI, backupCodes } = (await started.json()) as {
      totpURI: string;
      backupCodes: string[];
    };
    const key = keyOf(totpURI);
    // Nothing is on yet, so nothing is said.
    await post(server, VERIFY_APP, { code: aWrongCode(key, now()) }, cookie);
    expect(server.mail.posted).toEqual([]);
    await post(server, VERIFY_APP, { code: codeAt(key, now()) }, cookie);
    expect(subjectsTo(server, user)).toEqual(['Purlay’da iki adımlı doğrulama açıldı']);
    const used = backupCodes[0] ?? '';
    const renewed = await post(server, NEW_CODES, { password: PASSWORD, code: used }, cookie);
    const { backupCodes: fresh } = (await renewed.json()) as { backupCodes: string[] };
    const last = fresh[0] ?? '';
    await post(server, DISABLE, { password: PASSWORD, code: last }, cookie);
    expect(subjectsTo(server, user)).toEqual([
      'Purlay’da iki adımlı doğrulama açıldı',
      'Purlay yedek kodlarınız yenilendi',
      'Purlay’da iki adımlı doğrulama kapatıldı',
    ]);
    const secret = new URL(totpURI).searchParams.get('secret') ?? '';
    const everything = JSON.stringify([server.mail.posted, server.lines]);
    for (const value of [secret, ...backupCodes, ...fresh, PASSWORD]) {
      expect(everything).not.toContain(value);
    }
    expect(JSON.stringify(server.lines)).not.toContain(user.email);
  });

  test('an administrator’s doing says it was theirs; an address never proven is sent nothing', async () => {
    const server = aServer();
    const admin = await anAdministrator('ss-letter-admin');
    const account = await anEnrolledAccount(server, 'ss-letter-lost');
    server.mail.posted.splice(0);
    await post(server, offFor(account.user.userId), {}, admin.cookie);
    expect(server.mail.posted).toHaveLength(1);
    expect(server.mail.posted[0]?.to).toBe(account.user.email);
    expect(server.mail.posted[0]?.text).toContain('An administrator of your server');

    const unproven = await anEnrolledAccount(server, 'ss-letter-unproven');
    await db
      .updateTable('users')
      .set({ email_verified: false })
      .where('id', '=', unproven.user.userId)
      .execute();
    server.mail.posted.splice(0);
    await post(server, offFor(unproven.user.userId), {}, admin.cookie);
    expect(await enabled(unproven.user.userId)).toBe(false);
    expect(server.mail.posted).toEqual([]);
  });

  test('a server without mail does all of it and says nothing', async () => {
    const server = aServer({ relay: false });
    const admin = await anAdministrator('ss-dark-admin');
    const account = await anEnrolledAccount(server, 'ss-dark');
    const renewed = await post(
      server,
      NEW_CODES,
      { password: PASSWORD, code: backupCodeOf(account) },
      account.cookie,
    );
    expect(renewed.status).toBe(200);
    expect((await post(server, offFor(account.user.userId), {}, admin.cookie)).status).toBe(204);
    expect(await enabled(account.user.userId)).toBe(false);
    expect(server.mail.posted).toEqual([]);
    expect(server.lines.filter((line) => line['level'] === 'error')).toEqual([]);
  });
});
