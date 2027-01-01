/**
 * What the server keeps for a person's passkeys beside the keys themselves (#2517, D-566), under names that are spelled here
 * alone, and how all of it goes with the person.
 */
import type { Executor } from '@purlay/db';

/** The `verifications` row of the one addition that waits for a person's answer. */
export const passkeyAdditionIdentifier = (userId: string): string => `passkey-add:${userId}`;

/** The counter of a person's additions. */
export const passkeyAdditionsKey = (userId: string): string =>
  `purlay:passkey-add:person:${userId}`;

/**
 * The addition that waits, ended: what the person was proved by when it was begun is another now, or a key of theirs is
 * gone. Called where a password becomes another, where the second step is turned on or off and where a passkey is removed,
 * each in the transaction of that change.
 */
export const forgetPasskeyAddition = async (executor: Executor, userId: string): Promise<void> => {
  await executor
    .deleteFrom('verifications')
    .where('identifier', '=', passkeyAdditionIdentifier(userId))
    .execute();
};

/** The person's keys, the addition that waits and its counter. */
export const forgetPasskeys = async (executor: Executor, userId: string): Promise<void> => {
  await executor.deleteFrom('passkeys').where('user_id', '=', userId).execute();
  await forgetPasskeyAddition(executor, userId);
  await executor.deleteFrom('rate_limits').where('key', '=', passkeyAdditionsKey(userId)).execute();
};

/**
 * An erasure takes the keys with it; one that ran on a server from before them left them, since the person's row stays and
 * no cascade fires. The hourly sweep calls this, so it steps over a row somebody holds. Answers how many keys went.
 */
export const forgetErasedPasskeys = async (executor: Executor): Promise<number> => {
  const gone = await executor
    .deleteFrom('passkeys')
    .where('id', 'in', (query) =>
      query
        .selectFrom('passkeys')
        .innerJoin('users', 'users.id', 'passkeys.user_id')
        .select('passkeys.id')
        .where('users.deleted_at', 'is not', null)
        .forUpdate('passkeys')
        .skipLocked(),
    )
    .executeTakeFirst();
  return Number(gone.numDeletedRows);
};
