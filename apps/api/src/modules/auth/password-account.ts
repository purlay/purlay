/**
 * An account the server makes itself, with a password, outside any request of the sign-in library: the setup's
 * administrator (D-179 §4.3) and the person an administrator's link is for (D-503). Nothing else makes one, but the
 * library's own sign-ups and a company's directory.
 *
 * - **By the library's own adapter**: `createUser`, so its user hook gives the username by the rules every account is
 *   named by (`identity.ts`, Ruling R23) and holds the address to the server's list of domains, and `linkAccount` with a
 *   credential (`provider_id` `credential`, `account_id` the user's id).
 * - **In the caller's transaction**, on its one connection: the adapter is one of its own kind over it (`kyselyAdapter`,
 *   `runWithAdapter`), and the hooks read through it (`holdingTransaction`). A failure anywhere leaves nothing.
 * - **No invitation is asked for**: the user hook decides that only for a request of the library (`admittedByPassport`).
 *   Whoever calls this has settled who may have an account.
 */
import { kyselyAdapter } from '@better-auth/kysely-adapter';
import { runWithAdapter } from '@better-auth/core/context';
import { sessionTokenHashing, type Transaction } from '@purlay/db';
import type { Auth } from './better-auth';
import { holdingTransaction } from './sign-up-transaction';

export interface PasswordAccount {
  /** One mailbox, as `normalisedMailbox` gives it. */
  readonly email: string;
  /** Empty, and the account is named as its username is. */
  readonly name: string;
  readonly emailVerified: boolean;
  /** The library's own hash. */
  readonly passwordHash: string;
}

/** Makes the account and answers its id. */
export const makePasswordAccount = async (
  auth: Auth,
  transaction: Transaction,
  { email, name, emailVerified, passwordHash }: PasswordAccount,
): Promise<string> => {
  const context = await auth.$context;
  const adapter = kyselyAdapter(transaction.withPlugin(sessionTokenHashing()), {
    type: 'postgres',
    transaction: false,
  })(context.options);
  return await holdingTransaction(
    transaction,
    async () =>
      await runWithAdapter(adapter, async () => {
        const user = await context.internalAdapter.createUser(
          { email, name, emailVerified },
          { method: 'email-password' },
        );
        await context.internalAdapter.linkAccount({
          userId: user.id,
          providerId: 'credential',
          accountId: user.id,
          password: passwordHash,
        });
        return user.id;
      }),
  );
};

/** What of a new account somebody else had first, by the unique index that refused the write; `undefined` for any other failure. */
export const takenMeanwhile = (error: unknown): 'address' | 'username' | undefined => {
  for (let at: unknown = error; at instanceof Error; at = at.cause) {
    const { code, constraint } = at as { readonly code?: unknown; readonly constraint?: unknown };
    if (code !== '23505') continue;
    if (constraint === 'users_email_key') return 'address';
    if (constraint === 'users_username_key') return 'username';
  }
  return undefined;
};
