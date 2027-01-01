/**
 * A passkey as a way in (#2517, D-566): it counts where it was made for this server's host and no organisation signs the
 * person in, and every question about the ways in reads that one answer.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { closeIntegrationDatabase, withRollback, type Transaction } from '@purlay/db';
import { aPasskeyRow } from '../../testing/passkeys';
import { aUserRow } from '../../testing/users';
import { rememberSignIn } from './last-sign-in';
import {
  hasWayIn,
  leavesOnlyEmailLink,
  mayRemove,
  passkeySigners,
  signInAccount,
  waysIn,
  type SignInAccount,
  type SignInServer,
} from './ways-in';

afterAll(async () => {
  await closeIntegrationDatabase();
});

const serverOn = (passkeyHost: string | null, mails = false): SignInServer => ({
  providers: {
    google: false,
    singleSignOn: false,
    takes: ({ provider }) => provider === 'github',
    passkeyHost,
  },
  passwordSignIn: true,
  mails,
});

const HERE = serverOn('purlay.example.test');

const linked = async (db: Transaction, userId: string, providerId: string): Promise<void> => {
  await db
    .insertInto('accounts')
    .values({ user_id: userId, account_id: `${providerId}-${userId}`, provider_id: providerId })
    .execute();
};

const accountOf = async (db: Transaction, userId: string): Promise<SignInAccount> => {
  const account = await signInAccount(db, userId);
  if (account === undefined) throw new Error('no account');
  return account;
};

/** A person with GitHub linked and one passkey made for `rpId`. */
const withAKey = async (db: Transaction, rpId: string): Promise<string> => {
  const { userId } = await aUserRow(db, 'key-holder');
  await linked(db, userId, 'github');
  await aPasskeyRow(db, userId, { rpId });
  return userId;
};

describe('integration: a passkey as a way in', () => {
  test('one of this host signs in, so the last provider may go', async () => {
    await withRollback(async (db) => {
      const account = await accountOf(db, await withAKey(db, 'purlay.example.test'));
      expect(waysIn(account, HERE).passkeys).toHaveLength(1);
      expect(mayRemove(account, HERE, 'github')).toBe(true);
      expect(hasWayIn({ ...account, identities: [] }, HERE)).toBe(true);
    });
  });

  test('with a link by email beside it, the link is not said to be all that is left', async () => {
    await withRollback(async (db) => {
      const userId = await withAKey(db, 'purlay.example.test');
      await db
        .updateTable('users')
        .set({ email_verified: true })
        .where('id', '=', userId)
        .execute();
      const mailing = serverOn('purlay.example.test', true);
      const account = await accountOf(db, userId);
      expect(leavesOnlyEmailLink(account, mailing, 'github')).toBe(false);
      expect(leavesOnlyEmailLink({ ...account, passkeys: [] }, mailing, 'github')).toBe(true);
    });
  });

  test.each([
    ['of the domain the server had before', 'old.example.test', HERE],
    ['where the server offers none', 'purlay.example.test', serverOn(null)],
  ])('one %s is no way in', async (_which, rpId, server) => {
    await withRollback(async (db) => {
      const account = await accountOf(db, await withAKey(db, rpId));
      expect(waysIn(account, server).passkeys).toEqual([]);
      expect(mayRemove(account, server, 'github')).toBe(false);
    });
  });

  test.each(['oidc', 'company:a-connection'])(
    'an account %s signs in has none, its keys from before too',
    async (providerId) => {
      await withRollback(async (db) => {
        const userId = await withAKey(db, 'purlay.example.test');
        await linked(db, userId, providerId);
        const account = await accountOf(db, userId);
        expect(account.organisationSignsIn).toBe(true);
        expect(waysIn(account, HERE).passkeys).toEqual([]);
      });
    },
  );

  test('asked of many at once, the answer is each one’s own', async () => {
    await withRollback(async (db) => {
      const here = await withAKey(db, 'purlay.example.test');
      const moved = await withAKey(db, 'old.example.test');
      const organisation = await withAKey(db, 'purlay.example.test');
      await linked(db, organisation, 'oidc');
      const { userId: without } = await aUserRow(db, 'no-key');
      const people = await db
        .selectFrom('users')
        .select(['id', 'github_id', 'github_connected_at', 'google_made'])
        .where('id', 'in', [here, moved, organisation, without])
        .execute();
      expect([...(await passkeySigners(db, people, 'purlay.example.test'))]).toEqual([here]);
      expect([...(await passkeySigners(db, people, 'old.example.test'))]).toEqual([moved]);
      expect([...(await passkeySigners(db, people, null))]).toEqual([]);
      expect([...(await passkeySigners(db, [], 'purlay.example.test'))]).toEqual([]);
    });
  });

  test('a sign-in by passkey writes no day on a password or a provider', async () => {
    await withRollback(async (db) => {
      const userId = await withAKey(db, 'purlay.example.test');
      await rememberSignIn(db, userId, { method: 'passkey', authenticatedAt: new Date() });
      const days = await db
        .selectFrom('accounts')
        .select('last_sign_in_at')
        .where('user_id', '=', userId)
        .execute();
      expect(days).toEqual([{ last_sign_in_at: null }]);
    });
  });
});
