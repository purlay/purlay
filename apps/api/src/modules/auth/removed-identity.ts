/**
 * A removal beside a sign-in with the same provider (D-507). A sign-in is several statements and a round trip to the
 * provider, so it may have begun before the removal and end after it. Two questions, asked where it ends:
 *
 * - **The identity was linked as the sign-in began**: is it still (`stillLinked`)? Asked in the session's own
 *   transaction with the person's row held, as the removal holds it, so either the session is there for the removal to
 *   end, or the removal is there and no session is made.
 * - **It was not linked any more**: did the sign-in begin before the removal (`removedSince`)? Then it does not link the
 *   identity again. A sign-in begun after the removal does, by the rules of any first link.
 *
 * What the second needs outlives the removal: a row of `verifications` that names the person and the provider, swept with
 * the other one-time rows and erased with the person. The account's first password asks it too
 * (`removedSinceSignIn`): an account a provider made may choose one only without that provider, so the sign-in that
 * allows it is one made after the removal, by what is left.
 */
import type { Executor } from '@purlay/db';
import { FIRST_PASSWORD_SIGN_IN_MINUTES, type LinkedProvider } from '@purlay/types';
import { holdPersonRow } from './person-locks';

/** How long the library keeps the state of a sign-in it sent to a provider. */
const SIGN_IN_STATE_MS = 10 * 60 * 1000;

/** How long a removal stays on record: past every sign-in under way, and past every session that could choose a password. */
const RECORD_MS = SIGN_IN_STATE_MS + FIRST_PASSWORD_SIGN_IN_MINUTES * 60 * 1000;

interface OfPerson {
  readonly userId: string;
  readonly provider: LinkedProvider;
}

const markOf = ({ userId, provider }: OfPerson): string => `identity-removed:${provider}:${userId}`;

/** The removal, on record for what the sign-ins before it may still ask. In the removal's transaction, the person's row held. */
export const markRemoved = async (executor: Executor, of: OfPerson, at: Date): Promise<void> => {
  await executor.deleteFrom('verifications').where('identifier', '=', markOf(of)).execute();
  await executor
    .insertInto('verifications')
    .values({
      id: crypto.randomUUID(),
      identifier: markOf(of),
      value: of.userId,
      created_at: at,
      expires_at: new Date(at.getTime() + RECORD_MS),
    })
    .execute();
};

/**
 * Whether the provider was removed from the account since a sign-in began, by the time its state runs out. A sign-in
 * with no state, an id token posted to the server, does not say when it began: it waits for as long as one may take. One
 * begun in the removal's own millisecond may be either, and counts as before it: it links nothing, and may start again.
 */
export const removedSince = async (
  executor: Executor,
  of: OfPerson,
  stateExpiresAt: number | undefined,
  now: Date,
): Promise<boolean> => {
  const removed = await executor
    .selectFrom('verifications')
    .select('created_at')
    .where('identifier', '=', markOf(of))
    .where('created_at', '>', new Date(now.getTime() - SIGN_IN_STATE_MS))
    .executeTakeFirst();
  if (removed === undefined) return false;
  return (
    stateExpiresAt === undefined ||
    stateExpiresAt - SIGN_IN_STATE_MS <= new Date(removed.created_at).getTime()
  );
};

/**
 * Whether a provider was removed from the account since its holder signed in. The two times are of the server's own
 * writing and are compared with each other, never with now; the same moment counts as since.
 */
export const removedSinceSignIn = async (
  executor: Executor,
  userId: string,
  signedInAt: Date,
): Promise<boolean> =>
  (await executor
    .selectFrom('verifications')
    .select('id')
    .where('identifier', 'in', [
      markOf({ userId, provider: 'github' }),
      markOf({ userId, provider: 'google' }),
    ])
    .where('created_at', '>=', signedInAt)
    .executeTakeFirst()) !== undefined;

/** Whether the identity a sign-in came with is still the person's. Their row is held until the transaction ends. */
export const stillLinked = async (
  executor: Executor,
  { userId, provider }: OfPerson,
  accountId: string,
): Promise<boolean> => {
  await holdPersonRow(executor, userId);
  const linked = await executor
    .selectFrom('accounts')
    .select('id')
    .where('user_id', '=', userId)
    .where('provider_id', '=', provider)
    .where('account_id', '=', accountId)
    .executeTakeFirst();
  return linked !== undefined;
};
