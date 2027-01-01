/**
 * A person removes GitHub or Google from the ways their account signs in (D-507), through the real application: what it
 * asks for, what goes with it and who is told; that the last way in stays, whatever kind of account it is and however
 * many ask at once; and that a sign-in under way with the same provider ends with no session and no link.
 *
 * On a database of its own: the library commits through its own connection, and requests at once meet at real locks.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test, setSystemTime } from 'bun:test';
import { createHash, randomBytes } from 'node:crypto';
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
  firstLinkHref,
  IDENTITY_REMOVAL_SIGN_IN_MINUTES,
  MySignIn,
  PASSWORD_MAX_LENGTH,
  TWO_FACTOR_CHANGE_FAILURES,
  type LinkedProvider,
  type ServerFrame,
  type Topic,
} from '@purlay/types';
import { Value } from '@sinclair/typebox/value';
import { SESSION_COOKIE, TWO_FACTOR_COOKIE } from '../../platform/cookies';
import { systemClock } from '../../platform/clock';
import { sessionTopic } from '../../platform/events';
import type { GithubFetch } from '../../modules/auth/better-auth';
import { authorizeNative, exchangeNativeCode } from '../../modules/auth/native-handoff';
import { PASSWORD_FAILURES_PER_ADDRESS_AND_CLIENT } from '../../modules/auth/password-attempts';
import { inProcessBackplane, type Backplane } from '../../realtime/bus';
import {
  aRecordingLogger,
  aRecordingOutbox,
  testConfig,
  testDependencies,
} from '../../testing/doubles';
import {
  aGitHubFor,
  aGitHubPerson,
  cookiesFrom,
  returnFromGitHub,
  startGitHubSignIn,
  type GitHubStub,
  type StartedSignIn,
} from '../../testing/github-sign-in';
import { GITHUB_STUB_CREDENTIALS } from '../../testing/github-stub';
import { aGoogleStub, returnFromGoogle, startGoogleSignIn } from '../../testing/google-sign-in';
import { OIDC_STUB_CREDENTIALS, type OidcStub } from '../../testing/oidc-stub';
import { aSession, aTestAuth, TEST_AUTH_SECRET } from '../../testing/signed-in';
import { aWrongCode, codeAt, withDistinctCodes } from '../../testing/totp';
import { aPasskeyRow } from '../../testing/passkeys';
import { aUserRow } from '../../testing/users';
import { createApp, type HttpApplication } from './app';

const ORIGIN = 'https://purlay.test';
const PASSWORD = 'analytical engine 1843';
/** The domain of every test user's address, which a Google Workspace account of it vouches for. */
const DOMAIN = 'example.test';
const BOTH = ['github', 'google'] as const;
type Removable = (typeof BOTH)[number];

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

interface Providers {
  readonly github: GitHubStub;
  readonly google: OidcStub;
}

const providersFor = async (email: string): Promise<Providers> => ({
  github: aGitHubFor(aGitHubPerson(undefined, { email })),
  google: await aGoogleStub({ sub: `g-${crypto.randomUUID()}`, email, hd: DOMAIN }),
});

interface Server {
  readonly app: HttpApplication;
  readonly mail: ReturnType<typeof aRecordingOutbox>;
  readonly published: [Topic, ServerFrame][];
}

interface ServerOptions {
  readonly without?: Removable;
  readonly mails?: boolean;
  readonly passwords?: boolean;
}

const aServer = (
  { github, google }: Providers,
  { without, mails = true, passwords = true }: ServerOptions = {},
): Server => {
  const mail = aRecordingOutbox();
  const { log } = aRecordingLogger();
  const inner = inProcessBackplane();
  const published: [Topic, ServerFrame][] = [];
  const backplane: Backplane = {
    node: (deliver, nodeLog) => {
      const real = inner.node(deliver, nodeLog);
      return {
        ...real,
        publish: async (topic, frame): Promise<void> => {
          published.push([topic, frame]);
          await real.publish(topic, frame);
        },
      };
    },
  };
  const reaching: GithubFetch = async (url, init) =>
    url.startsWith(google.issuer()) ? await google.fetch(url, init) : await github.fetch(url, init);
  const auth = aTestAuth(db, {
    baseUrl: ORIGIN,
    log,
    mailer: mails ? mail : undefined,
    fetch: reaching,
    signInPolicy: { requireTwoFactor: false, passwordSignIn: passwords },
    settings: {
      github: without === 'github' ? undefined : GITHUB_STUB_CREDENTIALS,
      google: without === 'google' ? undefined : OIDC_STUB_CREDENTIALS,
      oidc: undefined,
      signUp: 'open',
    },
  });
  // Behind a proxy, so each request names its client: the library's own limit is three codes in ten seconds.
  const config = testConfig({ APP_URL: ORIGIN, TRUST_PROXY: true });
  return {
    app: createApp(
      testDependencies({ database: db, config, auth, log, clock: systemClock, backplane }),
    ),
    mail,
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
  { cookie = '', body, client = aClient() }: { cookie?: string; body?: unknown; client?: string },
): Promise<Response> => {
  const text = body === undefined ? undefined : JSON.stringify(body);
  return await server.app.handle(
    new Request(`${ORIGIN}${path}`, {
      method,
      headers: {
        origin: ORIGIN,
        cookie,
        'x-forwarded-for': client,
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

interface Proof {
  readonly password?: string;
  readonly code?: string;
}

const remove = async (
  server: Server,
  cookie: string,
  provider: string,
  proof: Proof = {},
  client = aClient(),
): Promise<Response> =>
  await call(server, 'POST', '/api/me/sign-in/remove', {
    cookie,
    body: { provider, ...proof },
    client,
  });

/** The status and the code of a refusal, with the names of the fields it is about. */
const refusal = async (response: Response): Promise<unknown[]> => {
  const { error } = (await response.clone().json()) as {
    error?: { code?: string; details?: { fields?: Record<string, string> } };
  };
  return [response.status, error?.code, ...Object.keys(error?.details?.fields ?? {})];
};

const cookieOf = (response: Response, name = SESSION_COOKIE): string | undefined =>
  cookiesFrom(response)
    .split('; ')
    .find((pair) => pair.startsWith(`${name}=`));

const start = async (
  server: Server,
  providers: Providers,
  provider: Removable,
): Promise<StartedSignIn> =>
  provider === 'google'
    ? await startGoogleSignIn(server.app, ORIGIN, providers.google)
    : await startGitHubSignIn(server.app, ORIGIN, providers.github);

const finish = async (
  server: Server,
  provider: Removable,
  started: StartedSignIn,
): Promise<Response> =>
  provider === 'google'
    ? await returnFromGoogle(server.app, ORIGIN, started)
    : await returnFromGitHub(server.app, ORIGIN, started);

const roundTrip = async (
  server: Server,
  providers: Providers,
  provider: Removable,
): Promise<Response> => await finish(server, provider, await start(server, providers, provider));

/** A round trip begun a moment after everything done so far: what a removal is compared with is the millisecond. */
const roundTripAfterwards: typeof roundTrip = async (server, providers, provider) => {
  setSystemTime(now() + 1);
  try {
    return await roundTrip(server, providers, provider);
  } finally {
    setSystemTime();
  }
};

interface World {
  readonly server: Server;
  readonly providers: Providers;
  readonly userId: string;
  readonly email: string;
  /** A device signed in just now. */
  readonly cookie: string;
  readonly sessionId: string;
}

const aDevice = async (userId: string): Promise<Pick<World, 'cookie' | 'sessionId'>> => {
  const { token, sessionId } = await aSession(db, systemClock, userId);
  return { cookie: `${SESSION_COOKIE}=${token}`, sessionId };
};

const aPassword = async (userId: string): Promise<void> => {
  await db
    .insertInto('accounts')
    .values({
      user_id: userId,
      provider_id: 'credential',
      account_id: userId,
      password: await hashPassword(PASSWORD),
    })
    .execute();
};

/** An account made by its address, the providers linked to it by signing in with them. */
const aWorld = async ({
  linked = ['github'],
  password = false,
}: {
  readonly linked?: readonly Removable[];
  readonly password?: boolean;
} = {}): Promise<World> => {
  const { userId, email } = await aUserRow(db, 'ri');
  await db.updateTable('users').set({ email_verified: true }).where('id', '=', userId).execute();
  if (password) await aPassword(userId);
  const providers = await providersFor(email);
  const server = aServer(providers);
  for (const provider of linked)
    expect(cookieOf(await roundTrip(server, providers, provider))).toBeDefined();
  await db.deleteFrom('sessions').where('user_id', '=', userId).execute();
  return { server, providers, userId, email, ...(await aDevice(userId)) };
};

/** An account a provider made, by signing up with it. */
const madeBy = async (provider: Removable): Promise<World> => {
  const email = `made-${crypto.randomUUID()}@${DOMAIN}`;
  const providers = await providersFor(email);
  const server = aServer(providers);
  expect(cookieOf(await roundTrip(server, providers, provider))).toBeDefined();
  const { id: userId } = await db
    .selectFrom('users')
    .select('id')
    .where('email', '=', email)
    .executeTakeFirstOrThrow();
  await db.deleteFrom('sessions').where('user_id', '=', userId).execute();
  return { server, providers, userId, email, ...(await aDevice(userId)) };
};

interface Stepped extends World {
  readonly key: Buffer;
  readonly backupCodes: readonly string[];
}

/** The same account with its second step turned on, on the session it holds. */
const withStep = async (world: World): Promise<Stepped> => {
  const { server, cookie } = world;
  const { key, backupCodes } = await withDistinctCodes(async () => {
    const begun = await call(server, 'POST', '/auth/two-factor/enable', {
      cookie,
      body: { password: PASSWORD },
    });
    return (await begun.json()) as { totpURI: string; backupCodes: string[] };
  }, now());
  const confirmed = await call(server, 'POST', '/auth/two-factor/verify-totp', {
    cookie,
    body: { code: codeAt(key, now()) },
  });
  expect(confirmed.status).toBe(200);
  return { ...world, key, backupCodes };
};

/** The app's code of the next period: accepted already, and not the one that turned the step on. */
const unusedCode = ({ key }: Stepped): string => codeAt(key, now(), 1);

const linkedTo = async (userId: string): Promise<string[]> =>
  (
    await db
      .selectFrom('accounts')
      .select('provider_id')
      .where('user_id', '=', userId)
      .where('provider_id', '<>', 'credential')
      .orderBy('provider_id')
      .execute()
  ).map((row) => row.provider_id);

const sessionsOf = async (userId: string): Promise<string[]> =>
  (await db.selectFrom('sessions').select('id').where('user_id', '=', userId).execute()).map(
    (row) => row.id,
  );

const trailOf = async (userId: string): Promise<unknown[]> =>
  await db
    .selectFrom('server_audit_log')
    .select(['action', 'actor_user_id'])
    .where('target_user_id', '=', userId)
    .execute();

const personOf = async (userId: string): Promise<Record<string, unknown>> =>
  await db
    .selectFrom('users')
    .select([
      'github_id',
      'github_login',
      'github_connected_at',
      'google_made',
      'display_name',
      'avatar_url',
    ])
    .where('id', '=', userId)
    .executeTakeFirstOrThrow();

/** What the card says of each linked provider: whether it may be removed, and whether that leaves only a mailed link. */
const cardOf = async (
  server: Server,
  cookie: string,
): Promise<{
  readonly removable: Partial<Record<LinkedProvider, boolean>>;
  readonly onlyLink: readonly LinkedProvider[];
}> => {
  const response = await call(server, 'GET', '/api/me/sign-in', { cookie });
  const card: unknown = await response.json();
  if (!Value.Check(MySignIn, card)) throw new Error('not the card');
  const linked = card.linked ?? [];
  return {
    removable: Object.fromEntries(linked.map(({ provider, removable }) => [provider, removable])),
    onlyLink: linked.filter((each) => each.leavesOnlyEmailLink).map((each) => each.provider),
  };
};

/** Everything a removal could change. */
const stateOf = async (userId: string): Promise<unknown> => ({
  person: await personOf(userId),
  linked: await linkedTo(userId),
  sessions: (await sessionsOf(userId)).sort(),
  factor: await db
    .selectFrom('two_factors')
    .select(['backup_codes', 'last_assurance_counter'])
    .where('user_id', '=', userId)
    .execute(),
  trail: await trailOf(userId),
});

describe('integration: a provider is removed', () => {
  test.each(BOTH)(
    '%s: its row and what it wrote go, the name and the picture stay, and the trail says so',
    async (provider) => {
      const world = await aWorld({ linked: BOTH });
      const before = await personOf(world.userId);
      expect((await remove(world.server, world.cookie, provider)).status).toBe(204);
      expect(await linkedTo(world.userId)).toEqual([provider === 'github' ? 'google' : 'github']);
      const after = await personOf(world.userId);
      expect(after).toEqual({
        ...before,
        ...(provider === 'github'
          ? { github_id: null, github_login: null, github_connected_at: null }
          : { google_made: false }),
      });
      expect(await trailOf(world.userId)).toEqual([
        { action: 'account.identity_removed', actor_user_id: world.userId },
      ]);
      // Gone already: there is nothing to remove a second time.
      expect(await refusal(await remove(world.server, world.cookie, provider))).toEqual([
        404,
        'IDENTITY_NOT_LINKED',
      ]);
    },
  );

  test('every other session ends and its socket is told; this one, and other people’s, go on', async () => {
    const world = await aWorld();
    const other = await aWorld();
    const there = await aDevice(world.userId);
    // Without mail too: the sockets hear it whether or not a letter goes.
    for (const mails of [true, false]) {
      const again = mails ? there : await aDevice(world.userId);
      if (!mails) {
        await roundTrip(world.server, world.providers, 'github');
        await sql`delete from sessions where user_id = ${world.userId}
          and id not in (${world.sessionId}, ${again.sessionId})`.execute(db);
        await aPassword(world.userId);
      }
      const server = aServer(world.providers, { mails });
      const removed = await remove(
        server,
        world.cookie,
        'github',
        mails ? {} : { password: PASSWORD },
      );
      expect(removed.status).toBe(204);
      expect(await sessionsOf(world.userId)).toEqual([world.sessionId]);
      expect(
        server.published.filter(([, frame]) => frame.event === 'SESSION_ENDED').map(([to]) => to),
      ).toEqual([sessionTopic(again.sessionId)]);
      // The sign-in made after a removal waits for nothing of it.
      await sql`delete from verifications`.execute(db);
    }
    expect(await sessionsOf(other.userId)).toEqual([other.sessionId]);
    expect((await call(world.server, 'GET', '/api/me', { cookie: world.cookie })).status).toBe(200);
  });

  test('the sign-in letters sent before go with the sessions, and nobody else’s', async () => {
    const world = await aWorld();
    const other = await aWorld();
    const emailOf = async (userId: string): Promise<string> =>
      (
        await db
          .selectFrom('users')
          .select('email')
          .where('id', '=', userId)
          .executeTakeFirstOrThrow()
      ).email;
    const letters = async (userId: string): Promise<string[]> => {
      const email = await emailOf(userId);
      const rows = await db
        .selectFrom('verifications')
        .select('identifier')
        .where('value', 'like', `%"${email}"%`)
        .execute();
      return rows.map((row) => row.identifier);
    };
    for (const userId of [world.userId, other.userId]) {
      const email = await emailOf(userId);
      await db
        .insertInto('verifications')
        .values({
          identifier: `magic-link:${crypto.randomUUID()}`,
          value: JSON.stringify({ type: 'magic-link', email }),
          expires_at: new Date(now() + 60_000),
        })
        .execute();
    }
    expect((await remove(world.server, world.cookie, 'github')).status).toBe(204);
    expect(await letters(world.userId)).toEqual([]);
    expect(await letters(other.userId)).toHaveLength(1);
  });

  test('the native application’s code that was not traded goes with it', async () => {
    const world = await aWorld();
    await authorizeNative(db, systemClock, {
      userId: world.userId,
      sourceSessionId: world.sessionId,
      challenge: 'c'.repeat(43),
    });
    const waiting = async (): Promise<number> =>
      (
        await db
          .selectFrom('native_authorizations')
          .select('id')
          .where('user_id', '=', world.userId)
          .execute()
      ).length;
    expect(await waiting()).toBe(1);
    expect((await remove(world.server, world.cookie, 'github')).status).toBe(204);
    expect(await waiting()).toBe(0);
  });

  test.each([
    { locale: 'en', subject: 'GitHub no longer signs in', links: 'links it again' },
    { locale: 'tr', subject: 'artık GitHub ile giriş yapılamıyor', links: 'yeniden bağlanır' },
  ])(
    'the address is told, in the person’s language ($locale)',
    async ({ locale, subject, links }) => {
      const world = await aWorld();
      await db.updateTable('users').set({ locale }).where('id', '=', world.userId).execute();
      expect((await remove(world.server, world.cookie, 'github')).status).toBe(204);
      const letters = world.server.mail.posted.filter((letter) => letter.to === world.email);
      expect(letters).toHaveLength(1);
      expect(letters[0]?.subject).toContain(subject);
      expect(letters[0]?.text).toContain(links);
    },
  );

  test('signing in with it again links it again; where the step is on, only with its code', async () => {
    const plain = await aWorld();
    expect((await remove(plain.server, plain.cookie, 'github')).status).toBe(204);
    expect(
      cookieOf(await roundTripAfterwards(plain.server, plain.providers, 'github')),
    ).toBeDefined();
    expect(await linkedTo(plain.userId)).toEqual(['github']);

    const stepped = await withStep(await aWorld({ password: true }));
    const proof = { password: PASSWORD, code: unusedCode(stepped) };
    expect((await remove(stepped.server, stepped.cookie, 'github', proof)).status).toBe(204);
    const answered = await roundTripAfterwards(stepped.server, stepped.providers, 'github');
    expect(answered.headers.get('location')).toBe(`${ORIGIN}${firstLinkHref('github')}`);
    expect(cookieOf(answered)).toBeUndefined();
    expect(await linkedTo(stepped.userId)).toEqual([]);
  });

  test('what is not GitHub or Google, or carries more than the request does, is refused as sent', async () => {
    const world = await aWorld();
    for (const body of [{ provider: 'oidc' }, { provider: 'credential' }, {}, { provider: 7 }])
      expect(
        (await call(world.server, 'POST', '/api/me/sign-in/remove', { cookie: world.cookie, body }))
          .status,
      ).toBe(400);
    expect(await linkedTo(world.userId)).toEqual(['github']);
  });

  test('nobody signed in, a suspended account and an erased one remove nothing', async () => {
    const world = await aWorld();
    expect(await refusal(await remove(world.server, '', 'github'))).toEqual([
      401,
      'UNAUTHENTICATED',
    ]);
    for (const column of ['suspended_at', 'deleted_at'] as const) {
      await db
        .updateTable('users')
        .set({ [column]: new Date() })
        .where('id', '=', world.userId)
        .execute();
      expect((await remove(world.server, world.cookie, 'github')).status).toBe(401);
      expect(await linkedTo(world.userId)).toEqual(['github']);
      await db
        .updateTable('users')
        .set({ [column]: null })
        .where('id', '=', world.userId)
        .execute();
    }
  });
});

describe('integration: the last way in is never removed (D-507)', () => {
  interface Kind {
    readonly name: string;
    readonly account: () => Promise<World>;
    readonly on: ServerOptions;
    /** What the card says of each linked provider, and what the server then does. */
    readonly removable: Partial<Record<Removable, boolean>>;
    /** The providers whose removal the card says leaves nothing but a link to the address. */
    readonly onlyLink?: readonly Removable[];
    readonly password?: boolean;
  }
  const kinds: readonly Kind[] = [
    {
      name: 'made by GitHub, no mail',
      account: async () => await madeBy('github'),
      on: { mails: false },
      removable: { github: false },
    },
    {
      name: 'made by GitHub, its address can be sent a link',
      account: async () => await madeBy('github'),
      on: {},
      removable: { github: true },
      onlyLink: ['github'],
    },
    {
      name: 'made by Google, no mail',
      account: async () => await madeBy('google'),
      on: { mails: false },
      removable: { google: false },
    },
    {
      name: 'made by Google, its address can be sent a link',
      account: async () => await madeBy('google'),
      on: {},
      removable: { google: true },
      onlyLink: ['google'],
    },
    {
      name: 'with a password, its address can be sent a link',
      account: async () => await aWorld({ password: true }),
      on: {},
      removable: { github: true },
      password: true,
    },
    {
      name: 'with both, its address can be sent a link',
      account: async () => await aWorld({ linked: BOTH }),
      on: {},
      removable: { github: true, google: true },
    },
    {
      name: 'with both, Google not connected, its address can be sent a link',
      account: async () => await aWorld({ linked: BOTH }),
      on: { without: 'google' },
      removable: { github: true, google: true },
      onlyLink: ['github'],
    },
    {
      name: 'made by its address, no mail',
      account: async () => await aWorld(),
      on: { mails: false },
      removable: { github: false },
    },
    {
      name: 'with a password, no mail',
      account: async () => await aWorld({ password: true }),
      on: { mails: false },
      removable: { github: true },
      password: true,
    },
    {
      name: 'with a password that signs nobody in here, no mail',
      account: async () => await aWorld({ password: true }),
      on: { mails: false, passwords: false },
      removable: { github: false },
      password: true,
    },
    {
      name: 'with both, Google not connected, no mail',
      account: async () => await aWorld({ linked: BOTH }),
      on: { mails: false, without: 'google' },
      removable: { github: false, google: true },
    },
  ];

  test.each(kinds)('an account $name', async (kind) => {
    const { account, on, removable, onlyLink = [], password = false } = kind;
    const world = await account();
    const server = aServer(world.providers, on);
    expect(await cardOf(server, world.cookie)).toEqual({ removable, onlyLink });
    // The refused first: a removal that goes through changes what is left.
    const ordered = BOTH.filter((provider) => provider in removable).sort(
      (one, other) => Number(removable[one]) - Number(removable[other]),
    );
    for (const provider of ordered) {
      const before = await stateOf(world.userId);
      const answer = await remove(
        server,
        world.cookie,
        provider,
        password ? { password: PASSWORD } : {},
      );
      if (removable[provider] === true) {
        expect(answer.status).toBe(204);
        expect(await linkedTo(world.userId)).not.toContain(provider);
      } else {
        expect(await refusal(answer)).toEqual([409, 'LAST_WAY_IN']);
        expect(await stateOf(world.userId)).toEqual(before);
      }
    }
  });

  test.each([
    ['this server’s host', new URL(ORIGIN).hostname, true],
    ['the host the server had before', 'old.purlay.test', false],
  ])(
    'an account with a passkey made for %s, and no other way but GitHub',
    async (_which, rpId, gone) => {
      const world = await madeBy('github');
      await aPasskeyRow(db, world.userId, { rpId });
      const server = aServer(world.providers, { mails: false });
      expect(await cardOf(server, world.cookie)).toEqual({
        removable: { github: gone },
        onlyLink: [],
      });
      const answer = await remove(server, world.cookie, 'github');
      if (gone) expect(answer.status).toBe(204);
      else expect(await refusal(answer)).toEqual([409, 'LAST_WAY_IN']);
      expect(await linkedTo(world.userId)).toEqual(gone ? [] : ['github']);
    },
  );

  test('what followed from the GitHub account ends with it: the name is the person’s own to change', async () => {
    const world = await madeBy('github');
    const me = async (): Promise<unknown> =>
      await (await call(world.server, 'GET', '/api/me', { cookie: world.cookie })).json();
    expect(await me()).toMatchObject({ nameFromGitHub: true });
    expect((await remove(world.server, world.cookie, 'github')).status).toBe(204);
    expect(await me()).toMatchObject({ nameFromGitHub: false });
    // Linked again it is an account GitHub joined, not one it made: the name stays the person's.
    expect(
      cookieOf(await roundTripAfterwards(world.server, world.providers, 'github')),
    ).toBeDefined();
    expect(await me()).toMatchObject({ nameFromGitHub: false });
  });

  test('an account a provider made is signed in to by its address once the provider is gone', async () => {
    for (const provider of BOTH) {
      const world = await madeBy(provider);
      const card = async (): Promise<unknown> =>
        await (await call(world.server, 'GET', '/api/me/sign-in', { cookie: world.cookie })).json();
      expect(await card()).toMatchObject({ emailLinks: false });
      expect((await remove(world.server, world.cookie, provider)).status).toBe(204);
      expect(await card()).toMatchObject({ emailLinks: true, linked: [] });
      expect(await signInByLink(world)).not.toBe('');
    }
  });
});

describe('integration: the proof a removal asks for (D-504, D-507)', () => {
  test('the password: missing, wrong or longer than any is said on its field, and nothing changes', async () => {
    const world = await aWorld({ password: true });
    const before = await stateOf(world.userId);
    for (const proof of [
      {},
      { password: '' },
      { password: 'not this one' },
      { password: 'x'.repeat(PASSWORD_MAX_LENGTH + 1) },
    ])
      expect(await refusal(await remove(world.server, world.cookie, 'github', proof))).toEqual([
        400,
        'VALIDATION_FAILED',
        'password',
      ]);
    expect(await stateOf(world.userId)).toEqual(before);
    expect(
      (await remove(world.server, world.cookie, 'github', { password: PASSWORD })).status,
    ).toBe(204);
  });

  test('wrong passwords are counted, and then a right one waits too; nothing sent, or longer than any, is no guess', async () => {
    const world = await aWorld({ password: true });
    const client = aClient();
    const tried = async (proof: Proof): Promise<Response> =>
      await remove(world.server, world.cookie, 'github', proof, client);
    for (let n = 0; n < PASSWORD_FAILURES_PER_ADDRESS_AND_CLIENT; n += 1) {
      expect((await tried({})).status).toBe(400);
      expect((await tried({ password: 'x'.repeat(PASSWORD_MAX_LENGTH + 1) })).status).toBe(400);
      expect((await tried({ password: 'not this one' })).status).toBe(400);
    }
    const waits = await tried({ password: PASSWORD });
    expect(await refusal(waits)).toEqual([429, 'RATE_LIMITED']);
    expect(Number(waits.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(await linkedTo(world.userId)).toEqual(['github']);
  });

  test('the code, where the step is on: missing, wrong or used already is said on its field', async () => {
    const world = await withStep(await aWorld({ linked: BOTH, password: true }));
    const tried = async (provider: Removable, code?: string): Promise<Response> =>
      await remove(world.server, world.cookie, provider, {
        password: PASSWORD,
        ...(code === undefined ? {} : { code }),
      });
    const onCode = [400, 'VALIDATION_FAILED', 'code'];
    const before = await stateOf(world.userId);
    expect(await refusal(await tried('github'))).toEqual(onCode);
    expect(await refusal(await tried('github', aWrongCode(world.key, now())))).toEqual(onCode);
    expect(await refusal(await remove(world.server, world.cookie, 'github'))).toEqual([
      400,
      'VALIDATION_FAILED',
      'password',
      'code',
    ]);
    expect(await stateOf(world.userId)).toEqual(before);

    // A right code beside a wrong password was not used.
    const code = unusedCode(world);
    const wrong = await remove(world.server, world.cookie, 'github', { password: 'no', code });
    expect(await refusal(wrong)).toEqual([400, 'VALIDATION_FAILED', 'password']);
    expect((await tried('github', code)).status).toBe(204);
    // Used by the removal it allowed, here and to sign in.
    expect(await refusal(await tried('google', code))).toEqual(onCode);
    const first = await call(world.server, 'POST', '/auth/sign-in/email', {
      body: { email: world.email, password: PASSWORD },
    });
    const second = await call(world.server, 'POST', '/auth/two-factor/verify-totp', {
      cookie: cookieOf(first, TWO_FACTOR_COOKIE) ?? '',
      body: { code },
    });
    expect(second.status).toBe(401);
    expect(cookieOf(second)).toBeUndefined();
  });

  test('a backup code allows one removal; the others stay', async () => {
    const world = await withStep(await aWorld({ linked: BOTH, password: true }));
    const [one = '', other = ''] = world.backupCodes;
    const tried = async (provider: Removable, code: string): Promise<Response> =>
      await remove(world.server, world.cookie, provider, { password: PASSWORD, code });
    const left = async (): Promise<unknown> =>
      (
        (await (
          await call(world.server, 'GET', '/api/me/sign-in', { cookie: world.cookie })
        ).json()) as MySignIn
      ).backupCodesLeft;
    expect(await left()).toBe(world.backupCodes.length);
    expect((await tried('github', one)).status).toBe(204);
    expect(await left()).toBe(world.backupCodes.length - 1);
    expect(await refusal(await tried('google', one))).toEqual([400, 'VALIDATION_FAILED', 'code']);
    expect(await left()).toBe(world.backupCodes.length - 1);
    expect((await tried('google', other)).status).toBe(204);
    expect(await left()).toBe(world.backupCodes.length - 2);
  });

  test('wrong codes are counted for the account, whichever client sends them', async () => {
    const world = await withStep(await aWorld({ password: true }));
    const tried = async (code: string): Promise<Response> =>
      await remove(world.server, world.cookie, 'github', { password: PASSWORD, code });
    for (let n = 0; n < TWO_FACTOR_CHANGE_FAILURES; n += 1)
      expect((await tried(aWrongCode(world.key, now()))).status).toBe(400);
    expect(await refusal(await tried(unusedCode(world)))).toEqual([429, 'RATE_LIMITED']);
    expect(await linkedTo(world.userId)).toEqual(['github']);
  });

  test('a right code is no wrong guess: the tries left after it are the ones there were', async () => {
    const world = await withStep(await aWorld({ linked: BOTH, password: true }));
    const tried = async (provider: Removable, code: string): Promise<number> =>
      (await remove(world.server, world.cookie, provider, { password: PASSWORD, code })).status;
    for (let n = 1; n < TWO_FACTOR_CHANGE_FAILURES; n += 1)
      expect(await tried('github', aWrongCode(world.key, now()))).toBe(400);
    expect(await tried('github', unusedCode(world))).toBe(204);
    expect(await tried('google', aWrongCode(world.key, now()))).toBe(400);
    expect(await tried('google', aWrongCode(world.key, now()))).toBe(429);
  });

  test('an account with neither needs a sign-in of the last minutes', async () => {
    const world = await aWorld();
    const signedInFor = async (minutes: number): Promise<void> => {
      await db
        .updateTable('sessions')
        .set({ created_at: new Date(now() - minutes * 60_000) })
        .where('id', '=', world.sessionId)
        .execute();
    };
    await signedInFor(IDENTITY_REMOVAL_SIGN_IN_MINUTES + 1);
    expect(await refusal(await remove(world.server, world.cookie, 'github'))).toEqual([
      403,
      'REAUTHENTICATION_REQUIRED',
    ]);
    expect(await linkedTo(world.userId)).toEqual(['github']);
    await signedInFor(IDENTITY_REMOVAL_SIGN_IN_MINUTES - 1);
    expect((await remove(world.server, world.cookie, 'github')).status).toBe(204);
  });
});

/** A session the provider's own sign-in made just now, as a browser holds it, and with the time of that sign-in on it. */
const signedInBy = async (world: World, provider: Removable): Promise<World> => {
  await db.deleteFrom('sessions').where('user_id', '=', world.userId).execute();
  const cookie = cookieOf(await roundTrip(world.server, world.providers, provider));
  const [sessionId] = await sessionsOf(world.userId);
  if (cookie === undefined || sessionId === undefined) throw new Error('not signed in');
  return { ...world, cookie, sessionId };
};

/** A session made by the link mailed to the account's address. */
const signInByLink = async ({ server, email }: World): Promise<string> => {
  const posted = server.mail.posted.length;
  await call(server, 'POST', '/auth/email', { body: { email, locale: 'en' } });
  await server.app.settled();
  const token = /#([0-9a-f]{64})/.exec(server.mail.posted[posted]?.text ?? '')?.[1];
  const cookie = cookieOf(await call(server, 'POST', '/auth/email/consume', { body: { token } }));
  if (cookie === undefined) throw new Error('the link signed nobody in');
  return cookie;
};

const choosePassword = async (server: Server, cookie: string): Promise<Response> =>
  await call(server, 'POST', '/api/me/password', { cookie, body: { password: PASSWORD } });

const hasPassword = async (userId: string): Promise<boolean> =>
  (await db
    .selectFrom('accounts')
    .select('id')
    .where('user_id', '=', userId)
    .where('provider_id', '=', 'credential')
    .executeTakeFirst()) !== undefined;

const SIGN_IN_AGAIN = [403, 'REAUTHENTICATION_REQUIRED'];

describe('integration: a first password after a removal needs a sign-in made after it (D-481, D-507)', () => {
  test.each(BOTH)(
    'the session that removed %s chooses none and turns no second step on; the person comes back as before',
    async (provider) => {
      const world = await signedInBy(await madeBy(provider), provider);
      const { server, cookie, userId } = world;
      const early = await choosePassword(server, cookie);
      expect(await early.clone().json()).toMatchObject({
        error: { code: 'PASSWORD_NOT_OFFERED', details: { reason: 'letter-needed' } },
      });
      expect((await remove(server, cookie, provider)).status).toBe(204);

      expect(await refusal(await choosePassword(server, cookie))).toEqual(SIGN_IN_AGAIN);
      expect(await hasPassword(userId)).toBe(false);
      const step = await call(server, 'POST', '/auth/two-factor/enable', {
        cookie,
        body: { password: PASSWORD },
      });
      expect(step.status).toBe(400);
      expect(cookieOf(await roundTripAfterwards(server, world.providers, provider))).toBeDefined();
      expect(await linkedTo(userId)).toEqual([provider]);
    },
  );

  test('signed in again by the link to the address, the person chooses one', async () => {
    const world = await signedInBy(await madeBy('github'), 'github');
    expect((await remove(world.server, world.cookie, 'github')).status).toBe(204);
    const card = await call(world.server, 'GET', '/api/me/sign-in', { cookie: world.cookie });
    expect(await card.json()).toMatchObject({ canSetPassword: true });
    const cookie = await signInByLink(world);
    expect((await choosePassword(world.server, cookie)).status).toBe(204);
    expect(await hasPassword(world.userId)).toBe(true);
  });

  test('an account made by email is asked too, for as long as the sign-in would have been recent enough', async () => {
    const world = await aWorld();
    const minutesAgo = (minutes: number): Date => new Date(now() - minutes * 60_000);
    const signedIn = async (minutes: number): Promise<void> => {
      await db
        .updateTable('sessions')
        .set({ created_at: minutesAgo(minutes) })
        .where('id', '=', world.sessionId)
        .execute();
    };
    expect((await remove(world.server, world.cookie, 'github')).status).toBe(204);
    const record = await db
      .selectFrom('verifications')
      .select(['id', 'expires_at'])
      .where('identifier', '=', `identity-removed:github:${world.userId}`)
      .executeTakeFirstOrThrow();
    expect(record.expires_at.getTime() - now()).toBeGreaterThan(
      FIRST_PASSWORD_SIGN_IN_MINUTES * 60_000,
    );
    const removedAt = minutesAgo(FIRST_PASSWORD_SIGN_IN_MINUTES - 2);
    await db
      .updateTable('verifications')
      .set({ created_at: removedAt })
      .where('id', '=', record.id)
      .execute();
    await signedIn(FIRST_PASSWORD_SIGN_IN_MINUTES - 1);
    expect(await refusal(await choosePassword(world.server, world.cookie))).toEqual(SIGN_IN_AGAIN);
    await db
      .updateTable('sessions')
      .set({ created_at: removedAt })
      .where('id', '=', world.sessionId)
      .execute();
    expect(await refusal(await choosePassword(world.server, world.cookie))).toEqual(SIGN_IN_AGAIN);
    await signedIn(FIRST_PASSWORD_SIGN_IN_MINUTES - 3);
    expect((await choosePassword(world.server, world.cookie)).status).toBe(204);
  });

  test('a session handed to the application carries the sign-in it came from, and is asked as well', async () => {
    const world = await signedInBy(await madeBy('github'), 'github');
    expect((await remove(world.server, world.cookie, 'github')).status).toBe(204);
    const verifier = randomBytes(32).toString('base64url');
    const { code } = await authorizeNative(db, systemClock, {
      userId: world.userId,
      sourceSessionId: world.sessionId,
      challenge: createHash('sha256').update(verifier).digest('base64url'),
    });
    const terms = { secret: TEST_AUTH_SECRET, sessionTtlDays: 30 };
    const handed = await exchangeNativeCode(db, systemClock, terms, { code, verifier });
    const cookie = `${SESSION_COOKIE}=${handed?.token ?? ''}`;
    expect((await call(world.server, 'GET', '/api/me', { cookie })).status).toBe(200);
    expect(await refusal(await choosePassword(world.server, cookie))).toEqual(SIGN_IN_AGAIN);
    expect(await hasPassword(world.userId)).toBe(false);
  });
});

/** Waits until as many connections as asked wait for a lock. */
const waiting = async (connections: number): Promise<void> => {
  const deadline = performance.now() + 5_000;
  for (;;) {
    const { rows } = await sql<{ waiting: number }>`
      select count(*)::int as waiting from pg_stat_activity
       where datname = current_database() and cardinality(pg_blocking_pids(pid)) > 0`.execute(db);
    if ((rows[0]?.waiting ?? 0) >= connections) return;
    if (performance.now() > deadline) throw new Error('nothing waited for the lock');
  }
};

/** Holds the person's row while the two are sent one after the other, so they go through it in that order. */
const inOrder = async (
  userId: string,
  first: () => Promise<Response>,
  second: () => Promise<Response>,
): Promise<readonly [Response, Response]> => {
  const sent: Promise<Response>[] = [];
  await db.transaction().execute(async (holding) => {
    await holding.selectFrom('users').select('id').where('id', '=', userId).forUpdate().execute();
    sent.push(first());
    await waiting(1);
    sent.push(second());
    await waiting(2);
  });
  const [one, other] = await Promise.all(sent);
  if (one === undefined || other === undefined) throw new Error('nothing was asked');
  return [one, other];
};

describe('integration: a removal beside something else at the same moment (D-507)', () => {
  test('two removals of the last two ways: one goes, one stays', async () => {
    const world = await aWorld({ linked: BOTH });
    const server = aServer(world.providers, { mails: false });
    const [first, second] = await inOrder(
      world.userId,
      async () => await remove(server, world.cookie, 'github'),
      async () => await remove(server, world.cookie, 'google'),
    );
    expect(first.status).toBe(204);
    expect(await refusal(second)).toEqual([409, 'LAST_WAY_IN']);
    expect(await linkedTo(world.userId)).toEqual(['google']);
  });

  test.each([
    {
      name: 'signed out',
      changed: async (tx: Executor, { sessionId }: World): Promise<unknown> =>
        await tx.deleteFrom('sessions').where('id', '=', sessionId).execute(),
      answer: [401, 'UNAUTHENTICATED'],
    },
    {
      name: 'suspended',
      changed: async (tx: Executor, { userId }: World): Promise<unknown> =>
        await tx
          .updateTable('users')
          .set({ suspended_at: new Date() })
          .where('id', '=', userId)
          .execute(),
      answer: [401, 'UNAUTHENTICATED'],
    },
    {
      name: 'given its second step',
      changed: async (tx: Executor, { userId }: World): Promise<unknown> =>
        await tx
          .updateTable('users')
          .set({ two_factor_enabled: true })
          .where('id', '=', userId)
          .execute(),
      answer: [400, 'VALIDATION_FAILED', 'code'],
    },
    {
      name: 'given another password',
      changed: async (tx: Executor, { userId }: World): Promise<unknown> =>
        await tx
          .updateTable('accounts')
          .set({ password: 'another hash' })
          .where('user_id', '=', userId)
          .where('provider_id', '=', 'credential')
          .execute(),
      answer: [400, 'VALIDATION_FAILED', 'password'],
    },
  ])(
    'an account $name while the removal waits is asked as it now stands, and keeps the provider',
    async ({ changed, answer }) => {
      const world = await aWorld({ password: true });
      let removal: Promise<Response> | undefined;
      await db.transaction().execute(async (tx) => {
        await tx
          .selectFrom('sessions')
          .select('id')
          .where('user_id', '=', world.userId)
          .forUpdate()
          .execute();
        removal = remove(world.server, world.cookie, 'github', { password: PASSWORD });
        await waiting(1);
        await changed(tx, world);
      });
      if (removal === undefined) throw new Error('nothing was asked');
      expect(await refusal(await removal)).toEqual([...answer]);
      expect(await linkedTo(world.userId)).toEqual(['github']);
      expect(await trailOf(world.userId)).toEqual([]);
    },
  );

  test('two removals with one code: one is done, and told once', async () => {
    const world = await withStep(await aWorld({ linked: BOTH, password: true }));
    const letters = world.server.mail.posted.length;
    const proof = { password: PASSWORD, code: unusedCode(world) };
    const [first, second] = await inOrder(
      world.userId,
      async () => await remove(world.server, world.cookie, 'github', proof),
      async () => await remove(world.server, world.cookie, 'google', proof),
    );
    expect(first.status).toBe(204);
    expect(await refusal(second)).toEqual([400, 'VALIDATION_FAILED', 'code']);
    expect(await linkedTo(world.userId)).toEqual(['google']);
    expect(world.server.mail.posted).toHaveLength(letters + 1);
  });

  test.each(BOTH)(
    'a sign-in with %s begun before the removal links nothing and signs nobody in; one begun after does',
    async (provider) => {
      const world = await aWorld({ linked: [provider] });
      const started = await start(world.server, world.providers, provider);
      expect((await remove(world.server, world.cookie, provider)).status).toBe(204);
      const answered = await finish(world.server, provider, started);
      expect(answered.headers.get('location')).toBe(`${ORIGIN}/sign-in?error=expired`);
      expect(cookieOf(answered)).toBeUndefined();
      expect(await linkedTo(world.userId)).toEqual([]);
      expect(await sessionsOf(world.userId)).toEqual([world.sessionId]);

      expect(
        cookieOf(await roundTripAfterwards(world.server, world.providers, provider)),
      ).toBeDefined();
      expect(await linkedTo(world.userId)).toEqual([provider]);
    },
  );

  test.each(BOTH)(
    'a sign-in with %s begun in the millisecond of the removal links nothing; one begun in the next does',
    async (provider) => {
      const world = await aWorld({ linked: [provider] });
      const moment = now() + 1;
      const signIn = async (): Promise<Response> =>
        await roundTrip(world.server, world.providers, provider);
      try {
        setSystemTime(moment);
        expect((await remove(world.server, world.cookie, provider)).status).toBe(204);
        const answered = await signIn();
        expect(answered.headers.get('location')).toBe(`${ORIGIN}/sign-in?error=expired`);
        expect(cookieOf(answered)).toBeUndefined();
        expect(await linkedTo(world.userId)).toEqual([]);

        setSystemTime(moment + 1);
        expect(cookieOf(await signIn())).toBeDefined();
        expect(await linkedTo(world.userId)).toEqual([provider]);
      } finally {
        setSystemTime();
      }
    },
  );

  test.each(BOTH)(
    'with the second step on, a sign-in with %s begun before the removal is not asked for its code',
    async (provider) => {
      const world = await withStep(await aWorld({ linked: [provider], password: true }));
      const started = await start(world.server, world.providers, provider);
      const proof = { password: PASSWORD, code: unusedCode(world) };
      expect((await remove(world.server, world.cookie, provider, proof)).status).toBe(204);
      const answered = await finish(world.server, provider, started);
      expect(answered.headers.get('location')).toBe(`${ORIGIN}/sign-in?error=expired`);
      expect(cookieOf(answered, TWO_FACTOR_COOKIE)).toBeUndefined();
      expect(await linkedTo(world.userId)).toEqual([]);
    },
  );

  test('a first password sent beside the removal finds the provider, or is asked for a new sign-in', async () => {
    const removing = async ({ server, cookie }: World): Promise<Response> =>
      await remove(server, cookie, 'github');
    const choosing = async ({ server, cookie }: World): Promise<Response> =>
      await choosePassword(server, cookie);

    const removedFirst = await aWorld();
    const [removed, asked] = await inOrder(
      removedFirst.userId,
      async () => await removing(removedFirst),
      async () => await choosing(removedFirst),
    );
    expect(removed.status).toBe(204);
    expect(await refusal(asked)).toEqual(SIGN_IN_AGAIN);
    expect(await hasPassword(removedFirst.userId)).toBe(false);

    // Chosen first, the removal is asked for the password it did not have to send before.
    const chosenFirst = await aWorld();
    const [chosen, refused] = await inOrder(
      chosenFirst.userId,
      async () => await choosing(chosenFirst),
      async () => await removing(chosenFirst),
    );
    expect(chosen.status).toBe(204);
    expect(await refusal(refused)).toEqual([400, 'VALIDATION_FAILED', 'password']);
    expect(await linkedTo(chosenFirst.userId)).toEqual(['github']);
  });

  test.each(BOTH)('a sign-in with %s that ends first is ended by the removal', async (provider) => {
    const world = await aWorld({ linked: [provider] });
    const started = await start(world.server, world.providers, provider);
    const [, removed] = await inOrder(
      world.userId,
      async () => await finish(world.server, provider, started),
      async () => await remove(world.server, world.cookie, provider),
    );
    expect(removed.status).toBe(204);
    expect(await linkedTo(world.userId)).toEqual([]);
    expect(await sessionsOf(world.userId)).toEqual([world.sessionId]);
  });

  test.each(BOTH)(
    'a sign-in with %s that ends after the removal makes no session',
    async (provider) => {
      const world = await aWorld({ linked: [provider] });
      const started = await start(world.server, world.providers, provider);
      const [removed, answered] = await inOrder(
        world.userId,
        async () => await remove(world.server, world.cookie, provider),
        async () => await finish(world.server, provider, started),
      );
      expect(removed.status).toBe(204);
      expect(answered.headers.get('location')).toBe(`${ORIGIN}/sign-in?error=expired`);
      expect(cookieOf(answered)).toBeUndefined();
      expect(await linkedTo(world.userId)).toEqual([]);
      expect(await sessionsOf(world.userId)).toEqual([world.sessionId]);
      expect(await personOf(world.userId)).toMatchObject({ github_id: null, github_login: null });
    },
  );

  test('an identity of the provider that waits for its code is forgotten; another provider’s goes on', async () => {
    const world = await withStep(await aWorld({ linked: [], password: true }));
    // Another Google account that vouches for the same address: it, and GitHub, wait for the account's code.
    const second = {
      ...world.providers,
      google: await aGoogleStub({
        sub: `g-${crypto.randomUUID()}`,
        email: world.email,
        hd: DOMAIN,
      }),
    };
    const elsewhere = aServer(second);
    const challengeOf = async (
      server: Server,
      providers: Providers,
      provider: Removable,
    ): Promise<string> => {
      const answered = await roundTrip(server, providers, provider);
      expect(answered.headers.get('location')).toBe(`${ORIGIN}${firstLinkHref(provider)}`);
      return cookieOf(answered, TWO_FACTOR_COOKIE) ?? '';
    };
    const confirm = async (cookie: string, linking: Removable, code = ''): Promise<Response> =>
      await call(world.server, 'POST', '/auth/two-factor/verify-backup-code', {
        cookie,
        body: { code, linking },
      });
    const google = await challengeOf(elsewhere, second, 'google');
    const github = await challengeOf(elsewhere, second, 'github');
    const [linking, removing = '', last] = world.backupCodes;
    // The account's own Google is linked meanwhile, and then removed.
    const own = await challengeOf(world.server, world.providers, 'google');
    expect((await confirm(own, 'google', linking)).status).toBe(200);
    expect(await linkedTo(world.userId)).toEqual(['google']);
    const proof = { password: PASSWORD, code: removing };
    expect((await remove(world.server, world.cookie, 'google', proof)).status).toBe(204);

    expect((await confirm(google, 'google', last)).status).toBe(401);
    expect(await linkedTo(world.userId)).toEqual([]);
    expect((await confirm(github, 'github', last)).status).toBe(200);
    expect(await linkedTo(world.userId)).toEqual(['github']);
  });
});
