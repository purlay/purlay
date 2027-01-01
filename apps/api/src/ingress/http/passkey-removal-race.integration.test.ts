/**
 * Removing a passkey beside what happens at the same moment (#2517, D-566): another removal, a sign-in with that key, a
 * password taken away, an address change, a suspension and an erasure. Where the order matters the test holds the person's
 * row and lets the requests go in turn; the rest are sent together, many times over. Beside the link of a company identity:
 * `modules/workspaces/identity/native-auth.integration.test.ts`.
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
import { passwordWithdrawn } from '../../modules/auth/first-link';
import { OIDC_PROVIDER_ID } from '../../modules/auth/oidc';
import { holdPersonRow, holdSessionsOf } from '../../modules/auth/person-locks';
import { SESSION_COOKIE } from '../../platform/cookies';
import { GITHUB_STUB_CREDENTIALS } from '../../testing/github-stub';
import { ask, send } from '../../testing/passkey-sign-in';
import { aHeldPasskey, aPasskeyRow, type PasskeyRow } from '../../testing/passkeys';
import {
  aLinkPerson,
  aLinkServer,
  call,
  OLD,
  ORIGIN,
  waitingFor,
  type LinkPerson,
  type LinkTestServer,
} from '../../testing/password-link-server';
import { aSession } from '../../testing/signed-in';

setDefaultTimeout(180_000);

/** How often each pair that is not held in an order is sent together. */
const TIMES = 20;

let cloned: ClonedDatabase;
let db: Executor;
/** The server's own connections, beside the one that holds the row. */
let pool: ReturnType<typeof createDatabase>;
beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
  db = cloned.db;
  pool = createDatabase({ connectionString: cloned.connectionString, poolSize: 8 });
}, CLONE_HOOK_MS);
afterAll(async () => {
  await pool.destroy();
  await cloned.drop();
}, DROP_HOOK_MS);
beforeEach(async () => {
  await sql`delete from rate_limits`.execute(db);
});

interface Owner {
  readonly server: LinkTestServer;
  readonly person: LinkPerson;
}

const anOwner = async (
  name: string,
  made: Parameters<typeof aLinkPerson>[2] = {},
  server = aLinkServer(pool),
): Promise<Owner> => ({ server, person: await aLinkPerson(server, name, made) });

/** A key made for this server's host, which signs in here. */
const aKeyHere = async (userId: string): Promise<PasskeyRow> =>
  await aPasskeyRow(db, userId, { rpId: new URL(ORIGIN).hostname });

const remove = async (
  { server, person }: Owner,
  passkeyId: string,
  body: unknown = { password: OLD },
  cookie = person.cookie,
): Promise<Response> =>
  await call(server, 'POST', `/api/me/passkeys/${passkeyId}/remove`, { body, cookie });

const aSessionOf = async ({ server, person }: Owner): Promise<string> => {
  const { token } = await aSession(db, server.clock, person.userId);
  return `${SESSION_COOKIE}=${token}`;
};

const keyCount = async ({ person }: Owner): Promise<number> =>
  (await db.selectFrom('passkeys').select('id').where('user_id', '=', person.userId).execute())
    .length;

const accountsOf = async ({ person }: Owner): Promise<string[]> =>
  (
    await db
      .selectFrom('accounts')
      .select('provider_id')
      .where('user_id', '=', person.userId)
      .orderBy('provider_id')
      .execute()
  ).map((row) => row.provider_id);

/** Each request sent and waiting in turn, `change` made to the person's rows meanwhile, and all of it let go. */
const whileHeld = async (
  { person }: Owner,
  requests: readonly (() => Promise<Response>)[],
  change: (transaction: Transaction) => Promise<unknown> = () => Promise.resolve(),
  hold: (transaction: Transaction, userId: string) => Promise<void> = holdPersonRow,
): Promise<Response[]> => {
  const sent: Promise<Response>[] = [];
  await db.transaction().execute(async (holding) => {
    await hold(holding, person.userId);
    for (const [at, request] of requests.entries()) {
      sent.push(request());
      await waitingFor(db, at + 1);
    }
    await change(holding);
  });
  return await Promise.all(sent);
};

const statuses = (responses: readonly Response[]): number[] =>
  responses.map(({ status }) => status);

/** An account with no password, on a server with no mail and GitHub connected: a provider and keys are all it can have. */
const aProviderOwner = async (name: string): Promise<Owner> => {
  const server = aLinkServer(pool, {
    mail: false,
    auth: {
      settings: {
        github: GITHUB_STUB_CREDENTIALS,
        google: undefined,
        oidc: undefined,
        signUp: 'invite-only',
      },
    },
  });
  return await anOwner(name, { password: false }, server);
};

const linkGitHub = async ({ person }: Owner): Promise<void> => {
  await db
    .insertInto('accounts')
    .values({ user_id: person.userId, provider_id: 'github', account_id: person.userId })
    .execute();
};

describe('integration: two ways in removed at once', () => {
  test('two keys that are all the account has: one goes, one stays', async () => {
    const owner = await anOwner(
      'two-keys',
      { password: false },
      aLinkServer(pool, { mail: false }),
    );
    const first = await aKeyHere(owner.person.userId);
    const second = await aKeyHere(owner.person.userId);
    const answers = await whileHeld(owner, [
      async (): Promise<Response> => await remove(owner, first.id, {}),
      async (): Promise<Response> => await remove(owner, second.id, {}),
    ]);
    expect(statuses(answers)).toEqual([200, 409]);
    expect(await keyCount(owner)).toBe(1);
  });

  test.each([
    ['the key first', true],
    ['the provider first', false],
  ])('the last key and the last provider, %s: one goes, one stays', async (_, keyFirst) => {
    const owner = await aProviderOwner('key-and-provider');
    await linkGitHub(owner);
    const key = await aKeyHere(owner.person.userId);
    const ofKey = async (): Promise<Response> => await remove(owner, key.id, {});
    const ofProvider = async (): Promise<Response> =>
      await call(owner.server, 'POST', '/api/me/sign-in/remove', {
        body: { provider: 'github' },
        cookie: owner.person.cookie,
      });
    const answers = await whileHeld(owner, keyFirst ? [ofKey, ofProvider] : [ofProvider, ofKey]);
    expect(statuses(answers)).toEqual(keyFirst ? [200, 409] : [204, 409]);
    expect((await keyCount(owner)) + (await accountsOf(owner)).length).toBe(1);
  });
});

describe('integration: a removal whose account changes while it waits', () => {
  test('the password another now: nothing is removed', async () => {
    const owner = await anOwner('repassworded');
    const key = await aKeyHere(owner.person.userId);
    const [removed] = await whileHeld(
      owner,
      [async (): Promise<Response> => await remove(owner, key.id)],
      async (holding) => {
        await holding
          .updateTable('accounts')
          .set({ password: 'another hash' })
          .where('user_id', '=', owner.person.userId)
          .execute();
      },
    );
    expect(removed?.status).toBe(400);
    expect(await keyCount(owner)).toBe(1);
  });

  test('the password gone, and with it the only other way: the key stays', async () => {
    const owner = await anOwner('unpassworded', {}, aLinkServer(pool, { mail: false }));
    const key = await aKeyHere(owner.person.userId);
    const [removed] = await whileHeld(
      owner,
      [async (): Promise<Response> => await remove(owner, key.id)],
      async (holding) => {
        await holding.deleteFrom('accounts').where('user_id', '=', owner.person.userId).execute();
      },
    );
    expect(removed?.status).toBe(409);
    expect(await keyCount(owner)).toBe(1);
  });

  test('the session ended: nothing is removed', async () => {
    const owner = await anOwner('ended');
    const key = await aKeyHere(owner.person.userId);
    const other = await aSessionOf(owner);
    const [removed] = await whileHeld(
      owner,
      [async (): Promise<Response> => await remove(owner, key.id, { password: OLD }, other)],
      async (holding) => {
        await holding
          .updateTable('sessions')
          .set({ expires_at: new Date(0) })
          .where('user_id', '=', owner.person.userId)
          .execute();
      },
      // Whoever ends a session holds it first, so the removal waits there.
      holdSessionsOf,
    );
    expect(removed?.status).toBe(401);
    expect(await keyCount(owner)).toBe(1);
  });

  test('suspended: nothing is removed', async () => {
    const owner = await anOwner('suspended-held');
    const key = await aKeyHere(owner.person.userId);
    const [removed] = await whileHeld(
      owner,
      [async (): Promise<Response> => await remove(owner, key.id)],
      async (holding) => {
        await holding
          .updateTable('users')
          .set({ suspended_at: new Date() })
          .where('id', '=', owner.person.userId)
          .execute();
      },
    );
    expect(removed?.status).toBe(401);
    expect(await keyCount(owner)).toBe(1);
  });
});

describe(`integration: a removal sent beside another act, ${String(TIMES)} times`, () => {
  test('a sign-in with that key: whichever is first, no session of it is left', async () => {
    const server = aLinkServer(pool);
    for (let at = 0; at < TIMES; at += 1) {
      const owner = await anOwner('signs-in', {}, server);
      const key = await aHeldPasskey(db, owner.person.userId, ORIGIN);
      const asked = await ask(server);
      const answer = key.device.answer(asked.options);
      const [signedIn, removed] = await Promise.all([
        send(server, asked, answer),
        remove(owner, key.id),
      ]);
      expect([200, 401]).toContain(signedIn.status);
      expect(removed.status).toBe(200);
      const left = await db
        .selectFrom('sessions')
        .select('id')
        .where('user_id', '=', owner.person.userId)
        .execute();
      expect(left.map(({ id }) => id)).toEqual([owner.person.sessionId]);
    }
  });

  test('a password taken away by single sign-on: the account keeps a way in', async () => {
    const server = aLinkServer(pool, { mail: false });
    for (let at = 0; at < TIMES; at += 1) {
      const owner = await anOwner('withdrawn', {}, server);
      const { userId } = owner.person;
      const key = await aKeyHere(userId);
      const [, removed] = await Promise.all([
        // As the first link of single sign-on does: the password goes and the identity comes, in one transaction.
        db.transaction().execute(async (transaction) => {
          expect(
            await passwordWithdrawn(transaction, { userId, providerId: OIDC_PROVIDER_ID }),
          ).toBe(true);
          await transaction
            .insertInto('accounts')
            .values({ user_id: userId, provider_id: OIDC_PROVIDER_ID, account_id: userId })
            .execute();
        }),
        remove(owner, key.id),
      ]);
      expect([200, 400, 409]).toContain(removed.status);
      expect(await keyCount(owner)).toBe(removed.status === 200 ? 0 : 1);
      expect(await accountsOf(owner)).toEqual([OIDC_PROVIDER_ID]);
    }
  });

  test('an address change: one of the two goes through, and only a removal that did takes the key', async () => {
    const server = aLinkServer(pool);
    for (let at = 0; at < TIMES; at += 1) {
      const owner = await anOwner('moves', {}, server);
      const key = await aKeyHere(owner.person.userId);
      // From the session that removes, or from another one, which the removal ends.
      const cookie = at % 2 === 0 ? owner.person.cookie : await aSessionOf(owner);
      const email = `moved-${crypto.randomUUID()}@example.test`;
      const asked = await call(server, 'POST', '/api/me/email-change', {
        body: { email, password: OLD },
        cookie,
      });
      expect(asked.status).toBe(202);
      await server.app.settled();
      const letter = server.letters.find(({ to }) => to === email);
      const token = /\/sign-in\/address#([\w-]+)/.exec(letter?.text ?? '')?.[1];
      const [changed, removed] = await Promise.all([
        call(server, 'POST', '/api/auth/email-change/confirm', { body: { token }, cookie }),
        remove(owner, key.id),
      ]);
      expect(changed.status).toBeLessThan(500);
      expect([200, 401]).toContain(removed.status);
      expect(await keyCount(owner)).toBe(removed.status === 200 ? 0 : 1);
      if (cookie === owner.person.cookie) expect(removed.status).toBe(200);
      else expect([changed.status === 204, removed.status === 200]).toContain(true);
    }
  });

  test('a suspension: the key goes only where the removal was first', async () => {
    const server = aLinkServer(pool);
    const admin = await aLinkPerson(server, 'suspends', { administers: true });
    for (let at = 0; at < TIMES; at += 1) {
      const owner = await anOwner('suspended', {}, server);
      const key = await aKeyHere(owner.person.userId);
      const [suspended, removed] = await Promise.all([
        call(server, 'PUT', `/api/server/accounts/${owner.person.userId}/suspension`, {
          body: {},
          cookie: admin.cookie,
        }),
        remove(owner, key.id),
      ]);
      expect(suspended.status).toBe(204);
      expect([200, 401]).toContain(removed.status);
      expect(await keyCount(owner)).toBe(removed.status === 200 ? 0 : 1);
    }
  });

  test('the erasure: no key is left, and neither fails', async () => {
    const server = aLinkServer(pool);
    for (let at = 0; at < TIMES; at += 1) {
      const owner = await anOwner('erased', {}, server);
      const key = await aKeyHere(owner.person.userId);
      const { username } = await db
        .selectFrom('users')
        .select('username')
        .where('id', '=', owner.person.userId)
        .executeTakeFirstOrThrow();
      const cookie = at % 2 === 0 ? owner.person.cookie : await aSessionOf(owner);
      const [erased, removed] = await Promise.all([
        call(server, 'POST', '/api/me/erase', { body: { confirm: username }, cookie }),
        remove(owner, key.id),
      ]);
      expect([204, 401]).toContain(erased.status);
      expect([200, 401, 404]).toContain(removed.status);
      if (erased.status === 204) expect(await keyCount(owner)).toBe(0);
      else expect(removed.status).toBe(200);
    }
  });
});
