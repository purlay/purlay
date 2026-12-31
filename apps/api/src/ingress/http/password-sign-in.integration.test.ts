/**
 * The sign-in library's password routes, through the mounted `/auth/*` (D-179 §4): the one account with
 * a password — the setup's administrator — signs in with it, its address unverified; nobody can tell an
 * address with an account from one without, by the answer or by its time; wrong guesses are throttled
 * by address and client without ever locking the account; a change of password is held to the policy,
 * ends the other sessions, and counts its wrong guesses with the sign-in's.
 *
 * On a database of its own: the library commits through its own connection, and the counters are
 * committed rows.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { hashPassword } from 'better-auth/crypto';
import {
  cloneIntegrationDatabase,
  sql,
  type ClonedDatabase,
  type Executor,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
} from '@purlay/db';
import { createApp, type HttpApplication } from './app';
import { JSON_BODY_MAX_BYTES } from './edge';
import { SESSION_COOKIE } from '../../platform/cookies';
import { limitKeyFor } from '../../platform/client-key';
import type { Clock } from '../../platform/clock';
import { tokenDigest } from '../../platform/tokens';
import { testConfig, testDependencies } from '../../testing/doubles';
import { aTestAuth } from '../../testing/signed-in';
import { aUserRow, type TestUser } from '../../testing/users';
import { sessionFromHeaders } from '../../modules/auth/sessions';
import type { Auth } from '../../modules/auth/better-auth';
import {
  PASSWORD_FAILURE_WINDOW_MS,
  PASSWORD_FAILURES_PER_ADDRESS_AND_CLIENT,
  PASSWORD_FAILURES_PER_CLIENT,
} from '../../modules/auth/password-attempts';

const ORIGIN = 'https://purlay.test';
const PASSWORD = 'analytical engine 1843';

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

/** The wall clock, moved forward by the test: the throttle's windows are read from it. */
const movable = (): Clock & { advance: (ms: number) => void } => {
  let offset = 0;
  return {
    now: () => new Date(Date.now() + offset),
    advance: (ms): void => {
      offset += ms;
    },
  };
};

interface Server {
  readonly app: HttpApplication;
  readonly auth: Auth;
  readonly clock: ReturnType<typeof movable>;
}

const aServer = (database: Executor = db): Server => {
  const clock = movable();
  const auth = aTestAuth(database, { baseUrl: ORIGIN, clock });
  // Behind a proxy, so each test names the client a request comes from (`X-Forwarded-For`).
  const config = testConfig({ APP_URL: ORIGIN, TRUST_PROXY: true });
  return { app: createApp(testDependencies({ database, config, auth })), auth, clock };
};

/** An account with a password — the setup's administrator's kind: made by setup, its address unverified. */
const aPasswordAccount = async (name = 'admin', password = PASSWORD): Promise<TestUser> => {
  const user = await aUserRow(db, name);
  await db
    .insertInto('accounts')
    .values({
      user_id: user.userId,
      provider_id: 'credential',
      account_id: user.userId,
      password: await hashPassword(password),
    })
    .execute();
  return user;
};

let clientCounter = 0;
/** A client address no other request of the run has come from. */
const aClient = (): string => {
  clientCounter += 1;
  return `198.51.${String(Math.floor(clientCounter / 250))}.${String((clientCounter % 250) + 1)}`;
};

const post = async (
  server: Server,
  path: string,
  body: unknown,
  { client, cookie }: { readonly client: string; readonly cookie?: string },
): Promise<Response> => {
  const text = JSON.stringify(body);
  return await server.app.handle(
    new Request(`${ORIGIN}/auth${path}`, {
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

const signIn = async (
  server: Server,
  email: string,
  password: string,
  client: string,
): Promise<Response> => await post(server, '/sign-in/email', { email, password }, { client });

/** So many wrong passwords counted for the client's network, in a window that opens now. */
const countedFrom = async (client: string, count: number): Promise<void> => {
  const key = `purlay:password:client:${await tokenDigest(limitKeyFor(client))}`;
  const row = { count, last_request: String(Date.now() + PASSWORD_FAILURE_WINDOW_MS) };
  await db
    .insertInto('rate_limits')
    .values({ key, ...row })
    .onConflict((conflict) => conflict.column('key').doUpdateSet(row))
    .execute();
};

const sessionCookieOf = (response: Response): string | undefined =>
  response.headers
    .getSetCookie()
    .find(
      (line) => line.startsWith(`${SESSION_COOKIE}=`) && !line.startsWith(`${SESSION_COOKIE}=;`),
    )
    ?.split(';')[0];

const codeOf = async (response: Response): Promise<unknown> =>
  ((await response.clone().json()) as { code?: unknown }).code;

/** The headers of an answer, minus the ones that differ on every request whoever asks. */
const comparableHeaders = (response: Response): [string, string][] =>
  [...response.headers.entries()]
    .filter(([name]) => name !== 'x-request-id' && name !== 'date')
    .sort(([a], [b]) => a.localeCompare(b));

describe('integration: signing in with a password (D-179 §4)', () => {
  test('the administrator’s unverified account signs in with its password, and the session is real', async () => {
    const server = aServer();
    const admin = await aPasswordAccount();
    const answered = await signIn(server, admin.email, PASSWORD, aClient());
    expect(answered.status).toBe(200);
    const cookie = sessionCookieOf(answered);
    expect(cookie).toBeDefined();
    const owner = await sessionFromHeaders(server.auth, new Headers({ cookie: cookie ?? '' }));
    expect(owner?.userId).toBe(admin.userId);
  });

  test('nobody makes a password account over HTTP, and no reset can be asked for', async () => {
    const server = aServer();
    const signUp = await post(
      server,
      '/sign-up/email',
      { email: 'new@example.com', password: PASSWORD, name: 'New' },
      { client: aClient() },
    );
    expect(signUp.status).toBe(400);
    expect(await codeOf(signUp)).toBe('EMAIL_PASSWORD_SIGN_UP_DISABLED');
    const reset = await post(
      server,
      '/request-password-reset',
      { email: 'new@example.com' },
      { client: aClient() },
    );
    expect(reset.status).toBe(404);
  });

  test('an unknown address and a wrong password are answered alike: status, body and headers', async () => {
    const server = aServer();
    const admin = await aPasswordAccount();
    const unknown = await signIn(server, 'nobody-here@example.com', 'some password 123', aClient());
    const wrong = await signIn(server, admin.email, 'some password 123', aClient());
    // An account with no password (made by GitHub or a link) is answered alike too.
    const noPassword = await aUserRow(db, 'linkonly');
    const passwordless = await signIn(server, noPassword.email, 'some password 123', aClient());
    for (const answered of [wrong, passwordless]) {
      expect(answered.status).toBe(unknown.status);
      expect(await answered.text()).toBe(await unknown.clone().text());
      expect(comparableHeaders(answered)).toEqual(comparableHeaders(unknown));
    }
    expect(unknown.status).toBe(401);
    expect(await unknown.json()).toEqual({
      code: 'INVALID_EMAIL_OR_PASSWORD',
      message: 'Invalid email or password',
    });
  });

  test('an account that may not sign in is answered as an unknown address, whatever the password, and counted as one', async () => {
    const server = aServer();
    const account = await aPasswordAccount('set-aside');
    await db
      .updateTable('users')
      .set({ suspended_at: new Date() })
      .where('id', '=', account.userId)
      .execute();
    const unknown = await signIn(server, 'nobody-here@example.com', 'some password 123', aClient());
    const client = aClient();
    // Its address in another case is the same account.
    for (const [email, password] of [
      [account.email, PASSWORD],
      [account.email.toUpperCase(), PASSWORD],
      [account.email, 'some password 123'],
    ] as const) {
      const answered = await signIn(server, email, password, client);
      expect(answered.status).toBe(unknown.status);
      expect(await answered.text()).toBe(await unknown.clone().text());
      expect(comparableHeaders(answered)).toEqual(comparableHeaders(unknown));
    }
    // Three tries were counted, and seven are left: the eleventh waits, as for any address.
    for (let n = 0; n < 7; n += 1) {
      expect((await signIn(server, account.email, PASSWORD, client)).status).toBe(401);
    }
    expect((await signIn(server, account.email, PASSWORD, client)).status).toBe(429);
    // Lifted, the same password signs in from elsewhere.
    await db
      .updateTable('users')
      .set({ suspended_at: null })
      .where('id', '=', account.userId)
      .execute();
    expect((await signIn(server, account.email, PASSWORD, aClient())).status).toBe(200);
  });

  // Every sample is a real password hash, 35 ms on a laptop and more on a CI runner: 122 of them took 4.3 s
  // here, against the 5 s a test is given unless it says otherwise, so on the runner it timed out, and its
  // loop went on writing to `rate_limits` under the test after it. The budget is the work, at up to
  // eight times the laptop's hash.
  const SAMPLES = 60;
  const TIMING_BUDGET_MS = (SAMPLES * 2 + 2) * 280;

  test(
    '...and take the same time: the hash is done for an unknown address too',
    async () => {
      const server = aServer();
      const admin = await aPasswordAccount();
      const known: number[] = [];
      const unknown: number[] = [];
      const time = async (email: string): Promise<number> => {
        const started = performance.now();
        const answered = await signIn(server, email, 'some password 123', aClient());
        const took = performance.now() - started;
        expect(answered.status).toBe(401);
        return took;
      };
      // Warmed, then interleaved, so a drift of the machine falls on both alike.
      await time(admin.email);
      await time('warm@example.com');
      for (let n = 0; n < SAMPLES; n += 1) {
        known.push(await time(admin.email));
        unknown.push(await time(`nobody-${String(n)}@example.com`));
      }
      const median = (values: number[]): number => {
        const sorted = [...values].sort((a, b) => a - b);
        return sorted[Math.floor(sorted.length / 2)] ?? 0;
      };
      const ratio = median(unknown) / median(known);
      console.info(
        `password sign-in timing, ${String(SAMPLES)} samples each: known-wrong median ${median(known).toFixed(2)} ms, unknown median ${median(unknown).toFixed(2)} ms, ratio ${ratio.toFixed(3)}`,
      );
      // Without the hash an unknown address answers in a small fraction of a known one's time.
      expect(ratio).toBeGreaterThan(0.75);
      expect(ratio).toBeLessThan(1.33);
    },
    TIMING_BUDGET_MS,
  );

  test('a password over the limit is refused before it is hashed or counted', async () => {
    const server = aServer();
    const admin = await aPasswordAccount();
    const client = aClient();
    const tooLong = 'x'.repeat(129);
    const median = async (password: string): Promise<number> => {
      const took: number[] = [];
      for (let n = 0; n < 15; n += 1) {
        const started = performance.now();
        const answered = await signIn(server, admin.email, password, client);
        took.push(performance.now() - started);
        if (password === tooLong) {
          expect(answered.status).toBe(400);
          expect(await codeOf(answered)).toBe('PASSWORD_TOO_LONG');
        }
      }
      return [...took].sort((a, b) => a - b)[7] ?? 0;
    };
    const refused = await median(tooLong);
    // Nothing counted for any of them: the eleventh wrong guess would otherwise be refused.
    const { rows } = await sql<{ n: number }>`select count(*)::int as n from rate_limits`.execute(
      db,
    );
    expect(rows[0]?.n).toBe(0);
    await sql`delete from rate_limits`.execute(db);
    const weighed = await median('a wrong password 1');
    expect(refused).toBeLessThan(weighed / 3);
  });

  test('a body past the edge’s bound is refused before it is read', async () => {
    const server = aServer();
    const answered = await server.app.handle(
      new Request(`${ORIGIN}/auth/sign-in/email`, {
        method: 'POST',
        headers: {
          origin: ORIGIN,
          'content-type': 'application/json',
          'content-length': String(JSON_BODY_MAX_BYTES + 1),
        },
        body: 'x'.repeat(JSON_BODY_MAX_BYTES + 1),
      }),
    );
    expect(answered.status).toBe(413);
  });
});

describe('integration: the throttle on wrong passwords is not a lockout (D-179 §4)', () => {
  test('ten wrong for an address from a client, then 429 with Retry-After — the right password included', async () => {
    const server = aServer();
    const admin = await aPasswordAccount();
    const guesser = aClient();
    for (let n = 0; n < PASSWORD_FAILURES_PER_ADDRESS_AND_CLIENT; n += 1) {
      expect((await signIn(server, admin.email, `guess number ${String(n)}`, guesser)).status).toBe(
        401,
      );
    }
    for (const password of ['guess number past', PASSWORD]) {
      const refused = await signIn(server, admin.email, password, guesser);
      expect(refused.status).toBe(429);
      expect(await refused.json()).toEqual({
        code: 'RATE_LIMITED',
        message: 'Too many wrong passwords. Wait, then try again.',
      });
      const wait = Number(refused.headers.get('retry-after'));
      expect(wait).toBeGreaterThan(PASSWORD_FAILURE_WINDOW_MS / 1000 - 60);
      expect(wait).toBeLessThanOrEqual(PASSWORD_FAILURE_WINDOW_MS / 1000);
      expect(sessionCookieOf(refused)).toBeUndefined();
    }
  });

  test('strangers’ wrong guesses from other clients never keep the administrator out', async () => {
    const server = aServer();
    const admin = await aPasswordAccount();
    for (const stranger of [aClient(), aClient(), aClient()]) {
      for (let n = 0; n <= PASSWORD_FAILURES_PER_ADDRESS_AND_CLIENT; n += 1) {
        await signIn(server, admin.email, `guess number ${String(n)}`, stranger);
      }
      expect((await signIn(server, admin.email, 'one more', stranger)).status).toBe(429);
    }
    const answered = await signIn(server, admin.email, PASSWORD, aClient());
    expect(answered.status).toBe(200);
    expect(sessionCookieOf(answered)).toBeDefined();
  });

  test('a hundred wrong from a client across addresses, then 429 for any address', async () => {
    const server = aServer();
    const client = aClient();
    // All but the last ten stand already, as the same attempts leave them.
    await signIn(server, 'someone@example.com', 'a wrong one 123', client);
    await countedFrom(client, PASSWORD_FAILURES_PER_CLIENT - 10);
    for (let n = 0; n < 10; n += 1) {
      expect(
        (await signIn(server, `someone-${String(n)}@example.com`, 'a wrong one 123', client))
          .status,
      ).toBe(401);
    }
    const refused = await signIn(server, 'someone-else@example.com', 'a wrong one 123', client);
    expect(refused.status).toBe(429);
    expect(refused.headers.get('retry-after')).not.toBeNull();
  });

  test('a sign-in that works spends nothing: nine wrong, the right one, and the tenth wrong is still weighed', async () => {
    const server = aServer();
    const admin = await aPasswordAccount();
    const client = aClient();
    for (let n = 0; n < PASSWORD_FAILURES_PER_ADDRESS_AND_CLIENT - 1; n += 1) {
      await signIn(server, admin.email, `guess number ${String(n)}`, client);
    }
    expect((await signIn(server, admin.email, PASSWORD, client)).status).toBe(200);
    expect((await signIn(server, admin.email, 'the tenth wrong', client)).status).toBe(401);
    expect((await signIn(server, admin.email, 'the eleventh wrong', client)).status).toBe(429);
  });

  test('signing in again and again is never throttled by our count, nor by the library’s own rule', async () => {
    const server = aServer();
    const admin = await aPasswordAccount();
    const client = aClient();
    // The library's rule for /sign-in would refuse the fourth in ten seconds; ours counts no success.
    for (let n = 0; n < PASSWORD_FAILURES_PER_ADDRESS_AND_CLIENT + 5; n += 1) {
      expect((await signIn(server, admin.email, PASSWORD, client)).status).toBe(200);
    }
  });

  test('the window passes: fifteen minutes on, the guesser is weighed again', async () => {
    const server = aServer();
    const admin = await aPasswordAccount();
    const client = aClient();
    for (let n = 0; n < PASSWORD_FAILURES_PER_ADDRESS_AND_CLIENT; n += 1) {
      await signIn(server, admin.email, `guess number ${String(n)}`, client);
    }
    expect((await signIn(server, admin.email, PASSWORD, client)).status).toBe(429);
    server.clock.advance(PASSWORD_FAILURE_WINDOW_MS + 1000);
    expect((await signIn(server, admin.email, PASSWORD, client)).status).toBe(200);
  });
});

describe('integration: changing the password (D-179 §4)', () => {
  const signedIn = async (server: Server, admin: TestUser, client: string): Promise<string> => {
    const answered = await signIn(server, admin.email, PASSWORD, client);
    expect(answered.status).toBe(200);
    return sessionCookieOf(answered) ?? '';
  };

  test('works with the current password, ends every other session though the client did not ask, and the new one signs in', async () => {
    const server = aServer();
    const admin = await aPasswordAccount();
    const elsewhere = await signedIn(server, admin, aClient());
    const here = await signedIn(server, admin, aClient());
    const changed = await post(
      server,
      '/change-password',
      { currentPassword: PASSWORD, newPassword: 'a brand new passphrase' },
      { client: aClient(), cookie: here },
    );
    expect(changed.status).toBe(200);
    expect(
      await sessionFromHeaders(server.auth, new Headers({ cookie: elsewhere })),
    ).toBeUndefined();
    // No new session: this device keeps the one it had.
    expect(sessionCookieOf(changed)).toBeUndefined();
    expect((await sessionFromHeaders(server.auth, new Headers({ cookie: here })))?.userId).toBe(
      admin.userId,
    );
    expect((await signIn(server, admin.email, 'a brand new passphrase', aClient())).status).toBe(
      200,
    );
    expect((await signIn(server, admin.email, PASSWORD, aClient())).status).toBe(401);
  });

  test('a new password the policy refuses is a typed 400 saying why, and nothing changes', async () => {
    const server = aServer();
    const admin = await aPasswordAccount();
    const here = await signedIn(server, admin, aClient());
    // The display name is `admin`; the address is `admin-…@example.test`.
    const cases: readonly (readonly [string, string, string | undefined])[] = [
      ['password123', 'PASSWORD_TOO_WEAK', 'common'],
      [`${admin.email}-x`, 'PASSWORD_TOO_WEAK', 'contains-email'],
      ['my name is admin, hi', 'PASSWORD_TOO_WEAK', 'contains-name'],
      ['short one', 'PASSWORD_TOO_SHORT', undefined],
      ['x'.repeat(129), 'PASSWORD_TOO_LONG', undefined],
    ];
    for (const [newPassword, code, reason] of cases) {
      const refused = await post(
        server,
        '/change-password',
        { currentPassword: PASSWORD, newPassword },
        { client: aClient(), cookie: here },
      );
      expect(refused.status).toBe(400);
      const body = (await refused.json()) as { code?: unknown; reason?: unknown };
      expect(body.code).toBe(code);
      if (reason !== undefined) expect(body.reason).toBe(reason);
      // Nothing about the current password is said: the policy is weighed before it.
      expect(JSON.stringify(body)).not.toContain(PASSWORD);
    }
    expect((await signIn(server, admin.email, PASSWORD, aClient())).status).toBe(200);
  });

  test('a wrong current password is one answer, and counts toward the same throttle as signing in', async () => {
    const server = aServer();
    const admin = await aPasswordAccount();
    const client = aClient();
    const here = await signedIn(server, admin, client);
    for (let n = 0; n < PASSWORD_FAILURES_PER_ADDRESS_AND_CLIENT - 1; n += 1) {
      const wrong = await post(
        server,
        '/change-password',
        { currentPassword: `not it ${String(n)} at all`, newPassword: 'a brand new passphrase' },
        { client, cookie: here },
      );
      expect(wrong.status).toBe(400);
      expect(await wrong.json()).toEqual({ code: 'INVALID_PASSWORD', message: 'Invalid password' });
    }
    // The tenth wrong guess is a sign-in's, from the same client, for the same address.
    expect((await signIn(server, admin.email, 'the tenth wrong', client)).status).toBe(401);
    const refused = await post(
      server,
      '/change-password',
      { currentPassword: PASSWORD, newPassword: 'a brand new passphrase' },
      { client, cookie: here },
    );
    expect(refused.status).toBe(429);
    expect(refused.headers.get('retry-after')).not.toBeNull();
  });

  test('the library’s own reset is closed whatever token it is given (D-363): Purlay’s routes make and spend the link', async () => {
    const server = aServer();
    const admin = await aPasswordAccount();
    const token = `reset-${crypto.randomUUID()}`;
    // A row as the library would have written it: nothing of ours reads or spends it.
    await (
      await server.auth.$context
    ).internalAdapter.createVerificationValue({
      identifier: `reset-password:${token}`,
      value: admin.userId,
      expiresAt: new Date(Date.now() + 60_000),
    });
    const spent = await post(
      server,
      '/reset-password',
      { token, newPassword: 'a sound new passphrase' },
      { client: aClient() },
    );
    expect(spent.status).toBe(404);
    // The password is the one it was.
    expect((await signIn(server, admin.email, PASSWORD, aClient())).status).toBe(200);
  });
});

describe('integration: the caller is the session’s, however the cookie is written (D-179 §4)', () => {
  const NEXT = 'a longer engine of 1844';
  const valueOf = (cookie: string): string => cookie.slice(SESSION_COOKIE.length + 1);
  const WRITTEN: readonly (readonly [string, (cookie: string) => string])[] = [
    ['form 1', (cookie): string => cookie],
    ['form 2', (cookie): string => `${SESSION_COOKIE}="${valueOf(cookie)}"`],
    ['form 3', (cookie): string => decodeURIComponent(cookie)],
    [
      'form 4',
      (cookie): string => ` ${SESSION_COOKIE} = "${valueOf(cookie).replaceAll('.', '%2E')}" `,
    ],
    ['form 5', (cookie): string => `flag; a=1; b="2"; ${cookie}`],
    ['form 6', (cookie): string => `${cookie}; ${SESSION_COOKIE}=another`],
  ];

  const signedIn = async (server: Server, name: string): Promise<[TestUser, string]> => {
    const user = await aPasswordAccount(name);
    const cookie = sessionCookieOf(await signIn(server, user.email, PASSWORD, aClient()));
    if (cookie === undefined) throw new Error('no session was opened');
    return [user, cookie];
  };

  const change = async (
    server: Server,
    cookie: string,
    client: string,
    currentPassword: string,
    newPassword = NEXT,
    path = '/change-password',
  ): Promise<Response> =>
    await post(server, path, { currentPassword, newPassword }, { client, cookie });

  for (const [how, written] of WRITTEN) {
    test(`${how}: a change of password follows its rules`, async () => {
      const server = aServer();
      const [user, set] = await signedIn(server, 'written');
      const cookie = written(set);
      const client = aClient();

      const weak = await change(server, cookie, client, PASSWORD, user.email);
      expect([weak.status, await codeOf(weak)]).toEqual([400, 'PASSWORD_TOO_WEAK']);

      const other = sessionCookieOf(await signIn(server, user.email, PASSWORD, aClient()));
      expect((await change(server, cookie, client, PASSWORD)).status).toBe(200);
      expect(
        await sessionFromHeaders(server.auth, new Headers({ cookie: other ?? '' })),
      ).toBeUndefined();
      expect((await sessionFromHeaders(server.auth, new Headers({ cookie })))?.userId).toBe(
        user.userId,
      );

      for (let n = 0; n < PASSWORD_FAILURES_PER_ADDRESS_AND_CLIENT; n += 1) {
        expect((await change(server, cookie, client, `wrong ${String(n)}`)).status).toBe(400);
      }
      expect((await change(server, cookie, client, 'wrong again')).status).toBe(429);
    });
  }

  test('a cookie that names no session of its own is nobody’s: every route that needs a caller is a 401, and nothing is counted', async () => {
    const server = aServer();
    const [user, set] = await signedIn(server, 'nobody');
    const [token = ''] = decodeURIComponent(valueOf(set)).split('.');
    const [, expired] = await signedIn(server, 'long-gone');
    await db
      .updateTable('sessions')
      .set({ expires_at: new Date(Date.now() - 1000) })
      .where('user_id', '<>', user.userId)
      .execute();
    await sql`delete from rate_limits`.execute(db);
    // Not the password, so that the answer is the session’s alone.
    const body = { password: 'not it', currentPassword: 'not it', newPassword: NEXT };
    for (const cookie of [
      undefined,
      `${SESSION_COOKIE}=`,
      `${SESSION_COOKIE}=""`,
      `${SESSION_COOKIE}=%E0%A4%A`,
      `${SESSION_COOKIE}=${token}`,
      `${SESSION_COOKIE}=${token}.${'A'.repeat(43)}%3D`,
      expired,
    ]) {
      for (const path of [
        '/change-password',
        '/two-factor/enable',
        '/two-factor/disable',
        '/two-factor/generate-backup-codes',
      ]) {
        const refused = await post(server, path, body, {
          client: aClient(),
          ...(cookie === undefined ? {} : { cookie }),
        });
        expect([path, refused.status, await codeOf(refused)]).toEqual([path, 401, 'UNAUTHORIZED']);
      }
    }
    const counted = await db
      .selectFrom('rate_limits')
      .select('key')
      .where('key', 'like', 'purlay:password:%')
      .execute();
    expect(counted).toEqual([]);
  });

  test('however its path is spelt, a change of password is the one route, or none', async () => {
    const server = aServer();
    const [user, cookie] = await signedIn(server, 'spelt');
    const answers: Record<string, unknown> = {};
    for (const path of [
      '/change-password',
      '/./change-password',
      '/x/../change-password',
      '/sign-in/../change-password',
      '/change-password?x=/sign-in/email',
      '/change%2Dpassword',
      '/%63hange-password',
      '/Change-Password',
      '/change-password/',
      '//change-password',
      '/change-password;a=1',
      '/sign-in/..%2Fchange-password',
    ]) {
      const answered = await change(server, cookie, aClient(), PASSWORD, user.email, path);
      answers[path] = answered.status === 404 ? 404 : [answered.status, await codeOf(answered)];
    }
    const weighed = [400, 'PASSWORD_TOO_WEAK'];
    expect(answers).toEqual({
      '/change-password': weighed,
      '/./change-password': weighed,
      '/x/../change-password': weighed,
      '/sign-in/../change-password': weighed,
      '/change-password?x=/sign-in/email': weighed,
      '/change%2Dpassword': 404,
      '/%63hange-password': 404,
      '/Change-Password': 404,
      '/change-password/': 404,
      '//change-password': 404,
      '/change-password;a=1': 404,
      '/sign-in/..%2Fchange-password': 404,
    });
  });
});

describe('integration: the throttle counts a network, not a host (D-179 §4)', () => {
  test('hosts inside one IPv6 /64 share the address’s budget: the eleventh rotated host is refused', async () => {
    const server = aServer();
    const admin = await aPasswordAccount();
    const statuses: number[] = [];
    for (let host = 1; host <= 25; host += 1) {
      statuses.push(
        (
          await signIn(
            server,
            admin.email,
            'a wrong password',
            `2001:db8:1:2::${host.toString(16)}`,
          )
        ).status,
      );
    }
    expect(statuses.slice(0, PASSWORD_FAILURES_PER_ADDRESS_AND_CLIENT)).toEqual(
      Array<number>(PASSWORD_FAILURES_PER_ADDRESS_AND_CLIENT).fill(401),
    );
    expect(statuses.slice(PASSWORD_FAILURES_PER_ADDRESS_AND_CLIENT)).toEqual(
      Array<number>(25 - PASSWORD_FAILURES_PER_ADDRESS_AND_CLIENT).fill(429),
    );
    // Another /64 is another network; the administrator's own signs in.
    expect((await signIn(server, admin.email, PASSWORD, '2001:db8:1:3::1')).status).toBe(200);
  });

  test('hosts inside one /64 share the client’s budget across addresses: past a hundred it is refused', async () => {
    const server = aServer();
    const statusAt = async (host: number): Promise<number> =>
      (
        await signIn(
          server,
          `someone-${String(host)}@example.com`,
          'a wrong password',
          `2001:db8:9:9:${host.toString(16)}::1`,
        )
      ).status;
    // Let the real unknown-address hashes overlap, with at most one request per clone connection.
    // Drain the batch before asserting so a failure cannot leave requests writing across tests.
    const allowedAttempts = 20;
    const batchSize = 4;
    await countedFrom('2001:db8:9:9::1', PASSWORD_FAILURES_PER_CLIENT - allowedAttempts);
    for (let first = 1; first <= allowedAttempts; first += batchSize) {
      const size = Math.min(batchSize, allowedAttempts - first + 1);
      const answers = await Promise.allSettled(
        Array.from({ length: size }, (_, offset) => statusAt(first + offset)),
      );
      for (const answer of answers) {
        if (answer.status === 'rejected') throw answer.reason;
        expect(answer.value).toBe(401);
      }
    }
    // Each later host is checked after every admitted request has completed.
    for (let host = allowedAttempts + 1; host <= 25; host += 1) {
      expect(await statusAt(host)).toBe(429);
    }
  });

  test('IPv4 hosts are their own networks, and an IPv4-mapped address is the IPv4 one', async () => {
    const server = aServer();
    const admin = await aPasswordAccount();
    for (let n = 0; n < PASSWORD_FAILURES_PER_ADDRESS_AND_CLIENT; n += 1) {
      await signIn(server, admin.email, 'a wrong password', '192.0.2.77');
    }
    expect((await signIn(server, admin.email, PASSWORD, '::ffff:192.0.2.77')).status).toBe(429);
    expect((await signIn(server, admin.email, PASSWORD, '192.0.2.78')).status).toBe(200);
  });

  test('the address is counted in any case: a case-varied address after ten wrong is still refused', async () => {
    const server = aServer();
    const admin = await aPasswordAccount();
    const client = aClient();
    for (let n = 0; n < PASSWORD_FAILURES_PER_ADDRESS_AND_CLIENT; n += 1) {
      await signIn(server, admin.email, `guess number ${String(n)}`, client);
    }
    expect((await signIn(server, admin.email.toUpperCase(), PASSWORD, client)).status).toBe(429);
  });

  test('concurrent successful sign-ins release native transactions before refunding their committed attempts', async () => {
    const server = aServer();
    const admin = await aPasswordAccount();
    const client = aClient();
    // Eight requests exceed the actual four-connection clone pool. Keeping a connection for the
    // refund would strand every native transaction, while the independent counters must commit.
    const answers = await Promise.all(
      Array.from({ length: 8 }, async () => await signIn(server, admin.email, PASSWORD, client)),
    );
    expect(answers.map((answer) => answer.status)).toEqual(Array<number>(8).fill(200));
    expect(
      await db
        .selectFrom('session_authentication_evidence')
        .select('method')
        .where('user_id', '=', admin.userId)
        .execute(),
    ).toEqual(Array.from({ length: 8 }, () => ({ method: 'password' })));
    const counters = await db
      .selectFrom('rate_limits')
      .select('count')
      .where('key', 'like', 'purlay:password:%')
      .execute();
    expect(counters).toHaveLength(2);
    expect(counters.every((counter) => counter.count === 0)).toBe(true);
    // A following genuine wrong guess still spends exactly one committed allowance.
    expect(
      (await signIn(server, admin.email, 'wrong after successful sign-ins', client)).status,
    ).toBe(401);
    expect(
      await db
        .selectFrom('rate_limits')
        .select('count')
        .where('key', 'like', 'purlay:password:%')
        .execute(),
    ).toEqual([{ count: 1 }, { count: 1 }]);
  });

  test('a rejected burst cannot spend the client allowance while an admitted password attempt has only counted its address', async () => {
    const server = aServer();
    const admin = await aPasswordAccount();
    const client = aClient();
    for (let attempt = 0; attempt < 9; attempt++)
      expect((await signIn(server, admin.email, 'a wrong password', client)).status).toBe(401);
    const countedAddress = Promise.withResolvers<undefined>();
    const release = Promise.withResolvers<undefined>();
    const selected = new Set<unknown>();
    const observed = db.withPlugin({
      transformQuery: (args) => {
        const node = JSON.stringify(args.node);
        if (node.includes('insert into rate_limits') && node.includes('purlay:password:address:'))
          selected.add(args.queryId);
        return args.node;
      },
      transformResult: async (args) => {
        if (selected.delete(args.queryId)) {
          const row = args.result.rows[0] as { readonly count?: number } | undefined;
          if (row?.count === 10) {
            countedAddress.resolve(undefined);
            await release.promise;
          }
        }
        return args.result;
      },
    });
    const tenth = signIn(aServer(observed), admin.email, 'the tenth wrong password', client);
    let burst: Promise<Response>[] = [];
    let committedCounts: readonly number[] = [];
    let answers: Response[] = [];
    try {
      await countedAddress.promise;
      burst = Array.from({ length: 40 }, () =>
        signIn(server, admin.email, 'already over address limit', client),
      );
      // A distinct real connection observes committed state while the admitted attempt is held
      // between its two buckets. Neither half may leak into a competing admission's allowance.
      committedCounts = await cloned.withFreshPool(async (fresh) =>
        (
          await fresh
            .selectFrom('rate_limits')
            .select('count')
            .where('key', 'like', 'purlay:password:%')
            .orderBy('count')
            .execute()
        ).map((row) => row.count),
      );
    } finally {
      release.resolve(undefined);
      answers = await Promise.all([tenth, ...burst]);
    }
    expect(committedCounts).toEqual([9, 9]);
    expect(answers.filter((answer) => answer.status === 401)).toHaveLength(1);
    expect(answers.filter((answer) => answer.status === 429)).toHaveLength(40);
    const tenthAnswer = answers[0];
    if (tenthAnswer === undefined) throw new Error('Missing actual tenth password response');
    expect(await codeOf(tenthAnswer)).toBe('INVALID_EMAIL_OR_PASSWORD');
    expect(
      await db
        .selectFrom('rate_limits')
        .select('count')
        .where('key', 'like', 'purlay:password:%')
        .orderBy('count')
        .execute(),
    ).toEqual([{ count: 10 }, { count: 10 }]);
  });

  test('fifty wrong passwords at once from one client weigh exactly ten', async () => {
    const server = aServer();
    const admin = await aPasswordAccount();
    const client = aClient();
    const answers = await Promise.all(
      Array.from(
        { length: 50 },
        async () => await signIn(server, admin.email, 'a wrong one', client),
      ),
    );
    const statuses = answers.map((answer) => answer.status);
    expect(statuses.filter((status) => status === 401)).toHaveLength(
      PASSWORD_FAILURES_PER_ADDRESS_AND_CLIENT,
    );
    expect(statuses.filter((status) => status === 429)).toHaveLength(
      50 - PASSWORD_FAILURES_PER_ADDRESS_AND_CLIENT,
    );
  });
});

describe('integration: every route of the library that takes a password is closed or counted (D-179 §4)', () => {
  /**
   * Every endpoint of the library whose path or body names a password, and what it is here. A route a
   * library upgrade adds that takes one fails the first test until it is decided and listed.
   */
  const PASSWORD_ROUTES: Readonly<
    Record<string, 'counted' | 'closed' | 'no-password' | 'no-route'>
  > = {
    '/sign-in/email': 'counted',
    '/change-password': 'counted',
    // Closed (D-363): its token is kept unhashed and travels in a path; Purlay's own routes reset a password.
    '/reset-password': 'closed',
    // Checks a token and redirects; takes no password.
    '/reset-password/:token': 'no-password',
    '/verify-password': 'closed',
    '/delete-user': 'closed',
    '/request-password-reset': 'closed',
    // Two-step verification (D-236): each weighs the session holder's password, counted as a change's is.
    '/two-factor/enable': 'counted',
    '/two-factor/disable': 'counted',
    '/two-factor/generate-backup-codes': 'counted',
    // The key is never read back.
    '/two-factor/get-totp-uri': 'closed',
    // The library's API alone, no route; nothing of ours calls it (`better-auth.test.ts`).
    'api:setPassword': 'no-route',
  };

  const passwordEndpoints = (auth: Auth): string[] =>
    Object.entries(auth.api).flatMap(([name, endpoint]) => {
      const { path, options } = endpoint as {
        readonly path?: string;
        readonly options?: { readonly body?: { readonly shape?: Record<string, unknown> } };
      };
      const fields = Object.keys(options?.body?.shape ?? {});
      const names = /password/i.test(path ?? '') || fields.some((field) => /password/i.test(field));
      return names ? [path ?? `api:${name}`] : [];
    });

  test('the library’s endpoint table holds no password route this list has not decided', () => {
    const found = passwordEndpoints(aServer().auth).toSorted();
    expect(found).toEqual(Object.keys(PASSWORD_ROUTES).toSorted());
  });

  test('each closed one is the API’s 404, signed in or not', async () => {
    const server = aServer();
    const admin = await aPasswordAccount();
    const signedIn = await signIn(server, admin.email, PASSWORD, aClient());
    const cookie = sessionCookieOf(signedIn) ?? '';
    const closed = Object.entries(PASSWORD_ROUTES)
      .filter(([, kind]) => kind === 'closed')
      .map(([path]) => path);
    for (const path of closed) {
      const answered = await post(
        server,
        path,
        { password: PASSWORD, email: admin.email },
        { client: aClient(), cookie },
      );
      // Closed by configuration, so the API's own 404 — never the library's answer, which for
      // `/delete-user` is a 404 of its own only while deleting is off.
      expect({ path, status: answered.status, body: await answered.json() }).toEqual({
        path,
        status: 404,
        body: { error: { code: 'ROUTE_NOT_FOUND', message: 'No such route.' } },
      });
    }
    // Twenty-five wrong passwords through the closed one weighed nothing, and the right one says nothing.
    const oracle = await post(
      server,
      '/verify-password',
      { password: PASSWORD },
      { client: aClient(), cookie },
    );
    expect(oracle.status).toBe(404);
  });

  test('a password sign-up is refused, as password sign-up is closed', async () => {
    const server = aServer();
    const answered = await post(
      server,
      '/sign-up/email',
      { email: 'someone-new@example.com', password: PASSWORD, name: 'New' },
      { client: aClient() },
    );
    expect(await codeOf(answered)).toBe('EMAIL_PASSWORD_SIGN_UP_DISABLED');
  });
});
