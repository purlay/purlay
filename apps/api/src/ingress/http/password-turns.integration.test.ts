/**
 * The turns passwords are weighed and made in, over HTTP (D-179 §4): every route that weighs or makes one takes one turn
 * and gives it back; it waits before anything is counted; whoever has no attempt left does not wait; whoever hangs up is
 * neither counted nor weighed; and a known and an unknown address go the same way. The turns themselves are
 * `modules/auth/password-turns.test.ts`.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { Glob } from 'bun';
import {
  cloneIntegrationDatabase,
  sql,
  type ClonedDatabase,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
} from '@purlay/db';
import { AppErrorBody, EMAIL_MAX, MANY_SIGNING_IN } from '@purlay/types';
import { Value } from '@sinclair/typebox/value';
import type { AuthDependencies } from '../../modules/auth/better-auth';
import {
  countAttempt,
  giveBack,
  PASSWORD_FAILURES_PER_ADDRESS_AND_CLIENT,
  spentAlready,
  type Throttled,
} from '../../modules/auth/password-attempts';
import {
  LONGEST_WAIT_MS,
  passwordTurns,
  type PasswordTurns,
  type Turn,
} from '../../modules/auth/password-turns';
import {
  aClient,
  aLinkPerson,
  aLinkServer,
  aPersonToken,
  aToken,
  call,
  consume,
  NEW,
  OLD,
  ORIGIN,
  type LinkPerson,
  type LinkTestServer,
} from '../../testing/password-link-server';
import { limitKeyFor } from '../../platform/client-key';
import { systemClock } from '../../platform/clock';
import { codeAt, withDistinctCodes } from '../../testing/totp';
import { OIDC_STUB_CREDENTIALS } from '../../testing/oidc-stub';

let cloned: ClonedDatabase;

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
}, CLONE_HOOK_MS);

afterAll(async () => {
  await cloned.drop();
}, DROP_HOOK_MS);

beforeEach(async () => {
  await sql`delete from rate_limits`.execute(cloned.db);
});

/** The turns of a process that weighs one password at a time, and what was asked of them. */
interface Watched extends PasswordTurns {
  /** How many asked; one a request. */
  readonly asked: () => number;
  /** How many hold a turn now. */
  readonly held: () => number;
  /** What the last to ask came to. */
  readonly last: () => Promise<Turn | Throttled>;
  /** Holds the one turn there is until the returned function is called. */
  readonly full: () => Promise<() => void>;
}

const watched = (): Watched => {
  const turns = passwordTurns({ atOnce: 1 });
  let asked = 0;
  let held = 0;
  let last: Promise<Turn | Throttled> | undefined;
  return {
    close: turns.close,
    take: async (asker): Promise<Turn | Throttled> => {
      asked += 1;
      last = turns.take(asker);
      const outcome = await last;
      if ('retryAfterSeconds' in outcome) return outcome;
      held += 1;
      return {
        release: (): void => {
          held -= 1;
          outcome.release();
        },
      };
    },
    asked: () => asked,
    held: () => held,
    last: async (): Promise<Turn | Throttled> => {
      if (last === undefined) throw new Error('nobody asked for a turn');
      return await last;
    },
    full: async (): Promise<() => void> => {
      const turn = await turns.take({ network: limitKeyFor('192.0.2.1') });
      if ('retryAfterSeconds' in turn) throw new Error('the turn was taken');
      return turn.release;
    },
  };
};

/** Until so many have asked for a turn. The test's own time limit is the end of it. */
const untilAsked = async (turns: Watched, times: number): Promise<void> => {
  while (turns.asked() < times) await Bun.sleep(1);
};

const aServer = (
  turns: PasswordTurns,
  auth: Partial<Omit<AuthDependencies, 'database'>> = {},
): LinkTestServer => aLinkServer(cloned.db, { auth: { ...auth, passwordTurns: turns } });

const signIn = async (
  server: LinkTestServer,
  email: string,
  password: string,
  client?: string,
): Promise<Response> =>
  await call(server, 'POST', '/auth/sign-in/email', {
    body: { email, password },
    ...(client === undefined ? {} : { client }),
  });

/** The attempts counted now, whoever they are of. */
const attempts = async (): Promise<readonly number[]> =>
  (
    await cloned.db
      .selectFrom('rate_limits')
      .select('count')
      .where('key', 'like', 'purlay:password:%')
      .execute()
  ).map(({ count }) => count);

let names = 0;
const aPerson = async (
  server: LinkTestServer,
  options?: Parameters<typeof aLinkPerson>[2],
): Promise<LinkPerson> => {
  names += 1;
  return await aLinkPerson(server, `turn-${String(names)}`, options);
};

const linkedToGoogle = async (userId: string): Promise<void> => {
  await cloned.db
    .insertInto('accounts')
    .values({ user_id: userId, provider_id: 'google', account_id: `g-${userId}` })
    .execute();
};

const WITH_GOOGLE = {
  settings: {
    github: undefined,
    oidc: undefined,
    google: OIDC_STUB_CREDENTIALS,
    signUp: 'invite-only',
  },
} as const;

const aResetToken = async (server: LinkTestServer, email: string): Promise<string> => {
  await call(server, 'POST', '/auth/password-reset', { body: { email, locale: 'en' } });
  await server.app.settled();
  const token = /reset#([0-9a-f]{64})/.exec(server.letters.at(-1)?.text ?? '')?.[1];
  if (token === undefined) throw new Error('no reset came');
  return token;
};

interface Route {
  readonly what: string;
  readonly status: number;
  readonly ready: (server: LinkTestServer) => Promise<() => Promise<Response>>;
}

const signingIn = (what: string, status: number, password: string): Route => ({
  what,
  status,
  ready: async (server) => {
    const { email } = await aPerson(server);
    return async () => await signIn(server, email, password);
  },
});

/** Every request that weighs or makes a password, each made ready and then sent. */
const ROUTES: readonly Route[] = [
  signingIn('a sign-in', 200, OLD),
  signingIn('a sign-in with a wrong password', 401, 'not the password'),
  {
    what: 'a sign-in to an address nobody has',
    status: 401,
    ready: (server) => Promise.resolve(async () => await signIn(server, 'nobody@example.com', OLD)),
  },
  {
    what: 'a change of password',
    status: 200,
    ready: async (server) => {
      const { cookie } = await aPerson(server);
      return async () =>
        await call(server, 'POST', '/auth/change-password', {
          body: { currentPassword: OLD, newPassword: NEW },
          cookie,
        });
    },
  },
  {
    what: 'a change of password with a wrong one',
    status: 400,
    ready: async (server) => {
      const { cookie } = await aPerson(server);
      return async () =>
        await call(server, 'POST', '/auth/change-password', {
          body: { currentPassword: 'not the password', newPassword: NEW },
          cookie,
        });
    },
  },
  {
    what: 'a second step begun',
    status: 200,
    ready: async (server) => {
      const { cookie } = await aPerson(server);
      return async () =>
        await call(server, 'POST', '/auth/two-factor/enable', { body: { password: OLD }, cookie });
    },
  },
  ...['generate-backup-codes', 'disable'].map((change): Route => ({
    what: `a second step’s ${change}`,
    status: 200,
    ready: async (server) => {
      const { cookie } = await aPerson(server);
      const { key } = await withDistinctCodes(async () => {
        const begun = await call(server, 'POST', '/auth/two-factor/enable', {
          body: { password: OLD },
          cookie,
        });
        return (await begun.json()) as { totpURI: string };
      }, Date.now());
      await call(server, 'POST', '/auth/two-factor/verify-totp', {
        body: { code: codeAt(key, Date.now()) },
        cookie,
      });
      return async () =>
        await call(server, 'POST', `/auth/two-factor/${change}`, {
          body: { password: OLD, code: codeAt(key, Date.now(), 1) },
          cookie,
        });
    },
  })),
  {
    what: 'a reset by letter',
    status: 204,
    ready: async (server) => {
      const token = await aResetToken(server, (await aPerson(server)).email);
      return async () =>
        await call(server, 'POST', '/auth/password-reset/consume', {
          body: { token, password: NEW },
        });
    },
  },
  {
    what: 'an administrator’s link',
    status: 204,
    ready: async (server) => {
      const admin = await aPerson(server, { administers: true });
      const token = await aToken(server, admin, (await aPerson(server)).userId);
      return async () => await consume(server, token);
    },
  },
  {
    what: 'an administrator’s link that makes the account',
    status: 204,
    ready: async (server) => {
      const admin = await aPerson(server, { administers: true });
      names += 1;
      const token = await aPersonToken(server, admin, `new-${String(names)}@example.com`);
      return async () => await consume(server, token, NEW, undefined, 'Somebody New');
    },
  },
  {
    what: 'a first password',
    status: 204,
    ready: async (server) => {
      const { cookie } = await aPerson(server, { password: false });
      return async () =>
        await call(server, 'POST', '/api/me/password', { body: { password: NEW }, cookie });
    },
  },
  {
    what: 'a provider removed',
    status: 204,
    ready: async (server) => {
      const { userId, cookie } = await aPerson(server);
      await linkedToGoogle(userId);
      return async () =>
        await call(server, 'POST', '/api/me/sign-in/remove', {
          body: { provider: 'google', password: OLD },
          cookie,
        });
    },
  },
];

describe('integration: a password is weighed or made in turn', () => {
  for (const { what, status, ready } of ROUTES) {
    test(`${what}: one turn, taken once and given back`, async () => {
      const turns = watched();
      const server = aServer(turns, WITH_GOOGLE);
      const send = await ready(server);
      const before = turns.asked();
      // Where one is weighed at a time, a second turn in the same request would wait for the first for ever.
      const answered = await send();
      expect({ status: answered.status, said: await answered.text() }).toMatchObject({ status });
      expect(turns.asked() - before).toBe(1);
      expect(turns.held()).toBe(0);
    });

    test(`${what}: without a turn it is told to wait, and nothing is counted or changed`, async () => {
      const turns = watched();
      const server = aServer(turns, WITH_GOOGLE);
      const send = await ready(server);
      await sql`delete from rate_limits`.execute(cloned.db);
      turns.close();
      const refused = await send();
      expect(refused.status).toBe(429);
      expect(refused.headers.get('retry-after')).toBe(String(LONGEST_WAIT_MS / 1000));
      // Told apart from too many wrong ones: in the library's shape, or in the contract's (D-551).
      const said = (await refused.json()) as { reason?: string; error?: unknown };
      if (said.error === undefined) expect(said.reason).toBe(MANY_SIGNING_IN);
      else {
        expect(Value.Check(AppErrorBody, said.error)).toBe(true);
        expect(said.error).toMatchObject({ details: { reason: MANY_SIGNING_IN } });
      }
      expect(await attempts()).toEqual([]);
    });
  }

  test('a hash is made and weighed nowhere else in the server', async () => {
    const root = `${import.meta.dir}/../..`;
    const found: string[] = [];
    for await (const file of new Glob('**/*.ts').scan(root)) {
      if (file.includes('.test.') || file.startsWith('testing/') || file.startsWith('cli/'))
        continue;
      if (
        /\b(?:hashPassword|verifyPassword|password\.hash)\(/.test(
          await Bun.file(`${root}/${file}`).text(),
        )
      )
        found.push(file);
    }
    expect(found.toSorted()).toEqual([
      // The library's own check, in the turn its hook took; and the turn's own hash.
      'modules/auth/new-password.ts',
      'modules/auth/password-turns.ts',
      'modules/auth/remove-identity.ts',
      // Once in a server's life, behind the setup's claim, and one at a time by its row.
      'modules/setup/admin.ts',
      // A command: a process of its own.
      'modules/setup/reset-password.ts',
    ]);
  });
});

/** What is sent as an address and is none. */
const NO_ADDRESSES: readonly (readonly [what: string, sent: string])[] = [
  ['words', 'no address'],
  ['nothing', ''],
  ['a NUL', 'a\u0000b@example.com'],
  ['a NUL at the server’s own domain', 'a\u0000@erased.invalid'],
  ['half of a character', 'a\ud800b@example.com'],
  ['a space before it', ' a@example.com'],
  ['more letters than an address has', `${'a'.repeat(250)}@example.com`],
];

describe('integration: an address that is none is refused before it is looked up', () => {
  test.each(NO_ADDRESSES)(
    '%s: as the library refuses it, no turn taken, nothing counted',
    async (_what, sent) => {
      const turns = watched();
      const server = aServer(turns);
      const before = server.logged();
      const refused = await signIn(server, sent, OLD);
      expect([refused.status, await refused.json()]).toEqual([
        400,
        { code: 'INVALID_EMAIL', message: 'Invalid email' },
      ]);
      expect(turns.asked()).toBe(0);
      expect(await attempts()).toEqual([]);
      expect(server.logged().slice(before.length - 1)).not.toMatch(/"level":"(warn|error|fatal)"/);
    },
  );

  test('an address is one as it is typed, in capitals too, up to the longest there is', async () => {
    const turns = watched();
    const server = aServer(turns);
    const { email } = await aPerson(server);
    expect((await signIn(server, email.toUpperCase(), OLD)).status).toBe(200);
    const longest = `${'a'.repeat(EMAIL_MAX - '@example.com'.length)}@example.com`;
    expect((await signIn(server, longest, OLD)).status).toBe(401);
    expect(turns.asked()).toBe(2);
  });

  test('the counters of an attempt hold a digest of the address, whatever is in it', async () => {
    const network = limitKeyFor('192.0.2.2');
    const address = 'a\u0000b@example.com';
    expect(await spentAlready(cloned.db, systemClock, address, network)).toBeUndefined();
    const counted = await countAttempt(cloned.db, systemClock, address, network);
    if (!('keys' in counted)) throw new Error('not counted');
    for (const key of counted.keys)
      expect(key).toMatch(/^[a-z:]+[0-9a-f]{64}(:client:[0-9a-f]{64})?$/);
    expect(await attempts()).toEqual([1, 1]);
    await giveBack(cloned.db, systemClock, counted);
  });
});

describe('integration: the line before a password is weighed', () => {
  test('nothing is counted for one that waits; its turn come, it is counted and weighed', async () => {
    const turns = watched();
    const server = aServer(turns);
    const { email } = await aPerson(server);
    const done = await turns.full();
    const waiting = signIn(server, email, 'not the password');
    await untilAsked(turns, 1);
    expect(await attempts()).toEqual([]);
    done();
    expect((await waiting).status).toBe(401);
    expect(await attempts()).toEqual([1, 1]);
    expect(turns.held()).toBe(0);
  });

  test('whoever has no attempt left is told so at once, and takes no place', async () => {
    const turns = watched();
    const server = aServer(turns);
    const { email } = await aPerson(server);
    const client = aClient();
    for (let n = 0; n < PASSWORD_FAILURES_PER_ADDRESS_AND_CLIENT; n += 1)
      expect((await signIn(server, email, `guess number ${String(n)}`, client)).status).toBe(401);
    const asked = turns.asked();
    const done = await turns.full();
    const refused = await signIn(server, email, OLD, client);
    expect(refused.status).toBe(429);
    const said: unknown = await refused.json();
    expect(said).toMatchObject({ message: 'Too many wrong passwords. Wait, then try again.' });
    expect(said).not.toHaveProperty('reason');
    expect(Number(refused.headers.get('retry-after'))).toBeGreaterThan(LONGEST_WAIT_MS / 1000);
    expect(turns.asked()).toBe(asked);
    done();
  });

  test('whoever hangs up while they wait is neither counted nor weighed, and the next one is', async () => {
    const turns = watched();
    const server = aServer(turns);
    const { email } = await aPerson(server);
    const port = server.app.listen(0);
    const hungUp = new AbortController();
    try {
      const done = await turns.full();
      const gone = fetch(`http://localhost:${String(port)}/auth/sign-in/email`, {
        method: 'POST',
        headers: { origin: ORIGIN, 'content-type': 'application/json' },
        body: JSON.stringify({ email, password: 'not the password' }),
        signal: hungUp.signal,
      }).catch(() => 'hung up');
      await untilAsked(turns, 1);
      const outcome = turns.last();
      hungUp.abort();
      expect(await gone).toBe('hung up');
      // Settled while the turn is still held: it left the line, it did not come to its end.
      expect(await outcome).toEqual({ retryAfterSeconds: LONGEST_WAIT_MS / 1000 });
      done();
      expect(await attempts()).toEqual([]);
      expect((await signIn(server, email, OLD)).status).toBe(200);
      expect(turns.held()).toBe(0);
    } finally {
      await server.app.stop(true);
    }
  });

  test('a provider’s removal with no attempt left takes no place either', async () => {
    const turns = watched();
    const server = aServer(turns, WITH_GOOGLE);
    const { userId, email, cookie } = await aPerson(server);
    await linkedToGoogle(userId);
    const client = aClient();
    for (let n = 0; n < PASSWORD_FAILURES_PER_ADDRESS_AND_CLIENT; n += 1)
      await signIn(server, email, `guess number ${String(n)}`, client);
    const asked = turns.asked();
    const refused = await call(server, 'POST', '/api/me/sign-in/remove', {
      body: { provider: 'google', password: OLD },
      cookie,
      client,
    });
    expect(refused.status).toBe(429);
    expect(turns.asked()).toBe(asked);
  });

  test('many at once, right and wrong and unknown: each has its own answer, and every turn comes back', async () => {
    const turns = watched();
    const server = aServer(turns);
    const { email } = await aPerson(server);
    const sent = Array.from({ length: 12 }, async (_, n) => {
      if (n % 3 === 0) return (await signIn(server, email, OLD)).status;
      const to = n % 3 === 1 ? email : `nobody-${String(n)}@example.com`;
      return (await signIn(server, to, 'not the password')).status;
    });
    expect(await Promise.all(sent)).toEqual(
      Array.from({ length: 12 }, (_, n) => (n % 3 === 0 ? 200 : 401)),
    );
    expect(turns.held()).toBe(0);
  });

  test('a known and an unknown address ask the database for the same things, in the same order', async () => {
    const asked: string[] = [];
    const database = cloned.db.withPlugin({
      transformQuery: ({ node }) => {
        // What is asked, of which tables and columns; not for whom.
        asked.push(
          JSON.stringify(node, (key, value: unknown) =>
            key === 'value' || (key === 'values' && typeof (value as unknown[])[0] === 'string')
              ? '?'
              : value,
          ),
        );
        return node;
      },
      transformResult: async ({ result }) => await Promise.resolve(result),
    });
    const turns = watched();
    const server = aLinkServer(database, { auth: { passwordTurns: turns } });
    const { email } = await aPerson(server);
    const queriesOf = async (to: string): Promise<readonly string[]> => {
      const client = aClient();
      asked.length = 0;
      expect((await signIn(server, to, 'not the password', client)).status).toBe(401);
      return [...asked];
    };
    // Each once before: what the instance reads once is read by then.
    await queriesOf(email);
    const known = await queriesOf(email);
    const unknown = await queriesOf('nobody-at-all@example.com');
    expect(known.length).toBeGreaterThan(3);
    expect(unknown).toEqual(known);
    expect(turns.asked()).toBe(3);
  });
});
