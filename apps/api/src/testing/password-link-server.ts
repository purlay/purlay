/**
 * A server on a database of its own whose administrators make links to choose a password (D-503), for the tests of what a
 * link does (`password-links.integration.test.ts`, `person-links.integration.test.ts`) and of what happens beside it
 * (`password-links-race.integration.test.ts`, `person-links-race.integration.test.ts`).
 */
import { hashPassword } from 'better-auth/crypto';
import { sql, type Executor } from '@purlay/db';
import type { ServerFrame, Topic } from '@purlay/types';
import { createApp, type HttpApplication } from '../ingress/http/app';
import type { AuthDependencies } from '../modules/auth/better-auth';
import { serializeServerAdministrators } from '../modules/auth/server-administrator';
import { systemClock } from '../platform/clock';
import { SESSION_COOKIE } from '../platform/cookies';
import type { MailMessage } from '../platform/mail';
import { inProcessBackplane, type Backplane } from '../realtime/bus';
import {
  aMovableClock,
  aRecordingLogger,
  aRecordingOutbox,
  testConfig,
  testDependencies,
} from './doubles';
import { aSession, aTestAuth } from './signed-in';
import { codeAt, withDistinctCodes } from './totp';
import { aUserRow, type TestUser } from './users';

export const ORIGIN = 'https://purlay.test';
export const OLD = 'analytical engine 1843';
export const NEW = 'a brand new passphrase 9';

export interface LinkTestServer {
  readonly app: HttpApplication;
  /** The sign-in library's instance, for what a test asks of it beside the routes. */
  readonly auth: ReturnType<typeof aTestAuth>;
  readonly db: Executor;
  readonly clock: ReturnType<typeof aMovableClock>;
  /** The letters sent; nothing where the server cannot send mail. */
  readonly letters: readonly MailMessage[];
  readonly published: readonly [Topic, ServerFrame][];
  /** Every line logged, as text. */
  readonly logged: () => string;
}

export const aLinkServer = (
  db: Executor,
  {
    mail = true,
    passwords = true,
    signUp = 'invite-only',
    auth: given = {},
  }: {
    readonly mail?: boolean;
    readonly passwords?: boolean;
    readonly signUp?: 'invite-only' | 'open';
    /** What a test hands the sign-in library's instance besides. */
    readonly auth?: Partial<Omit<AuthDependencies, 'database'>>;
  } = {},
): LinkTestServer => {
  const clock = aMovableClock(systemClock.now());
  const outbox = aRecordingOutbox();
  const { log, lines } = aRecordingLogger();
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
  const auth = aTestAuth(db, {
    baseUrl: ORIGIN,
    clock,
    log,
    ...(mail ? { mailer: outbox } : {}),
    bus: backplane.node(() => undefined, log),
    settings: { github: undefined, oidc: undefined, google: undefined, signUp },
    signInPolicy: { requireTwoFactor: false, passwordSignIn: passwords },
    ...given,
  });
  const config = testConfig({ APP_URL: ORIGIN, TRUST_PROXY: true });
  return {
    app: createApp(testDependencies({ database: db, config, auth, clock, backplane, log })),
    auth,
    db,
    clock,
    letters: outbox.posted,
    published,
    logged: () => JSON.stringify(lines),
  };
};

export interface LinkPerson extends TestUser {
  readonly sessionId: string;
  readonly cookie: string;
}

/** Somebody signed in now, with a password unless told otherwise, their address proved. */
export const aLinkPerson = async (
  { db, clock }: Pick<LinkTestServer, 'db' | 'clock'>,
  name: string,
  {
    password = true,
    verified = true,
    administers = false,
  }: { password?: boolean; verified?: boolean; administers?: boolean } = {},
): Promise<LinkPerson> => {
  const user = await aUserRow(db, name);
  await db
    .updateTable('users')
    .set({ email_verified: verified, is_server_admin: administers })
    .where('id', '=', user.userId)
    .execute();
  if (password)
    await db
      .insertInto('accounts')
      .values({
        user_id: user.userId,
        provider_id: 'credential',
        account_id: user.userId,
        password: await hashPassword(OLD),
      })
      .execute();
  const { token, sessionId } = await aSession(db, clock, user.userId);
  return { ...user, sessionId, cookie: `${SESSION_COOKIE}=${token}` };
};

let clients = 0;
/** A client address no other request of the run has come from. */
export const aClient = (): string => {
  clients += 1;
  return `198.19.${String(Math.floor(clients / 250))}.${String((clients % 250) + 1)}`;
};

export const call = async (
  server: LinkTestServer,
  method: string,
  path: string,
  { body, cookie, client = aClient() }: { body?: unknown; cookie?: string; client?: string } = {},
): Promise<Response> => {
  const text = body === undefined ? undefined : JSON.stringify(body);
  return await server.app.handle(
    new Request(`${ORIGIN}${path}`, {
      method,
      headers: {
        origin: ORIGIN,
        'x-forwarded-for': client,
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

export const errorOf = async (
  response: Response,
): Promise<{ code?: string; details?: { reason?: string } }> =>
  ((await response.clone().json()) as { error?: { code?: string; details?: { reason?: string } } })
    .error ?? {};

export const makeLink = async (
  server: LinkTestServer,
  admin: LinkPerson,
  userId: string,
  locale: 'en' | 'tr' = 'en',
): Promise<Response> =>
  await call(server, 'POST', `/api/server/users/${userId}/password-link`, {
    body: { locale },
    cookie: admin.cookie,
  });

/** Adds a person by an address no account has. */
export const addPerson = async (
  server: LinkTestServer,
  admin: LinkPerson,
  email: string,
  more: { readonly name?: string; readonly locale?: 'en' | 'tr' } = {},
): Promise<Response> =>
  await call(server, 'POST', '/api/server/people', {
    body: { email, locale: 'en', ...more },
    cookie: admin.cookie,
  });

const tokenIn = (text: string | undefined): string => {
  const token = /\/sign-in\/password#([0-9a-f]{64})/.exec(text ?? '')?.[1];
  if (token === undefined) throw new Error('no link to choose a password');
  return token;
};

/** The token of a link made now, read where the person would read it: in the letter, or in what the administrator is shown. */
export const aToken = async (
  server: LinkTestServer,
  admin: LinkPerson,
  userId: string,
): Promise<string> => {
  return await tokenOf(server, async () => await makeLink(server, admin, userId));
};

/** The same of a link that adds a person. */
export const aPersonToken = async (
  server: LinkTestServer,
  admin: LinkPerson,
  email: string,
  more: { readonly name?: string; readonly locale?: 'en' | 'tr' } = {},
): Promise<string> =>
  await tokenOf(server, async () => await addPerson(server, admin, email, more));

const tokenOf = async (server: LinkTestServer, make: () => Promise<Response>): Promise<string> => {
  const before = server.letters.length;
  const made = await make();
  if (made.status !== 201) throw new Error(`no link was made: ${await made.text()}`);
  const { url } = (await made.json()) as { url?: string };
  return tokenIn(url ?? server.letters[before]?.text);
};

export const preview = async (
  server: LinkTestServer,
  token: string,
  client?: string,
): Promise<Response> =>
  await call(server, 'POST', '/auth/password-link/preview', {
    body: { token },
    ...(client === undefined ? {} : { client }),
  });

export const consume = async (
  server: LinkTestServer,
  token: string,
  password = NEW,
  client?: string,
  name?: string,
): Promise<Response> =>
  await call(server, 'POST', '/auth/password-link/consume', {
    body: { token, password, ...(name === undefined ? {} : { name }) },
    ...(client === undefined ? {} : { client }),
  });

/** Whether the password signs in to the account. */
export const signsIn = async (
  server: LinkTestServer,
  email: string,
  password: string,
): Promise<boolean> =>
  (await call(server, 'POST', '/auth/sign-in/email', { body: { email, password } })).status === 200;

/** The second step turned on by its first code, that of `now`: the key, of which the next period's code is free. */
export const turnSecondStepOn = async (
  server: LinkTestServer,
  { cookie }: Pick<LinkPerson, 'cookie'>,
  now: number,
): Promise<Buffer> => {
  const { key } = await withDistinctCodes(async () => {
    const begun = await call(server, 'POST', '/auth/two-factor/enable', {
      cookie,
      body: { password: OLD },
    });
    return (await begun.json()) as { totpURI: string };
  }, now);
  const on = await call(server, 'POST', '/auth/two-factor/verify-totp', {
    cookie,
    body: { code: codeAt(key, now) },
  });
  if (on.status !== 200) throw new Error(`the second step was not turned on: ${await on.text()}`);
  return key;
};

/** The links kept for the account, open or not. */
export const linksOf = async (
  db: Executor,
  userId: string,
): Promise<{ identifier: string; value: string }[]> =>
  await db
    .selectFrom('verifications')
    .select(['identifier', 'value'])
    .where('identifier', 'like', 'purlay-password-link:%')
    .where(sql<boolean>`value::jsonb ->> 'userId' = ${userId}`)
    .execute();

/** What the server's trail says was done to the account and by whom, by the name of the act: acts of one instant have no order. */
export const trailOf = async (
  db: Executor,
  userId: string,
): Promise<{ action: string; actor_user_id: string | null }[]> =>
  await db
    .selectFrom('server_audit_log')
    .select(['action', 'actor_user_id'])
    .where('target_user_id', '=', userId)
    .orderBy('action')
    .execute();

/** Until so many of the database's connections wait for a lock. Asked outside a transaction, inside which the answer stays the first. */
export const waitingFor = async (db: Executor, count: number): Promise<void> => {
  const deadline = performance.now() + 10_000;
  for (;;) {
    const { rows } = await sql<{ waiting: number }>`
      select count(*)::int as waiting from pg_stat_activity
       where datname = current_database() and cardinality(pg_blocking_pids(pid)) > 0`.execute(db);
    if ((rows[0]?.waiting ?? 0) >= count) return;
    if (performance.now() > deadline) throw new Error('the act never came to the lock');
  }
};

/**
 * Both acts waiting at the administrators' lock, the first ahead of the second, and then let go. `holder` is another pool than
 * the server's, so that the lock takes no connection from the acts.
 */
export const inTurn = async (
  holder: Executor,
  first: () => Promise<Response>,
  second: () => Promise<Response>,
): Promise<readonly [Response, Response]> => {
  const sent: Promise<Response>[] = [];
  await holder.transaction().execute(async (holding) => {
    await serializeServerAdministrators(holding);
    sent.push(first());
    await waitingFor(holder, 1);
    sent.push(second());
    await waitingFor(holder, 2);
  });
  const [one, two] = await Promise.all(sent);
  if (one === undefined || two === undefined) throw new Error('an act was not sent');
  return [one, two];
};
