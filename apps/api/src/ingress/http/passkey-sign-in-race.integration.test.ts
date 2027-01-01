/**
 * A sign-in with a passkey beside what happens at the same moment (#2517, D-566): the same answer twice, two devices that
 * share one counter, and an account or a key that changes while the answer waits. Each pair meets at the person's row, which
 * the test holds, never by the clock. Beside an erasure, a suspension and a password reset through their own routes:
 * `erasure-order.integration.test.ts`.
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
import { ask, send, sessionCookieOf } from '../../testing/passkey-sign-in';
import { aHeldPasskey, type HeldPasskey } from '../../testing/passkeys';
import {
  aLinkPerson,
  aLinkServer,
  ORIGIN,
  waitingFor,
  type LinkPerson,
  type LinkTestServer,
} from '../../testing/password-link-server';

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

interface Holder {
  readonly server: LinkTestServer;
  readonly person: LinkPerson;
  readonly key: HeldPasskey;
}

const aHolder = async (): Promise<Holder> => {
  const server = aLinkServer(pool);
  const person = await aLinkPerson(server, 'passkey-race');
  return { server, person, key: await aHeldPasskey(db, person.userId, ORIGIN) };
};

/** The answers sent and waiting, `change` made to the person's rows meanwhile, and all of it let go. */
const whileHeld = async (
  { person }: Holder,
  answers: readonly (() => Promise<Response>)[],
  change: (transaction: Transaction) => Promise<unknown> = () => Promise.resolve(),
): Promise<Response[]> => {
  const sent: Promise<Response>[] = [];
  await db.transaction().execute(async (holding) => {
    await holdPersonRow(holding, person.userId);
    for (const [at, answer] of answers.entries()) {
      sent.push(answer());
      await waitingFor(db, at + 1);
    }
    await change(holding);
  });
  return await Promise.all(sent);
};

const openedBy = async ({ person }: Holder): Promise<number> =>
  (
    await db
      .selectFrom('session_authentication_evidence')
      .select('session_id')
      .where('user_id', '=', person.userId)
      .where('method', '=', 'passkey')
      .execute()
  ).length;

const dayOf = async ({ key }: Holder): Promise<Date | null | undefined> =>
  (
    await db
      .selectFrom('passkeys')
      .select('last_sign_in_at')
      .where('id', '=', key.id)
      .executeTakeFirst()
  )?.last_sign_in_at;

const statuses = (responses: readonly Response[]): number[] =>
  responses.map(({ status }) => status).toSorted();

describe('integration: a passkey’s answer beside another', () => {
  test('one answer sent twice at once opens one session', async () => {
    const holder = await aHolder();
    const { server, key } = holder;
    const asked = await ask(server);
    const answer = key.device.answer(asked.options);
    const once = async (): Promise<Response> => await send(server, asked, answer);
    const answered = await whileHeld(holder, [once, once]);
    expect(statuses(answered)).toEqual([200, 401]);
    expect(answered.filter((each) => sessionCookieOf(each) !== '')).toHaveLength(1);
    expect(await openedBy(holder)).toBe(1);
  });

  test('two devices that say one counter at once open one session, and the other is written down', async () => {
    const holder = await aHolder();
    const { server, key } = holder;
    const answers = await Promise.all(
      [0, 1].map(async () => {
        const asked = await ask(server);
        const answer = key.device.answer(asked.options, { counter: 1 });
        return async (): Promise<Response> => await send(server, asked, answer);
      }),
    );
    expect(statuses(await whileHeld(holder, answers))).toEqual([200, 401]);
    expect(await openedBy(holder)).toBe(1);
    expect(server.logged()).toContain('counter that did not rise');
  });
});

describe('integration: an account that changes while the answer waits', () => {
  test.each<[string, (holding: Transaction, holder: Holder) => Promise<unknown>]>([
    [
      'suspended',
      async (holding, { person }): Promise<unknown> =>
        await holding
          .updateTable('users')
          .set({ suspended_at: new Date() })
          .where('id', '=', person.userId)
          .execute(),
    ],
    [
      'erased',
      async (holding, { person }): Promise<unknown> =>
        await holding
          .updateTable('users')
          .set({ deleted_at: new Date() })
          .where('id', '=', person.userId)
          .execute(),
    ],
    [
      'without the key any more',
      async (holding, { key }): Promise<unknown> =>
        await holding.deleteFrom('passkeys').where('id', '=', key.id).execute(),
    ],
    [
      'an organisation’s',
      async (holding, { person }): Promise<unknown> =>
        await holding
          .insertInto('accounts')
          .values({ user_id: person.userId, provider_id: 'oidc', account_id: crypto.randomUUID() })
          .execute(),
    ],
  ])('%s: no session, and no day for the key', async (_which, change) => {
    const holder = await aHolder();
    const { server, key } = holder;
    const asked = await ask(server);
    const answer = key.device.answer(asked.options);
    const answered = await whileHeld(
      holder,
      [async (): Promise<Response> => await send(server, asked, answer)],
      async (holding): Promise<unknown> => await change(holding, holder),
    );
    expect(statuses(answered)).toEqual([401]);
    expect(answered[0]?.headers.getSetCookie()).toEqual([]);
    expect(await openedBy(holder)).toBe(0);
    expect((await dayOf(holder)) ?? null).toBeNull();
  });

  test('without the key but with another’s of the same name by then: refused, and the other’s counter stays', async () => {
    const holder = await aHolder();
    const { server, key } = holder;
    const other = await aLinkPerson(server, 'passkey-race-other');
    const asked = await ask(server);
    const answer = key.device.answer(asked.options);
    const answered = await whileHeld(
      holder,
      [async (): Promise<Response> => await send(server, asked, answer)],
      async (holding): Promise<unknown> =>
        await holding
          .updateTable('passkeys')
          .set({ user_id: other.userId })
          .where('id', '=', key.id)
          .execute(),
    );
    expect(statuses(answered)).toEqual([401]);
    // Found gone by whose it is, before its counter or its flag is compared as if it were still this person's.
    expect(server.logged()).toContain('"reason":"key gone"');
    const { counter } = await db
      .selectFrom('passkeys')
      .select('counter')
      .where('id', '=', key.id)
      .executeTakeFirstOrThrow();
    expect(Number(counter)).toBe(0);
  });
});

describe('integration: a key that is another by the time its row is held', () => {
  test('what the old one signed opens nothing, and the new one’s counter and day stay', async () => {
    const holder = await aHolder();
    const { server, key } = holder;
    const replacement = await aHeldPasskey(db, holder.person.userId, ORIGIN);
    const asked = await ask(server);
    const answer = key.device.answer(asked.options);
    const answered = await whileHeld(
      holder,
      [async (): Promise<Response> => await send(server, asked, answer)],
      async (holding): Promise<unknown> =>
        await holding
          .updateTable('passkeys')
          .set({ public_key: replacement.publicKey })
          .where('id', '=', key.id)
          .execute(),
    );
    expect(statuses(answered)).toEqual([401]);
    expect(await openedBy(holder)).toBe(0);
    expect(
      await db
        .selectFrom('passkeys')
        .select(['counter', 'last_sign_in_at'])
        .where('id', '=', key.id)
        .executeTakeFirstOrThrow(),
    ).toEqual({ counter: '0', last_sign_in_at: null });
  });
});

describe('integration: a passkey’s sign-in that fails at its end', () => {
  test('leaves no session, no day, no counter and the challenge unspent, so the same answer signs in after', async () => {
    const holder = await aHolder();
    const { server, key } = holder;
    const asked = await ask(server);
    const answer = key.device.answer(asked.options);
    await sql`create function passkey_fault() returns trigger language plpgsql as $$
      begin raise exception 'injected failure'; end $$`.execute(db);
    await sql`create trigger passkey_fault before update of last_sign_in_at on passkeys
      for each row execute function passkey_fault()`.execute(db);
    try {
      expect((await send(server, asked, answer)).status).toBe(500);
    } finally {
      await sql`drop trigger passkey_fault on passkeys`.execute(db);
      await sql`drop function passkey_fault()`.execute(db);
    }
    expect(await openedBy(holder)).toBe(0);
    expect(await dayOf(holder)).toBeNull();
    expect((await send(server, asked, answer)).status).toBe(200);
    expect(await openedBy(holder)).toBe(1);
  });
});
