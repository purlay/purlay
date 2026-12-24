/**
 * Choosing a new password by a mailed link, through the real application (D-363, which amends D-179 §4):
 * the three routes of Purlay's own, every answer to the asker the same whatever the address is, the link
 * kept only as a digest, shown before it is spent, spent once — from two tabs at once too — and a reset
 * that opens no session, turns nothing off and ends every session of the account.
 *
 * On a database of its own: the account row lock that makes the spend once is held by real connections,
 * and the counters are committed rows. Each link is read out of the mail the outbox was handed.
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
import { PASSWORD_RESET_TTL_MINUTES, type ServerFrame, type Topic } from '@purlay/types';
import { SESSION_COOKIE } from '../../platform/cookies';
import { sessionTopic } from '../../platform/events';
import { inProcessBackplane, type Backplane } from '../../realtime/bus';
import type { MailMessage } from '../../platform/mail';
import { tokenDigest } from '../../platform/tokens';
import {
  aMovableClock,
  aRecordingLogger,
  aRecordingOutbox,
  testConfig,
  testDependencies,
} from '../../testing/doubles';
import { aSession, aTestAuth } from '../../testing/signed-in';
import { aUserRow, type TestUser } from '../../testing/users';
import {
  PASSWORD_RESET_REQUESTS_PER_HOUR,
  PASSWORD_RESET_TRIES_PER_CLIENT,
  PASSWORD_RESETS_PER_ADDRESS,
  PASSWORD_RESETS_PER_ADDRESS_AND_CLIENT,
} from '../../modules/auth/password-reset';
import { createApp, type HttpApplication } from './app';

const ORIGIN = 'https://purlay.test';
const OLD = 'analytical engine 1843';
const NEW = 'a brand new passphrase 9';

let cloned: ClonedDatabase;
let db: Executor;

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
  db = cloned.db;
  // Holds the window of a spend open, so two at once really meet at the account's row lock.
  await sql`
    create function hold_reset() returns trigger language plpgsql as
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
  readonly mail: ReturnType<typeof aRecordingOutbox> | undefined;
  readonly clock: ReturnType<typeof aMovableClock>;
  readonly published: [Topic, ServerFrame][];
}

const aServer = (
  options: { readonly relay?: boolean; readonly passwords?: boolean } = {},
): Server => {
  const { relay = true, passwords = true } = options;
  const clock = aMovableClock(new Date());
  const mail = relay ? aRecordingOutbox() : undefined;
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
    ...(mail === undefined ? {} : { mailer: mail }),
    bus: backplane.node(() => undefined, aRecordingLogger().log),
    signInPolicy: { requireTwoFactor: false, passwordSignIn: passwords },
  });
  // Behind a proxy, so each request names the client it comes from.
  const config = testConfig({ APP_URL: ORIGIN, TRUST_PROXY: true });
  return {
    app: createApp(testDependencies({ database: db, config, auth, clock, backplane })),
    mail,
    clock,
    published,
  };
};

/** An account with a password and a proven address: the kind a reset is for. */
const aPasswordAccount = async (name = 'admin', password = OLD): Promise<TestUser> => {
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
      password: await hashPassword(password),
    })
    .execute();
  return user;
};

let clientCounter = 0;
/** A client address no other request of the run has come from. */
const aClient = (): string => {
  clientCounter += 1;
  return `198.18.${String(Math.floor(clientCounter / 250))}.${String((clientCounter % 250) + 1)}`;
};

const post = async (
  server: Server,
  path: string,
  body: unknown,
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
      },
      body: text,
    }),
  );
};

/** A link asked for, and what it came to — decided after the answer — waited for. */
const ask = async (
  server: Server,
  email: string,
  client = aClient(),
  locale: 'en' | 'tr' = 'en',
): Promise<Response> => {
  const response = await post(server, '/auth/password-reset', { email, locale }, client);
  await server.app.settled();
  return response;
};

const tokenOf = (message: MailMessage | undefined): string =>
  /#([0-9a-f]{64})/.exec(message?.text ?? '')?.[1] ?? '';

/** The link a person was mailed, as the page would read it. */
const aLink = async (server: Server, user: TestUser): Promise<string> => {
  const before = server.mail?.posted.length ?? 0;
  expect((await ask(server, user.email)).status).toBe(202);
  const message = server.mail?.posted[before];
  expect(message?.to).toBe(user.email);
  return tokenOf(message);
};

const preview = async (server: Server, token: string, client?: string): Promise<Response> =>
  await post(server, '/auth/password-reset/preview', { token }, client);

const consume = async (
  server: Server,
  token: string,
  password = NEW,
  client?: string,
): Promise<Response> =>
  await post(server, '/auth/password-reset/consume', { token, password }, client);

const codeOf = async (response: Response): Promise<unknown> =>
  ((await response.clone().json()) as { error?: { code?: unknown } }).error?.code;

const signInWith = async (server: Server, email: string, password: string): Promise<Response> =>
  await post(server, '/auth/sign-in/email', { email, password });

const rowsFor = async (
  userId: string,
): Promise<{ identifier: string; value: string; expires_at: Date }[]> =>
  await db
    .selectFrom('verifications')
    .select(['identifier', 'value', 'expires_at'])
    .where('identifier', 'like', 'purlay-password-reset:%')
    .where('value', '=', userId)
    .execute();

const sessionIdsOf = async (userId: string): Promise<string[]> =>
  (await db.selectFrom('sessions').select('id').where('user_id', '=', userId).execute()).map(
    (row) => row.id,
  );

/** A response's whole observable shape, so two can be told alike or apart. */
const shapeOf = async (
  response: Response,
): Promise<{ status: number; body: string; headers: [string, string][] }> => ({
  status: response.status,
  body: await response.clone().text(),
  headers: [...response.headers.entries()]
    .filter(([name]) => !['date', 'x-request-id', 'server-timing'].includes(name))
    .toSorted(),
});

describe('integration: asking for a link is answered alike whatever the address (D-363 §2)', () => {
  test('a password account, an unknown address, a link-only one, an unverified one, an erased one and a suspended one: one answer, one letter', async () => {
    const server = aServer();
    const holder = await aPasswordAccount('holder');
    const linkOnly = await aUserRow(db, 'linkonly');
    await db
      .updateTable('users')
      .set({ email_verified: true })
      .where('id', '=', linkOnly.userId)
      .execute();
    const unverified = await aPasswordAccount('unverified');
    await db
      .updateTable('users')
      .set({ email_verified: false })
      .where('id', '=', unverified.userId)
      .execute();
    const erased = await aPasswordAccount('erased');
    await db
      .updateTable('users')
      .set({ deleted_at: new Date() })
      .where('id', '=', erased.userId)
      .execute();
    const suspended = await aPasswordAccount('suspended');
    await db
      .updateTable('users')
      .set({ suspended_at: new Date() })
      .where('id', '=', suspended.userId)
      .execute();

    const answers = [];
    for (const email of [
      holder.email,
      'nobody-here@example.test',
      linkOnly.email,
      unverified.email,
      erased.email,
      suspended.email,
    ]) {
      answers.push(await shapeOf(await ask(server, email)));
    }
    const [first] = answers;
    expect(first?.status).toBe(202);
    for (const answer of answers)
      expect(answer).toEqual(first ?? { status: 0, body: '', headers: [] });
    // One letter, to the one account a reset is for; no word to anybody else, not even that they exist.
    expect(server.mail?.posted.map((message) => message.to)).toEqual([holder.email]);
    // And no reset ever made a password: the link-only account still has none.
    expect(
      await db.selectFrom('accounts').select('id').where('user_id', '=', linkOnly.userId).execute(),
    ).toEqual([]);
  });

  test('the link is in the fragment of the page it opens, and is kept only as its digest', async () => {
    const server = aServer();
    const holder = await aPasswordAccount();
    const token = await aLink(server, holder);
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    expect(server.mail?.posted[0]?.text).toContain(`${ORIGIN}/sign-in/reset#${token}`);
    const rows = await rowsFor(holder.userId);
    expect(rows).toHaveLength(1);
    const row = rows[0];
    const digest = Buffer.from(await tokenDigest(token), 'hex').toString('base64url');
    expect(row?.identifier).toBe(`purlay-password-reset:${digest}`);
    expect(row?.identifier).not.toContain(token);
    expect(row?.value).toBe(holder.userId);
    expect(row?.expires_at.getTime()).toBe(
      server.clock.now().getTime() + PASSWORD_RESET_TTL_MINUTES * 60_000,
    );
  });

  test('a letter is written in the language asked for', async () => {
    const server = aServer();
    const holder = await aPasswordAccount();
    await ask(server, holder.email, aClient(), 'tr');
    expect(server.mail?.posted[0]?.subject).toBe('Purlay için yeni parola seçin');
  });

  test('a mixed-case address is the same account', async () => {
    const server = aServer();
    const holder = await aPasswordAccount();
    await ask(server, holder.email.toUpperCase());
    expect(server.mail?.posted.map((message) => message.to)).toEqual([holder.email]);
  });

  test('where the administrator turned passwords off: the same 202, no letter, no row', async () => {
    const server = aServer({ passwords: false });
    const holder = await aPasswordAccount();
    expect((await ask(server, holder.email)).status).toBe(202);
    expect(server.mail?.posted).toEqual([]);
    expect(await rowsFor(holder.userId)).toEqual([]);
  });

  test('without a relay it is 503 PASSWORD_RESET_UNAVAILABLE, never a 202 that sends nothing', async () => {
    const server = aServer({ relay: false });
    const holder = await aPasswordAccount();
    const answered = await ask(server, holder.email);
    expect(answered.status).toBe(503);
    expect(await codeOf(answered)).toBe('PASSWORD_RESET_UNAVAILABLE');
    expect((await preview(server, 'a'.repeat(64))).status).toBe(404);
  });

  test('an address the contract refuses, and a field it does not list, are 400', async () => {
    const server = aServer();
    for (const body of [
      { email: 'not an address', locale: 'en' },
      { email: 'a@example.test' },
      { email: 'a@example.test', locale: 'en', name: 'x' },
    ]) {
      expect((await post(server, '/auth/password-reset', body)).status).toBe(400);
    }
  });

  test('the answer does not wait for the account: the time of a known and an unknown address is one', async () => {
    const server = aServer();
    const holder = await aPasswordAccount();
    const timeOf = async (email: string): Promise<number> => {
      const started = performance.now();
      await post(server, '/auth/password-reset', { email, locale: 'en' });
      const took = performance.now() - started;
      await server.app.settled();
      // A fresh window every time: the counters are not what is measured.
      await sql`delete from rate_limits`.execute(db);
      return took;
    };
    const median = (times: readonly number[]): number => times.toSorted((a, b) => a - b)[12] ?? 0;
    const known: number[] = [];
    const unknown: number[] = [];
    // In turns, so a load that comes or goes meanwhile is on both.
    for (let n = 0; n < 25; n += 1) {
      known.push(await timeOf(holder.email));
      unknown.push(await timeOf(`nobody-${String(n)}@example.test`));
    }
    const ratio = median(known) / median(unknown);
    expect(ratio).toBeGreaterThan(0.4);
    expect(ratio).toBeLessThan(2.5);
  });
});

describe('integration: one live link per account, shown before it is spent (D-363 §3, §5)', () => {
  test('a new request replaces the older link', async () => {
    const server = aServer();
    const holder = await aPasswordAccount();
    const first = await aLink(server, holder);
    const second = await aLink(server, holder);
    expect(second).not.toBe(first);
    expect(await rowsFor(holder.userId)).toHaveLength(1);
    expect((await preview(server, first)).status).toBe(404);
    expect(await (await preview(server, second)).json()).toEqual({ email: holder.email });
  });

  test('showing spends nothing: any number of shows, then it is still good', async () => {
    const server = aServer();
    const holder = await aPasswordAccount();
    const token = await aLink(server, holder);
    for (let n = 0; n < 3; n += 1) expect((await preview(server, token)).status).toBe(200);
    expect((await consume(server, token)).status).toBe(204);
  });

  test('every link that does not open is one refusal: never made, expired, erased, suspended, no password left, passwords off', async () => {
    const server = aServer();
    const holder = await aPasswordAccount('gone');
    const refusals = [await preview(server, 'f'.repeat(64))];
    const expired = await aLink(server, holder);
    server.clock.advance((PASSWORD_RESET_TTL_MINUTES + 1) * 60_000);
    refusals.push(await preview(server, expired), await consume(server, expired));
    for (const [mutate, restore] of [
      [
        async (id: string): Promise<unknown> =>
          await db
            .updateTable('users')
            .set({ deleted_at: new Date() })
            .where('id', '=', id)
            .execute(),
        async (id: string): Promise<unknown> =>
          await db.updateTable('users').set({ deleted_at: null }).where('id', '=', id).execute(),
      ],
      [
        async (id: string): Promise<unknown> =>
          await db
            .updateTable('users')
            .set({ suspended_at: new Date() })
            .where('id', '=', id)
            .execute(),
        async (id: string): Promise<unknown> =>
          await db.updateTable('users').set({ suspended_at: null }).where('id', '=', id).execute(),
      ],
      [
        async (id: string): Promise<unknown> =>
          await db
            .updateTable('accounts')
            .set({ password: null })
            .where('user_id', '=', id)
            .execute(),
        async (id: string): Promise<unknown> =>
          await db
            .updateTable('accounts')
            .set({ password: await hashPassword(OLD) })
            .where('user_id', '=', id)
            .execute(),
      ],
    ] as const) {
      const token = await aLink(server, holder);
      await mutate(holder.userId);
      refusals.push(await preview(server, token), await consume(server, token));
      await restore(holder.userId);
    }
    const token = await aLink(server, holder);
    const off = aServer({ passwords: false });
    refusals.push(await preview(off, token), await consume(off, token));
    for (const refusal of refusals) {
      expect(refusal.status).toBe(404);
      expect(await codeOf(refusal)).toBe('PASSWORD_RESET_NOT_FOUND');
    }
    // The same body for every one of them: nothing says which it was.
    const bodies = new Set(
      await Promise.all(refusals.map(async (refusal) => await refusal.text())),
    );
    expect(bodies.size).toBe(1);
    // And none of them changed the password.
    expect((await signInWith(server, holder.email, OLD)).status).toBe(200);
  });

  test('a token that is not 64 hex digits is 400, before anything is read', async () => {
    const server = aServer();
    for (const token of ['short', 'G'.repeat(64), '']) {
      expect((await preview(server, token)).status).toBe(400);
      expect((await consume(server, token)).status).toBe(400);
    }
  });
});

describe('integration: spending a link (D-363 §6, §7)', () => {
  test('a password the policy refuses says which rule, and spends nothing', async () => {
    const server = aServer();
    const holder = await aPasswordAccount('policy');
    const token = await aLink(server, holder);
    const local = holder.email.split('@')[0] ?? '';
    for (const [password, reason] of [
      ['short', 'too-short'],
      ['x'.repeat(129), 'too-long'],
      ['qwertyuiop', 'common'],
      [`${local}-and-more`, 'contains-email'],
      ['            ', 'blank'],
      ['aaaaaaaaaaaaaa', 'repetitive'],
    ] as const) {
      const refused = await consume(server, token, password);
      expect(refused.status).toBe(400);
      expect(await refused.json()).toMatchObject({
        error: { code: 'PASSWORD_REJECTED', details: { reason } },
      });
    }
    // The link is not spent by a refusal, and the password is the one it was.
    expect(await rowsFor(holder.userId)).toHaveLength(1);
    expect((await signInWith(server, holder.email, OLD)).status).toBe(200);
    expect((await consume(server, token)).status).toBe(204);
  });

  test('it changes the password, opens no session and says so by mail', async () => {
    const server = aServer();
    const holder = await aPasswordAccount('changed');
    await db.updateTable('users').set({ locale: 'tr' }).where('id', '=', holder.userId).execute();
    const token = await aLink(server, holder);
    const answered = await consume(server, token);
    expect(answered.status).toBe(204);
    expect(await answered.text()).toBe('');
    expect(answered.headers.getSetCookie()).toEqual([]);
    expect(answered.headers.get('set-cookie')).toBeNull();
    // The new password signs in, the old one does not.
    expect((await signInWith(server, holder.email, OLD)).status).toBe(401);
    const signedIn = await signInWith(server, holder.email, NEW);
    expect(signedIn.status).toBe(200);
    expect(
      signedIn.headers.getSetCookie().some((line) => line.startsWith(`${SESSION_COOKIE}=`)),
    ).toBe(true);
    // The link is gone, and the word after it went to the address in the account's language.
    expect(await rowsFor(holder.userId)).toEqual([]);
    const word = server.mail?.posted.at(-1);
    expect(word?.to).toBe(holder.email);
    expect(word?.subject).toBe('Purlay parolanız değiştirildi');
  });

  test('every session of the account ends, each told to its sockets, and nobody else’s', async () => {
    const server = aServer();
    const holder = await aPasswordAccount('sessions');
    const other = await aPasswordAccount('bystander');
    const held = [
      (await aSession(db, server.clock, holder.userId)).sessionId,
      (await aSession(db, server.clock, holder.userId)).sessionId,
    ];
    const bystander = (await aSession(db, server.clock, other.userId)).sessionId;
    const token = await aLink(server, holder);
    expect((await consume(server, token)).status).toBe(204);
    expect(await sessionIdsOf(holder.userId)).toEqual([]);
    expect(await sessionIdsOf(other.userId)).toEqual([bystander]);
    for (const id of held) {
      expect(server.published).toContainEqual([
        sessionTopic(id),
        expect.objectContaining({ event: 'SESSION_ENDED' }) as unknown as ServerFrame,
      ]);
    }
    expect(server.published.some(([topic]) => topic === sessionTopic(bystander))).toBe(false);
  });

  test('two-step verification stays on: a mailbox is one factor', async () => {
    const server = aServer();
    const holder = await aPasswordAccount('second');
    await db
      .insertInto('two_factors')
      .values({ user_id: holder.userId, secret: 'sealed', backup_codes: 'sealed', verified: true })
      .execute();
    await db
      .updateTable('users')
      .set({ two_factor_enabled: true })
      .where('id', '=', holder.userId)
      .execute();
    const token = await aLink(server, holder);
    expect((await consume(server, token)).status).toBe(204);
    expect(
      await db
        .selectFrom('two_factors')
        .select('verified')
        .where('user_id', '=', holder.userId)
        .execute(),
    ).toEqual([{ verified: true }]);
    const user = await db
      .selectFrom('users')
      .select('two_factor_enabled')
      .where('id', '=', holder.userId)
      .executeTakeFirstOrThrow();
    expect(user.two_factor_enabled).toBe(true);
    // Signing in with the new password is asked for its code, not signed in.
    const next = await signInWith(server, holder.email, NEW);
    expect(await next.json()).toEqual({ twoFactorRedirect: true, twoFactorMethods: ['totp'] });
  });

  test('it leaves a row on the server’s trail: the account, the action, never a value', async () => {
    const server = aServer();
    const holder = await aPasswordAccount('trail');
    const token = await aLink(server, holder);
    await consume(server, token);
    const rows = await db
      .selectFrom('server_audit_log')
      .selectAll()
      .where('target_user_id', '=', holder.userId)
      .execute();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      action: 'server.password_reset_by_mail',
      actor_user_id: holder.userId,
    });
    expect(JSON.stringify(rows[0])).not.toContain(NEW);
  });

  test('a link spent is spent: the second spend, and a show, are the one refusal', async () => {
    const server = aServer();
    const holder = await aPasswordAccount('once');
    const token = await aLink(server, holder);
    expect((await consume(server, token)).status).toBe(204);
    for (const again of [
      await consume(server, token, 'another passphrase 7'),
      await preview(server, token),
    ]) {
      expect(again.status).toBe(404);
    }
    expect((await signInWith(server, holder.email, NEW)).status).toBe(200);
  });

  test('a link planted for an account with no password makes none', async () => {
    const server = aServer();
    const linkOnly = await aUserRow(db, 'planted');
    await db
      .updateTable('users')
      .set({ email_verified: true })
      .where('id', '=', linkOnly.userId)
      .execute();
    const token = 'c'.repeat(64);
    const digest = Buffer.from(await tokenDigest(token), 'hex').toString('base64url');
    await db
      .insertInto('verifications')
      .values({
        identifier: `purlay-password-reset:${digest}`,
        value: linkOnly.userId,
        expires_at: new Date(server.clock.now().getTime() + 60_000),
      })
      .execute();
    expect((await consume(server, token)).status).toBe(404);
    expect(
      await db.selectFrom('accounts').select('id').where('user_id', '=', linkOnly.userId).execute(),
    ).toEqual([]);
  });
});

describe('integration: at the same instant (D-363 §3)', () => {
  test('one link spent from two tabs at once is spent once', async () => {
    const server = aServer();
    const holder = await aPasswordAccount('race');
    const token = await aLink(server, holder);
    await sql`create trigger hold_spend before update on accounts for each row execute function hold_reset()`.execute(
      db,
    );
    let answers: Response[];
    try {
      answers = await Promise.all([
        consume(server, token, 'first of two passphrases 1'),
        consume(server, token, 'second of two passphrases 2'),
      ]);
    } finally {
      await sql`drop trigger hold_spend on accounts`.execute(db);
    }
    expect(answers.map((answer) => answer.status).toSorted()).toEqual([204, 404]);
    // One of the two passwords is the password, and only one.
    const winner =
      answers[0]?.status === 204 ? 'first of two passphrases 1' : 'second of two passphrases 2';
    const loser =
      answers[0]?.status === 204 ? 'second of two passphrases 2' : 'first of two passphrases 1';
    expect((await signInWith(server, holder.email, winner)).status).toBe(200);
    expect((await signInWith(server, holder.email, loser)).status).toBe(401);
  });

  test('two requests for one account at once leave one live link', async () => {
    const server = aServer();
    const holder = await aPasswordAccount('twice');
    await sql`create trigger hold_issue before insert on verifications for each row execute function hold_reset()`.execute(
      db,
    );
    try {
      await Promise.all([ask(server, holder.email), ask(server, holder.email)]);
    } finally {
      await sql`drop trigger hold_issue on verifications`.execute(db);
    }
    expect(await rowsFor(holder.userId)).toHaveLength(1);
    expect(server.mail?.posted).toHaveLength(2);
    const live = tokenOf(server.mail?.posted.at(-1));
    expect((await preview(server, live)).status).toBe(200);
  });
});

describe('integration: counted in the database, answered with the wait (D-363 §4)', () => {
  test('five letters an hour for an address from one client; a stranger’s asking spends the stranger’s five', async () => {
    const server = aServer();
    const holder = await aPasswordAccount('count');
    const stranger = aClient();
    for (let n = 0; n < PASSWORD_RESETS_PER_ADDRESS_AND_CLIENT + 3; n += 1) {
      expect((await ask(server, holder.email, stranger)).status).toBe(202);
    }
    expect(server.mail?.posted).toHaveLength(PASSWORD_RESETS_PER_ADDRESS_AND_CLIENT);
    // The owner, from their own client, is sent theirs.
    await ask(server, holder.email, aClient());
    expect(server.mail?.posted).toHaveLength(PASSWORD_RESETS_PER_ADDRESS_AND_CLIENT + 1);
  });

  test('ten letters an hour for an address, whichever clients ask', async () => {
    const server = aServer();
    const holder = await aPasswordAccount('ceiling');
    for (let n = 0; n < PASSWORD_RESETS_PER_ADDRESS + 3; n += 1) await ask(server, holder.email);
    expect(server.mail?.posted).toHaveLength(PASSWORD_RESETS_PER_ADDRESS);
  });

  test('twenty requests an hour from a client, whatever the addresses', async () => {
    const server = aServer();
    const holder = await aPasswordAccount('wide');
    const client = aClient();
    for (let n = 0; n < PASSWORD_RESET_REQUESTS_PER_HOUR; n += 1) {
      await ask(server, `nobody-${String(n)}@example.test`, client);
    }
    expect((await ask(server, holder.email, client)).status).toBe(202);
    expect(server.mail?.posted).toEqual([]);
    // Another hour, and the client is heard again.
    server.clock.advance(61 * 60_000);
    await ask(server, holder.email, client);
    expect(server.mail?.posted).toHaveLength(1);
  });

  test('showing and spending are counted per client: 429 with Retry-After, and another client is heard', async () => {
    const server = aServer();
    const client = aClient();
    for (let n = 0; n < PASSWORD_RESET_TRIES_PER_CLIENT; n += 1) {
      expect((await preview(server, 'a'.repeat(64), client)).status).toBe(404);
    }
    const refused = await preview(server, 'a'.repeat(64), client);
    expect(refused.status).toBe(429);
    expect(await codeOf(refused)).toBe('RATE_LIMITED');
    const wait = Number(refused.headers.get('retry-after'));
    expect(wait).toBeGreaterThan(0);
    expect(wait).toBeLessThanOrEqual(15 * 60);
    expect((await consume(server, 'a'.repeat(64), NEW, client)).status).toBe(429);
    expect((await preview(server, 'a'.repeat(64), aClient())).status).toBe(404);
    server.clock.advance(15 * 60_000 + 1000);
    expect((await preview(server, 'a'.repeat(64), client)).status).toBe(404);
  });
});

describe('integration: the library’s own reset stays closed (D-363 §1)', () => {
  test('its request and its spend are the API’s 404, and the methods say a reset is on offer', async () => {
    const server = aServer();
    for (const path of ['/auth/request-password-reset', '/auth/reset-password']) {
      expect(
        (await post(server, path, { email: 'a@example.test', newPassword: NEW, token: 'x' }))
          .status,
      ).toBe(404);
    }
    const methods = (await (
      await server.app.handle(new Request(`${ORIGIN}/api/auth/methods`))
    ).json()) as { passwordReset?: boolean };
    expect(methods.passwordReset).toBe(true);
    const off = (await (
      await aServer({ passwords: false }).app.handle(new Request(`${ORIGIN}/api/auth/methods`))
    ).json()) as { passwordReset?: boolean };
    expect(off.passwordReset).toBe(false);
    const dark = (await (
      await aServer({ relay: false }).app.handle(new Request(`${ORIGIN}/api/auth/methods`))
    ).json()) as { passwordReset?: boolean };
    expect(dark.passwordReset).toBe(false);
  });
});
