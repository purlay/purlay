/**
 * Everything that ends a person's sessions, beside a session of theirs that is opened and used at that moment (#3183). What
 * ends them holds the sessions it found and waits for the person's row; the session opened meanwhile is held by its own first
 * request, which waits for the row behind it. Neither may be ended by the database for it: both are answered.
 *
 * The order is held, not hoped for: the person's row is kept as a write of it keeps it, which lets a session be made. Then
 * the same with nothing held, many times over, for as long as the act takes.
 */
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  setDefaultTimeout,
  test,
} from 'bun:test';
import {
  cloneIntegrationDatabase,
  createDatabase,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  sql,
  type ClonedDatabase,
  type Executor,
  type Transaction,
} from '@purlay/db';
import { RESET_LINK_PREFIX, storedUnder } from '../../modules/auth/chosen-password';
import { NATIVE_LIVE_CODES_PER_USER } from '../../modules/auth/native-handoff';
import { signOutDevices } from '../../modules/auth/sessions';
import { resetAdministratorPassword } from '../../modules/setup/reset-password';
import { SESSION_COOKIE } from '../../platform/cookies';
import { randomToken, tokenDigest } from '../../platform/tokens';
import { GITHUB_STUB_CREDENTIALS } from '../../testing/github-stub';
import { aPasskeyRow } from '../../testing/passkeys';
import {
  aLinkPerson,
  aLinkServer,
  aToken,
  call,
  consume,
  errorOf,
  NEW,
  OLD,
  ORIGIN,
  waitingFor,
  type LinkPerson,
  type LinkTestServer,
} from '../../testing/password-link-server';
import { aSession } from '../../testing/signed-in';

setDefaultTimeout(180_000);

/** How often each act is sent beside sessions that keep being opened. */
const TIMES = 20;

const WITH_GITHUB = {
  github: GITHUB_STUB_CREDENTIALS,
  google: undefined,
  oidc: undefined,
  signUp: 'invite-only',
} as const;

let cloned: ClonedDatabase;
let db: Executor;
/** The server's own connections, beside the one that holds the row. */
let pool: ReturnType<typeof createDatabase>;
let server: LinkTestServer;
beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
  db = cloned.db;
  pool = createDatabase({ connectionString: cloned.connectionString, poolSize: 8 });
  server = aLinkServer(pool, {
    auth: {
      settings: WITH_GITHUB,
    },
  });
  // The server keeps an administrator whoever of them goes.
  await aLinkPerson(server, 'keeper', { administers: true });
}, CLONE_HOOK_MS);
afterAll(async () => {
  await pool.destroy();
  await cloned.drop();
}, DROP_HOOK_MS);
beforeEach(async () => {
  await sql`delete from rate_limits`.execute(db);
});

interface Device {
  readonly sessionId: string;
  readonly cookie: string;
}

const aDevice = async (userId: string): Promise<Device> => {
  const { token, sessionId } = await aSession(pool, server.clock, userId);
  return { sessionId, cookie: `${SESSION_COOKIE}=${token}` };
};

/** What a browser just signed in asks first when the application sent it there: a code for the native application. */
const askForCode = async ({ cookie }: Device): Promise<number> =>
  (
    await call(server, 'POST', '/api/native/authorize', {
      body: { challenge: 'b'.repeat(43), state: 'abcdefgh12345678' },
      cookie,
    })
  ).status;

/** A write of somebody signed in, as any of them locks: the session, then the person's row. */
const writeAsPerson = async ({ sessionId }: Device): Promise<number> =>
  await pool.transaction().execute(async (transaction) => {
    const session = await transaction
      .selectFrom('sessions')
      .select('user_id')
      .where('id', '=', sessionId)
      .forShare()
      .executeTakeFirst();
    if (session === undefined) return 401;
    await transaction
      .selectFrom('users')
      .select('id')
      .where('id', '=', session.user_id)
      .forNoKeyUpdate()
      .execute();
    return 200;
  });

type Act = () => Promise<number>;

interface Ending {
  readonly name: string;
  readonly account?: Parameters<typeof aLinkPerson>[2];
  /** What the session opened meanwhile does, where its person's account is asked for no code. */
  readonly use?: (device: Device) => Promise<number>;
  /** Whether the session that asked stays. */
  readonly keeps: boolean;
  readonly ready: (person: LinkPerson) => Act | Promise<Act>;
}

const asked =
  (person: Pick<LinkPerson, 'cookie'>, method: string, path: string, body: unknown = {}): Act =>
  async () =>
    (await call(server, method, path, { body, cookie: person.cookie })).status;

const aServerAdministrator = async (): Promise<LinkPerson> =>
  await aLinkPerson(server, 'root', { administers: true });

const ENDINGS: readonly Ending[] = [
  {
    name: 'GitHub removed',
    keeps: true,
    ready: async (person): Promise<Act> => {
      const { userId } = person;
      await db
        .insertInto('accounts')
        .values({ user_id: userId, provider_id: 'github', account_id: userId })
        .execute();
      return asked(person, 'POST', '/api/me/sign-in/remove', { provider: 'github', password: OLD });
    },
  },
  {
    name: 'a passkey removed',
    keeps: true,
    ready: async (person): Promise<Act> => {
      const { id } = await aPasskeyRow(db, person.userId, { rpId: new URL(ORIGIN).hostname });
      return asked(person, 'POST', `/api/me/passkeys/${id}/remove`, { password: OLD });
    },
  },
  {
    name: 'the password changed',
    keeps: true,
    ready: (person) =>
      asked(person, 'POST', '/auth/change-password', {
        currentPassword: OLD,
        newPassword: NEW,
        revokeOtherSessions: true,
      }),
  },
  {
    name: 'a first password',
    account: { password: false },
    keeps: true,
    ready: (person) => asked(person, 'POST', '/api/me/password', { password: NEW }),
  },
  {
    name: 'a password reset spent',
    keeps: false,
    ready: async ({ userId }) => {
      const token = randomToken();
      await db
        .insertInto('verifications')
        .values({
          identifier: await storedUnder(RESET_LINK_PREFIX, token),
          value: userId,
          expires_at: new Date(server.clock.now().getTime() + 60_000),
        })
        .execute();
      return async () =>
        (
          await call(server, 'POST', '/auth/password-reset/consume', {
            body: { token, password: NEW },
          })
        ).status;
    },
  },
  {
    name: 'an administrator’s link to choose a password used',
    keeps: false,
    ready: async ({ userId }) => {
      const token = await aToken(server, await aServerAdministrator(), userId);
      return async () => (await consume(server, token)).status;
    },
  },
  {
    name: 'the operator resetting an administrator’s password',
    account: { administers: true },
    keeps: false,
    ready:
      ({ email }) =>
      async () => {
        const done = await resetAdministratorPassword(pool, { email, password: NEW }, server.clock);
        return done.ok ? 200 : 400;
      },
  },
  {
    name: 'the address changed',
    keeps: true,
    ready: async (person): Promise<Act> => {
      const token = randomToken();
      const now = server.clock.now();
      await db
        .insertInto('email_changes')
        .values({
          user_id: person.userId,
          session_id: person.sessionId,
          email: `meanwhile-${crypto.randomUUID()}@example.test`,
          token_digest: await tokenDigest(token),
          requested_at: now,
          expires_at: new Date(now.getTime() + 60_000),
        })
        .execute();
      return asked(person, 'POST', '/api/auth/email-change/confirm', { token });
    },
  },
  {
    name: 'the account erased',
    keeps: false,
    ready: (person) => asked(person, 'POST', '/api/me/erase', { confirm: person.username }),
  },
  {
    name: 'an administrator ending the sessions of the account',
    keeps: false,
    ready: async ({ userId }) =>
      asked(await aServerAdministrator(), 'POST', `/api/server/users/${userId}/revoke-sessions`),
  },
  {
    name: 'an administrator suspending the account',
    keeps: false,
    ready: async ({ userId }) =>
      asked(await aServerAdministrator(), 'PUT', `/api/server/accounts/${userId}/suspension`),
  },
  {
    name: 'an administrator turning the account away',
    // One that waits for approval may hand nothing to the application.
    use: writeAsPerson,
    keeps: false,
    ready: async ({ userId }): Promise<Act> => {
      await db
        .updateTable('users')
        .set({ admission_state: 'pending' })
        .where('id', '=', userId)
        .execute();
      return asked(await aServerAdministrator(), 'POST', `/api/server/users/${userId}/admission`, {
        decision: 'denied',
      });
    },
  },
];

/** Waits for no row of the person's, so it is not held in an order as the others are. */
const SIGNING_OUT: Ending = {
  name: 'signing out everywhere',
  keeps: false,
  ready: (person) => asked(person, 'POST', '/auth/logout-all'),
};

/** A sign-in letter sent to the person before, which goes with their sessions. */
const aLetterTo = async ({ email }: LinkPerson): Promise<string> => {
  const identifier = `magic-link:${crypto.randomUUID()}`;
  await db
    .insertInto('verifications')
    .values({
      identifier,
      value: JSON.stringify({ email }),
      expires_at: new Date(server.clock.now().getTime() + 60_000),
    })
    .execute();
  return identifier;
};

const holdLetter = async (holding: Transaction, identifier: string): Promise<void> => {
  await holding
    .selectFrom('verifications')
    .select('id')
    .where('identifier', '=', identifier)
    .forUpdate()
    .execute();
};

/** The server's connections, with `then` done between the look at what is held, the one read with a part of its own, and what follows. */
const afterHolding = (then: () => Promise<void>): Executor => {
  const looks = new WeakSet<object>();
  return pool.withPlugin({
    transformQuery: ({ node, queryId }) => {
      if (node.kind === 'SelectQueryNode' && node.with !== undefined) looks.add(queryId);
      return node;
    },
    transformResult: async ({ result, queryId }) => {
      if (looks.has(queryId)) await then();
      return result;
    },
  });
};

/** Longer than any wait of an act that keeps the order. */
const HELD_UP_MS = 2_000;

/**
 * The server's connections, with a session of the person's in somebody else's hand at every look. It is let go as the act lets
 * its own locks go, so the act is never held up for good. One that waits for it all the same is ended within
 * `HELD_UP_MS`, and `done` lets go of whatever is still held: a broken order then fails this test and not the file's end.
 */
const neverFree = (
  userId: string,
): {
  readonly database: Executor;
  readonly looks: () => number;
  readonly done: () => Promise<void>;
} => {
  const url = new URL(cloned.connectionString);
  url.searchParams.set('options', `-c lock_timeout=${String(HELD_UP_MS)}`);
  const own = createDatabase({ connectionString: url.href, poolSize: 8 });
  const holds = new WeakSet<object>();
  let looks = 0;
  const held = new Set<() => void>();
  const letGo = (): void => {
    for (const free of held) free();
    held.clear();
  };
  const taken = async (): Promise<void> => {
    looks += 1;
    const { sessionId } = await aDevice(userId);
    const taking = Promise.withResolvers<undefined>();
    const until = Promise.withResolvers<undefined>();
    held.add(() => {
      until.resolve(undefined);
    });
    void db
      .transaction()
      .execute(async (other) => {
        await other
          .selectFrom('sessions')
          .select('id')
          .where('id', '=', sessionId)
          .forShare()
          .execute();
        taking.resolve(undefined);
        await until.promise;
      })
      .catch(taking.reject);
    await taking.promise;
  };
  const database = own.withPlugin({
    transformQuery: ({ node, queryId }) => {
      const text = JSON.stringify(node);
      if (node.kind === 'RawNode' && text.includes('rollback to savepoint')) letGo();
      if (
        node.kind === 'SelectQueryNode' &&
        node.with === undefined &&
        text.includes('"name":"sessions"') &&
        text.includes('"modifier":"ForUpdate"')
      )
        holds.add(queryId);
      return node;
    },
    transformResult: async ({ result, queryId }) => {
      if (holds.has(queryId)) await taken();
      return result;
    },
  });
  const done = async (): Promise<void> => {
    letGo();
    await own.destroy();
  };
  return { database, looks: () => looks, done };
};

/** More than the parameters one statement may bind. */
const MORE_THAN_A_STATEMENT_BINDS = 70_000;

const sessionsOf = async (userId: string): Promise<string[]> =>
  (await db.selectFrom('sessions').select('id').where('user_id', '=', userId).execute()).map(
    ({ id }) => id,
  );

describe('integration: a session opened and used while the sessions of its person end', () => {
  test.each(ENDINGS)('$name: both are answered, and it ends too', async (ending) => {
    const person = await aLinkPerson(server, 'ada', ending.account);
    const act = await ending.ready(person);
    let ended!: Promise<number>;
    let used!: Promise<number>;
    await db.transaction().execute(async (holding) => {
      // As a write of the person's row holds it: a session can be made for them, and who wants the row alone waits.
      await holding
        .selectFrom('users')
        .select('id')
        .where('id', '=', person.userId)
        .forNoKeyUpdate()
        .execute();
      ended = act();
      await waitingFor(db, 1);
      used = (ending.use ?? askForCode)(await aDevice(person.userId));
      await waitingFor(db, 2);
    });
    const answers = await Promise.all([ended, used]);

    expect(answers[0]).toBeLessThan(300);
    // It came before the end, or after it and is signed out; never a failure.
    expect(answers[1]).toBeLessThan(500);
    expect(await sessionsOf(person.userId)).toEqual(ending.keeps ? [person.sessionId] : []);
  });

  test('a code asked for while the codes of the person are ended: neither waits for the other', async () => {
    const person = await aLinkPerson(server, 'ada');
    // From another device than the one that asks, whose own codes stay.
    const other = await aDevice(person.userId);
    for (let made = 0; made < NATIVE_LIVE_CODES_PER_USER; made += 1)
      expect(await askForCode(other)).toBe(200);
    const letter = await aLetterTo(person);
    const act = asked(person, 'POST', '/auth/change-password', {
      currentPassword: OLD,
      newPassword: NEW,
      revokeOtherSessions: true,
    });
    let ended!: Promise<number>;
    let used!: Promise<number>;
    await db.transaction().execute(async (holding) => {
      await holding
        .selectFrom('users')
        .select('id')
        .where('id', '=', person.userId)
        .forNoKeyUpdate()
        .execute();
      // The act has ended the codes, and waits for the letter; the new session's request is the first to have the row.
      await holdLetter(holding, letter);
      ended = act();
      await waitingFor(db, 1);
      used = askForCode(await aDevice(person.userId));
      await waitingFor(db, 2);
    });
    expect(await Promise.all([ended, used])).toEqual([200, 200]);
    expect(await sessionsOf(person.userId)).toEqual([person.sessionId]);
  });

  test('two devices sign out everywhere, the second signed in meanwhile: both are answered', async () => {
    const person = await aLinkPerson(server, 'ada');
    const letter = await aLetterTo(person);
    let first!: Promise<number>;
    let second!: Promise<number>;
    await db.transaction().execute(async (holding) => {
      // The first has every session there was, and waits for the letter.
      await holdLetter(holding, letter);
      first = asked(person, 'POST', '/auth/logout-all')();
      await waitingFor(db, 1);
      // The second takes its own session before the first one's: the lower id goes first.
      let device = await aDevice(person.userId);
      while (device.sessionId > person.sessionId) {
        await db.deleteFrom('sessions').where('id', '=', device.sessionId).execute();
        device = await aDevice(person.userId);
      }
      second = asked(device, 'POST', '/auth/logout-all')();
      await waitingFor(db, 2);
    });
    expect(await Promise.all([first, second])).toEqual([204, 204]);
    expect(await sessionsOf(person.userId)).toEqual([]);
  });

  test('a session made once the others are held is a sign-in after signing out: it is not waited for, and stays', async () => {
    const person = await aLinkPerson(server, 'ada');
    let since: Device | undefined;
    await db.transaction().execute(async (atWork) => {
      const ended = await signOutDevices(
        afterHolding(async () => {
          since = await aDevice(person.userId);
          await atWork
            .selectFrom('sessions')
            .select('id')
            .where('id', '=', since.sessionId)
            .forShare()
            .execute();
        }),
        person.userId,
      );
      expect(ended).toEqual([person.sessionId]);
    });
    expect(since).toBeDefined();
    expect(await sessionsOf(person.userId)).toEqual([since?.sessionId ?? '']);
  });

  test('an act that cannot have the locks is refused as busy, and changes nothing', async () => {
    const person = await aLinkPerson(server, 'ada');
    const { userId, sessionId } = person;
    await db
      .insertInto('accounts')
      .values({ user_id: userId, provider_id: 'github', account_id: userId })
      .execute();
    expect(await askForCode(person)).toBe(200);
    const { database, looks, done } = neverFree(userId);
    const busy = aLinkServer(database, { auth: { settings: WITH_GITHUB } });
    const answer = await call(busy, 'POST', '/api/me/sign-in/remove', {
      body: { provider: 'github', password: OLD },
      cookie: person.cookie,
    }).finally(done);

    expect(answer.status).toBe(503);
    expect((await errorOf(answer)).code).toBe('DATABASE_UNAVAILABLE');
    expect(looks()).toBe(10);
    const sessions = await sessionsOf(userId);
    expect(sessions).toContain(sessionId);
    expect(sessions).toHaveLength(11);
    const left = await db
      .selectFrom('accounts')
      .select('provider_id')
      .where('user_id', '=', userId)
      .orderBy('provider_id')
      .execute();
    expect(left.map((row) => row.provider_id)).toEqual(['credential', 'github']);
    const codes = await db
      .selectFrom('native_authorizations')
      .select('id')
      .where('user_id', '=', userId)
      .execute();
    expect(codes).toHaveLength(1);
    expect(busy.published).toEqual([]);
    expect(busy.letters).toEqual([]);
  });

  test('more sessions than a statement binds parameters end in one', async () => {
    const person = await aLinkPerson(server, 'ada');
    // The planner knows the table as it was before them: what compares each session with every other takes minutes then.
    await sql`analyze sessions`.execute(db);
    await sql`insert into sessions (user_id, token_hash, expires_at)
      select ${person.userId}::uuid, 'many-' || ${person.userId}::text || n, now() + interval '1 day'
      from generate_series(1, ${MORE_THAN_A_STATEMENT_BINDS}::int) as n`.execute(db);
    const ended = await signOutDevices(pool, person.userId, person.sessionId);
    expect(ended).toHaveLength(MORE_THAN_A_STATEMENT_BINDS);
    expect(await sessionsOf(person.userId)).toEqual([person.sessionId]);
  });

  test.each([...ENDINGS, SIGNING_OUT])(
    '$name: beside sessions that keep being opened',
    async (ending) => {
      const failed: string[] = [];
      // The first round that fails says it: each of the others would take the database a second to end.
      for (let round = 0; round < TIMES && failed.length === 0; round += 1) {
        await sql`delete from rate_limits`.execute(db);
        const person = await aLinkPerson(server, 'ada', ending.account);
        const act = await ending.ready(person);
        let done = false;
        const opening = async (): Promise<void> => {
          while (!done) {
            const device = await aDevice(person.userId).catch(() => undefined);
            // An account that is erased or suspended is given no session any more.
            if (device === undefined) return;
            const status = await (ending.use ?? askForCode)(device).catch(() => 500);
            if (status >= 500)
              failed.push(`round ${String(round)}: the new session ${String(status)}`);
          }
        };
        const ended = act().finally(() => {
          done = true;
        });
        const [status] = await Promise.all([ended, opening(), opening()]);
        if (status >= 300) failed.push(`round ${String(round)}: the act ${String(status)}`);
      }
      expect(failed).toEqual([]);
    },
  );
});
