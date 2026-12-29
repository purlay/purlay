/**
 * An account the server makes itself (`modules/auth/password-account.ts`): on the one connection of the caller's transaction, the
 * library's user hook included, which else asks the pool for a second while the first is held; and nothing of it left when
 * that transaction fails. Beside it, that a sign-up of the library's own reads through the transaction it makes the account in.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { runWithTransaction } from '@better-auth/core/context';
import {
  cloneIntegrationDatabase,
  createDatabase,
  sql,
  type ClonedDatabase,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
} from '@purlay/db';
import { atomicallyOn } from '../../platform/transactions';
import { aTestAuth } from '../../testing/signed-in';
import type { Auth } from '../../modules/auth/better-auth';
import { makePasswordAccount, takenMeanwhile } from '../../modules/auth/password-account';

let cloned: ClonedDatabase;
/** One connection: whatever asks for another while it is held waits until it is refused one. */
let single: ReturnType<typeof createDatabase>;
let auth: Auth;

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
  single = createDatabase({
    connectionString: cloned.connectionString,
    poolSize: 1,
    connectionTimeoutMs: 500,
  });
  auth = aTestAuth(single);
}, CLONE_HOOK_MS);

afterAll(async () => {
  await single.destroy();
  await cloned.drop();
}, DROP_HOOK_MS);

const account = (email: string, name = 'Ada'): Parameters<typeof makePasswordAccount>[2] => ({
  email,
  name,
  emailVerified: true,
  passwordHash: 'a-hash',
});

const kept = async (email: string): Promise<unknown> =>
  await cloned.db
    .selectFrom('users')
    .leftJoin('accounts', 'accounts.user_id', 'users.id')
    .select(['username', 'display_name', 'email_verified', 'provider_id', 'password'])
    .where('email', '=', email)
    .execute();

describe('integration: an account the server makes itself', () => {
  test('is made on one connection, its user hook reading what the transaction has not committed', async () => {
    await atomicallyOn(single)(async (transaction) => {
      await makePasswordAccount(auth, transaction, account('ada@one.test'));
      // The name of the first is taken for the second although nobody else can see it yet.
      await makePasswordAccount(auth, transaction, account('ada@two.test', ''));
    });
    expect(await kept('ada@one.test')).toEqual([
      {
        username: 'ada',
        display_name: 'Ada',
        email_verified: true,
        provider_id: 'credential',
        password: 'a-hash',
      },
    ]);
    expect(await kept('ada@two.test')).toMatchObject([
      { username: 'ada-1', display_name: 'ada-1' },
    ]);
  });

  test('leaves nothing when the transaction fails after it', async () => {
    const failed = atomicallyOn(single)(async (transaction) => {
      await makePasswordAccount(auth, transaction, account('grace@one.test'));
      throw new Error('what comes after');
    });
    expect(await failed.catch((error: unknown) => String(error))).toBe('Error: what comes after');
    expect(await kept('grace@one.test')).toEqual([]);
  });

  test('says whether the address or the name was somebody’s first', async () => {
    const make = async (email: string): Promise<unknown> =>
      await atomicallyOn(single)(
        async (transaction) => await makePasswordAccount(auth, transaction, account(email)),
      ).catch((error: unknown) => error);
    await make('joan@one.test');
    expect(takenMeanwhile(await make('joan@one.test'))).toBe('address');
    const username = await sql`insert into users (username, display_name, email)
      values ('joan', 'Joan', 'joan@two.test')`
      .execute(cloned.db)
      .catch((error: unknown) => error);
    expect(takenMeanwhile(username)).toBe('username');
    expect(takenMeanwhile(new Error('another'))).toBeUndefined();
  });
});

describe('integration: a sign-up of the library', () => {
  test('makes the account on the one connection of its transaction', async () => {
    const { adapter, internalAdapter } = await auth.$context;
    await runWithTransaction(adapter, async () => {
      await internalAdapter.createUser(
        { email: 'lin@one.test', name: 'Lin', emailVerified: true },
        { method: 'magic-link' },
      );
    });
    expect(await kept('lin@one.test')).toMatchObject([{ username: 'lin' }]);
  });
});
