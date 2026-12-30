/**
 * The first password of an account that has none, through the real application (D-481, which amends D-179 §4): who may
 * choose one and who may not, that a session which is not fresh gains nothing, what ends and who is told, and that
 * the password then signs in, is changed and is reset as the administrator's always was.
 *
 * On a database of its own: two devices at once meet at real row locks, and the counters are committed rows.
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
import {
  FIRST_PASSWORD_SIGN_IN_MINUTES,
  MySignIn,
  type ServerFrame,
  type Topic,
} from '@purlay/types';
import { Value } from '@sinclair/typebox/value';
import { SESSION_COOKIE } from '../../platform/cookies';
import { sessionTopic } from '../../platform/events';
import { inProcessBackplane, type Backplane } from '../../realtime/bus';
import {
  aMovableClock,
  aRecordingLogger,
  aRecordingOutbox,
  testConfig,
  testDependencies,
} from '../../testing/doubles';
import { aSession, aTestAuth } from '../../testing/signed-in';
import { aUserRow, type TestUser } from '../../testing/users';
import { counted } from '../../modules/auth/counters';
import { FIRST_PASSWORD_TRIES, firstPasswordKey } from '../../modules/auth/first-password';
import { authorizeNative } from '../../modules/auth/native-handoff';
import { createApp, type HttpApplication } from './app';

const ORIGIN = 'https://purlay.test';
const FIRST = 'analytical engine 1843';
const SECOND = 'a brand new passphrase 9';
const THIRD = 'yet another passphrase 27';

let cloned: ClonedDatabase;
let db: Executor;

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
  db = cloned.db;
  // Holds the window of a write open, so two at once really meet at the locks.
  await sql`
    create function hold_credential() returns trigger language plpgsql as
    $$ begin perform pg_sleep(0.4); return new; end $$
  `.execute(db);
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
  readonly clock: ReturnType<typeof aMovableClock>;
  readonly published: [Topic, ServerFrame][];
}

const aServer = (
  options: {
    readonly relay?: boolean;
    readonly passwords?: boolean;
    readonly requireTwoFactor?: boolean;
  } = {},
): Server => {
  const { relay = true, passwords = true, requireTwoFactor = false } = options;
  const clock = aMovableClock(new Date());
  const mail = aRecordingOutbox();
  const inner = inProcessBackplane();
  const published: [Topic, ServerFrame][] = [];
  const backplane: Backplane = {
    node: (deliver, log) => {
      const real = inner.node(deliver, log);
      return {
        ...real,
        publish: async (topic, frame): Promise<void> => {
          published.push([topic, frame]);
          await real.publish(topic, frame);
        },
      };
    },
  };
  const auth = aTestAuth(db, {
    baseUrl: ORIGIN,
    clock,
    ...(relay ? { mailer: mail } : {}),
    bus: backplane.node(() => undefined, aRecordingLogger().log),
    signInPolicy: { requireTwoFactor, passwordSignIn: passwords },
  });
  const config = testConfig({ APP_URL: ORIGIN, TRUST_PROXY: true });
  return {
    app: createApp(testDependencies({ database: db, config, auth, clock, backplane })),
    mail,
    clock,
    published,
  };
};

let clientCounter = 0;
const aClient = (): string => {
  clientCounter += 1;
  return `203.0.${String(Math.floor(clientCounter / 250))}.${String((clientCounter % 250) + 1)}`;
};

const call = async (
  server: Server,
  method: 'GET' | 'POST',
  path: string,
  { cookie, body }: { readonly cookie?: string; readonly body?: unknown } = {},
): Promise<Response> => {
  const text = body === undefined ? undefined : JSON.stringify(body);
  return await server.app.handle(
    new Request(`${ORIGIN}${path}`, {
      method,
      headers: {
        origin: ORIGIN,
        'x-forwarded-for': aClient(),
        ...(cookie === undefined ? {} : { cookie }),
        ...(text === undefined
          ? {}
          : {
              'content-type': 'application/json',
              'content-length': String(Buffer.byteLength(text)),
            }),
      },
      ...(text === undefined ? {} : { body: text }),
    }),
  );
};

interface Refused {
  readonly error?: { readonly code?: string; readonly details?: { readonly reason?: string } };
}
/** The status, the code and the reason of a refusal; nothing else of it. */
const refusal = async (response: Response): Promise<unknown[]> => {
  const { error } = (await response.clone().json()) as Refused;
  return [response.status, error?.code, error?.details?.reason];
};

/** An account made by email: its address proven, and no password. */
const aLinkAccount = async (name = 'ada'): Promise<TestUser> => {
  const user = await aUserRow(db, name);
  await db
    .updateTable('users')
    .set({ email_verified: true })
    .where('id', '=', user.userId)
    .execute();
  return user;
};

/** A device signed in to the account now, by the server's clock. */
const aDevice = async (
  server: Server,
  user: TestUser,
): Promise<{ readonly cookie: string; readonly sessionId: string }> => {
  const { token, sessionId } = await aSession(db, server.clock, user.userId);
  return { cookie: `${SESSION_COOKIE}=${token}`, sessionId };
};

const set = async (server: Server, cookie: string, password = FIRST): Promise<Response> =>
  await call(server, 'POST', '/api/me/password', { cookie, body: { password } });

const signInWith = async (server: Server, email: string, password: string): Promise<Response> =>
  await call(server, 'POST', '/auth/sign-in/email', { body: { email, password } });

const signInRead = async (server: Server, cookie: string): Promise<MySignIn> => {
  const response = await call(server, 'GET', '/api/me/sign-in', { cookie });
  expect(response.status).toBe(200);
  const body: unknown = await response.json();
  expect(Value.Check(MySignIn, body)).toBe(true);
  return body as MySignIn;
};

const credentialsOf = async (userId: string): Promise<(string | null)[]> =>
  (
    await db
      .selectFrom('accounts')
      .select('password')
      .where('user_id', '=', userId)
      .where('provider_id', '=', 'credential')
      .execute()
  ).map((row) => row.password);

const trailOf = async (userId: string): Promise<unknown[]> =>
  await db
    .selectFrom('server_audit_log')
    .select(['action', 'actor_user_id', 'target_user_id'])
    .where('target_user_id', '=', userId)
    .execute();

const sessionIdsOf = async (userId: string): Promise<string[]> =>
  (await db.selectFrom('sessions').select('id').where('user_id', '=', userId).execute()).map(
    (row) => row.id,
  );

const cookieOf = (response: Response): string =>
  response.headers
    .getSetCookie()
    .map((line) => line.split(';')[0] ?? '')
    .filter((pair) => pair.startsWith(`${SESSION_COOKIE}=`))
    .at(-1) ?? '';

const tokenIn = (text: string | undefined): string => /#([0-9a-f]{64})/.exec(text ?? '')?.[1] ?? '';

describe('integration: a first password, all the way', () => {
  test('signed in by a mailed link, a person sets it; then it signs in, is changed, and is reset', async () => {
    const server = aServer();
    const ada = await aLinkAccount();
    const asked = await call(server, 'POST', '/auth/email', {
      body: { email: ada.email, locale: 'en' },
    });
    expect(asked.status).toBe(202);
    await server.app.settled();
    const spent = await call(server, 'POST', '/auth/email/consume', {
      body: { token: tokenIn(server.mail.posted.at(-1)?.text) },
    });
    const cookie = cookieOf(spent);
    expect(await signInRead(server, cookie)).toMatchObject({
      hasPassword: false,
      canSetPassword: true,
    });
    expect((await signInWith(server, ada.email, FIRST)).status).toBe(401);

    const answer = await set(server, cookie);
    expect(answer.status).toBe(204);
    expect(answer.headers.getSetCookie()).toEqual([]);
    // The same session goes on, and the page now draws the change instead.
    expect(await signInRead(server, cookie)).toMatchObject({
      hasPassword: true,
      canSetPassword: false,
    });
    const signedIn = await signInWith(server, ada.email, FIRST);
    expect(signedIn.status).toBe(200);

    const changed = await call(server, 'POST', '/auth/change-password', {
      cookie: cookieOf(signedIn),
      body: { currentPassword: FIRST, newPassword: SECOND },
    });
    expect(changed.status).toBe(200);
    expect((await signInWith(server, ada.email, FIRST)).status).toBe(401);
    expect((await signInWith(server, ada.email, SECOND)).status).toBe(200);

    await call(server, 'POST', '/auth/password-reset', {
      body: { email: ada.email, locale: 'en' },
    });
    await server.app.settled();
    const reset = await call(server, 'POST', '/auth/password-reset/consume', {
      body: { token: tokenIn(server.mail.posted.at(-1)?.text), password: THIRD },
    });
    expect(reset.status).toBe(204);
    expect((await signInWith(server, ada.email, THIRD)).status).toBe(200);
    expect(await sessionIdsOf(ada.userId)).toHaveLength(1);
  });

  test('every other session of the person ends and its socket is told; the one that set it and other people’s stay', async () => {
    const server = aServer();
    const ada = await aLinkAccount();
    const bob = await aLinkAccount('bob');
    const here = await aDevice(server, ada);
    const there = await aDevice(server, ada);
    const theirs = await aDevice(server, bob);
    expect((await set(server, here.cookie)).status).toBe(204);
    expect(await sessionIdsOf(ada.userId)).toEqual([here.sessionId]);
    expect(await sessionIdsOf(bob.userId)).toEqual([theirs.sessionId]);
    expect(
      server.published.filter(([, frame]) => frame.event === 'SESSION_ENDED').map(([to]) => to),
    ).toEqual([sessionTopic(there.sessionId)]);
  });

  test('of the codes for the native application, only the one of the session that set it stays', async () => {
    const server = aServer();
    const ada = await aLinkAccount();
    const here = await aDevice(server, ada);
    const there = await aDevice(server, ada);
    for (const [sourceSessionId, letter] of [
      [here.sessionId, 'h'],
      [there.sessionId, 't'],
    ] as const)
      await authorizeNative(db, server.clock, {
        userId: ada.userId,
        challenge: letter.repeat(43),
        sourceSessionId,
      });
    expect((await set(server, here.cookie)).status).toBe(204);
    const codes = await db
      .selectFrom('native_authorizations')
      .select('authentication_source_session_id as source')
      .where('user_id', '=', ada.userId)
      .execute();
    expect(codes).toEqual([{ source: here.sessionId }]);
  });

  test('the address is told, in the person’s language and with the way to undo it; the trail says who, never what', async () => {
    const server = aServer();
    const ada = await aLinkAccount();
    await db.updateTable('users').set({ locale: 'tr' }).where('id', '=', ada.userId).execute();
    expect((await set(server, (await aDevice(server, ada)).cookie)).status).toBe(204);
    expect(server.mail.posted).toHaveLength(1);
    const letter = server.mail.posted[0];
    expect(letter?.to).toBe(ada.email);
    expect(letter?.subject).toBe('Purlay hesabınıza bir parola belirlendi');
    expect(letter?.text).toContain(`${ORIGIN}/sign-in/reset`);
    expect(JSON.stringify(letter)).not.toContain(FIRST);
    expect(await trailOf(ada.userId)).toEqual([
      { action: 'account.password_set', actor_user_id: ada.userId, target_user_id: ada.userId },
    ]);
  });
});

describe('integration: who may not', () => {
  test('nobody signed in: 401, and an address in the body is refused as unknown', async () => {
    const server = aServer();
    const ada = await aLinkAccount();
    expect(
      await refusal(await call(server, 'POST', '/api/me/password', { body: { password: FIRST } })),
    ).toEqual([401, 'UNAUTHENTICATED', undefined]);
    const bob = await aLinkAccount('bob');
    const forAnother = await call(server, 'POST', '/api/me/password', {
      cookie: (await aDevice(server, bob)).cookie,
      body: { password: FIRST, userId: ada.userId },
    });
    expect(forAnother.status).toBe(400);
    expect(await credentialsOf(ada.userId)).toEqual([]);
    expect(await credentialsOf(bob.userId)).toEqual([]);
  });

  test('each account and server that may not is told why, is not offered it, and nothing is written', async () => {
    const change = async (user: TestUser, values: Record<string, unknown>): Promise<void> => {
      await db.updateTable('users').set(values).where('id', '=', user.userId).execute();
    };
    const linked = async (user: TestUser, provider: string, password?: string): Promise<void> => {
      await db
        .insertInto('accounts')
        .values({
          user_id: user.userId,
          provider_id: provider,
          account_id: `${provider}-${user.userId}`,
          ...(password === undefined ? {} : { password }),
        })
        .execute();
    };
    const held = await hashPassword(SECOND);
    const cases: {
      readonly reason: string;
      readonly server: Server;
      readonly make: (user: TestUser) => Promise<void>;
    }[] = [
      {
        reason: 'already-set',
        server: aServer(),
        make: async (user): Promise<void> => {
          await linked(user, 'credential', held);
        },
      },
      {
        reason: 'passwords-off',
        server: aServer({ passwords: false }),
        make: () => Promise.resolve(),
      },
      { reason: 'no-mail', server: aServer({ relay: false }), make: () => Promise.resolve() },
      {
        reason: 'address-unverified',
        server: aServer(),
        make: async (user): Promise<void> => {
          await change(user, { email_verified: false });
        },
      },
      {
        reason: 'letter-needed',
        server: aServer(),
        make: async (user): Promise<void> => {
          await change(user, { github_id: '700000101', github_login: 'made-with-github' });
        },
      },
      {
        reason: 'letter-needed',
        server: aServer(),
        make: async (user): Promise<void> => {
          await change(user, { google_made: true });
        },
      },
      {
        reason: 'other-sign-in',
        server: aServer(),
        make: async (user): Promise<void> => {
          await linked(user, 'oidc');
        },
      },
    ];
    for (const { reason, server, make } of cases) {
      const user = await aLinkAccount('refused');
      await make(user);
      const before = await credentialsOf(user.userId);
      const here = await aDevice(server, user);
      const there = await aDevice(server, user);
      expect((await signInRead(server, here.cookie)).canSetPassword).toBe(false);
      expect(await refusal(await set(server, here.cookie))).toEqual([
        409,
        'PASSWORD_NOT_OFFERED',
        reason,
      ]);
      expect(await credentialsOf(user.userId)).toEqual(before);
      expect((await sessionIdsOf(user.userId)).sort()).toEqual(
        [here.sessionId, there.sessionId].sort(),
      );
      expect(await trailOf(user.userId)).toEqual([]);
      expect(server.mail.posted).toEqual([]);
    }
  });

  test('GitHub linked to an account made by email takes nothing away: a password may be set', async () => {
    const server = aServer();
    const ada = await aLinkAccount();
    await db
      .updateTable('users')
      .set({ github_id: '700000102', github_login: 'linked', github_connected_at: new Date() })
      .where('id', '=', ada.userId)
      .execute();
    const { cookie } = await aDevice(server, ada);
    expect((await signInRead(server, cookie)).canSetPassword).toBe(true);
    expect((await set(server, cookie)).status).toBe(204);
  });

  test('a session signed in too long ago gains no password, though it is live and the account may have one', async () => {
    const server = aServer();
    const ada = await aLinkAccount();
    const { cookie } = await aDevice(server, ada);
    server.clock.advance(FIRST_PASSWORD_SIGN_IN_MINUTES * 60_000 + 1_000);
    expect((await signInRead(server, cookie)).canSetPassword).toBe(true);
    expect(await refusal(await set(server, cookie))).toEqual([
      403,
      'REAUTHENTICATION_REQUIRED',
      undefined,
    ]);
    expect(await credentialsOf(ada.userId)).toEqual([]);
    expect(server.mail.posted).toEqual([]);
    expect((await set(server, (await aDevice(server, ada)).cookie)).status).toBe(204);
  });

  test('a session minted now that carries an old sign-in, as a handoff’s does, gains none either', async () => {
    const server = aServer();
    const ada = await aLinkAccount();
    const { cookie, sessionId } = await aDevice(server, ada);
    await db
      .insertInto('session_authentication_evidence')
      .values({
        session_id: sessionId,
        user_id: ada.userId,
        method: 'email_link',
        authenticated_at: new Date(server.clock.now().getTime() - 3_600_000),
      })
      .onConflict((conflict) =>
        conflict.column('session_id').doUpdateSet((eb) => ({
          authenticated_at: eb.ref('excluded.authenticated_at'),
        })),
      )
      .execute();
    expect((await refusal(await set(server, cookie)))[1]).toBe('REAUTHENTICATION_REQUIRED');
    expect(await credentialsOf(ada.userId)).toEqual([]);
  });

  test('a password the policy refuses says which rule, and leaves everything as it was', async () => {
    const server = aServer();
    const ada = await aLinkAccount();
    const here = await aDevice(server, ada);
    await aDevice(server, ada);
    for (const [password, reason] of [
      ['short', 'too-short'],
      ['x'.repeat(129), 'too-long'],
      ['password1234', 'common'],
      [`${ada.email.split('@')[0] ?? ''} 1`, 'contains-email'],
    ] as const) {
      expect(await refusal(await set(server, here.cookie, password))).toEqual([
        400,
        'PASSWORD_REJECTED',
        reason,
      ]);
    }
    expect(await credentialsOf(ada.userId)).toEqual([]);
    expect(await sessionIdsOf(ada.userId)).toHaveLength(2);
    expect(
      await sql`select key from rate_limits where key like 'purlay:first-password:%'`.execute(db),
    ).toMatchObject({ rows: [] });
  });
});

describe('integration: at once, too often, and with a second step required', () => {
  test('two devices at once: one password, one letter, one row on the trail; the other is told there is one', async () => {
    const server = aServer();
    const ada = await aLinkAccount();
    const [one, two] = [await aDevice(server, ada), await aDevice(server, ada)];
    await sql`create trigger hold_credential before insert on accounts
      for each row execute function hold_credential()`.execute(db);
    try {
      const answers = await Promise.all([
        set(server, one.cookie, FIRST),
        set(server, two.cookie, SECOND),
      ]);
      expect(answers.map((answer) => answer.status).sort()).toEqual([204, 409]);
      const kept = answers[0].status === 204 ? FIRST : SECOND;
      const lost = answers.find((answer) => answer.status === 409);
      expect(lost && (await refusal(lost))).toEqual([409, 'PASSWORD_NOT_OFFERED', 'already-set']);
      expect(await credentialsOf(ada.userId)).toHaveLength(1);
      expect(await trailOf(ada.userId)).toHaveLength(1);
      expect(server.mail.posted).toHaveLength(1);
      expect((await signInWith(server, ada.email, kept)).status).toBe(200);
      expect((await signInWith(server, ada.email, kept === FIRST ? SECOND : FIRST)).status).toBe(
        401,
      );
    } finally {
      await sql`drop trigger hold_credential on accounts`.execute(db);
    }
  });

  test('past ten tries in the window it is 429 with Retry-After, and the window passes', async () => {
    const server = aServer();
    const ada = await aLinkAccount();
    const { cookie } = await aDevice(server, ada);
    for (let n = 0; n < FIRST_PASSWORD_TRIES; n += 1)
      await counted(db, firstPasswordKey(ada.userId), server.clock.now(), 15 * 60_000);
    const refused = await set(server, cookie);
    expect(await refusal(refused)).toEqual([429, 'RATE_LIMITED', undefined]);
    expect(Number(refused.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(await credentialsOf(ada.userId)).toEqual([]);
    server.clock.advance(15 * 60_000 + 1_000);
    expect((await set(server, (await aDevice(server, ada)).cookie)).status).toBe(204);
  });

  test('where two-step verification is required, the password brings the account under the rule at once', async () => {
    const server = aServer({ requireTwoFactor: true });
    const ada = await aLinkAccount();
    const { cookie } = await aDevice(server, ada);
    expect((await call(server, 'GET', '/api/workspaces', { cookie })).status).toBe(200);
    expect((await set(server, cookie)).status).toBe(204);
    expect(await refusal(await call(server, 'GET', '/api/workspaces', { cookie }))).toEqual([
      403,
      'TWO_FACTOR_REQUIRED',
      undefined,
    ]);
    expect(await signInRead(server, cookie)).toMatchObject({
      hasPassword: true,
      twoFactorRequired: true,
    });
    // The way out of the hold is open to it: the password it just chose begins the enrolment.
    const enrolling = await call(server, 'POST', '/auth/two-factor/enable', {
      cookie,
      body: { password: FIRST },
    });
    expect(enrolling.status).toBe(200);
  });

  test('erasing the account takes the password and the count of its tries', async () => {
    const server = aServer();
    const ada = await aLinkAccount();
    const { cookie } = await aDevice(server, ada);
    expect((await set(server, cookie)).status).toBe(204);
    const username = (
      await db
        .selectFrom('users')
        .select('username')
        .where('id', '=', ada.userId)
        .executeTakeFirstOrThrow()
    ).username;
    expect(
      (await call(server, 'POST', '/api/me/erase', { cookie, body: { confirm: username } })).status,
    ).toBe(204);
    expect(await credentialsOf(ada.userId)).toEqual([]);
    expect(
      (
        await sql`select key from rate_limits where key = ${firstPasswordKey(ada.userId)}`.execute(
          db,
        )
      ).rows,
    ).toEqual([]);
  });
});
