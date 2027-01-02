/**
 * Every writer of what a person signs in with, beside the two acts that end it all: erasing the account and spending a
 * password reset (#2600). On a cloned database with real connections, in both orders, each held in place by a row lock of
 * the test's own (`BARRIERS`), never by the clock. Whoever comes second waits and answers what is true by then: nobody is
 * a deadlock's victim, which would answer 500 or be told to the log alone, and an erased account keeps nothing.
 *
 * The order they share is written in `modules/auth/person-locks.ts`. A new writer is one more line of `WRITERS`, and one
 * that is not there is noticed: every statement that writes a session, a one-time row or a person is named by a line of it,
 * or by `ALONE` with why not. The ways in are driven beside a suspension too, which leaves no session either.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, mock, test } from 'bun:test';
import * as passwords from 'better-auth/crypto';
import {
  cloneIntegrationDatabase,
  createDatabase,
  sql,
  type ClonedDatabase,
  type Executor,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
} from '@purlay/db';
import {
  AUTH_BASE_PATH,
  messageId,
  PASSKEY_OPTIONS_ROUTE,
  PASSKEY_SIGN_IN_ROUTE,
} from '@purlay/types';
import { DAY_MS, systemClock } from '../../platform/clock';
import { tokenDigest } from '../../platform/tokens';
import { AppError } from '../../platform/errors';
import { DEVELOPMENT_ENCRYPTION_KEY } from '../../platform/config';
import { PASSKEY_COOKIE, SESSION_COOKIE, TWO_FACTOR_COOKIE } from '../../platform/cookies';
import { credentialCipher } from '../../platform/crypto';
import { keepAuthorization } from '../../modules/github/app';
import { authorizeNative, exchangeNativeCode } from '../../modules/auth/native-handoff';
import { passkeyAdditionIdentifier } from '../../modules/auth/held-passkeys';
import { ADMINISTRATOR_LINK_PREFIX, RESET_LINK_PREFIX } from '../../modules/auth/chosen-password';
import { sweepEmailSignIns } from '../../modules/jobs/jobs';
import { resetAdministratorPassword } from '../../modules/setup/reset-password';
import { issueAdminVerification, VerificationRefused } from '../../modules/setup/verification';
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
} from '../../testing/github-sign-in';
import { aGitHubStub, GITHUB_STUB_CREDENTIALS } from '../../testing/github-stub';
import { aGitHubAppStub, GITHUB_APP_STUB } from '../../testing/github-app-stub';
import { describeNeeding, testNeeding } from '../../testing/needs';
import { aHeldPasskey, aPasskeyRow } from '../../testing/passkeys';
import { aSoftwareAuthenticator } from '../../testing/software-authenticator';
import { aRoom } from '../../testing/rooms';
import { aSession, aTestAuth, TEST_AUTH_SECRET } from '../../testing/signed-in';
import { codeAt, keyOf, withDistinctCodes } from '../../testing/totp';
import { aKeptPassword, aUniqueSlug, aUserRow, type TestUser } from '../../testing/users';
import { createApp, type HttpApplication } from './app';

const ORIGIN = 'https://purlay.test';
const PASSWORD = 'analytical engine 1843';
const ANOTHER = 'difference engine 1822';

let cloned: ClonedDatabase;
let db: Executor;
/** The application's own pool: a sign-in with GitHub takes two connections, beside the barrier and the looking. */
let pool: ReturnType<typeof createDatabase>;
let app: HttpApplication;
const mail = aRecordingOutbox();
const { log, lines } = aRecordingLogger();
let github: GitHubStub;

/** The GitHub App as GitHub answers for it: one person, whose installations are made as a test needs them. */
const APP_PERSON = { id: 501, login: 'ada-dev' };
const REPOSITORY = { id: 77, fullName: 'acme/api', private: true };
const githubApp = aGitHubAppStub(APP_PERSON, { now: () => systemClock.now().getTime() });
const { appFetch } = aGitHubStub(
  { ...APP_PERSON, name: null, email: 'ada-dev@example.test' },
  {},
  undefined,
  { app: githubApp },
);

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
  db = cloned.db;
  pool = createDatabase({ connectionString: cloned.connectionString, poolSize: 10 });
  github = aGitHubFor(aGitHubPerson());
  const auth = aTestAuth(pool, {
    baseUrl: ORIGIN,
    log,
    mailer: mail,
    settings: {
      github: GITHUB_STUB_CREDENTIALS,
      oidc: undefined,
      google: undefined,
      signUp: 'invite-only',
    },
    fetch: async (...call) => await github.fetch(...call),
  });
  const config = testConfig({ APP_URL: ORIGIN, TRUST_PROXY: true });
  app = createApp(
    testDependencies({
      database: pool,
      auth,
      config,
      log,
      clock: systemClock,
      githubApp: () => GITHUB_APP_STUB,
      githubAppFetch: appFetch,
    }),
  );
}, CLONE_HOOK_MS);

afterAll(async () => {
  await pool.destroy();
  await cloned.drop();
}, DROP_HOOK_MS);

beforeEach(async () => {
  await sql`delete from rate_limits`.execute(db);
  lines.length = 0;
});

/** A client of its own for each request: the library lets one try three codes in ten seconds. */
let clients = 0;
const aClient = (): string => {
  clients += 1;
  return `203.0.${String(Math.floor(clients / 250))}.${String((clients % 250) + 1)}`;
};

const send = async (
  method: string,
  path: string,
  body: unknown,
  cookie = '',
): Promise<Response> => {
  const text = JSON.stringify(body);
  return await app.handle(
    new Request(`${ORIGIN}${path}`, {
      method,
      headers: {
        origin: ORIGIN,
        cookie,
        'x-forwarded-for': aClient(),
        'content-type': 'application/json',
        'content-length': String(Buffer.byteLength(text)),
      },
      body: text,
    }),
  );
};

const post = async (path: string, body: unknown, cookie = ''): Promise<Response> =>
  await send('POST', path, body, cookie);

const cookieOf = (response: Response, name: string): string =>
  cookiesFrom(response)
    .split('; ')
    .find((pair) => pair.startsWith(`${name}=`)) ?? '';

interface Device {
  readonly sessionId: string;
  readonly cookie: string;
}

const aDevice = async (userId: string): Promise<Device> => {
  const { token, sessionId } = await aSession(db, systemClock, userId);
  return { sessionId, cookie: `${SESSION_COOKIE}=${token}` };
};

/** Somebody signed in on three devices: the one that ends it all, and two others. */
interface Person extends TestUser {
  readonly ending: Device;
  readonly other: Device;
  readonly devices: readonly Device[];
}

/** Signed in on devices whose rows lie in the table in the reverse of the order of their ids: an unordered lock crosses. */
const devicesOf = async (userId: string): Promise<readonly Device[]> => {
  const devices: Device[] = [];
  while (devices.length < 3) {
    const made = await aDevice(userId);
    const last = devices.at(-1);
    if (last === undefined || made.sessionId < last.sessionId) devices.push(made);
    else await db.deleteFrom('sessions').where('id', '=', made.sessionId).execute();
    // Low ids leave no room below: begin again.
    if (devices.length < 3 && made.sessionId < '2') {
      await db.deleteFrom('sessions').where('user_id', '=', userId).execute();
      devices.length = 0;
    }
  }
  return devices;
};

/**
 * The library's own hash at its own cost, made once for each of the two passwords: the rows of the hundreds of people and the
 * hundreds of acts that choose a new one would each make it again, half the time these take. A writer hashes before it
 * takes a lock, and the barriers, not the time a hash takes, say who is first. Verifying is left alone: whoever signs in here
 * is weighed for real. No other file is given these.
 */
const library = { ...passwords };
const HASHES: ReadonlyMap<string, Promise<string>> = new Map(
  [PASSWORD, ANOTHER].map((password) => [password, library.hashPassword(password)]),
);
await mock.module('better-auth/crypto', () => ({
  ...library,
  hashPassword: async (password: string): Promise<string> =>
    await (HASHES.get(password) ?? library.hashPassword(password)),
}));

const aPerson = async ({ password = true, administers = false } = {}): Promise<Person> => {
  const user = await aUserRow(db, 'ada');
  await db
    .updateTable('users')
    .set({ email_verified: true, is_server_admin: administers })
    .where('id', '=', user.userId)
    .execute();
  if (password) {
    await db
      .insertInto('accounts')
      .values({
        user_id: user.userId,
        provider_id: 'credential',
        account_id: user.userId,
        password: await passwords.hashPassword(PASSWORD),
      })
      .execute();
  }
  // One-time rows of every shape that names a person, one that opens and one long past its time.
  const day = 24 * 60 * 60 * 1000;
  await db
    .insertInto('verifications')
    .values(
      [day, -2 * day].flatMap((from) => {
        const expires_at = new Date(Date.now() + from);
        return [
          { identifier: `reset-password:${crypto.randomUUID()}`, value: user.userId, expires_at },
          {
            identifier: `${RESET_LINK_PREFIX}${crypto.randomUUID()}`,
            value: user.userId,
            expires_at,
          },
          {
            identifier: `magic-link:${crypto.randomUUID()}`,
            value: JSON.stringify({ email: user.email }),
            expires_at,
          },
        ];
      }),
    )
    .execute();
  const devices = await devicesOf(user.userId);
  const [ending, , other] = devices;
  if (ending === undefined || other === undefined) throw new Error('no devices');
  return { ...user, ending, other, devices };
};

/** What came of a call that is no request: `204`, or a refusal's status; a deadlock is thrown, and is a 500. */
const statusOf = async (work: () => Promise<unknown>): Promise<number> => {
  try {
    await work();
    return 204;
  } catch (error) {
    if (error instanceof AppError) return error.status;
    log.error('a call that is no request failed', { err: error });
    return 500;
  }
};

const answered = async (response: Promise<Response>): Promise<number> => (await response).status;

/** The token of the link in the letter that `asking` sends. */
const mailedToken = async (asking: () => Promise<Response>): Promise<string> => {
  const posted = mail.posted.length;
  expect((await asking()).status).toBe(202);
  await app.settled();
  const token = /#([0-9a-f]{64})/.exec(mail.posted[posted]?.text ?? '')?.[1];
  if (token === undefined) throw new Error('no letter came');
  return token;
};

const aNewAddress = (): string => `eo-${crypto.randomUUID()}@example.test`;

/** The token of a change of address the person asked for on that device. */
const anAddressChange = async ({ cookie }: Device): Promise<string> =>
  await mailedToken(
    async () =>
      await post('/api/me/email-change', { email: aNewAddress(), password: PASSWORD }, cookie),
  );

/** The token of a link an administrator has the server mail to the person. */
const administratorsLink = async (userId: string, cookie: string): Promise<string> =>
  await linkMailedBy(
    async () => await post(`/api/server/users/${userId}/password-link`, { locale: 'en' }, cookie),
  );

/** Somebody who has no account, as an administrator adds them. */
const aNewPerson = (): { readonly email: string; readonly locale: 'en' } => ({
  email: `new-${crypto.randomUUID()}@example.test`,
  locale: 'en',
});

const linkMailedBy = async (asking: () => Promise<Response>): Promise<string> => {
  const posted = mail.posted.length;
  expect((await asking()).status).toBe(201);
  const token = /#([0-9a-f]{64})/.exec(mail.posted[posted]?.text ?? '')?.[1];
  if (token === undefined) throw new Error('no letter came');
  return token;
};

type Act = () => Promise<number>;

interface Writer {
  readonly name: string;
  /** The module whose act it is: a build without it has no such act. */
  readonly needs?: string;
  /** Its statements that write a session, a one-time row or a person: `file#function` under `modules`. */
  readonly writes?: readonly string[];
  /** Of an account not admitted yet, which cannot erase itself. */
  readonly notAdmitted?: true;
  /** A way in: beside a suspension it leaves no session, as beside an erasure. */
  readonly signsIn?: true;
  /** The person's account where it is not one with a password. */
  readonly account?: { readonly password?: boolean; readonly administers?: boolean };
  /** A link may be asked for any address, so one asked for after the erasure is a stranger’s, and goes with its time. */
  readonly asksForLink?: true;
  /** Made ready with nothing held; what it returns is then done beside the other act. */
  readonly ready: (person: Person) => Act | Promise<Act>;
}

const signIn = async ({ email }: Person): Promise<Response> =>
  await post('/auth/sign-in/email', { email, password: PASSWORD });

/** The second step turned on from another device; the codes of the app that come after. */
const withSecondStep = async (person: Person): Promise<(period: number) => string> => {
  const { cookie } = person.other;
  const now = systemClock.now().getTime();
  const { key } = await withDistinctCodes(async () => {
    const begun = await post('/auth/two-factor/enable', { password: PASSWORD }, cookie);
    return (await begun.json()) as { totpURI: string };
  }, now);
  const code = codeAt(key, now);
  expect((await post('/auth/two-factor/verify-totp', { code }, cookie)).status).toBe(200);
  return (period) => codeAt(key, now, period);
};

const aServerAdministrator = async (): Promise<Device> => {
  const { userId } = await aUserRow(db, 'root');
  await db
    .updateTable('users')
    .set({ is_server_admin: true, email_verified: true })
    .where('id', '=', userId)
    .execute();
  return await aDevice(userId);
};

/** The person's account as GitHub's, linked to it or not yet. */
const withGitHub = async ({ userId, email }: Person, linked: boolean): Promise<void> => {
  const account = aGitHubPerson(undefined, { email });
  github = aGitHubFor(account);
  if (!linked) return;
  await db
    .updateTable('users')
    .set({ github_id: String(account.id), github_connected_at: new Date() })
    .where('id', '=', userId)
    .execute();
  await db
    .insertInto('accounts')
    .values({ user_id: userId, provider_id: 'github', account_id: String(account.id) })
    .execute();
};

/** An account GitHub made, not one it was linked to. */
const madeWithGitHub = async (person: Person): Promise<void> => {
  await withGitHub(person, true);
  await db
    .updateTable('users')
    .set({ github_connected_at: null })
    .where('id', '=', person.userId)
    .execute();
};

const byGitHub = async (): Promise<Act> => {
  const started = await startGitHubSignIn(app, ORIGIN, github);
  return () => answered(returnFromGitHub(app, ORIGIN, started));
};

/** The setup held by a browser, with the person as its administrator. */
const inSetup = async (claimDigest: string, { userId }: Person): Promise<void> => {
  await db
    .updateTable('setup_state')
    .set({
      claim_digest: claimDigest,
      claimed_at: new Date(),
      claimed_by: 'a browser',
      claim_seen_at: new Date(),
      admin_user_id: userId,
      step_reached: 'admin',
      step_reached_at: new Date(),
    })
    .where('id', '=', true)
    .execute();
};

const NATIVE = { secret: TEST_AUTH_SECRET, sessionTtlDays: 30 };
const VERIFIER = 'v'.repeat(43);
/** A code for the native application, from the person's session or from none. */
const nativeCode = async (userId: string, sourceSessionId?: string): Promise<string> =>
  (
    await authorizeNative(db, systemClock, {
      userId,
      challenge: createHash('sha256').update(VERIFIER).digest('base64url'),
      ...(sourceSessionId === undefined ? {} : { sourceSessionId }),
    })
  ).code;

const byNativeCode = async (...from: Parameters<typeof nativeCode>): Promise<Act> => {
  const code = await nativeCode(...from);
  return () =>
    statusOf(
      async () => await exchangeNativeCode(db, systemClock, NATIVE, { code, verifier: VERIFIER }),
    );
};

interface OwnedWorkspace {
  readonly id: string;
  readonly path: string;
  readonly name: string;
  readonly guest: string;
  /** A channel both owners are in. */
  readonly channelId: string;
}

/** A workspace the person owns with somebody else, and a guest in it. */
const anOwnedWorkspace = async ({ userId }: Person): Promise<OwnedWorkspace> => {
  const { workspaceId, channelId, members } = await aRoom(db, ['grace']);
  // The other owner counts only with something to sign in with (D-567).
  for (const other of Object.values(members)) await aKeptPassword(db, other.userId);
  const guest = await aUserRow(db, 'guest');
  await db
    .insertInto('workspace_members')
    .values([
      { workspace_id: workspaceId, user_id: userId, role: 'owner' },
      {
        workspace_id: workspaceId,
        user_id: guest.userId,
        role: 'member',
        access_kind: 'guest',
        guest_since: systemClock.now(),
        guest_modules: ['chat'],
      },
    ])
    .execute();
  await db
    .updateTable('workspace_members')
    .set({ role: 'owner' })
    .where('workspace_id', '=', workspaceId)
    .where('access_kind', '=', 'member')
    .execute();
  await db
    .insertInto('channel_members')
    .values({ channel_id: channelId, user_id: userId, joined_at: systemClock.now() })
    .execute();
  const { name } = await db
    .selectFrom('workspaces')
    .select('name')
    .where('id', '=', workspaceId)
    .executeTakeFirstOrThrow();
  const path = `/api/workspaces/${workspaceId}`;
  return { id: workspaceId, path, name, guest: guest.userId, channelId };
};

type Sent = readonly [method: string, path: string, body: unknown];

/** Work that may reach GitHub, an idea's decided and converted, in a workspace the App is installed in; answers its path. */
const workOnGitHub = async ({ id, path }: OwnedWorkspace, person: Person): Promise<string> => {
  const installation = 1_000_000 + clients;
  githubApp.install(installation, 'acme', [REPOSITORY]);
  await db
    .insertInto('github_app_installations')
    .values({
      id: crypto.randomUUID(),
      workspace_id: id,
      installation_id: String(installation),
      account_login: 'acme',
      account_type: 'Organization',
      connected_at: systemClock.now(),
    })
    .execute();
  const cipher = credentialCipher(DEVELOPMENT_ENCRYPTION_KEY);
  await keepAuthorization(
    db,
    { clock: systemClock, cipher },
    person.userId,
    APP_PERSON,
    githubApp.grantUser(),
  );
  const made = async (route: string, body: unknown): Promise<unknown> => {
    const answer = await post(`${path}${route}`, body, person.other.cookie);
    expect(answer.ok).toBe(true);
    return await answer.json();
  };
  const project = (await made('/projects', { templateId: 'simple-list', name: 'Launch' })) as {
    id: string;
  };
  const idea = (await made('/ideas', {
    id: messageId(systemClock.now()),
    title: 'Dark mode',
    detail: { kind: 'idea' },
    source: 'web',
  })) as { id: string };
  await made(`/ideas/${idea.id}/decision`, { value: 'do', basedOn: null });
  const { items } = (await made(`/ideas/${idea.id}/convert`, {
    id: messageId(systemClock.now()),
    projectId: project.id,
    shape: 'single',
  })) as { items: readonly { id: string }[] };
  return `${path}/work-items/${items[0]?.id ?? ''}/github`;
};

type Change = (workspace: OwnedWorkspace, person: Person) => Sent | Promise<Sent>;

/** What an owner does in chat, once its rows are there. */
const CHAT_CHANGES: Readonly<Record<string, Change>> = {
  'a channel made': ({ path }) => ['POST', `${path}/channels`, { name: 'made' }],
  'a channel renamed': ({ channelId }) => [
    'PATCH',
    `/api/channels/${channelId}`,
    { name: 'renamed' },
  ],
  'somebody added to a channel': async ({ id, channelId }) => {
    const { userId } = await aUserRow(db, 'joan');
    await db
      .insertInto('workspace_members')
      .values({ workspace_id: id, user_id: userId, role: 'member' })
      .execute();
    return ['POST', `/api/channels/${channelId}/members`, { userId }];
  },
  'a channel archived': ({ channelId }) => ['DELETE', `/api/channels/${channelId}`, {}],
  'how long a channel keeps its history, changed': ({ channelId }) => [
    'PUT',
    `/api/channels/${channelId}/retention`,
    { keepsAtLeast: 'forever' },
  ],
  'an incoming webhook made': ({ channelId }) => [
    'POST',
    `/api/channels/${channelId}/incoming-webhooks`,
    { name: 'Deploys' },
  ],
  'an outgoing webhook made': ({ channelId }) => [
    'POST',
    `/api/channels/${channelId}/outgoing-webhooks`,
    { name: 'Deploys', url: 'https://hooks.example.com/in', events: ['message.created'] },
  ],
  'a repository’s feed connected': ({ channelId }) => [
    'POST',
    `/api/channels/${channelId}/github-feeds`,
    { repository: 'acme/made', events: ['push'] },
  ],
  'the workspace’s GitHub token removed': async ({ id, path }) => {
    await db
      .insertInto('github_integrations')
      .values({ id: crypto.randomUUID(), workspace_id: id, access_token_encrypted: 'not opened' })
      .execute();
    return ['DELETE', `${path}/integrations/github`, {}];
  },
  'the GitHub App let go': async ({ id, path }) => {
    await db
      .insertInto('github_app_installations')
      .values({
        id: crypto.randomUUID(),
        workspace_id: id,
        installation_id: String(clients),
        account_login: 'acme',
        account_type: 'Organization',
        connected_at: systemClock.now(),
      })
      .execute();
    return ['DELETE', `${path}/github-app/installation`, {}];
  },
};

/** What an owner does in projects. */
const PROJECTS_CHANGES: Readonly<Record<string, Change>> = {
  'an issue made on GitHub from a work item': async (workspace, person) => [
    'POST',
    await workOnGitHub(workspace, person),
    { clientRequestId: crypto.randomUUID(), repositoryId: REPOSITORY.id },
  ],
  'an issue on GitHub linked to a work item': async (workspace, person) => {
    const path = await workOnGitHub(workspace, person);
    const number = githubApp.items.length + 1;
    const at = systemClock.now().toISOString();
    githubApp.items.push({
      id: 9_500 + number,
      number,
      kind: 'issue',
      repositoryId: REPOSITORY.id,
      title: 'Found',
      body: '',
      state: 'open',
      merged: false,
      creator: APP_PERSON.login,
      createdAt: at,
      updatedAt: at,
    });
    const url = `https://github.com/${REPOSITORY.fullName}/issues/${String(number)}`;
    return ['POST', `${path}/link`, { url }];
  },
  'a project made': ({ path }) => [
    'POST',
    `${path}/projects`,
    { templateId: 'blank', name: 'Launch', key: 'LCH' },
  ],
};

/** What an owner changes of their workspace: the method, the path under the workspace's, and the body. */
const OWNERS_CHANGES: Readonly<
  Record<
    string,
    (workspace: {
      readonly name: string;
      readonly guest: string;
    }) => readonly [method: string, path: string, body: unknown]
  >
> = {
  'the workspace renamed': () => ['PATCH', '', { name: 'Another name' }],
  'the workspace’s deletion asked for': ({ name }) => ['POST', '/deletion', { confirm: name }],
  'how long messages are kept, changed': () => ['PUT', '/retention', { retentionDays: 90 }],
  'an export of the workspace asked for': () => ['POST', '/exports', {}],
  'a guest’s access changed': ({ guest }) => [
    'PATCH',
    `/guests/${guest}`,
    { accessExpiresAt: new Date(systemClock.now().getTime() + DAY_MS).toISOString() },
  ],
  'a guest made a member': ({ guest }) => [
    'POST',
    `/guests/${guest}/conversion`,
    { confirmFullAccess: true },
  ],
};

/** Their password was chosen through a link, and they are about to say that they have read so. */
const dismissingTheNotice = async ({ userId, other }: Person): Promise<Act> => {
  const usedAt = new Date();
  await db
    .updateTable('users')
    .set({ password_link_used_at: usedAt })
    .where('id', '=', userId)
    .execute();
  return () =>
    answered(post('/api/me/password-link/seen', { usedAt: usedAt.toISOString() }, other.cookie));
};

const MODULES_CHANGES = [
  ...Object.entries(CHAT_CHANGES).map(([name, change]) => ({ name, needs: 'chat', change })),
  ...Object.entries(PROJECTS_CHANGES).map(([name, change]) => ({
    name,
    needs: 'projects',
    change,
  })),
];

const WRITERS: readonly Writer[] = [
  ...MODULES_CHANGES.map(({ name, needs, change }): Writer => ({
    name,
    needs,
    ready: async (person) => {
      const [method, path, body] = await change(await anOwnedWorkspace(person), person);
      return () => answered(send(method, path, body, person.other.cookie));
    },
  })),
  ...Object.entries(OWNERS_CHANGES).map(([name, change]): Writer => ({
    name,
    ready: async (person) => {
      const workspace = await anOwnedWorkspace(person);
      const [method, path, body] = change(workspace);
      return () => answered(send(method, `${workspace.path}${path}`, body, person.other.cookie));
    },
  })),
  {
    name: 'a workspace made',
    ready:
      ({ other }) =>
      () =>
        answered(post('/api/workspaces', { name: 'New', slug: aUniqueSlug('made') }, other.cookie)),
  },
  {
    name: 'an export of their own data asked for',
    ready:
      ({ other }) =>
      () =>
        answered(post('/api/me/exports', {}, other.cookie)),
  },
  {
    name: 'an invitation accepted',
    ready: async ({ other }) => {
      const owner = await aPerson();
      const { path } = await anOwnedWorkspace(owner);
      const made = await post(`${path}/invitations`, {}, owner.other.cookie);
      const { token } = (await made.json()) as { token: string };
      return () => answered(post('/api/invitations/accept', { token }, other.cookie));
    },
  },
  {
    name: 'a sign-in with the password',
    signsIn: true,
    ready: (person) => () => answered(signIn(person)),
  },
  {
    name: 'a sign-in that is asked for its code',
    writes: ['auth/authentication-evidence.ts#rememberSecondFactorPrimary'],
    ready: async (person) => {
      await withSecondStep(person);
      return () => answered(signIn(person));
    },
  },
  {
    name: 'the code of a sign-in',
    writes: ['auth/authentication-evidence.ts#consumeSecondFactorPrimary'],
    signsIn: true,
    ready: async (person) => {
      const code = await withSecondStep(person);
      const challenge = cookieOf(await signIn(person), TWO_FACTOR_COOKIE);
      expect(challenge).not.toBe('');
      return () => answered(post('/auth/two-factor/verify-totp', { code: code(1) }, challenge));
    },
  },
  {
    name: 'a sign-in with a passkey',
    writes: ['auth/passkey-sign-in.ts#passkeySignIns', 'auth/passkey-sign-in.ts#spentChallenge'],
    signsIn: true,
    ready: async ({ userId }) => {
      const { device } = await aHeldPasskey(db, userId, ORIGIN);
      const asked = await post(`${AUTH_BASE_PATH}${PASSKEY_OPTIONS_ROUTE}`, {});
      const answer = device.answer((await asked.json()) as { challenge: string; rpId: string });
      const cookie = cookieOf(asked, PASSKEY_COOKIE);
      return () => answered(post(`${AUTH_BASE_PATH}${PASSKEY_SIGN_IN_ROUTE}`, answer, cookie));
    },
  },
  {
    name: 'a sign-in with GitHub',
    writes: ['auth/identity.ts#recordGitHubSignIn', 'auth/identity.ts#holdLogin'],
    signsIn: true,
    ready: async (person): Promise<Act> => {
      await withGitHub(person, true);
      return await byGitHub();
    },
  },
  {
    name: 'GitHub for the first time, which is asked for the code',
    writes: ['auth/first-link.ts#challenged'],
    ready: async (person): Promise<Act> => {
      await withSecondStep(person);
      await withGitHub(person, false);
      return await byGitHub();
    },
  },
  {
    name: 'the code that links GitHub',
    signsIn: true,
    ready: async (person) => {
      const code = await withSecondStep(person);
      await withGitHub(person, false);
      const back = await returnFromGitHub(
        app,
        ORIGIN,
        await startGitHubSignIn(app, ORIGIN, github),
      );
      const challenge = cookieOf(back, TWO_FACTOR_COOKIE);
      expect(challenge).not.toBe('');
      return () => answered(post('/auth/two-factor/verify-totp', { code: code(1) }, challenge));
    },
  },
  {
    name: 'GitHub removed',
    writes: [
      'auth/remove-identity.ts#removeIdentity',
      'auth/removed-identity.ts#markRemoved',
      'auth/authentication-evidence.ts#forgetWaitingLinks',
    ],
    ready: async (person) => {
      await withGitHub(person, true);
      const body = { provider: 'github', password: PASSWORD };
      return () => answered(post('/api/me/sign-in/remove', body, person.other.cookie));
    },
  },
  {
    name: 'another address asked for',
    ready:
      ({ other }) =>
      () =>
        answered(
          post('/api/me/email-change', { email: aNewAddress(), password: PASSWORD }, other.cookie),
        ),
  },
  {
    name: 'a change of address given up',
    ready: async ({ other }) => {
      await anAddressChange(other);
      return () => answered(send('DELETE', '/api/me/email-change', {}, other.cookie));
    },
  },
  {
    name: 'a passkey asked for',
    writes: ['auth/passkeys.ts#challenged'],
    ready:
      ({ other }) =>
      () =>
        answered(post('/api/me/passkeys/options', { password: PASSWORD }, other.cookie)),
  },
  {
    name: 'a passkey added',
    writes: ['auth/passkeys.ts#spentChallenge'],
    ready: async ({ other }) => {
      const asked = await post('/api/me/passkeys/options', { password: PASSWORD }, other.cookie);
      const answer = aSoftwareAuthenticator({ origin: ORIGIN }).register(
        (await asked.json()) as Parameters<
          ReturnType<typeof aSoftwareAuthenticator>['register']
        >[0],
      );
      return () => answered(post('/api/me/passkeys', answer, other.cookie));
    },
  },
  {
    name: 'a passkey named',
    ready: async ({ userId, other }) => {
      const key = await aPasskeyRow(db, userId);
      const path = `/api/me/passkeys/${key.id}`;
      return () => answered(send('PATCH', path, { name: 'Work' }, other.cookie));
    },
  },
  {
    name: 'a passkey removed',
    writes: ['auth/remove-passkey.ts#removePasskey'],
    ready: async ({ userId, other }) => {
      const { id } = await aPasskeyRow(db, userId);
      const path = `/api/me/passkeys/${id}/remove`;
      return () => answered(post(path, { password: PASSWORD }, other.cookie));
    },
  },
  {
    name: 'the address changed',
    writes: ['users/email-change.ts#confirmEmailChange'],
    ready: async ({ other }) => {
      const token = await anAddressChange(other);
      return () => answered(post('/api/auth/email-change/confirm', { token }, other.cookie));
    },
  },
  {
    name: 'a link asked for',
    asksForLink: true,
    ready:
      ({ email }) =>
      async () => {
        const { status } = await post('/auth/email', { email, locale: 'en' });
        await app.settled();
        return status;
      },
  },
  {
    name: 'a link spent',
    writes: ['auth/last-sign-in.ts#rememberSignIn'],
    signsIn: true,
    ready: async ({ email }) => {
      const token = await mailedToken(
        async () => await post('/auth/email', { email, locale: 'en' }),
      );
      return () => answered(post('/auth/email/consume', { token }));
    },
  },
  {
    name: 'a password reset asked for',
    writes: ['auth/password-reset.ts#issue'],
    ready:
      ({ email }) =>
      async () => {
        const { status } = await post('/auth/password-reset', { email, locale: 'en' });
        await app.settled();
        return status;
      },
  },
  {
    name: 'a password reset spent',
    writes: ['auth/password-reset.ts#consumePasswordReset'],
    ready: async (person) => await resetting(person),
  },
  {
    name: 'an administrator’s link to choose a password made',
    writes: [
      'administration/password-links.ts#keepLink',
      'auth/chosen-password.ts#forgetAdministratorLinks',
    ],
    ready: async ({ userId }) => {
      const { cookie } = await aServerAdministrator();
      return () =>
        answered(post(`/api/server/users/${userId}/password-link`, { locale: 'en' }, cookie));
    },
  },
  {
    name: 'an administrator’s link to choose a password withdrawn',
    writes: ['administration/password-links.ts#withdrawPasswordLink'],
    ready: async ({ userId }) => {
      const { cookie } = await aServerAdministrator();
      await administratorsLink(userId, cookie);
      const { id } = await db
        .selectFrom('verifications')
        .select('id')
        .where('identifier', 'like', `${ADMINISTRATOR_LINK_PREFIX}%`)
        .where('value', 'like', `%${userId}%`)
        .executeTakeFirstOrThrow();
      return () => answered(send('DELETE', `/api/server/password-links/${id}`, {}, cookie));
    },
  },
  {
    name: 'an administrator’s link to choose a password used',
    writes: [
      'administration/password-link-use.ts#setPassword',
      'auth/authentication-evidence.ts#forgetWaitingSteps',
    ],
    ready: async ({ userId }) => {
      const { cookie } = await aServerAdministrator();
      const token = await administratorsLink(userId, cookie);
      return () => answered(post('/auth/password-link/consume', { token, password: ANOTHER }));
    },
  },
  {
    name: 'the notice of a link that chose their password dismissed',
    writes: ['administration/password-link-notice.ts#dismissPasswordLinkNotice'],
    ready: async (person) => await dismissingTheNotice(person),
  },
  {
    name: 'a person added by the administrator',
    account: { administers: true },
    ready: async ({ other }) => {
      await aServerAdministrator();
      return () => answered(post('/api/server/people', aNewPerson(), other.cookie));
    },
  },
  {
    name: 'the account made by a link of the administrator’s',
    writes: ['administration/password-link-use.ts#makeAccount'],
    account: { administers: true },
    ready: async ({ other }) => {
      await aServerAdministrator();
      const token = await linkMailedBy(
        async () => await post('/api/server/people', aNewPerson(), other.cookie),
      );
      return () => answered(post('/auth/password-link/consume', { token, password: ANOTHER }));
    },
  },
  {
    name: 'an administrator losing the role, and the links they made',
    writes: ['auth/chosen-password.ts#forgetLinksMadeBy'],
    account: { administers: true },
    ready: async ({ userId, other }) => {
      const { cookie } = await aServerAdministrator();
      await linkMailedBy(async () => await post('/api/server/people', aNewPerson(), other.cookie));
      return () =>
        answered(post(`/api/server/users/${userId}/admin`, { isServerAdmin: false }, cookie));
    },
  },
  {
    name: 'a first password',
    writes: ['auth/first-password.ts#setFirstPassword'],
    account: { password: false },
    ready:
      ({ other }) =>
      () =>
        answered(post('/api/me/password', { password: ANOTHER }, other.cookie)),
  },
  {
    name: 'the letter before a first password, of an account GitHub made',
    writes: [
      'auth/first-password.ts#requestFirstPasswordLetter',
      'auth/chosen-password.ts#forgetMailboxProofs',
    ],
    account: { password: false },
    ready: async (person) => {
      await madeWithGitHub(person);
      return () => answered(post('/api/me/password/letter', {}, person.other.cookie));
    },
  },
  {
    name: 'a first password by that letter',
    account: { password: false },
    ready: async (person) => {
      await madeWithGitHub(person);
      const posted = mail.posted.length;
      const { cookie } = person.other;
      expect((await post('/api/me/password/letter', {}, cookie)).status).toBe(204);
      const proof = /#([0-9a-f]{64})/.exec(mail.posted[posted]?.text ?? '')?.[1];
      if (proof === undefined) throw new Error('no letter came');
      return () => answered(post('/api/me/password', { password: ANOTHER, proof }, cookie));
    },
  },
  {
    name: 'a password changed',
    writes: ['auth/new-password.ts#libraryPassword'],
    ready:
      ({ other }) =>
      () =>
        answered(
          post(
            '/auth/change-password',
            { currentPassword: PASSWORD, newPassword: ANOTHER, revokeOtherSessions: true },
            other.cookie,
          ),
        ),
  },
  {
    name: 'the second step begun',
    ready:
      ({ other }) =>
      () =>
        answered(post('/auth/two-factor/enable', { password: PASSWORD }, other.cookie)),
  },
  {
    name: 'the second step confirmed',
    writes: ['auth/better-auth.ts#createAuth'],
    ready: async ({ other }) => {
      const begun = await post('/auth/two-factor/enable', { password: PASSWORD }, other.cookie);
      const key = keyOf(((await begun.json()) as { totpURI: string }).totpURI);
      const code = codeAt(key, systemClock.now().getTime());
      return () => answered(post('/auth/two-factor/verify-totp', { code }, other.cookie));
    },
  },
  {
    name: 'the second step turned off',
    ready: async (person) => {
      const code = await withSecondStep(person);
      return () =>
        answered(
          post(
            '/auth/two-factor/disable',
            { password: PASSWORD, code: code(1) },
            person.other.cookie,
          ),
        );
    },
  },
  {
    name: 'new backup codes',
    ready: async (person) => {
      const code = await withSecondStep(person);
      return () =>
        answered(
          post(
            '/auth/two-factor/generate-backup-codes',
            { password: PASSWORD, code: code(1) },
            person.other.cookie,
          ),
        );
    },
  },
  {
    name: 'signing out',
    writes: ['auth/sessions.ts#revokeSession'],
    ready:
      ({ other }) =>
      () =>
        answered(post('/auth/logout', {}, other.cookie)),
  },
  {
    name: 'signing out, by the library',
    ready:
      ({ other }) =>
      () =>
        answered(post('/auth/sign-out', {}, other.cookie)),
  },
  {
    name: 'signing out everywhere',
    writes: ['auth/sessions.ts#signOutDevices'],
    ready:
      ({ other }) =>
      () =>
        answered(post('/auth/logout-all', {}, other.cookie)),
  },
  {
    name: 'signing out the other devices, by the library',
    ready:
      ({ other }) =>
      () =>
        answered(post('/auth/revoke-other-sessions', {}, other.cookie)),
  },
  {
    name: 'signing out every device, by the library',
    ready:
      ({ other }) =>
      () =>
        answered(post('/auth/revoke-sessions', {}, other.cookie)),
  },
  {
    name: 'another device signed out',
    writes: ['auth/devices.ts#endDeviceSession'],
    ready:
      ({ ending, other }) =>
      () =>
        answered(send('DELETE', `/api/me/sessions/${ending.sessionId}`, {}, other.cookie)),
  },
  {
    name: 'a code for the native application',
    ready:
      ({ userId, other }) =>
      () =>
        statusOf(async () => await nativeCode(userId, other.sessionId)),
  },
  {
    name: 'the native application signing in',
    writes: ['auth/native-handoff.ts#exchangeNativeCode', 'auth/sessions.ts#issueSession'],
    signsIn: true,
    ready: async ({ userId, other }) => await byNativeCode(userId, other.sessionId),
  },
  {
    name: 'the native application signing in, by a code that names no session',
    signsIn: true,
    ready: async ({ userId }) => await byNativeCode(userId),
  },
  {
    name: 'an administrator ending the sessions of the account',
    writes: ['auth/sessions.ts#revokeAllSessions'],
    ready: async ({ userId }) => {
      const { cookie } = await aServerAdministrator();
      return () => answered(post(`/api/server/users/${userId}/revoke-sessions`, {}, cookie));
    },
  },
  {
    name: 'an administrator suspending the account',
    writes: ['users/suspension.ts#suspendAccount'],
    ready: async ({ userId }) => {
      const { cookie } = await aServerAdministrator();
      return () => answered(send('PUT', `/api/server/accounts/${userId}/suspension`, {}, cookie));
    },
  },
  {
    name: 'an administrator lifting the suspension',
    writes: ['users/suspension.ts#restoreAccount'],
    ready: async ({ userId }) => {
      const { cookie } = await aServerAdministrator();
      return () =>
        answered(send('DELETE', `/api/server/accounts/${userId}/suspension`, {}, cookie));
    },
  },
  {
    name: 'an administrator turning the account away',
    writes: [
      'administration/admission.ts#decideAdmission',
      'auth/ended-by-denial.ts#keepDenialForSessions',
    ],
    notAdmitted: true,
    ready: async ({ userId }) => {
      const { cookie } = await aServerAdministrator();
      await db
        .updateTable('users')
        .set({ admission_state: 'pending' })
        .where('id', '=', userId)
        .execute();
      const body = { decision: 'denied' };
      return () => answered(post(`/api/server/users/${userId}/admission`, body, cookie));
    },
  },
  {
    name: 'an administrator making the account one',
    writes: ['administration/changes.ts#changeServerAdministrator'],
    ready: async ({ userId }) => {
      const { cookie } = await aServerAdministrator();
      return () =>
        answered(post(`/api/server/users/${userId}/admin`, { isServerAdmin: true }, cookie));
    },
  },
  {
    name: 'an administrator turning the second step off',
    writes: ['administration/changes.ts#turnOffServerUserTwoFactor'],
    ready: async (person) => {
      await withSecondStep(person);
      const { cookie } = await aServerAdministrator();
      return () => answered(post(`/api/server/users/${person.userId}/two-factor/off`, {}, cookie));
    },
  },
  {
    name: 'an administrator ending their own sessions',
    account: { administers: true },
    ready: async ({ userId, other }) => {
      await aServerAdministrator();
      return () => answered(post(`/api/server/users/${userId}/revoke-sessions`, {}, other.cookie));
    },
  },
  {
    name: 'an administrator changing another account',
    account: { administers: true },
    ready: async ({ other }) => {
      await aServerAdministrator();
      const { userId } = await aUserRow(db, 'grace');
      return () => answered(post(`/api/server/users/${userId}/revoke-sessions`, {}, other.cookie));
    },
  },
  {
    name: 'the operator resetting an administrator’s password',
    writes: ['setup/reset-password.ts#resetAdministratorPassword'],
    account: { administers: true },
    ready: async ({ email }) => {
      await aServerAdministrator();
      return () =>
        statusOf(
          async () =>
            await resetAdministratorPassword(db, { email, password: ANOTHER }, systemClock),
        );
    },
  },
  {
    name: 'the setup’s link to the administrator’s address spent',
    writes: ['setup/verification.ts#verifyAdminEmail'],
    account: { administers: true },
    ready: async ({ userId, email }) => {
      await aServerAdministrator();
      const token = '5e'.repeat(32);
      const link = {
        user_id: userId,
        email,
        token_digest: await tokenDigest(token),
        issued_at: systemClock.now(),
      };
      await db
        .insertInto('admin_email_verification')
        .values({ id: true, ...link })
        .onConflict((conflict) => conflict.column('id').doUpdateSet(link))
        .execute();
      return () => answered(post('/setup/verify', { token }));
    },
  },
  {
    name: 'the setup’s link to the administrator’s address asked for again',
    account: { administers: true },
    ready: async (person) => {
      await aServerAdministrator();
      await db
        .updateTable('users')
        .set({ email_verified: false })
        .where('id', '=', person.userId)
        .execute();
      const claimDigest = 'c1'.repeat(32);
      await inSetup(claimDigest, person);
      return () =>
        statusOf(async () => {
          try {
            await issueAdminVerification(db, { claimDigest }, { clock: systemClock });
          } catch (error) {
            // Refused, as for a server without its administrator: what an erasure leaves.
            if (!(error instanceof VerificationRefused)) throw error;
          }
        });
    },
  },
  {
    name: 'the profile changed',
    writes: ['users/profile.ts#updateProfile'],
    ready:
      ({ other }) =>
      () =>
        answered(send('PATCH', '/api/me/profile', { title: 'Countess' }, other.cookie)),
  },
  {
    name: 'the account erased from another device',
    writes: [
      'users/erasure.ts#eraseAccount',
      'auth/chosen-password.ts#forgetSignInLetters',
      'users/erasure.ts#forgetOneTimeRows',
      'auth/held-passkeys.ts#forgetPasskeyAddition',
    ],
    ready: ({ username, other }) => erasing({ username, ending: other }),
  },
  {
    name: 'the hourly sweep',
    writes: ['auth/last-sign-in.ts#forgetErasedSignIns'],
    ready: () => () =>
      statusOf(async () => await sweepEmailSignIns({ database: db, clock: systemClock })),
  },
];

/** Statements no line of `WRITERS` drives, and why none need: they hold nothing while they wait. */
const ALONE: Readonly<Record<string, string>> = {
  'auth/person-locks.ts#endSessionsOf': 'the statement itself: whoever asks for it is named',
  'auth/new-password.ts#endWhatItOpened': 'the rule itself: whoever asks for it is named',
  'auth/session-lifetime.ts#endLapsedSession': 'one session, in a statement of its own',
  'auth/session-lifetime.ts#noteSessionActivity': 'one session, in a statement of its own',
  'users/away.ts#setAwayChoice': 'the person, in a statement of its own',
  'users/quiet-hours.ts#setQuietHours': 'the person, in a statement of its own',
  'auth/ended-by-denial.ts#takeDenialOf': 'one one-time row, in a statement of its own',
  'administration/waiting-letters.ts#chooseWaitingLetters': 'the person, in a statement of its own',
  'administration/waiting-letters.ts#takeLetter':
    'the person alone, stepped over where somebody else holds them',
  'administration/waiting-letters.ts#noteTold': 'the person, in a statement of its own',
  'administration/waiting-letters.ts#putBack': 'the person, in a statement of its own',
  'setup/admin.ts#createAdmin': 'an account it has just made, which nobody else knows of yet',
};

const erasing = ({ username, ending }: Pick<Person, 'username' | 'ending'>): Act => {
  return () => answered(post('/api/me/erase', { confirm: username }, ending.cookie));
};

/** One link for each person: a second asked for would end the first, and two that spend a reset spend the same. */
const resetTokens = new Map<string, string>();

const resetting = async ({ userId, email }: Person): Promise<Act> => {
  const token =
    resetTokens.get(userId) ??
    (await mailedToken(async () => await post('/auth/password-reset', { email, locale: 'en' })));
  resetTokens.set(userId, token);
  return () => answered(post('/auth/password-reset/consume', { token, password: ANOTHER }));
};

const suspending = async ({ userId }: Person): Promise<Act> => {
  const { cookie } = await aServerAdministrator();
  return () => answered(send('PUT', `/api/server/accounts/${userId}/suspension`, {}, cookie));
};

/** The rows a test holds to stop the first where it has taken some of its locks and not the others. */
const BARRIERS = {
  'the person': async (holding: Executor, { userId }: Person): Promise<unknown> =>
    await holding.selectFrom('users').select('id').where('id', '=', userId).forUpdate().execute(),
  'their middle session': async (holding: Executor, { devices }: Person): Promise<unknown> =>
    await holding
      .selectFrom('sessions')
      .select('id')
      .where('id', '=', devices[1]?.sessionId ?? '')
      .forUpdate()
      .execute(),
  'a one-time row': async (holding: Executor, { userId }: Person): Promise<unknown> =>
    await holding
      .selectFrom('verifications')
      .select('id')
      .where('value', '=', userId)
      .where('identifier', 'like', `${RESET_LINK_PREFIX}%`)
      .forUpdate()
      .execute(),
} as const;

/** Waits until everything sent waits for a lock or has its answer; given up on before the test is, so its locks go. */
const heldUp = async (unanswered: () => number): Promise<void> => {
  const deadline = performance.now() + 3_000;
  for (;;) {
    const { rows } = await sql<{ waiting: number }>`
      select count(*)::int as waiting from pg_stat_activity
       where datname = current_database() and cardinality(pg_blocking_pids(pid)) > 0`.execute(db);
    if ((rows[0]?.waiting ?? 0) >= unanswered()) return;
    if (performance.now() > deadline) throw new Error('neither an answer nor a lock it waits for');
  }
};

/** The two one after the other, the first held up by the barrier until the second is held up too. */
const inOrder = async (
  hold: (holding: Executor) => Promise<unknown>,
  acts: readonly [Act, Act],
): Promise<readonly number[]> => {
  const sent: Promise<number>[] = [];
  let unanswered = 0;
  await db.transaction().execute(async (holding) => {
    await hold(holding);
    for (const act of acts) {
      unanswered += 1;
      sent.push(
        act().finally(() => {
          unanswered -= 1;
        }),
      );
      await heldUp(() => unanswered);
    }
  });
  const answers = await Promise.all(sent);
  // What is done after an answer fails where nobody is told but the log.
  await app.settled();
  expect(lines.filter((line) => line['level'] === 'error')).toEqual([]);
  return answers;
};

/** What is left of an erased account's sign-in: its sessions and its one-time rows. */
interface Left {
  readonly erased: boolean;
  readonly sessions: number;
  readonly oneTime: number;
  readonly setupLinks: number;
  readonly passkeys: number;
}

const leftOf = async ({ userId, email }: TestUser): Promise<Left | undefined> => {
  const { rows } = await sql<Left>`
    select (select deleted_at is not null from users where id = ${userId}) as erased,
           (select count(*)::int from sessions where user_id = ${userId}) as sessions,
           (select count(*)::int from admin_email_verification where user_id = ${userId}) as "setupLinks",
           (select count(*)::int from passkeys where user_id = ${userId}) as passkeys,
           (select count(*)::int from verifications
             where position(${userId} in value) > 0 or position(${email} in value) > 0
               or identifier = ${passkeyAdditionIdentifier(userId)}) as "oneTime"`.execute(db);
  return rows[0];
};

const workspacesOf = async ({ userId }: TestUser): Promise<readonly string[]> =>
  (
    await db
      .selectFrom('workspace_members')
      .select('workspace_id')
      .where('user_id', '=', userId)
      .orderBy('workspace_id')
      .execute()
  ).map((membership) => membership.workspace_id);

const barriers = Object.entries(BARRIERS);
const orders = barriers.flatMap(([barrier, hold]) =>
  [true, false].map((writerFirst) => ({ barrier, hold, writerFirst })),
);

describe('integration: what an owner does in a module', () => {
  for (const { name, needs, change } of MODULES_CHANGES)
    testNeeding(needs)(`${name}: done, with nothing beside it`, async () => {
      const person = await aPerson();
      const [method, path, body] = await change(await anOwnedWorkspace(person), person);
      expect((await send(method, path, body, person.other.cookie)).ok).toBe(true);
    });
});

/** One writer beside each act that ends it all, in both orders. */
const beside = ({ account, asksForLink, notAdmitted, signsIn, ready }: Writer): void => {
  if (notAdmitted !== true)
    test.each(orders)(
      'beside an erasure, held at $barrier, first: $writerFirst',
      async ({ barrier, hold, writerFirst }) => {
        const person = await aPerson(account);
        const write = await ready(person);
        const erase = erasing(person);
        const before = await workspacesOf(person);
        const answers = await inOrder(
          async (holding) => await hold(holding, person),
          writerFirst ? [write, erase] : [erase, write],
        );
        const [erased, written] = writerFirst ? answers.toReversed() : answers;
        expect(written).toBeLessThan(500);
        // A writer may end the session that erases while the erasure still waits for it.
        expect([204, 401]).toContain(erased ?? 0);
        // Nor does an account that is gone come into a workspace.
        if (!writerFirst && erased === 204) expect(await workspacesOf(person)).toEqual(before);
        if (!writerFirst && barrier !== 'their middle session') expect(erased).toBe(204);
        const linkIsNew =
          asksForLink === true && !writerFirst && barrier !== 'their middle session';
        const left = await leftOf(person);
        if (erased === 204) expect(left?.erased).toBe(true);
        if (left?.erased === true)
          expect(left).toEqual({
            erased: true,
            sessions: 0,
            oneTime: linkIsNew ? 1 : 0,
            setupLinks: 0,
            passkeys: 0,
          });
      },
    );

  if (account?.password !== false)
    test.each(orders)(
      'beside a password reset, held at $barrier, first: $writerFirst',
      async ({ hold, writerFirst }) => {
        const person = await aPerson(account);
        const reset = await resetting(person);
        const write = await ready(person);
        const answers = await inOrder(
          async (holding) => await hold(holding, person),
          writerFirst ? [write, reset] : [reset, write],
        );
        expect(Math.max(...answers)).toBeLessThan(500);
      },
    );

  if (signsIn === true)
    test.each(orders)(
      'beside a suspension, held at $barrier, first: $writerFirst',
      async ({ hold, writerFirst }) => {
        const person = await aPerson(account);
        const suspend = await suspending(person);
        const write = await ready(person);
        const answers = await inOrder(
          async (holding) => await hold(holding, person),
          writerFirst ? [write, suspend] : [suspend, write],
        );
        expect(Math.max(...answers)).toBeLessThan(500);
        expect(await leftOf(person)).toMatchObject({ erased: false, sessions: 0 });
      },
    );
};

describe('integration: beside an erasure and a password reset', () => {
  describe.each(WRITERS.filter(({ needs }) => needs === undefined))('$name', beside);
  for (const writer of WRITERS)
    if (writer.needs !== undefined)
      describeNeeding(writer.needs)(writer.name, () => {
        beside(writer);
      });
});

describe('integration: the notice of a link dismissed as the account is erased', () => {
  // Each act on a connection of its own, both held at the person's row, the last the dismissal takes and its only one.
  test.each([true, false])('leaves nothing on the erased account, first: %p', async (first) => {
    const person = await aPerson();
    const dismiss = await dismissingTheNotice(person);
    const erase = erasing(person);
    const answers = await inOrder(
      async (holding) => await BARRIERS['the person'](holding, person),
      first ? [dismiss, erase] : [erase, dismiss],
    );
    const [erased, dismissed] = first ? answers.toReversed() : answers;
    expect(erased).toBe(204);
    // Behind the erasure it finds no use to dismiss, or its session gone.
    expect(first ? [204] : [204, 401]).toContain(dismissed ?? 0);
    expect(
      await db
        .selectFrom('users')
        .select(['password_link_used_at', 'password_link_seen_at'])
        .where('id', '=', person.userId)
        .executeTakeFirstOrThrow(),
    ).toEqual({ password_link_used_at: null, password_link_seen_at: null });
  });
});

/** Somebody in the workspace and its channel whom an owner's act names or reaches, and that owner. */
interface Named {
  readonly workspace: OwnedWorkspace;
  readonly owner: Person;
  readonly person: Person;
}

const aNamedPerson = async (): Promise<Named> => {
  const owner = await aPerson();
  const workspace = await anOwnedWorkspace(owner);
  const person = await aPerson();
  await db
    .insertInto('workspace_members')
    .values({ workspace_id: workspace.id, user_id: person.userId, role: 'member' })
    .execute();
  await db
    .insertInto('channel_members')
    .values({
      channel_id: workspace.channelId,
      user_id: person.userId,
      joined_at: systemClock.now(),
    })
    .execute();
  return { workspace, owner, person };
};

/** Done by the owner before the act that is tried; answers what the request answered. */
const madeBy = async (
  { owner }: Named,
  method: string,
  path: string,
  body: unknown,
): Promise<{ readonly id: string }> => {
  const answer = await send(method, path, body, owner.other.cookie);
  expect(answer.ok).toBe(true);
  return (await answer.json()) as { id: string };
};

const aProjectOf = async (named: Named, given: object = {}): Promise<string> =>
  (
    await madeBy(named, 'POST', `${named.workspace.path}/projects`, {
      templateId: 'simple-list',
      name: 'Launch',
      ...given,
    })
  ).id;

const anItemOf = async (named: Named, given: object = {}): Promise<string> =>
  (
    await madeBy(named, 'POST', `${named.workspace.path}/work-items`, {
      projectId: await aProjectOf(named),
      title: 'Shelves',
      ...given,
    })
  ).id;

const aMessageOf = async (named: Named, by: Person): Promise<string> => {
  const id = messageId(systemClock.now());
  const answer = await post(
    `/api/channels/${named.workspace.channelId}/messages`,
    { id, content: 'When do we launch?' },
    by.other.cookie,
  );
  expect(answer.ok).toBe(true);
  return id;
};

/** A third member of the workspace, who does nothing. */
const anotherMember = async ({ workspace }: Named): Promise<string> => {
  const { userId } = await aUserRow(db, 'joan');
  await db
    .insertInto('workspace_members')
    .values({ workspace_id: workspace.id, user_id: userId, role: 'member' })
    .execute();
  return userId;
};

type Naming = (named: Named) => Sent | Promise<Sent>;

/** What an owner does in projects that names somebody, or reaches what is theirs. */
const PROJECTS_NAMING: Readonly<Record<string, Naming>> = {
  'an item made for them': async (named) => [
    'POST',
    `${named.workspace.path}/work-items`,
    {
      projectId: await aProjectOf(named),
      title: 'Shelves',
      assigneeId: named.person.userId,
    },
  ],
  'an item given to them': async (named) => [
    'PATCH',
    `${named.workspace.path}/work-items/${await anItemOf(named)}`,
    { assigneeId: named.person.userId },
  ],
  'an item given to them as it moves': async (named) => [
    'PATCH',
    `${named.workspace.path}/work-items/${await anItemOf(named)}`,
    { assigneeId: named.person.userId, projectId: await aProjectOf(named, { name: 'Next' }) },
  ],
  'many items given to them': async (named) => [
    'POST',
    `${named.workspace.path}/work-items/changes`,
    {
      changes: [
        { itemId: await anItemOf(named), set: { assigneeId: named.person.userId } },
        { itemId: await anItemOf(named), set: { assigneeId: named.person.userId } },
      ],
    },
  ],
  'a field of an item that says them': async (named) => {
    const projectId = await aProjectOf(named);
    const fieldId = messageId(systemClock.now());
    await madeBy(named, 'POST', `${named.workspace.path}/projects/${projectId}/fields`, {
      id: fieldId,
      name: 'Asked by',
      kind: 'person',
    });
    return [
      'PATCH',
      `${named.workspace.path}/work-items/${await anItemOf(named, { projectId })}`,
      { fieldValues: { [fieldId]: named.person.userId } },
    ];
  },
  'a project made with them as its lead': ({ workspace, person }) => [
    'POST',
    `${workspace.path}/projects`,
    { templateId: 'blank', name: 'Launch', key: 'LCH', leadId: person.userId },
  ],
  'a project given to them': async (named) => [
    'PATCH',
    `${named.workspace.path}/projects/${await aProjectOf(named)}`,
    { leadId: named.person.userId },
  ],
  'an item of theirs changed': async (named) => [
    'PATCH',
    `${named.workspace.path}/work-items/${await anItemOf(named, { assigneeId: named.person.userId })}`,
    { title: 'Shelves and hooks' },
  ],
  'an item of theirs finished': async (named) => [
    'PATCH',
    `${named.workspace.path}/work-items/${await anItemOf(named, { assigneeId: named.person.userId })}`,
    { state: 'done' },
  ],
  'an item of theirs deleted': async (named) => [
    'DELETE',
    `${named.workspace.path}/work-items/${await anItemOf(named, { assigneeId: named.person.userId })}`,
    {},
  ],
  'a comment on an item of theirs': async (named) => [
    'POST',
    `${named.workspace.path}/work-items/${await anItemOf(named, { assigneeId: named.person.userId })}/comments`,
    { body: 'Ready on Monday?' },
  ],
  'a project they lead renamed': async (named) => [
    'PATCH',
    `${named.workspace.path}/projects/${await aProjectOf(named, { leadId: named.person.userId })}`,
    { name: 'Launch in spring' },
  ],
};

/** What an owner does in chat that names somebody, or reaches what is theirs. */
const CHAT_NAMING: Readonly<Record<string, Naming>> = {
  'a message that names them': ({ workspace, person }) => [
    'POST',
    `/api/channels/${workspace.channelId}/messages`,
    { id: messageId(systemClock.now()), content: `@${person.username} are you there?` },
  ],
  'a question given to them': async (named) => [
    'PUT',
    `/api/messages/${await aMessageOf(named, named.owner)}/knowledge`,
    {
      version: 0,
      isQuestion: true,
      assigneeId: named.person.userId,
      acceptedAnswerId: null,
      decisionNote: '',
      decisionUrl: null,
    },
  ],
  'a direct message with them': ({ workspace, person }) => [
    'POST',
    `${workspace.path}/dms`,
    { userId: person.userId },
  ],
  'a conversation with them': async (named) => [
    'POST',
    `${named.workspace.path}/conversations`,
    { userIds: [named.person.userId, await anotherMember(named)] },
  ],
  'them added to a channel': async (named) => {
    const channel = await madeBy(named, 'POST', `${named.workspace.path}/channels`, {
      name: 'launch',
    });
    return ['POST', `/api/channels/${channel.id}/members`, { userId: named.person.userId }];
  },
  'them taken out of a channel': ({ workspace, person }) => [
    'DELETE',
    `/api/channels/${workspace.channelId}/members/${person.userId}`,
    {},
  ],
  'them called to an incident': async (named) => {
    const id = messageId(systemClock.now());
    const path = `/api/channels/${named.workspace.channelId}/incident`;
    await madeBy(named, 'POST', path, { id, severity: 2 });
    return ['PUT', `${path}/${id}/responders/${named.person.userId}`, {}];
  },
  'them reported': ({ workspace, person }) => [
    'POST',
    `${workspace.path}/members/${person.userId}/report`,
    { reason: 'spam' },
  ],
  'a report of theirs decided': async (named) => {
    const reported = await post(
      `${named.workspace.path}/members/${await anotherMember(named)}/report`,
      { reason: 'spam' },
      named.person.other.cookie,
    );
    const { id } = (await reported.json()) as { id: string };
    return ['PUT', `/api/reports/${id}/decision`, { outcome: 'dismissed' }];
  },
  'a message of theirs deleted': async (named) => [
    'DELETE',
    `/api/messages/${await aMessageOf(named, named.person)}`,
    {},
  ],
  'a message of theirs answered': async (named) => [
    'POST',
    `/api/channels/${named.workspace.channelId}/messages`,
    {
      id: messageId(systemClock.now()),
      parentId: await aMessageOf(named, named.person),
      content: 'On Monday.',
    },
  ],
  'a message that comes to name them by an edit': async (named) => [
    'PATCH',
    `/api/messages/${await aMessageOf(named, named.owner)}`,
    { content: `@${named.person.username} when do we launch?` },
  ],
  'a thread of theirs resolved': async (named) => {
    const parentId = await aMessageOf(named, named.person);
    await madeBy(named, 'POST', `/api/channels/${named.workspace.channelId}/messages`, {
      id: messageId(systemClock.now()),
      parentId,
      content: 'On Monday.',
    });
    return ['POST', `/api/messages/${parentId}/resolve`, {}];
  },
  'a reaction to a message of theirs': async (named) => [
    'PUT',
    `/api/messages/${await aMessageOf(named, named.person)}/reactions/${encodeURIComponent('👍')}`,
    {},
  ],
  'a message of theirs pinned': async (named) => [
    'PUT',
    `/api/messages/${await aMessageOf(named, named.person)}/pin`,
    {},
  ],
  'a message of theirs reported': async (named) => [
    'POST',
    `/api/messages/${await aMessageOf(named, named.person)}/report`,
    { reason: 'spam' },
  ],
};

/** What an owner does to a member of the workspace. */
const CORE_NAMING: Readonly<Record<string, Naming>> = {
  'their role changed': ({ workspace, person }) => [
    'PATCH',
    `${workspace.path}/members/${person.userId}`,
    { role: 'admin' },
  ],
};

const NAMING: readonly { readonly name: string; readonly needs?: string; readonly act: Naming }[] =
  [
    ...Object.entries(PROJECTS_NAMING).map(([name, act]) => ({ name, needs: 'projects', act })),
    ...Object.entries(CHAT_NAMING).map(([name, act]) => ({ name, needs: 'chat', act })),
    ...Object.entries(CORE_NAMING).map(([name, act]) => ({ name, act })),
  ];

const ERASURE = 'the erasure of their account';
const DELETION = 'the deletion of the workspace';
const HANDOVER = 'the workspace handed to them';

/** What ends somebody's place among the others, and what it answers. */
const ENDINGS: Readonly<
  Record<string, { readonly ending: (named: Named) => Act; readonly answers: number }>
> = {
  [ERASURE]: { ending: ({ person }) => erasing(person), answers: 204 },
  'their removal': {
    ending:
      ({ workspace, owner, person }) =>
      () =>
        answered(
          send('DELETE', `${workspace.path}/members/${person.userId}`, {}, owner.ending.cookie),
        ),
    answers: 204,
  },
  [DELETION]: {
    ending:
      ({ workspace, owner }) =>
      () =>
        answered(
          post(`${workspace.path}/deletion`, { confirm: workspace.name }, owner.ending.cookie),
        ),
    answers: 200,
  },
  // Ends nobody's place, but has the workspace alone and then the accounts of its owners and of whom it is given to (#3198).
  [HANDOVER]: {
    ending:
      ({ workspace, person }) =>
      async () => {
        const { cookie } = await aServerAdministrator();
        return await answered(
          post(`/api/server/workspaces/${workspace.id}/owner`, { userId: person.userId }, cookie),
        );
      },
    // Its owners can sign in, which it finds once it holds them all.
    answers: 403,
  },
};

const NAMED_BARRIERS: Readonly<
  Record<string, (holding: Executor, named: Named) => Promise<unknown>>
> = {
  'the workspace': async (holding, { workspace }) =>
    await holding
      .selectFrom('workspaces')
      .select('id')
      .where('id', '=', workspace.id)
      .forUpdate()
      .execute(),
  'the person': async (holding, { person }) => await BARRIERS['the person'](holding, person),
  // As somebody else's write that names them holds it: an ending stops here, and what names them goes on past it (#3198).
  'the person, named by another': async (holding, { person }) =>
    await holding
      .selectFrom('users')
      .select('id')
      .where('id', '=', person.userId)
      .forKeyShare()
      .execute(),
};

/** Where each ending can be stopped. Only two of them take the person's account; the last is the one a hand-over is stopped at. */
const stopsAt = (ending: string, barrier: string): boolean => {
  if (ending === HANDOVER) return barrier === 'the person, named by another';
  return ending === ERASURE || barrier === 'the workspace';
};

const namedOrders = Object.entries(ENDINGS).flatMap(([ending, { ending: end, answers }]) =>
  Object.entries(NAMED_BARRIERS)
    .filter(([barrier]) => stopsAt(ending, barrier))
    .flatMap(([barrier, hold]) =>
      [true, false].map((actFirst) => ({ ending, end, answers, barrier, hold, actFirst })),
    ),
);

/** What in projects still names them. */
const workNaming = async ({ userId }: TestUser): Promise<readonly unknown[]> => {
  const { rows } = await sql`
    select 'item' as kind from work_items where assignee_id = ${userId}
    union all select 'project' from projects where lead_id = ${userId}`.execute(db);
  return rows;
};

describe('integration: what names or reaches somebody, beside the end of their place', () => {
  for (const { name, needs, act } of NAMING) {
    const suite = needs === undefined ? describe : describeNeeding(needs);
    suite(name, () => {
      test('done, with nothing beside it', async () => {
        const named = await aNamedPerson();
        const [method, path, body] = await act(named);
        expect((await send(method, path, body, named.owner.other.cookie)).ok).toBe(true);
      });

      test.each(namedOrders)(
        'beside $ending, held at $barrier, first: $actFirst',
        async ({ ending, end, answers, hold, actFirst }) => {
          const named = await aNamedPerson();
          const [method, path, body] = await act(named);
          // Asked only where projects runs: a build without it has none of its tables.
          const before = needs === 'projects' ? await workNaming(named.person) : [];
          const write: Act = () => answered(send(method, path, body, named.owner.other.cookie));
          const both = await inOrder(
            async (holding) => await hold(holding, named),
            actFirst ? [write, end(named)] : [end(named), write],
          );
          const [ended, written] = actFirst ? both.toReversed() : both;
          expect(written).toBeLessThan(500);
          expect(ended).toBe(answers);
          // A removal's work is taken off them later, by the worker that is told of it.
          if (needs === 'projects' && ending === ERASURE)
            expect(await workNaming(named.person)).toEqual([]);
          // What waited for the end of a place reads who is there again: nothing new is given to them, and in a workspace that
          // is gone nothing is done.
          if (needs === 'projects' && ending !== HANDOVER && !actFirst) {
            expect((await workNaming(named.person)).length).toBeLessThanOrEqual(before.length);
            if (ending === DELETION) expect(written).toBe(404);
          }
        },
      );
    });
  }
});

/** Each function under these modules that writes a session, a one-time row or a person, by a statement or the library's call. */
const writersInTheSource = (): readonly string[] => {
  const modules = join(import.meta.dir, '..', '..', 'modules');
  const writes =
    /\.(?:insertInto|updateTable|deleteFrom)\(\s*'(?:sessions|verifications|users)'|\b(?:insert\s+into|update|delete\s+from)\s+(?:sessions|verifications|users)\b|\b(?:createVerificationValue|issueSession)\(|\b(?:endSessionsOf|endWhatItOpened)\((?!\s*executor: )/g;
  const found = ['auth', 'users', 'setup', 'administration'].flatMap((module) =>
    readdirSync(join(modules, module), { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts'))
      .flatMap((file) => {
        const text = readFileSync(join(modules, module, file), 'utf8');
        return [...text.matchAll(writes)].map(({ index }) => {
          const declared = [
            ...text.slice(0, index).matchAll(/^(?:export\s+)?const\s+(\w+)(?:\s*:[^\n=]+)?\s*=/gm),
          ].at(-1);
          return `${module}/${file}#${declared?.[1] ?? '(module)'}`;
        });
      }),
  );
  return [...new Set(found)].toSorted();
};

describe('integration: the table of writers', () => {
  test('names every statement that writes a session, a one-time row or a person, and none that is gone', () => {
    const named = [...WRITERS.flatMap(({ writes = [] }) => writes), ...Object.keys(ALONE)];
    expect(named.toSorted()).toEqual([...writersInTheSource()]);
  });
});
