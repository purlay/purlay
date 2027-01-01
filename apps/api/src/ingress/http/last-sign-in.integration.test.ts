/**
 * When a person last signed in by each way, and what opened each of their sessions (#2517, D-562), through the real
 * application: the password, a letter's link, GitHub, Google, single sign-on and a company, with the second step and
 * without. A way is written only by a sign-in that made a session, in that session's own transaction.
 *
 * On a database of its own: the library commits through its own connection, and two sign-ins at once meet at real locks.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { hashPassword } from 'better-auth/crypto';
import {
  cloneIntegrationDatabase,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  sql,
  type ClonedDatabase,
  type Executor,
} from '@purlay/db';
import { DeviceSessionList, MySignIn, type LinkedProvider } from '@purlay/types';
import { Value } from '@sinclair/typebox/value';
import { createHash } from 'node:crypto';
import { rememberSignIn } from '../../modules/auth/last-sign-in';
import { authorizeNative, exchangeNativeCode } from '../../modules/auth/native-handoff';
import { systemClock } from '../../platform/clock';
import { SESSION_COOKIE, TWO_FACTOR_COOKIE } from '../../platform/cookies';
import { aRecordingOutbox, testConfig, testDependencies } from '../../testing/doubles';
import { signInCompanyNative } from '../../testing/company-native-auth';
import {
  aGitHubFor,
  aGitHubPerson,
  cookiesFrom,
  returnFromGitHub,
  startGitHubSignIn,
} from '../../testing/github-sign-in';
import { GITHUB_STUB_CREDENTIALS } from '../../testing/github-stub';
import { aGoogleStub, signInWithGoogle } from '../../testing/google-sign-in';
import { returnFromOidc, startOidcSignIn } from '../../testing/oidc-sign-in';
import { anOidcStub, OIDC_STUB_CREDENTIALS } from '../../testing/oidc-stub';
import { aSignedInUser, aTestAuth, TEST_AUTH_SECRET } from '../../testing/signed-in';
import { codeAt, withDistinctCodes } from '../../testing/totp';
import { aUserRow, type TestUser } from '../../testing/users';
import { createApp, type HttpApplication } from './app';

const ORIGIN = 'https://purlay.test';
const PASSWORD = 'analytical engine 1843';
const VERIFY_APP = '/auth/two-factor/verify-totp';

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

interface World {
  readonly app: HttpApplication;
  readonly mail: ReturnType<typeof aRecordingOutbox>;
  readonly user: TestUser;
  readonly through: (provider: LinkedProvider) => Promise<Response>;
}

/** An account with a password and a proven address, on a server of every way, each provider vouching for that address. */
const aWorld = async (name: string): Promise<World> => {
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
  const { email } = user;
  const github = aGitHubFor(aGitHubPerson(undefined, { email }));
  const google = await aGoogleStub({ sub: crypto.randomUUID(), email, hd: 'example.test' });
  const oidc = await anOidcStub({ sub: crypto.randomUUID(), email });
  const mail = aRecordingOutbox();
  const auth = aTestAuth(db, {
    baseUrl: ORIGIN,
    mailer: mail,
    fetch: async (url, init) => {
      if (url.startsWith(google.issuer())) return await google.fetch(url, init);
      return await (url.startsWith(oidc.issuer()) ? oidc : github).fetch(url, init);
    },
    settings: {
      github: GITHUB_STUB_CREDENTIALS,
      google: OIDC_STUB_CREDENTIALS,
      oidc: { issuer: oidc.issuer(), ...OIDC_STUB_CREDENTIALS, name: undefined },
      signUp: 'open',
    },
  });
  const config = testConfig({ APP_URL: ORIGIN, TRUST_PROXY: true });
  const app = createApp(testDependencies({ database: db, config, auth, clock: systemClock }));
  const through = async (provider: LinkedProvider): Promise<Response> => {
    if (provider === 'google') return await signInWithGoogle(app, ORIGIN, google);
    return provider === 'github'
      ? await returnFromGitHub(app, ORIGIN, await startGitHubSignIn(app, ORIGIN, github))
      : await returnFromOidc(app, ORIGIN, await startOidcSignIn(app, ORIGIN, oidc));
  };
  return { app, mail, user, through };
};

let clientCounter = 0;
const post = async (
  { app }: Pick<World, 'app'>,
  path: string,
  body: unknown,
  cookie = '',
): Promise<Response> => {
  clientCounter += 1;
  return await app.handle(
    new Request(`${ORIGIN}${path}`, {
      method: 'POST',
      headers: {
        origin: ORIGIN,
        'content-type': 'application/json',
        'x-forwarded-for': `203.0.113.${String(clientCounter)}`,
        cookie,
      },
      body: JSON.stringify(body),
    }),
  );
};

const cookieOf = (response: Response, name: string): string =>
  cookiesFrom(response)
    .split('; ')
    .find((pair) => pair.startsWith(`${name}=`)) ?? '';

const withPassword = async (world: World): Promise<Response> =>
  await post(world, '/auth/sign-in/email', { email: world.user.email, password: PASSWORD });

const withLetter = async (world: World): Promise<Response> => {
  const { email } = world.user;
  expect((await post(world, '/auth/email', { email, locale: 'en' })).status).toBe(202);
  await world.app.settled();
  const letter = world.mail.posted.findLast((message) => message.to === email);
  const token = /\/sign-in\/email#([0-9a-f]{64})/.exec(letter?.text ?? '')?.[1];
  return await post(world, '/auth/email/consume', { token });
};

const read = async ({ app }: Pick<World, 'app'>, path: string, cookie: string): Promise<unknown> =>
  await (await app.handle(new Request(`${ORIGIN}${path}`, { headers: { cookie } }))).json();

const waysOf = async (world: Pick<World, 'app'>, cookie: string): Promise<MySignIn> => {
  const body = await read(world, '/api/me/sign-in', cookie);
  if (!Value.Check(MySignIn, body)) throw new Error('not the contract');
  return body;
};

const placesOf = async (
  world: Pick<World, 'app'>,
  cookie: string,
): Promise<DeviceSessionList['data']> => {
  const body = await read(world, '/api/me/sessions', cookie);
  if (!Value.Check(DeviceSessionList, body)) throw new Error('not the contract');
  return body.data;
};

/** What is kept of each way: the day is there or it is not. */
const kept = async (userId: string): Promise<Record<string, Date | null>> => {
  const { email_sign_in_at: letter } = await db
    .selectFrom('users')
    .select('email_sign_in_at')
    .where('id', '=', userId)
    .executeTakeFirstOrThrow();
  const rows = await db
    .selectFrom('accounts')
    .select(['provider_id', 'last_sign_in_at'])
    .where('user_id', '=', userId)
    .execute();
  return {
    letter,
    ...Object.fromEntries(rows.map((row) => [row.provider_id, row.last_sign_in_at])),
  };
};

const waysKept = async (userId: string): Promise<string[]> =>
  Object.entries(await kept(userId))
    .filter(([, at]) => at !== null)
    .map(([way]) => way)
    .sort();

/** The person's sessions as the record of their opening has them. */
const openings = async (userId: string): Promise<(string | null)[]> =>
  (
    await db
      .selectFrom('sessions')
      .leftJoin('session_authentication_evidence as opening', 'opening.session_id', 'sessions.id')
      .select('opening.method')
      .where('sessions.user_id', '=', userId)
      .orderBy('sessions.created_at')
      .execute()
  ).map((row) => row.method);

/** The second step on, through the session given; the app's key. */
const enrolled = async (world: World, cookie: string): Promise<Buffer> => {
  const { key } = await withDistinctCodes(async () => {
    const begun = await post(world, '/auth/two-factor/enable', { password: PASSWORD }, cookie);
    return (await begun.json()) as { totpURI: string };
  }, now());
  expect((await post(world, VERIFY_APP, { code: codeAt(key, now()) }, cookie)).status).toBe(200);
  return key;
};

const WAYS = [
  { way: 'credential', method: 'password', signIn: withPassword },
  { way: 'letter', method: 'email_link', signIn: withLetter },
  {
    way: 'github',
    method: 'github',
    signIn: async (world: World): Promise<Response> => await world.through('github'),
  },
  {
    way: 'google',
    method: 'google',
    signIn: async (world: World): Promise<Response> => await world.through('google'),
  },
  {
    way: 'oidc',
    method: 'server_oidc',
    signIn: async (world: World): Promise<Response> => await world.through('oidc'),
  },
] as const;

describe('integration: each way remembers when it last signed in (D-562)', () => {
  for (const { way, method, signIn } of WAYS) {
    test(`${way}: that way alone is written, at the moment its session records, and the page is told`, async () => {
      const world = await aWorld(`last-${way}`);
      const from = now();
      const session = cookieOf(await signIn(world), SESSION_COOKIE);
      expect(session).not.toBe('');
      const { userId } = world.user;
      expect(await waysKept(userId)).toEqual([way]);
      const at = (await kept(userId))[way];
      expect(at?.getTime()).toBeGreaterThanOrEqual(from);
      const opening = await db
        .selectFrom('session_authentication_evidence')
        .select(['method', 'authenticated_at'])
        .where('user_id', '=', userId)
        .executeTakeFirstOrThrow();
      expect(opening).toEqual({ method, authenticated_at: at ?? null });

      const told = await waysOf(world, session);
      const toldOf = {
        credential: told.passwordLastSignInAt,
        letter: told.emailLastSignInAt,
        ...Object.fromEntries(
          (told.linked ?? []).map((each) => [each.provider, each.lastSignInAt]),
        ),
      };
      expect(Object.entries(toldOf).filter(([, when]) => when !== undefined)).toEqual([
        [way, at?.toISOString()],
      ]);
      expect(await placesOf(world, session)).toMatchObject([{ openedBy: method, current: true }]);
    });
  }

  test('a password says when it was chosen, and signing in with it does not change that', async () => {
    const world = await aWorld('last-chosen');
    const chosen = new Date('2026-11-12T09:00:00.000Z');
    await db
      .updateTable('accounts')
      .set({ updated_at: chosen })
      .where('user_id', '=', world.user.userId)
      .execute();
    const session = cookieOf(await withPassword(world), SESSION_COOKIE);
    expect((await waysOf(world, session)).passwordChosenAt).toBe(chosen.toISOString());
  });

  test('a wrong password writes nothing', async () => {
    const world = await aWorld('last-wrong');
    const { email, userId } = world.user;
    await post(world, '/auth/sign-in/email', { email, password: 'difference engine 1822' });
    expect(await waysKept(userId)).toEqual([]);
  });

  test('two sign-ins at once both go through and leave the later of the two', async () => {
    const world = await aWorld('last-at-once');
    const answers = await Promise.all([
      withPassword(world),
      withPassword(world),
      world.through('google'),
    ]);
    for (const answer of answers) expect(cookieOf(answer, SESSION_COOKIE)).not.toBe('');
    const { userId } = world.user;
    const latest = await db
      .selectFrom('session_authentication_evidence')
      .select((row) => row.fn.max('authenticated_at').as('at'))
      .where('user_id', '=', userId)
      .where('method', '=', 'password')
      .executeTakeFirstOrThrow();
    expect((await kept(userId))['credential']).toEqual(latest.at);
  });

  test('a sign-in that ends after a later one does not put the day back', async () => {
    const { userId } = (await aWorld('last-order')).user;
    const later = new Date('2026-12-19T18:04:00.000Z');
    const earlier = new Date('2026-12-08T05:47:00.000Z');
    for (const method of ['password', 'email_link'] as const) {
      await rememberSignIn(db, userId, { method, authenticatedAt: later });
      await rememberSignIn(db, userId, { method, authenticatedAt: earlier });
    }
    expect(await kept(userId)).toEqual({ letter: later, credential: later });
  });
});

describe('integration: what is no sign-in by a way is not written as one (D-562)', () => {
  for (const { first, way, method, signIn } of [
    { first: 'a password', way: 'credential', method: 'password', signIn: withPassword },
    { first: 'a letter’s link', way: 'letter', method: 'email_link', signIn: withLetter },
  ] as const) {
    test(`${first} that waits for its code; the right code writes it`, async () => {
      const world = await aWorld('last-step');
      const { userId } = world.user;
      // Enrolled from a session of Google's, so nothing of the two first steps is there yet.
      const key = await enrolled(world, cookieOf(await world.through('google'), SESSION_COOKIE));
      const waiting = await signIn(world);
      expect(cookieOf(waiting, SESSION_COOKIE)).toBe('');
      expect(await waysKept(userId)).toEqual(['google']);

      const code = codeAt(key, now(), 1);
      const through = await post(world, VERIFY_APP, { code }, cookieOf(waiting, TWO_FACTOR_COOKIE));
      expect(through.status).toBe(200);
      expect(await waysKept(userId)).toEqual([way, 'google'].sort());
      expect(await openings(userId)).toEqual(['google', method]);
    });
  }

  test('a second step confirmed in an open session leaves what opened it, and when', async () => {
    const world = await aWorld('last-confirmed');
    const { userId } = world.user;
    const cookie = cookieOf(await world.through('github'), SESSION_COOKIE);
    const before = await kept(userId);
    await enrolled(world, cookie);
    expect(await kept(userId)).toEqual(before);
    expect(await placesOf(world, cookie)).toMatchObject([{ openedBy: 'github' }]);
  });

  test('a session handed to the application: no way is written, and the list says nothing of its opening', async () => {
    const world = await aWorld('last-app');
    const { userId } = world.user;
    const cookie = cookieOf(await withPassword(world), SESSION_COOKIE);
    const before = await kept(userId);
    const [browser] = await placesOf(world, cookie);
    const verifier = 'v'.repeat(43);
    const { code } = await authorizeNative(db, systemClock, {
      userId,
      challenge: createHash('sha256').update(verifier).digest('base64url'),
      sourceSessionId: browser?.id ?? '',
    });
    const handed = await exchangeNativeCode(
      db,
      systemClock,
      { secret: TEST_AUTH_SECRET, sessionTtlDays: 30 },
      { code, verifier, deviceName: 'Gülümser’in dizüstü bilgisayarı' },
    );
    expect(handed).toBeDefined();
    expect(await kept(userId)).toEqual(before);
    const app = (await placesOf(world, cookie)).find((place) => place.kind === 'native');
    expect(app?.name).toBe('Gülümser’in dizüstü bilgisayarı');
    expect(app).not.toHaveProperty('openedBy');
  });

  test('a session with no record of its opening, and an account nobody signed in to since: no word and no date', async () => {
    const old = await aSignedInUser(db, systemClock, 'last-old');
    const world = { app: (await aWorld('last-old-server')).app };
    const told = await waysOf(world, old.cookie);
    for (const field of ['passwordChosenAt', 'passwordLastSignInAt', 'emailLastSignInAt'])
      expect(told).not.toHaveProperty(field);
    const [place] = await placesOf(world, old.cookie);
    expect(place).not.toHaveProperty('openedBy');
  });

  test('a company’s sign-in: its session says so, and no way of the account’s own is written', async () => {
    const { companySession } = await signInCompanyNative(db);
    const { userId } = companySession;
    expect(await waysKept(userId)).toEqual([]);
    expect(await openings(userId)).toContain('company_oidc');
  });
});
