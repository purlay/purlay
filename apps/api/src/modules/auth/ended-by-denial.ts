/**
 * What a session that a denial ended may still learn: that it was denied, and when, once (D-559). A denial ends every session
 * of the account, so the page that waited for the answer would otherwise find itself signed out without a word.
 *
 * The session itself is gone, its row with it, and nothing here brings it back. What stays is a one-time row of
 * `verifications` under the digest of its token, which only this file reads and only `GET /api/admission` asks for: no reader
 * of a session looks there, so the ended one opens no route. A session that ended in any other way leaves no such row, and
 * who holds no token of one of the denied sessions has nothing to ask with.
 *
 * It lives as long as the session would have: `sweep:email-sign-ins` takes what nobody came for, and an erasure what is the person's.
 */
import { sessionTokenDigest, type Executor, type Transaction } from '@purlay/db';
import type { Clock } from '../../platform/clock';

/** What a denied session is kept under in `verifications`, before the digest of its token. */
const DENIED_SESSION_PREFIX = 'purlay-denied-session:';

/** Keeps the answer for every session the person has. In the denial's transaction, with their row held, before the sessions end. */
export const keepDenialForSessions = async (
  transaction: Transaction,
  userId: string,
): Promise<void> => {
  const sessions = await transaction
    .selectFrom('sessions')
    .select(['token_hash', 'expires_at'])
    .where('user_id', '=', userId)
    .execute();
  if (sessions.length === 0) return;
  await transaction
    .insertInto('verifications')
    .values(
      sessions.map((session) => ({
        identifier: `${DENIED_SESSION_PREFIX}${session.token_hash}`,
        value: userId,
        expires_at: session.expires_at,
      })),
    )
    .execute();
};

/**
 * When the denial that ended the session of this token was made, for the one request that asks first; nothing for a second,
 * for any other token, and where the person was let in since.
 */
export const takeDenialOf = async (
  executor: Executor,
  clock: Clock,
  token: string,
): Promise<Date | undefined> => {
  const taken = await executor
    .deleteFrom('verifications')
    .where('identifier', '=', `${DENIED_SESSION_PREFIX}${sessionTokenDigest(token)}`)
    .where('expires_at', '>', clock.now())
    .returning('value')
    .executeTakeFirst();
  if (taken === undefined) return undefined;
  const person = await executor
    .selectFrom('users')
    .select('admission_decided_at')
    .where('id', '=', taken.value)
    .where('admission_state', '=', 'denied')
    .where('deleted_at', 'is', null)
    .executeTakeFirst();
  return person?.admission_decided_at ?? undefined;
};
