/**
 * The first link of an outside identity to an account whose two-step verification is on (D-506), through the real
 * application: GitHub, Google and single sign-on each vouch for the account's address, and nothing is linked and nobody
 * signed in until the account's own code is right. Whatever changed in between, whatever the page said, and whichever
 * way the identity came, a refusal leaves the account as it was.
 *
 * On a database of its own: the library commits through its own connection, and two codes at once meet at real locks.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { isAPIError } from 'better-auth/api';
import { hashPassword, makeSignature } from 'better-auth/crypto';
import {
  cloneIntegrationDatabase,
  createDatabase,
  sql,
  type ClonedDatabase,
  type Executor,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
} from '@purlay/db';
import { firstLinkHref, type LinkedProvider } from '@purlay/types';
import { createHmac } from 'node:crypto';
import { SESSION_COOKIE, TWO_FACTOR_COOKIE } from '../../platform/cookies';
import { systemClock } from '../../platform/clock';
import type { GithubFetch } from '../../modules/auth/better-auth';
import { firstLinks, PROVIDER_CALLBACK } from '../../modules/auth/first-link';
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
  mergedCookies,
  signInWithGitHub,
  returnFromGitHub,
  startGitHubSignIn,
  type GitHubPerson,
  type GitHubStub,
} from '../../testing/github-sign-in';
import { GITHUB_STUB_CREDENTIALS } from '../../testing/github-stub';
import { aGoogleStub, signInWithGoogle } from '../../testing/google-sign-in';
import { returnFromOidc, startOidcSignIn } from '../../testing/oidc-sign-in';
import { anOidcStub, OIDC_STUB_CREDENTIALS, type OidcStub } from '../../testing/oidc-stub';
import { aSignedInUser, aTestAuth, TEST_AUTH_SECRET } from '../../testing/signed-in';
import { aWrongCode, codeAt, withDistinctCodes } from '../../testing/totp';
import { aUniqueSlug, aUserRow, type TestUser } from '../../testing/users';
import { createApp, type HttpApplication } from './app';

const ORIGIN = 'https://purlay.test';
const PASSWORD = 'analytical engine 1843';
const VERIFY_APP = '/auth/two-factor/verify-totp';
const VERIFY_BACKUP = '/auth/two-factor/verify-backup-code';
const PROVIDERS = ['github', 'google', 'oidc'] as const;
/** The domain of every test user's address, which a Google Workspace account of it vouches for. */
const DOMAIN = 'example.test';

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
  readonly person: GitHubPerson;
  readonly github: GitHubStub;
  readonly google: OidcStub;
  readonly oidc: OidcStub;
}

/** The three providers, each vouching for the one address. */
const providersFor = async (email: string): Promise<Providers> => {
  const person = aGitHubPerson(undefined, { email });
  return {
    person,
    github: aGitHubFor(person),
    google: await aGoogleStub({ sub: `g-${crypto.randomUUID()}`, email, hd: DOMAIN }),
    oidc: await anOidcStub({ sub: `o-${crypto.randomUUID()}`, email }),
  };
};

const reaching =
  ({ github, google, oidc }: Providers): GithubFetch =>
  async (url, init) => {
    if (url.startsWith(google.issuer())) return await google.fetch(url, init);
    return url.startsWith(oidc.issuer())
      ? await oidc.fetch(url, init)
      : await github.fetch(url, init);
  };

interface Server {
  readonly app: HttpApplication;
  readonly mail: ReturnType<typeof aRecordingOutbox>;
}

const aServer = (
  providers: Providers,
  {
    database = db,
    without,
    relay = true,
  }: {
    readonly database?: Executor;
    readonly without?: LinkedProvider;
    readonly relay?: boolean;
  } = {},
): Server => {
  const mail = aRecordingOutbox();
  const { log } = aRecordingLogger();
  const auth = aTestAuth(database, {
    baseUrl: ORIGIN,
    log,
    mailer: relay ? mail : undefined,
    fetch: reaching(providers),
    settings: {
      github: without === 'github' ? undefined : GITHUB_STUB_CREDENTIALS,
      google: without === 'google' ? undefined : OIDC_STUB_CREDENTIALS,
      oidc:
        without === 'oidc'
          ? undefined
          : { issuer: providers.oidc.issuer(), ...OIDC_STUB_CREDENTIALS, name: undefined },
      signUp: 'open',
    },
  });
  // Behind a proxy, so each request names its client: the library's own limit is three codes in ten seconds.
  const config = testConfig({ APP_URL: ORIGIN, TRUST_PROXY: true });
  return {
    app: createApp(testDependencies({ database, config, auth, log, clock: systemClock })),
    mail,
  };
};

let clientCounter = 0;
const aClient = (): string => {
  clientCounter += 1;
  return `203.0.${String(Math.floor(clientCounter / 250))}.${String((clientCounter % 250) + 1)}`;
};

const post = async (
  server: Server,
  path: string,
  body: unknown,
  cookie?: string,
): Promise<Response> =>
  await server.app.handle(
    new Request(`${ORIGIN}${path}`, {
      method: 'POST',
      headers: {
        origin: ORIGIN,
        'content-type': 'application/json',
        'x-forwarded-for': aClient(),
        ...(cookie === undefined ? {} : { cookie }),
      },
      body: JSON.stringify(body),
    }),
  );

const waitingLink = async (server: Server, cookie?: string): Promise<Response> =>
  await server.app.handle(
    new Request(`${ORIGIN}/auth/first-link`, {
      headers: { 'x-forwarded-for': aClient(), ...(cookie === undefined ? {} : { cookie }) },
    }),
  );

const cookieOf = (response: Response, name: string): string | undefined =>
  cookiesFrom(response)
    .split('; ')
    .find((pair) => pair.startsWith(`${name}=`));

const codeOf = async (response: Response): Promise<unknown> => {
  const body = (await response.clone().json()) as { code?: unknown; error?: { code?: unknown } };
  return body.code ?? body.error?.code;
};

interface World {
  readonly server: Server;
  readonly providers: Providers;
  readonly user: TestUser;
  /** The session the account was enrolled on. */
  readonly cookie: string;
  readonly key: Buffer;
  readonly backupCodes: readonly string[];
}

const aProvenAccount = async (name: string): Promise<TestUser> => {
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

/** An account with a password and its second step on, the three providers vouching for its address. */
const aWorld = async (
  name: string,
  options: { readonly database?: Executor; readonly relay?: boolean } = {},
): Promise<World> => {
  const user = await aProvenAccount(name);
  const providers = await providersFor(user.email);
  const server = aServer(providers, options);
  const signedIn = await post(server, '/auth/sign-in/email', {
    email: user.email,
    password: PASSWORD,
  });
  const cookie = cookieOf(signedIn, SESSION_COOKIE) ?? '';
  const { key, backupCodes } = await withDistinctCodes(async () => {
    const begun = await post(server, '/auth/two-factor/enable', { password: PASSWORD }, cookie);
    return (await begun.json()) as { totpURI: string; backupCodes: string[] };
  }, now());
  expect((await post(server, VERIFY_APP, { code: codeAt(key, now()) }, cookie)).status).toBe(200);
  return { server, providers, user, cookie, key, backupCodes };
};

/** The app's code of the next period: accepted already, and not the one that turned the step on. */
const unusedCode = (world: World): string => codeAt(world.key, now(), 1);

const roundTrip = async (
  world: Pick<World, 'server' | 'providers'>,
  provider: LinkedProvider,
  cookie = '',
): Promise<Response> => {
  const { app } = world.server;
  const { github, google, oidc } = world.providers;
  if (provider === 'google') return await signInWithGoogle(app, ORIGIN, google, cookie);
  return provider === 'github'
    ? await returnFromGitHub(app, ORIGIN, await startGitHubSignIn(app, ORIGIN, github, cookie))
    : await returnFromOidc(app, ORIGIN, await startOidcSignIn(app, ORIGIN, oidc, cookie));
};

const accountIdOf = ({ person, google, oidc }: Providers, provider: LinkedProvider): string => {
  if (provider === 'github') return String(person.id);
  return provider === 'google' ? google.person.sub : `${oidc.issuer()}|${oidc.person.sub}`;
};

/** The callback answered, the code asked for: the challenge's cookie, and nobody signed in. */
const asked = async (
  world: Pick<World, 'server' | 'providers'>,
  provider: LinkedProvider,
  cookie = '',
): Promise<string> => {
  const answered = await roundTrip(world, provider, cookie);
  expect(answered.status).toBe(302);
  expect(answered.headers.get('location')).toBe(`${ORIGIN}${firstLinkHref(provider)}`);
  expect(cookieOf(answered, SESSION_COOKIE)).toBeUndefined();
  const challenge = cookieOf(answered, TWO_FACTOR_COOKIE);
  if (challenge === undefined) throw new Error('no challenge cookie');
  return challenge;
};

/** Everything of the account a link could change. */
const stateOf = async (userId: string): Promise<unknown> => ({
  user: await db
    .selectFrom('users')
    .select(['github_id', 'github_login', 'github_connected_at', 'avatar_url', 'display_name'])
    .where('id', '=', userId)
    .executeTakeFirstOrThrow(),
  accounts: await db
    .selectFrom('accounts')
    .select(['id', 'provider_id', 'account_id', 'password'])
    .where('user_id', '=', userId)
    .orderBy('id')
    .execute(),
  sessions: await db
    .selectFrom('sessions')
    .select('id')
    .where('user_id', '=', userId)
    .orderBy('id')
    .execute(),
  audit: await db
    .selectFrom('server_audit_log')
    .select('id')
    .where('target_user_id', '=', userId)
    .execute(),
});

const linkedProviders = async (userId: string): Promise<string[]> =>
  (
    await db
      .selectFrom('accounts')
      .select('provider_id')
      .where('user_id', '=', userId)
      .orderBy('provider_id')
      .execute()
  ).map((row) => row.provider_id);

const expectOver = async (response: Response): Promise<void> => {
  expect([response.status, await codeOf(response)]).toEqual([401, 'INVALID_TWO_FACTOR_COOKIE']);
  expect(cookieOf(response, SESSION_COOKIE)).toBeUndefined();
};

const lettersTo = (world: World): readonly { readonly subject: string; readonly text: string }[] =>
  world.server.mail.posted.filter((letter) => letter.to === world.user.email);

for (const provider of PROVIDERS) {
  describe(`integration: ${provider} is linked to an account with the step on by its code (D-506)`, () => {
    test('nothing is linked at the callback; the right code links it and signs in; the next sign-in asks for none', async () => {
      const world = await aWorld(`fl-${provider}`);
      const { userId } = world.user;
      const before = await stateOf(userId);
      const challenge = await asked(world, provider);
      expect(await stateOf(userId)).toEqual(before);

      const shown = await waitingLink(world.server, challenge);
      expect(shown.headers.get('cache-control')).toBe('no-store');
      const name = provider === 'github' ? world.providers.person.login : world.user.email;
      expect(await shown.json()).toEqual({ link: { provider, name } });

      const letters = lettersTo(world).length;
      const through = await post(
        world.server,
        VERIFY_APP,
        { code: unusedCode(world), linking: provider },
        challenge,
      );
      expect(through.status).toBe(200);
      const session = cookieOf(through, SESSION_COOKIE);
      expect(session).toBeDefined();
      const linked = await db
        .selectFrom('accounts')
        .selectAll()
        .where('user_id', '=', userId)
        .where('provider_id', '=', provider)
        .executeTakeFirstOrThrow();
      expect(linked.account_id).toBe(accountIdOf(world.providers, provider));
      expect([linked.access_token, linked.id_token, linked.refresh_token]).toEqual([
        null,
        null,
        null,
      ]);
      // Single sign-on takes the password with it (D-481 §3), and only now.
      expect((await linkedProviders(userId)).includes('credential')).toBe(provider !== 'oidc');
      const evidence = await db
        .selectFrom('session_authentication_evidence')
        .select(['method', 'global_mfa_method'])
        .where('user_id', '=', userId)
        .where('method', 'in', ['github', 'google', 'server_oidc'])
        .execute();
      expect(evidence).toEqual([
        { method: provider === 'oidc' ? 'server_oidc' : provider, global_mfa_method: 'totp' },
      ]);
      expect(
        await db
          .selectFrom('server_audit_log')
          .select(['action', 'actor_user_id'])
          .where('target_user_id', '=', userId)
          .execute(),
      ).toEqual([{ action: 'account.identity_linked', actor_user_id: userId }]);
      const letter = lettersTo(world)[letters];
      expect(lettersTo(world)).toHaveLength(letters + 1);
      expect(letter?.subject).toContain('now signs in to your Purlay account');
      expect(letter?.text).toContain(name);
      expect((letter?.text ?? '').includes('password no longer signs in')).toBe(
        provider === 'oidc',
      );

      const again = await roundTrip(world, provider);
      expect(again.headers.get('location')).toBe(ORIGIN);
      expect(cookieOf(again, SESSION_COOKIE)).toBeDefined();
      expect(await (await waitingLink(world.server, challenge)).json()).toEqual({ link: null });
    });

    test('a backup code links it too; a wrong code links nothing and leaves the challenge for the right one', async () => {
      const world = await aWorld(`fl-b-${provider}`);
      const before = await stateOf(world.user.userId);
      const challenge = await asked(world, provider);
      const wrong = await post(
        world.server,
        VERIFY_APP,
        { code: aWrongCode(world.key, now()), linking: provider },
        challenge,
      );
      expect([wrong.status, await codeOf(wrong)]).toEqual([401, 'INVALID_CODE']);
      expect(await stateOf(world.user.userId)).toEqual(before);
      const through = await post(
        world.server,
        VERIFY_BACKUP,
        { code: world.backupCodes[0], linking: provider },
        challenge,
      );
      expect(cookieOf(through, SESSION_COOKIE)).toBeDefined();
      expect(await linkedProviders(world.user.userId)).toContain(provider);
    });

    test('a password chosen anew before the code: the person starts again, and nothing is linked', async () => {
      const world = await aWorld(`fl-pw-${provider}`);
      const challenge = await asked(world, provider);
      const changed = await post(
        world.server,
        '/auth/change-password',
        { currentPassword: PASSWORD, newPassword: 'a brand new passphrase 9' },
        world.cookie,
      );
      expect(changed.status).toBe(200);
      const before = await stateOf(world.user.userId);
      await expectOver(
        await post(
          world.server,
          VERIFY_APP,
          { code: unusedCode(world), linking: provider },
          challenge,
        ),
      );
      expect(await stateOf(world.user.userId)).toEqual(before);
    });

    test('a provider no longer connected by the time of the code links nothing', async () => {
      const world = await aWorld(`fl-gone-${provider}`);
      const challenge = await asked(world, provider);
      const before = await stateOf(world.user.userId);
      const later = aServer(world.providers, { without: provider });
      await expectOver(
        await post(later, VERIFY_APP, { code: unusedCode(world), linking: provider }, challenge),
      );
      expect(await stateOf(world.user.userId)).toEqual(before);
    });

    test('an account without the step, and a new one, are linked as they were', async () => {
      const user = await aProvenAccount(`fl-off-${provider}`);
      const providers = await providersFor(user.email);
      const answered = await roundTrip({ server: aServer(providers), providers }, provider);
      expect(answered.headers.get('location')).toBe(ORIGIN);
      expect(await linkedProviders(user.userId)).toContain(provider);
      const nobody = await providersFor(`new-${crypto.randomUUID()}@${DOMAIN}`);
      const made = await roundTrip({ server: aServer(nobody), providers: nobody }, provider);
      expect(cookieOf(made, SESSION_COOKIE)).toBeDefined();
    });
  });
}

describe('integration: what the page said and what waits are one thing (D-506)', () => {
  for (const [what, said] of [
    ['nothing', undefined],
    ['another provider', 'google'],
    ['a word that is none', 'gitlab'],
    ['no text', { provider: 'github' }],
  ] as const) {
    test(`a code sent for ${what} while GitHub waits links nothing and signs nobody in; the challenge is spent`, async () => {
      const world = await aWorld('fl-said');
      const challenge = await asked(world, 'github');
      const before = await stateOf(world.user.userId);
      const code = unusedCode(world);
      await expectOver(
        await post(
          world.server,
          VERIFY_APP,
          said === undefined ? { code } : { code, linking: said },
          challenge,
        ),
      );
      await expectOver(
        await post(
          world.server,
          VERIFY_BACKUP,
          { code: world.backupCodes[0], linking: 'github' },
          challenge,
        ),
      );
      expect(await stateOf(world.user.userId)).toEqual(before);
    });
  }

  test('a code said to link GitHub after a password signs nobody in', async () => {
    const world = await aWorld('fl-pass');
    const before = await stateOf(world.user.userId);
    const password = await post(world.server, '/auth/sign-in/email', {
      email: world.user.email,
      password: PASSWORD,
    });
    const challenge = cookieOf(password, TWO_FACTOR_COOKIE);
    expect(await (await waitingLink(world.server, challenge)).json()).toEqual({ link: null });
    await expectOver(
      await post(
        world.server,
        VERIFY_APP,
        { code: unusedCode(world), linking: 'github' },
        challenge,
      ),
    );
    expect(await stateOf(world.user.userId)).toEqual(before);
  });

  describe('a right code that is refused is used all the same', () => {
    const viaPassword = async (server: Server, user: TestUser): Promise<string | undefined> =>
      cookieOf(
        await post(server, '/auth/sign-in/email', { email: user.email, password: PASSWORD }),
        TWO_FACTOR_COOKIE,
      );
    const refusals: readonly (readonly [
      string,
      (world: World, path: string, code: string | undefined) => Promise<Response>,
    ])[] = [
      [
        'its page showed another provider',
        async (world, path, code): Promise<Response> =>
          await post(world.server, path, { code, linking: 'google' }, await asked(world, 'github')),
      ],
      [
        'its page showed a provider and a password was given',
        async (world, path, code): Promise<Response> =>
          await post(
            world.server,
            path,
            { code, linking: 'github' },
            await viaPassword(world.server, world.user),
          ),
      ],
      [
        'the identity may not be linked any more',
        async (world, path, code): Promise<Response> =>
          await post(
            aServer(world.providers, { without: 'github' }),
            path,
            { code, linking: 'github' },
            await asked(world, 'github'),
          ),
      ],
    ];
    test.each(refusals)('%s', async (_what, refusedWith) => {
      const world = await aWorld('fl-used');
      const appCode = unusedCode(world);
      for (const [path, code, wrong] of [
        [VERIFY_APP, appCode, 'INVALID_CODE'],
        [VERIFY_BACKUP, world.backupCodes[0], 'INVALID_BACKUP_CODE'],
      ] as const) {
        await expectOver(await refusedWith(world, path, code));
        const again = await post(
          world.server,
          path,
          { code },
          await viaPassword(world.server, world.user),
        );
        expect([again.status, await codeOf(again)]).toEqual([401, wrong]);
      }
    });
  });

  test('sent on an open session it links nothing', async () => {
    const world = await aWorld('fl-open');
    const challenge = await asked(world, 'github');
    const before = await stateOf(world.user.userId);
    await expectOver(
      await post(
        world.server,
        VERIFY_APP,
        { code: unusedCode(world), linking: 'github' },
        mergedCookies(world.cookie, challenge),
      ),
    );
    expect(await stateOf(world.user.userId)).toEqual(before);
  });

  test('the older of two round trips is over: the last challenge is the browser’s', async () => {
    const world = await aWorld('fl-tabs');
    const first = await asked(world, 'github');
    const second = await asked(world, 'google', first);
    // The older tab's page says GitHub; the cookie is the newer tab's.
    await expectOver(
      await post(
        world.server,
        VERIFY_APP,
        { code: unusedCode(world), linking: 'github' },
        mergedCookies(first, second),
      ),
    );
    expect(await linkedProviders(world.user.userId)).toEqual(['credential']);
  });

  test('the page is told of nothing without this browser’s own challenge', async () => {
    const world = await aWorld('fl-forged');
    const challenge = await asked(world, 'github');
    expect(await (await waitingLink(world.server)).json()).toEqual({ link: null });
    const forged = `${challenge.slice(0, -6)}AAAA%3D`;
    expect(await (await waitingLink(world.server, forged)).json()).toEqual({ link: null });
  });
});

describe('integration: the account is read again with the code (D-506)', () => {
  const setUser = async (
    userId: string,
    values: Partial<{
      email: string;
      email_verified: boolean;
      suspended_at: Date;
      two_factor_enabled: boolean;
      github_id: string;
    }>,
  ): Promise<void> => {
    await db.updateTable('users').set(values).where('id', '=', userId).execute();
  };
  const changes: readonly (readonly [string, LinkedProvider, (world: World) => Promise<void>])[] = [
    [
      'its address changed',
      'google',
      async ({ user }): Promise<void> => {
        await setUser(user.userId, { email: `moved-${crypto.randomUUID()}@${DOMAIN}` });
      },
    ],
    [
      'its address is no longer proven',
      'github',
      async ({ user }): Promise<void> => {
        await setUser(user.userId, { email_verified: false });
      },
    ],
    [
      'it was suspended',
      'oidc',
      async ({ user }): Promise<void> => {
        await setUser(user.userId, { suspended_at: systemClock.now() });
      },
    ],
    [
      'its step was turned off',
      'github',
      async ({ user }): Promise<void> => {
        await setUser(user.userId, { two_factor_enabled: false });
      },
    ],
    [
      'another GitHub account was joined to it',
      'github',
      async ({ user }): Promise<void> => {
        await setUser(user.userId, { github_id: String(Math.floor(Math.random() * 1e9)) });
      },
    ],
    [
      'single sign-on was linked to it',
      'google',
      async ({ user }): Promise<void> => {
        await db
          .insertInto('accounts')
          .values({
            user_id: user.userId,
            provider_id: 'oidc',
            account_id: `x|${crypto.randomUUID()}`,
          })
          .execute();
      },
    ],
    [
      'the identity became somebody else’s',
      'github',
      async ({ providers }): Promise<void> => {
        const other = await aUserRow(db, 'fl-holder');
        await db
          .insertInto('accounts')
          .values({
            user_id: other.userId,
            provider_id: 'github',
            account_id: accountIdOf(providers, 'github'),
          })
          .execute();
      },
    ],
    [
      'its GitHub id came to stand on another account',
      'github',
      async ({ providers }): Promise<void> => {
        const other = await aUserRow(db, 'fl-column');
        await setUser(other.userId, { github_id: accountIdOf(providers, 'github') });
      },
    ],
  ];
  test.each(changes)('%s: nothing is linked', async (_what, provider, change) => {
    const world = await aWorld('fl-change');
    const challenge = await asked(world, provider);
    await change(world);
    const before = await stateOf(world.user.userId);
    await expectOver(
      await post(
        world.server,
        VERIFY_APP,
        { code: unusedCode(world), linking: provider },
        challenge,
      ),
    );
    expect(await stateOf(world.user.userId)).toEqual(before);
  });

  test('an identity the account may not have is refused at the callback, before any code', async () => {
    const world = await aWorld('fl-conflict');
    await setUser(world.user.userId, { github_id: '42' });
    const refused = await roundTrip(world, 'github');
    expect(refused.headers.get('location')).toBe(`${ORIGIN}/sign-in?error=failed`);
    expect(cookieOf(refused, TWO_FACTOR_COOKIE)).toBeUndefined();
  });

  test('so is a GitHub account whose id another account holds, with no identity row of its own', async () => {
    const world = await aWorld('fl-held');
    const other = await aUserRow(db, 'fl-held-by');
    await setUser(other.userId, { github_id: accountIdOf(world.providers, 'github') });
    const refused = await roundTrip(world, 'github');
    expect(refused.headers.get('location')).toBe(`${ORIGIN}/sign-in?error=failed`);
    expect(cookieOf(refused, TWO_FACTOR_COOKIE)).toBeUndefined();
  });
});

describe('integration: a first link has no other way in (D-506)', () => {
  test.each(PROVIDERS)('a %s token posted to the sign-in signs nobody in', async (provider) => {
    const world = await aWorld('fl-token');
    const before = await stateOf(world.user.userId);
    const nonce = 'n'.repeat(32);
    const token = provider === 'github' ? 'gho_token' : await world.providers[provider].mint(nonce);
    const posted = await post(world.server, '/auth/sign-in/social', {
      provider,
      idToken: { token, nonce, accessToken: token },
    });
    expect([posted.status, await codeOf(posted)]).toEqual([404, 'ID_TOKEN_NOT_SUPPORTED']);
    expect(posted.headers.getSetCookie()).toEqual([]);
    expect(await stateOf(world.user.userId)).toEqual(before);
  });

  test('an identity that comes by any path but the callback is refused where its row is made', async () => {
    const world = await aWorld('fl-path');
    const links = firstLinks({
      clock: systemClock,
      connected: () => true,
      stateExpiresAt: () => Promise.resolve(undefined),
    });
    const account = {
      userId: world.user.userId,
      providerId: 'google',
      accountId: accountIdOf(world.providers, 'google'),
    };
    const refusalAt = async (path: string | undefined): Promise<unknown> =>
      await links.waiting(db, account, path, undefined).then(
        (link) => link?.provider,
        (error: unknown) => (isAPIError(error) ? error.body?.code : error),
      );
    expect(await refusalAt('/sign-in/social')).toBe('second_step_required');
    expect(await refusalAt(undefined)).toBe('second_step_required');
    expect(await refusalAt(PROVIDER_CALLBACK)).toBe('google');
  });

  test('a browser said to be remembered is asked all the same', async () => {
    const world = await aWorld('fl-trust');
    const { userId } = world.user;
    const identifier = `trust-device-${crypto.randomUUID()}`;
    await db
      .insertInto('verifications')
      .values({
        id: crypto.randomUUID(),
        identifier,
        value: userId,
        expires_at: new Date(now() + 60_000),
      })
      .execute();
    const token = createHmac('sha256', TEST_AUTH_SECRET)
      .update(`${userId}!${identifier}`)
      .digest('base64url');
    const value = `${token}!${identifier}`;
    const genuine = encodeURIComponent(`${value}.${await makeSignature(value, TEST_AUTH_SECRET)}`);
    for (const trust of [genuine, 'forged.value']) {
      await asked(world, 'github', `better-auth.trust_device=${trust}`);
    }
    expect(await linkedProviders(userId)).toEqual(['credential']);
  });

  test('a browser signed in as somebody else asks for this person’s code, and leaves theirs alone', async () => {
    const world = await aWorld('fl-other');
    const other = await aSignedInUser(db, systemClock, 'fl-somebody');
    const answered = await roundTrip(world, 'github', other.cookie);
    expect(
      answered.headers
        .getSetCookie()
        .some((line) => line.startsWith(`${SESSION_COOKIE}=;`) && /Max-Age=0/i.test(line)),
    ).toBe(true);
    const through = await post(
      world.server,
      VERIFY_APP,
      { code: unusedCode(world), linking: 'github' },
      cookieOf(answered, TWO_FACTOR_COOKIE),
    );
    expect(through.status).toBe(200);
    expect(await linkedProviders(other.userId)).toEqual([]);
    expect(await linkedProviders(world.user.userId)).toEqual(['credential', 'github']);
  });
});

describe('integration: a challenge says by itself what it follows (D-506)', () => {
  test('a waiting identity’s challenge names no account: whoever reads it alone opens no session', async () => {
    const world = await aWorld('fl-nobody');
    const rows = async (): Promise<{ readonly identifier: string; readonly value: string }[]> =>
      await db
        .selectFrom('verifications')
        .select(['identifier', 'value'])
        .where('identifier', 'like', '%2fa%')
        .execute();
    const before = new Set((await rows()).map((row) => row.identifier));
    await asked(world, 'github');
    const made = (await rows()).filter((row) => !before.has(row.identifier));
    const challenge = made.find((row) => /^2fa-[A-Za-z0-9_-]{20}$/u.test(row.identifier));
    expect(challenge?.value).toMatch(/^[0-9a-f-]{36}$/u);
    expect(
      await db
        .selectFrom('users')
        .select('id')
        .where('id', '=', challenge?.value ?? '')
        .execute(),
    ).toEqual([]);
    // The person stands in one row, the identity's own.
    expect(
      made
        .filter((row) => row.value.includes(world.user.userId))
        .map((row) => row.identifier.split(':')[0]),
    ).toEqual(['native-primary-2fa']);
  });

  const forgets = async (userId: string): Promise<void> => {
    await sql`delete from verifications
      where identifier like 'native-primary-2fa:%' and value like ${`%${userId}%`}`.execute(db);
  };
  const viaPassword = async (world: World): Promise<string> =>
    cookieOf(
      await post(world.server, '/auth/sign-in/email', {
        email: world.user.email,
        password: PASSWORD,
      }),
      TWO_FACTOR_COOKIE,
    ) ?? '';
  const viaLink = async (world: World): Promise<string> => {
    await post(world.server, '/auth/email', { email: world.user.email, locale: 'en' });
    await world.server.app.settled();
    const token = /\/sign-in\/email#([0-9a-f]{64})/.exec(lettersTo(world).at(-1)?.text ?? '')?.[1];
    const spent = await post(world.server, '/auth/email/consume', { token });
    return cookieOf(spent, TWO_FACTOR_COOKIE) ?? '';
  };
  for (const [kind, challengeOf] of [
    ['a password', viaPassword],
    ['a mailed link', viaLink],
    ['GitHub', async (world: World): Promise<string> => await asked(world, 'github')],
  ] as const) {
    test(`after ${kind}, a right code whose first step is not on record signs nobody in`, async () => {
      const world = await aWorld('fl-forgot');
      const challenge = await challengeOf(world);
      expect(challenge).not.toBe('');
      await forgets(world.user.userId);
      const before = await stateOf(world.user.userId);
      await expectOver(
        await post(
          world.server,
          VERIFY_APP,
          { code: unusedCode(world), ...(kind === 'GitHub' ? { linking: 'github' } : {}) },
          challenge,
        ),
      );
      expect(await stateOf(world.user.userId)).toEqual(before);
    });
  }
});

describe('integration: the link and its session are one (D-506)', () => {
  test('two right codes at once link once and sign in once', async () => {
    const world = await aWorld('fl-race');
    const challenge = await asked(world, 'github');
    const answers = await Promise.all([
      post(world.server, VERIFY_APP, { code: unusedCode(world), linking: 'github' }, challenge),
      post(
        world.server,
        VERIFY_BACKUP,
        { code: world.backupCodes[0], linking: 'github' },
        challenge,
      ),
    ]);
    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 401]);
    expect(await linkedProviders(world.user.userId)).toEqual(['credential', 'github']);
  });

  test('one identity waiting for two accounts is linked to one of them', async () => {
    const first = await aWorld('fl-two-a');
    const second = await aWorld('fl-two-b');
    const waiting = await asked(first, 'github');
    const other: World = {
      ...second,
      providers: {
        ...second.providers,
        person: { ...second.providers.person, id: first.providers.person.id },
        github: aGitHubFor({ ...second.providers.person, id: first.providers.person.id }),
      },
    };
    const server = aServer(other.providers);
    const challenge = await asked({ server, providers: other.providers }, 'github');
    const answers = await Promise.all([
      post(first.server, VERIFY_APP, { code: unusedCode(first), linking: 'github' }, waiting),
      post(server, VERIFY_APP, { code: unusedCode(second), linking: 'github' }, challenge),
    ]);
    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 401]);
    const held = await db
      .selectFrom('accounts')
      .select('user_id')
      .where('provider_id', '=', 'github')
      .where('account_id', '=', String(first.providers.person.id))
      .execute();
    expect(held).toHaveLength(1);
  });

  test('a session that cannot be written takes the link back, and the same challenge works after', async () => {
    const world = await aWorld('fl-fault');
    const challenge = await asked(world, 'oidc');
    const before = await stateOf(world.user.userId);
    await sql`create function fl_fault() returns trigger language plpgsql as
      $$ begin raise exception 'injected session failure'; end $$`.execute(db);
    await sql`create trigger fl_fault before insert on sessions
      for each row execute function fl_fault()`.execute(db);
    const code = unusedCode(world);
    try {
      const failed = await post(world.server, VERIFY_APP, { code, linking: 'oidc' }, challenge);
      expect(failed.status).toBe(500);
    } finally {
      await sql`drop trigger fl_fault on sessions`.execute(db);
      await sql`drop function fl_fault()`.execute(db);
    }
    expect(await stateOf(world.user.userId)).toEqual(before);
    const through = await post(world.server, VERIFY_APP, { code, linking: 'oidc' }, challenge);
    expect(through.status).toBe(200);
    expect(await linkedProviders(world.user.userId)).toEqual(['oidc']);
  });

  test('without a relay it is linked and nothing is mailed', async () => {
    const world = await aWorld('fl-quiet', { relay: false });
    const challenge = await asked(world, 'github');
    const through = await post(
      world.server,
      VERIFY_APP,
      { code: unusedCode(world), linking: 'github' },
      challenge,
    );
    expect(through.status).toBe(200);
    expect(world.server.mail.posted).toEqual([]);
  });

  // One connection for all of them: a request that held it and asked for another would wait for itself. The accounts are
  // made on the shared pool, one after another: their passwords' hashes are no part of what is asked here, and on a busy
  // machine they outlasted the time a query waits for a connection.
  test('eight at once on a single connection are all answered', async () => {
    const database = createDatabase({
      connectionString: cloned.connectionString,
      poolSize: 1,
      connectionTimeoutMs: 20_000,
    });
    try {
      const worlds: World[] = [];
      for (let n = 0; n < 8; n += 1) {
        const world = await aWorld(`fl-pool-${String(n)}`);
        worlds.push({ ...world, server: aServer(world.providers, { database }) });
      }
      const challenges = await Promise.all(
        worlds.map(async (world, n) => await asked(world, PROVIDERS[n % 3] ?? 'github')),
      );
      const answers = await Promise.all(
        worlds.map(
          async (world, n) =>
            await post(
              world.server,
              VERIFY_APP,
              { code: unusedCode(world), linking: PROVIDERS[n % 3] ?? 'github' },
              challenges[n],
            ),
        ),
      );
      expect(answers.map((answer) => answer.status)).toEqual(worlds.map(() => 200));
    } finally {
      await database.destroy();
    }
  }, 30_000);
});

describe('integration: an invitation the browser holds goes with the code (D-506)', () => {
  test('the applicant is recorded when the code is right, not at the callback', async () => {
    const world = await aWorld('fl-invite');
    const owner = await aSignedInUser(db, systemClock, 'fl-owner');
    const created = await post(
      world.server,
      '/api/workspaces',
      { name: 'fl-ws', slug: aUniqueSlug('fl-ws') },
      owner.cookie,
    );
    const { id } = (await created.json()) as { id: string };
    await post(
      world.server,
      `/api/workspaces/${id}/invitations`,
      { emails: [world.user.email] },
      owner.cookie,
    );
    await world.server.app.settled();
    // The link the person was mailed: only that one says who the applicant is.
    const invited = lettersTo(world).findLast((letter) => letter.text.includes('/invite#'));
    const token = /\/invite#([0-9a-f]{64})/.exec(invited?.text ?? '')?.[1];
    const given = await post(world.server, '/api/invitations/passport', { token });
    expect(given.status).toBe(204);
    const passport = cookiesFrom(given);
    const applicants = async (): Promise<(string | null)[]> =>
      (
        await db
          .selectFrom('workspace_invitation_recipients')
          .select('applicant_user_id')
          .where('workspace_id', '=', id)
          .execute()
      ).map((row) => row.applicant_user_id);
    const challenge = await asked(world, 'github', passport);
    expect(await applicants()).toEqual([null]);
    const through = await post(
      world.server,
      VERIFY_APP,
      { code: unusedCode(world), linking: 'github' },
      mergedCookies(passport, challenge),
    );
    expect(through.status).toBe(200);
    expect(await applicants()).toEqual([world.user.userId]);
  });
});

describe('integration: GitHub’s own columns (D-506)', () => {
  test('the login and the time it was connected are written with the link; the person’s names stay', async () => {
    const world = await aWorld('fl-columns');
    const challenge = await asked(world, 'github');
    await post(world.server, VERIFY_APP, { code: unusedCode(world), linking: 'github' }, challenge);
    const user = await db
      .selectFrom('users')
      .select(['github_id', 'github_login', 'github_connected_at', 'username'])
      .where('id', '=', world.user.userId)
      .executeTakeFirstOrThrow();
    expect(user.github_id).toBe(String(world.providers.person.id));
    expect(user.github_login).toBe(world.providers.person.login);
    expect(user.github_connected_at).not.toBeNull();
    expect(user.username).toBe(world.user.username);
    const again = await signInWithGitHub(world.server.app, ORIGIN, world.providers.github);
    expect(again.headers.get('location')).toBe(ORIGIN);
  });
});
