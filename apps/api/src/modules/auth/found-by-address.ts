/**
 * A sign-in that found its person by an address: a password, a letter's link, an outside identity that is not linked yet. The
 * address may become another one while the sign-in is under way (D-565), and then it is not this person's to sign in by. So
 * the library's own lookup is noted for the length of the request, and asked again with the person's row held, as a session
 * or an identity is written. A first step left to wait for its code is in the transaction of its session, and an identity that
 * waits is compared with the address once more when its code comes (`first-link.ts`).
 *
 * An identity the account has already is found by its own id, and nothing is noted: it goes on signing in.
 */
import type { betterAuth } from 'better-auth';
import { runWithTransaction } from '@better-auth/core/context';
import type { Executor } from '@purlay/db';

export interface AddressRound {
  /** Whom the library found in this request by an address, and the address. */
  foundByAddress?: { readonly userId: string; readonly address: string } | undefined;
}

type LibraryContext = Awaited<ReturnType<typeof betterAuth>['$context']>;

/**
 * Notes whom the library finds by an address, and has it link an identity to them in a transaction, which its own way of
 * linking opens none for: what the account hook holds is held until the identity is written.
 */
export const noteWhomAnAddressFinds = (
  { adapter, internalAdapter }: Pick<LibraryContext, 'adapter' | 'internalAdapter'>,
  roundOf: () => AddressRound | undefined,
): void => {
  const find = internalAdapter.findUserByEmail.bind(internalAdapter);
  internalAdapter.findUserByEmail = async (...args): ReturnType<typeof find> => {
    const found = await find(...args);
    const round = roundOf();
    if (round !== undefined)
      round.foundByAddress =
        found === null ? undefined : { userId: found.user.id, address: found.user.email };
    return found;
  };
  const link = internalAdapter.linkAccount.bind(internalAdapter);
  internalAdapter.linkAccount = async (...args): ReturnType<typeof link> =>
    roundOf()?.foundByAddress === undefined
      ? await link(...args)
      : await runWithTransaction(adapter, async () => await link(...args));
};

/** Whether the person this request found by an address has it still; so too where they were found otherwise. Their row is held. */
export const stillAtAddress = async (
  executor: Executor,
  round: AddressRound | undefined,
  userId: string,
): Promise<boolean> => {
  const found = round?.foundByAddress;
  if (found?.userId !== userId) return true;
  return (
    (await executor
      .selectFrom('users')
      .select('id')
      .where('id', '=', userId)
      .where('email', '=', found.address)
      .executeTakeFirst()) !== undefined
  );
};
