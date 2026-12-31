/** What counts as having a password, asked of each kind of row an account can have, and by each who asks (D-179 §3). */
import { afterAll, describe, expect, test } from 'bun:test';
import { closeIntegrationDatabase, sql, withRollback, type Executor } from '@purlay/db';
import { HOLDS_PASSWORD } from './held-password';
import { twoFactorOwed } from './sign-in-policy';
import { signInsOf } from './sign-in-owner';
import { signInAccount } from './ways-in';

afterAll(async () => {
  await closeIntegrationDatabase();
});

const aPersonWith = async (
  db: Executor,
  row: { readonly provider: string; readonly hash: string | null },
): Promise<string> => {
  const name = `p${crypto.randomUUID().slice(0, 8)}`;
  const { id } = await db
    .insertInto('users')
    .values({ email: `${name}@example.test`, username: name, display_name: name })
    .returning('id')
    .executeTakeFirstOrThrow();
  await db
    .insertInto('accounts')
    .values({ user_id: id, account_id: id, provider_id: row.provider, password: row.hash })
    .execute();
  return id;
};

describe('integration: whether an account has a password', () => {
  test('a credential that holds a hash is one; a credential without one and a provider’s row are not', async () => {
    await withRollback(async (db) => {
      for (const [provider, hash, has] of [
        ['credential', 'a-hash', true],
        ['credential', null, false],
        ['github', 'a-hash', false],
      ] as const) {
        const id = await aPersonWith(db, { provider, hash });
        const row = await db
          .selectFrom('accounts')
          .select(HOLDS_PASSWORD.as('holds'))
          .where('user_id', '=', id)
          .executeTakeFirstOrThrow();
        const person = { id, github_id: null, github_connected_at: null, google_made: false };
        const { rows } = await sql<{ owed: boolean }>`select ${twoFactorOwed(
          { requireTwoFactor: true, passwordSignIn: true },
          sql<string>`${id}::uuid`,
        )} as owed`.execute(db);
        expect({
          rule: row.holds,
          signIn: (await signInsOf(db, [person])).get(id)?.hasPassword,
          account: (await signInAccount(db, id))?.passwordHash,
          owed: rows[0]?.owed,
        }).toEqual({ rule: has, signIn: has, account: has ? hash : null, owed: has });
      }
    });
  });
});
