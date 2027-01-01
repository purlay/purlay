/**
 * Adding a passkey beside what happens at the same moment (#2517, D-566): the same answer twice, the twentieth place, and an
 * account that changes while the answer waits. Each pair meets at the person's row, which the test holds, never by the clock.
 * Beside an erasure and a password reset through their own routes: `erasure-order.integration.test.ts`.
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
import { holdPersonRow } from '../../modules/auth/person-locks';
import { PASSKEYS_PER_PERSON } from '../../modules/auth/passkeys';
import { SESSION_COOKIE } from '../../platform/cookies';
import { aPasskeyRow } from '../../testing/passkeys';
import {
  aLinkPerson,
  aLinkServer,
  call,
  errorOf,
  OLD,
  ORIGIN,
  waitingFor,
  type LinkPerson,
  type LinkTestServer,
} from '../../testing/password-link-server';
import { aSession } from '../../testing/signed-in';
import { aSoftwareAuthenticator } from '../../testing/software-authenticator';

setDefaultTimeout(60_000);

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

const anOwner = async (): Promise<Owner> => {
  const server = aLinkServer(pool);
  return { server, person: await aLinkPerson(server, 'passkey-adds') };
};

/** Another session of the same person's. */
const aSessionOf = async ({ server, person }: Owner): Promise<string> => {
  const { token } = await aSession(db, server.clock, person.userId);
  return `${SESSION_COOKIE}=${token}`;
};

const ask = async ({ server, person }: Owner, cookie = person.cookie): Promise<Response> =>
  await call(server, 'POST', '/api/me/passkeys/options', { body: { password: OLD }, cookie });

/** Asked now, and sent when the returned function is called. */
const anAddition = async (owner: Owner): Promise<() => Promise<Response>> => {
  const device = aSoftwareAuthenticator({ origin: ORIGIN });
  const asked = await ask(owner);
  const answer = device.register(
    (await asked.json()) as Parameters<(typeof device)['register']>[0],
  );
  return async (): Promise<Response> =>
    await call(owner.server, 'POST', '/api/me/passkeys', {
      body: answer,
      cookie: owner.person.cookie,
    });
};

/** Each request sent and waiting in turn, `change` made to the person's rows meanwhile, and all of it let go. */
const whileHeld = async (
  { person }: Owner,
  requests: readonly (() => Promise<Response>)[],
  change: (transaction: Transaction) => Promise<unknown> = () => Promise.resolve(),
): Promise<Response[]> => {
  const sent: Promise<Response>[] = [];
  await db.transaction().execute(async (holding) => {
    await holdPersonRow(holding, person.userId);
    for (const [at, request] of requests.entries()) {
      sent.push(request());
      await waitingFor(db, at + 1);
    }
    await change(holding);
  });
  return await Promise.all(sent);
};

const keysOf = async ({ person }: Owner): Promise<number> =>
  (await db.selectFrom('passkeys').select('id').where('user_id', '=', person.userId).execute())
    .length;

/** The link that confirms a change of address, asked for from a session of the person's. */
const anAddressChange = async (owner: Owner, cookie: string): Promise<() => Promise<Response>> => {
  const email = `moved-${crypto.randomUUID()}@example.test`;
  const asked = await call(owner.server, 'POST', '/api/me/email-change', {
    body: { email, password: OLD },
    cookie,
  });
  expect(asked.status).toBe(202);
  await owner.server.app.settled();
  const letter = owner.server.letters.find(({ to }) => to === email);
  const token = /\/sign-in\/address#([\w-]+)/.exec(letter?.text ?? '')?.[1];
  if (token === undefined) throw new Error('no link to the new address');
  return async (): Promise<Response> =>
    await call(owner.server, 'POST', '/api/auth/email-change/confirm', {
      body: { token },
      cookie,
    });
};

describe('integration: adding a passkey beside another addition', () => {
  test('one answer sent twice at once adds one key', async () => {
    const owner = await anOwner();
    const send = await anAddition(owner);
    const answered = await Promise.all([send(), send()]);
    expect(answered.map(({ status }) => status).toSorted()).toEqual([201, 400]);
    expect(await keysOf(owner)).toBe(1);
    expect(owner.server.letters).toHaveLength(1);
  });

  test('the last place taken while another asks: one key, and the one that asked is refused', async () => {
    const owner = await anOwner();
    for (let at = 1; at < PASSKEYS_PER_PERSON; at += 1) await aPasskeyRow(db, owner.person.userId);
    const other = await aSessionOf(owner);
    const send = await anAddition(owner);
    const [added, asked] = await whileHeld(owner, [
      send,
      async (): Promise<Response> => await ask(owner, other),
    ]);
    expect(added?.status).toBe(201);
    expect(asked?.status).toBe(409);
    expect(await errorOf(asked!)).toMatchObject({ code: 'PASSKEYS_LIMIT' });
    expect(await keysOf(owner)).toBe(PASSKEYS_PER_PERSON);
  });

  test('two sessions that add at once never pass the twentieth', async () => {
    const owner = await anOwner();
    for (let at = 1; at < PASSKEYS_PER_PERSON; at += 1) await aPasskeyRow(db, owner.person.userId);
    const other = { ...owner, person: { ...owner.person, cookie: await aSessionOf(owner) } };
    const whole = async (from: Owner): Promise<number> => {
      const device = aSoftwareAuthenticator({ origin: ORIGIN });
      const asked = await ask(from);
      if (asked.status !== 200) return asked.status;
      const answer = device.register(
        (await asked.json()) as Parameters<(typeof device)['register']>[0],
      );
      return (
        await call(from.server, 'POST', '/api/me/passkeys', {
          body: answer,
          cookie: from.person.cookie,
        })
      ).status;
    };
    const statuses = await Promise.all([whole(owner), whole(other)]);
    // One challenge waits at a time, so the second asking may take the first's: never two keys.
    expect(statuses.filter((status) => status === 201).length).toBeLessThanOrEqual(1);
    expect(statuses.every((status) => [201, 400, 409].includes(status))).toBe(true);
    expect(await keysOf(owner)).toBeLessThanOrEqual(PASSKEYS_PER_PERSON);
  });
});

const changePassword = async ({ server, person }: Owner): Promise<Response> =>
  await call(server, 'POST', '/auth/change-password', {
    body: { currentPassword: OLD, newPassword: 'another long passphrase 9' },
    cookie: person.cookie,
  });

describe('integration: an account that changes between the asking and the answer', () => {
  test('the password changed first, while the answer waits: nothing is added', async () => {
    const owner = await anOwner();
    const send = await anAddition(owner);
    const [changed, added] = await whileHeld(owner, [
      async (): Promise<Response> => await changePassword(owner),
      send,
    ]);
    expect([changed?.status, added?.status]).toEqual([200, 400]);
    expect(await keysOf(owner)).toBe(0);
  });

  test.each([
    ['on', false, true],
    ['off', true, false],
  ])(
    'the second step turned %s while the answer waits: nothing is added',
    async (_, was, becomes) => {
      const owner = await anOwner();
      const send = await anAddition(owner);
      const turn = async (on: boolean, through: Executor): Promise<unknown> =>
        await through
          .updateTable('users')
          .set({ two_factor_enabled: on })
          .where('id', '=', owner.person.userId)
          .execute();
      await turn(was, db);
      const [added] = await whileHeld(
        owner,
        [send],
        async (holding) => await turn(becomes, holding),
      );
      expect(added?.status).toBe(400);
      expect(await keysOf(owner)).toBe(0);
    },
  );

  test('the password changed while the asking waits: no options', async () => {
    const owner = await anOwner();
    const [asked] = await whileHeld(
      owner,
      [async (): Promise<Response> => await ask(owner)],
      async (holding) => {
        await holding
          .updateTable('accounts')
          .set({ password: 'another hash' })
          .where('user_id', '=', owner.person.userId)
          .execute();
      },
    );
    expect(asked?.status).toBe(400);
    expect(await errorOf(asked!)).toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  test.each<[string, { suspended_at: Date } | { deleted_at: Date }]>([
    ['suspended', { suspended_at: new Date() }],
    ['erased', { deleted_at: new Date() }],
  ])('%s while the answer waits: no key and no letter', async (_, change) => {
    const owner = await anOwner();
    const send = await anAddition(owner);
    const [answered] = await whileHeld(owner, [send], async (holding) => {
      await holding
        .updateTable('users')
        .set(change)
        .where('id', '=', owner.person.userId)
        .execute();
    });
    expect(answered?.status).toBe(401);
    expect(await keysOf(owner)).toBe(0);
    expect(owner.server.letters).toEqual([]);
  });

  test('the address changed first, from another session: that one is ended, and nothing is added', async () => {
    const owner = await anOwner();
    const other = await aSessionOf(owner);
    const confirm = await anAddressChange(owner, other);
    const send = await anAddition(owner);
    const [changed, added] = await whileHeld(owner, [confirm, send]);
    expect([changed?.status, added?.status]).toEqual([204, 401]);
    expect(await keysOf(owner)).toBe(0);
  });

  test('the key added first, and the address changed behind it: both stand', async () => {
    const owner = await anOwner();
    const other = await aSessionOf(owner);
    const confirm = await anAddressChange(owner, other);
    const send = await anAddition(owner);
    const [added, changed] = await whileHeld(owner, [send, confirm]);
    expect([added?.status, changed?.status]).toEqual([201, 204]);
    expect(await keysOf(owner)).toBe(1);
  });

  test('the address changed in the session that adds: what was begun ends with what it ended', async () => {
    const owner = await anOwner();
    const confirm = await anAddressChange(owner, owner.person.cookie);
    const send = await anAddition(owner);
    const [changed, added] = await whileHeld(owner, [confirm, send]);
    expect([changed?.status, added?.status]).toEqual([204, 400]);
    expect(await keysOf(owner)).toBe(0);
  });
});
