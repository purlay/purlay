/**
 * Which acts of the server's administrator ask for a recent sign-in (D-517), over the mounted application: every route of
 * the administrator is on the table below and says whether it asks or why it does not, and each is called with a session
 * older than `SERVER_CHANGE_SIGN_IN_MINUTES` to show it. The act is refused before anything is tried and again at the
 * saving, and an administrator whose provider does not answer has a way back.
 */
import { readFileSync } from 'node:fs';
import { afterAll, afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test';
import {
  cloneIntegrationDatabase,
  closeIntegrationDatabase,
  DROP_HOOK_MS,
  type Executor,
} from '@purlay/db';
import { MySignIn, SERVER_CHANGE_SIGN_IN_MINUTES, type ServerSmtpRequest } from '@purlay/types';
import { Value } from '@sinclair/typebox/value';
import { createWorkspace } from '../../modules/workspaces/workspaces';
import { ACTS_ASKING_RECENT_SIGN_IN } from '../../modules/auth/administrator-recent-sign-in';
import { deriveAuthSecret } from '../../modules/auth/better-auth';
import {
  runtimeServicesFrom,
  runtimeServicesHolder,
  type RuntimeHolder,
  type SettingsChange,
} from '../../modules/setup/runtime';
import {
  readSettings,
  readSettingsToBoot,
  readWorkspaceCreators,
  saveSettings,
} from '../../modules/setup/settings';
import { chatWorkspaceHooks } from '../../features/chat/channels/workspace-hooks';
import { systemClock } from '../../platform/clock';
import {
  DEVELOPMENT_ENCRYPTION_KEY,
  GITHUB_API_URL_DEFAULT,
  GITHUB_URL_DEFAULT,
} from '../../platform/config';
import { SESSION_COOKIE } from '../../platform/cookies';
import { credentialCipher } from '../../platform/crypto';
import { NO_LOG } from '../../platform/events';
import { withoutRequest } from '../../platform/logging';
import { atomicallyOn } from '../../platform/transactions';
import { inProcessEventBus } from '../../realtime/bus';
import { testNeeding } from '../../testing/needs';
import { aMovableClock, testConfig, testDependencies } from '../../testing/doubles';
import { aGitHubPerson, cookiesFrom } from '../../testing/github-sign-in';
import { aGitHubAppStub, GITHUB_APP_STUB } from '../../testing/github-app-stub';
import { aGitHubStub, GITHUB_STUB_CREDENTIALS, type GitHubStub } from '../../testing/github-stub';
import { anOidcStub, OIDC_STUB_CREDENTIALS, type OidcBehaviour } from '../../testing/oidc-stub';
import { routeSourceFiles } from '../../testing/route-sources';
import { aSession, aSignedInUser, type SignedInUser } from '../../testing/signed-in';
import { aScriptedRelay, type ScriptedRelay } from '../../testing/smtp-relay';
import { aUniqueSlug } from '../../testing/users';
import { passwordTurns } from '../../modules/auth/password-turns';
import { createApp, type HttpApplication } from './app';

// Each test goes over the administrator's routes on a database of its own: more than five seconds on a busy machine.
setDefaultTimeout(60_000);

const ORIGIN = 'https://purlay.test';
const MINUTE = 60_000;
const WINDOW = SERVER_CHANGE_SIGN_IN_MINUTES * MINUTE;
const RESET = `${import.meta.dir}/../../cli/admin-reset-password.ts`;
const cipher = credentialCipher(DEVELOPMENT_ENCRYPTION_KEY);
const RELAY_LOGIN = { user: 'mailer', pass: 'relay-pass-7311' };

const clones: (() => Promise<void>)[] = [];
const stops: (() => unknown)[] = [];
afterEach(async () => {
  for (const stop of stops.splice(0)) await stop();
  await Promise.all(
    clones.splice(0).map(async (drop) => {
      await drop();
    }),
  );
}, DROP_HOOK_MS);
afterAll(async () => {
  await closeIntegrationDatabase();
}, DROP_HOOK_MS);

interface Server {
  readonly app: HttpApplication;
  readonly db: Executor;
  readonly databaseUrl: string;
  readonly clock: ReturnType<typeof aMovableClock>;
  readonly holder: RuntimeHolder;
  /** What a start of the process does: the pair built from what the database holds. */
  readonly restart: () => Promise<void>;
  readonly github: GitHubStub;
  readonly relay: ScriptedRelay;
  /** Single sign-on's provider, played on a loopback port; what it does is a test's to change. */
  readonly provider: { readonly issuer: string; readonly behaviour: OidcBehaviour };
  /** Run when the server's try reaches GitHub: what happens while the administrator waits. */
  readonly whileTrying: { does: () => Promise<void> };
  readonly admin: SignedInUser;
  readonly second: SignedInUser;
  readonly member: SignedInUser;
  readonly pending: SignedInUser;
  readonly workspaceId: string;
  /** A workspace none of whose owners can sign in, with `member` in it. */
  readonly adriftId: string;
}

/** A server with every way in but passwords and the mail server connected, two administrators, a member and somebody who waits for approval. */
const aServer = async (): Promise<Server> => {
  // People signed in a window ago, so a test that lets it pass is at the present, which GitHub weighs an App's key by.
  const clock = aMovableClock(new Date(systemClock.now().getTime() - WINDOW - 1));
  const { db, drop, connectionString } = await cloneIntegrationDatabase();
  clones.push(drop);
  const person = aGitHubPerson();
  const github = aGitHubStub(person, {}, GITHUB_STUB_CREDENTIALS, {
    app: aGitHubAppStub({ id: person.id, login: person.login }),
  });
  const behind = github.serve(0);
  stops.push(behind.stop);
  const whileTrying = { does: (): Promise<void> => Promise.resolve() };
  const served = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch: async (request) => {
      await whileTrying.does();
      const { pathname, search } = new URL(request.url);
      return await fetch(`${behind.url}${pathname}${search}`, {
        method: request.method,
        headers: request.headers,
        redirect: 'manual',
        ...(request.method === 'GET' ? {} : { body: await request.arrayBuffer() }),
      });
    },
  });
  stops.push(async () => {
    await served.stop(true);
  });
  const githubAddress = `http://127.0.0.1:${String(served.port)}`;
  const google = await anOidcStub({ sub: 'grace', email: 'grace@gmail.com' });
  stops.push(google.serve(0).stop);
  const behaviour: OidcBehaviour = {};
  const provider = await anOidcStub({ sub: 'ada', email: 'ada@example.test' }, behaviour);
  stops.push(provider.serve(0).stop);
  const relay = await aScriptedRelay({ login: RELAY_LOGIN });
  stops.push(relay.stop);

  const holder = runtimeServicesHolder(NO_LOG);
  const build: SettingsChange['build'] = (settings, needsReentry) =>
    runtimeServicesFrom(
      settings,
      {
        database: db,
        baseUrl: ORIGIN,
        secret: deriveAuthSecret(DEVELOPMENT_ENCRYPTION_KEY),
        log: NO_LOG,
        githubUrls: { web: GITHUB_URL_DEFAULT, api: GITHUB_API_URL_DEFAULT },
        googleIssuer: google.issuer(),
        sessionTtlDays: 30,
        bus: inProcessEventBus(() => undefined, NO_LOG),
        clock,
        passwordTurns: passwordTurns(),
      },
      needsReentry,
      holder.sends,
    );
  const aPerson = async (
    name: string,
    columns: { is_server_admin?: boolean },
  ): Promise<SignedInUser> => {
    const person = await aSignedInUser(db, clock, name);
    await db
      .updateTable('users')
      .set({ email_verified: true, ...columns })
      .where('id', '=', person.userId)
      .execute();
    return person;
  };
  const admin = await aPerson('rs-admin', { is_server_admin: true });
  const second = await aPerson('rs-second', { is_server_admin: true });
  const member = await aPerson('rs-member', {});
  const pending = await aPerson('rs-pending', {});
  await db
    .updateTable('users')
    .set({ admission_state: 'pending' })
    .where('id', '=', pending.userId)
    .execute();
  const workspace = await atomicallyOn(db)(
    async (transaction) =>
      await createWorkspace(
        transaction,
        clock,
        member.userId,
        { name: 'Owned', slug: aUniqueSlug('owned') },
        chatWorkspaceHooks(),
      ),
  );
  const gone = await aPerson('rs-gone', {});
  const adrift = await atomicallyOn(db)(
    async (transaction) =>
      await createWorkspace(
        transaction,
        clock,
        gone.userId,
        { name: 'Adrift', slug: aUniqueSlug('adrift') },
        chatWorkspaceHooks(),
      ),
  );
  await db
    .insertInto('workspace_members')
    .values({ workspace_id: adrift.id, user_id: member.userId, role: 'member' })
    .execute();
  await db
    .updateTable('users')
    .set({ suspended_at: clock.now() })
    .where('id', '=', gone.userId)
    .execute();
  await saveSettings(db, cipher, clock, {
    github: GITHUB_STUB_CREDENTIALS,
    google: OIDC_STUB_CREDENTIALS,
    oidc: { issuer: provider.issuer(), ...OIDC_STUB_CREDENTIALS, name: undefined },
    smtp: relayOf(relay),
    passwordSignIn: false,
  });
  const boot = await readSettingsToBoot(db, cipher);
  holder.settle(build(boot.settings, boot.needsReentry));
  const app = createApp(
    testDependencies({
      database: db,
      config: testConfig({
        APP_URL: ORIGIN,
        TRUST_PROXY: true,
        GITHUB_URL: githubAddress,
        GITHUB_API_URL: githubAddress,
      }),
      clock,
      googleIssuer: google.issuer(),
      auth: holder.auth,
      services: holder,
      workspaceCreators: readWorkspaceCreators,
      settingsChange: { holder, cipher, clock, log: NO_LOG, build },
    }),
  );
  return {
    app,
    db,
    databaseUrl: connectionString,
    clock,
    holder,
    restart: async (): Promise<void> => {
      const { settings, needsReentry } = await readSettingsToBoot(db, cipher);
      await holder.replace(build(settings, needsReentry));
    },
    github,
    relay,
    provider: { issuer: provider.issuer(), behaviour },
    whileTrying,
    admin,
    second,
    member,
    pending,
    workspaceId: workspace.id,
    adriftId: adrift.id,
  };
};

const relayOf = (relay: ScriptedRelay): ServerSmtpRequest => ({
  smtpUrl: `smtp://${RELAY_LOGIN.user}:${RELAY_LOGIN.pass}@127.0.0.1:${String(relay.port)}`,
  from: 'purlay@example.test',
  allowPlaintext: false,
});

const call = async (
  server: Server,
  method: string,
  path: string,
  body: unknown,
  cookie: string | undefined,
): Promise<Response> =>
  await server.app.handle(
    new Request(`${ORIGIN}${path}`, {
      method,
      headers: {
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(method === 'GET' ? {} : { origin: ORIGIN }),
        ...(cookie === undefined ? {} : { cookie }),
        'x-forwarded-for': '203.0.113.7',
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  );

const codeOf = async (response: Response): Promise<string | undefined> => {
  const text = await response.text();
  if (text === '' || !text.startsWith('{')) return undefined;
  return (JSON.parse(text) as { error?: { code?: string } }).error?.code;
};

const REFUSED = [403, 'REAUTHENTICATION_REQUIRED'];

interface Act {
  /** The act of the one list, or why this route does not ask. */
  readonly asks: keyof typeof ACTS_ASKING_RECENT_SIGN_IN | { readonly because: string };
  /** The route as it is registered. */
  readonly route: string;
  /** The path and the body of a call the server takes, and what it answers. */
  readonly path?: (server: Server) => string;
  readonly body?: (server: Server) => unknown;
  /** Where it differs from the server of every other call: passwords sign in, and mail is sent or not. */
  readonly on?: 'passwords and mail' | 'passwords and no mail';
  readonly answers: number;
}

const reads = { because: 'it reads, and changes nothing' };
const emergency = { because: 'it takes access away, which must not wait for anything' };
const suspending = {
  because: 'it closes a workspace or opens it again as it was, which must not wait for anything',
};
const instance = { because: 'it says what this server is or allows, and opens no account' };
const policy = { because: 'it opens no way in' };
const module = { because: 'it is about modules and the facts between them, not about accounts' };
const push = { because: 'a push goes to devices people registered, and signs nobody in' };
const admission = {
  because: 'it is about an account that waits, whose owner signs in on their own',
};
const issues = { because: 'the App writes issues, and signs nobody in' };

const NOBODY = '01890000-0000-7000-8000-000000000000';
const memberPath =
  (rest: string) =>
  (server: Server): string =>
    `/api/server/users/${server.member.userId}${rest}`;

/** Every route of the server's administrator. A route that is not here fails the first test below. */
/** Chat's: a server without it has no such route to call. */
const REPORTS: Act = { route: 'GET /api/server/reports', asks: reads, answers: 200 };

const ACTS: readonly Act[] = [
  // Before the ways in are disconnected: the last of them is kept while passwords do not sign in.
  {
    route: 'POST /api/server/policy',
    asks: 'passwordSignIn',
    body: () => ({ passwordSignIn: true }),
    answers: 204,
  },
  // Before the ways in are disconnected too: whom it goes to has to be able to sign in.
  {
    route: 'GET /api/server/workspaces/:workspaceId/owner-candidates',
    asks: reads,
    path: (s) => `/api/server/workspaces/${s.adriftId}/owner-candidates`,
    answers: 200,
  },
  {
    route: 'POST /api/server/workspaces/:workspaceId/owner',
    asks: 'handOverWorkspace',
    path: (s) => `/api/server/workspaces/${s.adriftId}/owner`,
    body: (s) => ({ userId: s.member.userId }),
    answers: 200,
  },
  {
    route: 'POST /api/server/workspaces/:workspaceId/suspend',
    asks: suspending,
    path: (s) => `/api/server/workspaces/${s.adriftId}/suspend`,
    body: () => ({ reason: 'a reason' }),
    answers: 204,
  },
  {
    route: 'POST /api/server/workspaces/:workspaceId/deletion',
    asks: 'deleteWorkspace',
    path: (s) => `/api/server/workspaces/${s.adriftId}/deletion`,
    body: () => ({ confirm: 'Adrift' }),
    answers: 200,
  },
  {
    route: 'DELETE /api/server/workspaces/:workspaceId/deletion',
    asks: { because: 'it takes back their own request, and the workspace is as it was' },
    path: (s) => `/api/server/workspaces/${s.adriftId}/deletion`,
    answers: 204,
  },
  {
    route: 'POST /api/server/workspaces/:workspaceId/restore',
    asks: suspending,
    path: (s) => `/api/server/workspaces/${s.adriftId}/restore`,
    answers: 204,
  },
  { route: 'POST /api/server/smtp', asks: 'smtp', body: (s) => relayOf(s.relay), answers: 200 },
  {
    route: 'POST /api/server/oidc',
    asks: 'oidc',
    body: (s) => ({ issuer: s.provider.issuer, ...OIDC_STUB_CREDENTIALS }),
    answers: 200,
  },
  {
    route: 'POST /api/server/github',
    asks: 'github',
    body: () => GITHUB_STUB_CREDENTIALS,
    answers: 200,
  },
  {
    route: 'POST /api/server/google',
    asks: 'google',
    body: () => OIDC_STUB_CREDENTIALS,
    answers: 200,
  },
  { route: 'DELETE /api/server/smtp', asks: 'smtp', answers: 204 },
  { route: 'DELETE /api/server/oidc', asks: 'oidc', answers: 204 },
  { route: 'DELETE /api/server/google', asks: 'google', answers: 204 },
  {
    route: 'DELETE /api/server/github',
    asks: 'github',
    body: () => ({ confirmLastChannel: true }),
    answers: 204,
  },
  {
    route: 'POST /api/server/users/:userId/admin',
    asks: 'grantAdministrator',
    path: memberPath('/admin'),
    body: () => ({ isServerAdmin: true }),
    answers: 204,
  },
  {
    route: 'POST /api/server/users/:userId/two-factor/off',
    asks: 'turnOffTwoFactor',
    path: memberPath('/two-factor/off'),
    body: () => ({}),
    answers: 204,
  },
  {
    route: 'POST /api/server/users/:userId/password-link',
    asks: 'copyPasswordLink',
    path: memberPath('/password-link'),
    body: () => ({ locale: 'en' }),
    on: 'passwords and no mail',
    answers: 201,
  },
  // The same route where the server can send mail: the link goes to the person and to nobody else.
  {
    route: 'POST /api/server/users/:userId/password-link',
    asks: { because: 'the link is mailed to the account’s own address, and not shown' },
    path: memberPath('/password-link'),
    body: () => ({ locale: 'en' }),
    on: 'passwords and mail',
    answers: 201,
  },
  ...(['passwords and no mail', 'passwords and mail'] as const).map((on) => ({
    route: 'POST /api/server/people',
    asks: { because: 'whoever holds the link gets an account of their own, with nothing in it' },
    body: () => ({ email: `new-${crypto.randomUUID()}@example.test`, locale: 'en' }),
    on,
    answers: 201,
  })),
  {
    route: 'DELETE /api/server/password-links/:linkId',
    asks: emergency,
    path: () => `/api/server/password-links/${NOBODY}`,
    answers: 204,
  },
  // Taking the role back is the other half of the same route.
  {
    route: 'POST /api/server/users/:userId/admin',
    asks: emergency,
    path: (s) => `/api/server/users/${s.second.userId}/admin`,
    body: () => ({ isServerAdmin: false }),
    answers: 204,
  },
  {
    route: 'POST /api/server/users/:userId/revoke-sessions',
    asks: emergency,
    path: memberPath('/revoke-sessions'),
    body: () => ({}),
    answers: 204,
  },
  {
    route: 'PUT /api/server/accounts/:userId/suspension',
    asks: emergency,
    path: (s) => `/api/server/accounts/${s.member.userId}/suspension`,
    answers: 204,
  },
  {
    route: 'DELETE /api/server/accounts/:userId/suspension',
    asks: { because: 'it undoes a suspension: the account signs in as it did before' },
    path: (s) => `/api/server/accounts/${s.member.userId}/suspension`,
    answers: 204,
  },
  {
    route: 'POST /api/server/users/:userId/admission',
    asks: admission,
    path: (s) => `/api/server/users/${s.pending.userId}/admission`,
    body: () => ({ decision: 'approved' }),
    answers: 204,
  },
  {
    route: 'POST /api/server/users/approve',
    asks: admission,
    body: (s) => ({ userIds: [s.pending.userId] }),
    answers: 200,
  },
  {
    route: 'POST /api/server/policy',
    asks: policy,
    body: () => ({ signUp: 'open' }),
    answers: 204,
  },
  {
    route: 'POST /api/server/policy',
    asks: policy,
    body: () => ({ requireTwoFactor: false }),
    answers: 204,
  },
  {
    route: 'POST /api/server/policy',
    asks: policy,
    body: () => ({ passwordSignIn: false }),
    answers: 204,
  },
  {
    route: 'POST /api/server/policy',
    asks: policy,
    body: () => ({ sessionIdleTimeoutHours: null }),
    answers: 204,
  },
  {
    route: 'POST /api/server/policy',
    asks: policy,
    body: () => ({ sessionMaxAgeDays: null }),
    answers: 204,
  },
  {
    route: 'POST /api/server/creators',
    asks: instance,
    body: () => ({ workspaceCreators: { kind: 'anyone' } }),
    answers: 204,
  },
  {
    route: 'POST /api/server/preferences',
    asks: instance,
    body: () => ({ displayName: 'Analytical' }),
    answers: 204,
  },
  {
    route: 'POST /api/server/workspaces/:workspaceId/quota',
    asks: instance,
    path: (s) => `/api/server/workspaces/${s.workspaceId}/quota`,
    body: () => ({ quotaBytes: 5_000_000_000 }),
    answers: 204,
  },
  {
    route: 'POST /api/server/workspaces/:workspaceId/modules',
    asks: module,
    path: (s) => `/api/server/workspaces/${s.workspaceId}/modules`,
    body: () => ({ module: 'projects', state: 'inherit' }),
    answers: 204,
  },
  {
    route: 'POST /api/server/modules/:moduleId/suspension',
    asks: module,
    path: () => '/api/server/modules/projects/suspension',
    body: () => ({ state: 'running' }),
    answers: 200,
  },
  {
    route: 'POST /api/server/outbox/requeue',
    asks: module,
    body: () => ({ ids: [NOBODY], reason: 'again' }),
    answers: 200,
  },
  {
    route: 'POST /api/server/outbox/discard',
    asks: module,
    body: () => ({ ids: [NOBODY], reason: 'over' }),
    answers: 200,
  },
  { route: 'PUT /api/server/push', asks: push, body: () => ({ enabled: false }), answers: 200 },
  {
    route: 'POST /api/server/mail-test',
    asks: { because: 'it sends one letter to the administrator’s own address, as mail is set now' },
    body: () => ({}),
    answers: 200,
  },
  {
    route: 'POST /api/server/github-app',
    asks: issues,
    body: () => GITHUB_APP_STUB,
    answers: 200,
  },
  { route: 'DELETE /api/server/github-app', asks: issues, answers: 204 },
  {
    route: 'PUT /api/server/waiting-letters',
    asks: { because: 'it turns the administrator’s own letters on or off, and nothing else' },
    body: () => ({ on: false }),
    answers: 200,
  },
  { route: 'GET /api/server/waiting-letters', asks: reads, answers: 200 },
  { route: 'GET /api/server/push', asks: reads, answers: 200 },
  { route: 'GET /api/server/preferences', asks: reads, answers: 200 },
  { route: 'GET /api/server/backups', asks: reads, answers: 200 },
  { route: 'GET /api/server/mail-test', asks: reads, answers: 200 },
  { route: 'GET /api/server/overview', asks: reads, answers: 200 },
  { route: 'GET /api/server/operations', asks: reads, answers: 200 },
  { route: 'GET /api/server/users', asks: reads, answers: 200 },
  { route: 'GET /api/server/password-links', asks: reads, answers: 200 },
  { route: 'GET /api/server/users/:userId', asks: reads, path: memberPath(''), answers: 200 },
  { route: 'GET /api/server/workspaces', asks: reads, answers: 200 },
  {
    route: 'GET /api/server/workspaces/:workspaceId',
    asks: reads,
    path: (s) => `/api/server/workspaces/${s.workspaceId}`,
    answers: 200,
  },
  {
    route: 'POST /api/server/workspaces',
    asks: {
      because:
        'the workspace is new and empty, it is another person’s, and the administrator is given no way into it (D-567)',
    },
    body: (s) => ({
      name: 'Made',
      slug: `made-${s.workspaceId.slice(-12)}`,
      ownerEmail: s.admin.email,
    }),
    answers: 201,
  },
  { route: 'GET /api/server/outbox', asks: reads, answers: 200 },
  {
    route: 'GET /api/server/outbox/:id',
    asks: reads,
    path: () => `/api/server/outbox/${NOBODY}`,
    answers: 404,
  },
  { route: 'GET /api/server/audit', asks: reads, answers: 200 },
  {
    route: 'GET /api/server/audit/export',
    asks: reads,
    path: () => '/api/server/audit/export?format=ndjson',
    answers: 200,
  },
  { route: 'GET /api/server/modules', asks: reads, answers: 200 },
  { route: 'GET /api/server/settings', asks: reads, answers: 200 },
  { route: 'GET /api/server/accounts', asks: reads, answers: 200 },
  REPORTS,
];

const answerTo = async (server: Server, act: Act, cookie: string): Promise<Response> => {
  const [method = '', template = ''] = act.route.split(' ');
  return await call(server, method, act.path?.(server) ?? template, act.body?.(server), cookie);
};

/** The routes of the administrator as the application registers them: method and path. */
const registered = (): string[] =>
  routeSourceFiles()
    .flatMap((file) => [
      ...readFileSync(file, 'utf8').matchAll(
        /\.(get|post|put|patch|delete)\(\s*'(\/api\/server\/[^']*)'/g,
      ),
    ])
    .map((match) => `${(match[1] ?? '').toUpperCase()} ${match[2] ?? ''}`)
    .sort();

/** Each act on the server it is called on: `usual`, or one of its own whose sessions are as old as the usual one's. */
const serverOf = async (act: Act, usual: Server, sessionsAge: number): Promise<Server> => {
  if (act.on === undefined) return usual;
  // Made after requests have been answered, and not part of one.
  const server = await withoutRequest(aServer);
  await saveSettings(server.db, cipher, server.clock, {
    passwordSignIn: true,
    ...(act.on === 'passwords and no mail' ? { smtp: null } : {}),
  });
  await server.restart();
  server.clock.advance(sessionsAge);
  return server;
};

const isAsked = (act: Act): boolean => typeof act.asks === 'string';

describe('integration: which acts of the server’s administrator ask for a recent sign-in', () => {
  test('every route of the administrator says that it asks, or why it does not', () => {
    expect([...new Set(ACTS.map((act) => act.route))].sort()).toEqual(registered());
  });

  test('every act on the list is an act of a route', () => {
    const asked = new Set(ACTS.flatMap(({ asks }) => (typeof asks === 'string' ? [asks] : [])));
    expect([...asked].sort()).toEqual(
      (
        Object.keys(ACTS_ASKING_RECENT_SIGN_IN) as (keyof typeof ACTS_ASKING_RECENT_SIGN_IN)[]
      ).sort(),
    );
  });
});

describe('integration: a recent sign-in for what the server’s administrator changes', () => {
  test('from an older session each act that asks is refused before anything is tried, and every other is taken', async () => {
    const server = await aServer();
    const before = await readSettings(server.db, cipher);
    server.clock.advance(WINDOW + 1);
    let tried = 0;
    server.whileTrying.does = (): Promise<void> => {
      tried += 1;
      return Promise.resolve();
    };
    for (const act of ACTS.filter(isAsked)) {
      const on = await serverOf(act, server, WINDOW + 1);
      const response = await answerTo(on, act, on.admin.cookie);
      expect([act.route, response.status, await codeOf(response)]).toEqual([act.route, ...REFUSED]);
    }
    expect(tried).toBe(0);
    expect(server.relay.commands).toHaveLength(0);
    expect(await readSettings(server.db, cipher)).toEqual(before);
    expect(
      await server.db
        .selectFrom('server_audit_log')
        .select('id')
        .where('actor_user_id', '=', server.admin.userId)
        .execute(),
    ).toEqual([]);
    for (const act of ACTS.filter((each) => !isAsked(each) && each !== REPORTS)) {
      const on = await serverOf(act, server, WINDOW + 1);
      const response = await answerTo(on, act, on.admin.cookie);
      expect([act.route, response.status]).toEqual([act.route, act.answers]);
      // Read to its end: an export goes on while it is read.
      await response.text();
    }
  });

  testNeeding('chat')(
    'from an older session the reports are read as anything read is',
    async () => {
      const server = await aServer();
      server.clock.advance(WINDOW + 1);
      const response = await answerTo(server, REPORTS, server.admin.cookie);
      expect(response.status).toBe(REPORTS.answers);
    },
  );

  test('from a session signed in within the time every act that asks is taken', async () => {
    const server = await aServer();
    server.clock.advance(WINDOW);
    for (const act of ACTS.filter(isAsked)) {
      const on = await serverOf(act, server, WINDOW);
      const response = await answerTo(on, act, on.admin.cookie);
      expect([act.route, response.status]).toEqual([act.route, act.answers]);
      // A hand-over answers the workspace and a deletion its date, not that the settings were taken.
      if (act.answers === 200 && act.asks !== 'handOverWorkspace' && act.asks !== 'deleteWorkspace')
        expect(await response.json()).toEqual({ ok: true });
    }
  });

  test('passwords are let in again from a recent sign-in only, and turned off or left as they are from any', async () => {
    const server = await aServer();
    server.clock.advance(WINDOW + 1);
    const passwords = async (on: boolean): Promise<readonly unknown[]> => {
      const response = await call(
        server,
        'POST',
        '/api/server/policy',
        { passwordSignIn: on },
        server.admin.cookie,
      );
      return [response.status, await codeOf(response)];
    };
    const signIn = async (): Promise<boolean> =>
      (await readSettings(server.db, cipher)).passwordSignIn;

    expect(await passwords(true)).toEqual(REFUSED);
    expect(await signIn()).toBe(false);
    await saveSettings(server.db, cipher, server.clock, { passwordSignIn: true });
    await server.restart();
    expect(await passwords(true)).toEqual([204, undefined]);
    expect(await passwords(false)).toEqual([204, undefined]);
    expect(await signIn()).toBe(false);
  });

  test('a session handed to the application is as old as the sign-in behind it', async () => {
    const server = await aServer();
    const signedInAt = server.clock.now();
    server.clock.advance(WINDOW + 1);
    const { token, sessionId } = await aSession(server.db, server.clock, server.admin.userId);
    await server.db
      .insertInto('session_authentication_evidence')
      .values({
        session_id: sessionId,
        user_id: server.admin.userId,
        method: 'password',
        authenticated_at: signedInAt,
      })
      .execute();
    const response = await call(
      server,
      'DELETE',
      '/api/server/google',
      undefined,
      `${SESSION_COOKIE}=${token}`,
    );
    expect([response.status, await codeOf(response)]).toEqual(REFUSED);
  });

  test('the time that runs out while the settings are tried is asked about again, and nothing is saved', async () => {
    const server = await aServer();
    const before = await readSettings(server.db, cipher);
    server.whileTrying.does = (): Promise<void> => {
      server.clock.advance(WINDOW + 1);
      return Promise.resolve();
    };
    const response = await call(
      server,
      'POST',
      '/api/server/github',
      GITHUB_STUB_CREDENTIALS,
      server.admin.cookie,
    );
    expect([response.status, await codeOf(response)]).toEqual(REFUSED);
    expect(await readSettings(server.db, cipher)).toEqual(before);
  });

  test('a session that ends while the settings are tried is no administrator’s', async () => {
    const server = await aServer();
    server.whileTrying.does = async (): Promise<void> => {
      await server.db.deleteFrom('sessions').where('id', '=', server.admin.sessionId).execute();
    };
    const response = await call(
      server,
      'POST',
      '/api/server/github',
      GITHUB_STUB_CREDENTIALS,
      server.admin.cookie,
    );
    expect([response.status, await codeOf(response)]).toEqual([404, 'ROUTE_NOT_FOUND']);
  });

  test('somebody who is not an administrator is told nothing of it, however old their session', async () => {
    const server = await aServer();
    server.clock.advance(WINDOW + 1);
    for (const act of ACTS.filter(isAsked)) {
      const response = await answerTo(server, act, server.member.cookie);
      expect([act.route, response.status, await codeOf(response)]).toEqual([
        act.route,
        404,
        'ROUTE_NOT_FOUND',
      ]);
    }
  });

  test('how one signs in says how long the sign-in stays recent, and then nought', async () => {
    const server = await aServer();
    const seconds = async (): Promise<number | undefined> => {
      const response = await call(server, 'GET', '/api/me/sign-in', undefined, server.admin.cookie);
      const body = await response.json();
      if (!Value.Check(MySignIn, body)) throw new Error('not the contract');
      return body.recentSignInSeconds;
    };
    expect(await seconds()).toBe(SERVER_CHANGE_SIGN_IN_MINUTES * 60);
    server.clock.advance(10 * MINUTE);
    expect(await seconds()).toBe((SERVER_CHANGE_SIGN_IN_MINUTES - 10) * 60);
    server.clock.advance(WINDOW);
    expect(await seconds()).toBe(0);
  });

  test('an administrator whose only way in is a provider that does not answer comes back with a password set on the server', async () => {
    const server = await aServer();
    await server.db
      .insertInto('accounts')
      .values({
        user_id: server.admin.userId,
        provider_id: 'oidc',
        account_id: `${server.provider.issuer}|ada`,
      })
      .execute();
    // Passwords are off here, as a server with single sign-on may have them; the reset turns them on again.
    server.provider.behaviour.discovery = 'unreachable';
    server.clock.advance(WINDOW + 1);
    const disconnect = async (cookie: string): Promise<Response> =>
      await call(server, 'DELETE', '/api/server/oidc', undefined, cookie);
    expect((await disconnect(server.admin.cookie)).status).toBe(403);

    const password = 'recovered on the server 7';
    // The command itself, as whoever runs the server runs it.
    const reset = Bun.spawnSync(['bun', '--no-env-file', 'run', RESET, server.admin.email], {
      stdin: Buffer.from(`${password}\n`),
      env: { ...process.env, DATABASE_URL: server.databaseUrl },
    });
    expect([reset.exitCode, reset.stderr.toString()]).toEqual([0, '']);
    expect(reset.stdout.toString()).toContain('Password sign-in is on again.');
    await server.restart();
    const signedIn = await call(
      server,
      'POST',
      '/auth/sign-in/email',
      { email: server.admin.email, password },
      undefined,
    );
    expect(signedIn.status).toBe(200);
    expect((await disconnect(cookiesFrom(signedIn))).status).toBe(204);
  });
});
