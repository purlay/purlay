/**
 * Where a person is signed in, and the means to end one place (D-193).
 *
 * A session is shown by its row id and by what the person chose to call it, and by nothing else: the token's
 * digest is a credential's shadow, the address and the user agent are for an operator (D-60, D-191). Ending one
 * is a delete by `(user_id, id)` in one statement, so a stranger's id and an unknown one are the same absence and
 * nothing is said about either.
 *
 * How a browser's session was opened is read from the record its sign-in left (`authentication-evidence.ts`), which cannot be
 * changed and goes with the session (D-562). A session without one, or handed to the application, says nothing of it.
 */
import type { Executor } from '@purlay/db';
import {
  DEVICE_SESSIONS_MAX,
  SessionAuthenticationMethod,
  type DeviceSession,
} from '@purlay/types';
import { Value } from '@sinclair/typebox/value';
import { AppError } from '../../platform/errors';
import { fixedEnd, lapseCutoffs, type SessionLifetime } from './session-lifetime';
import { SESSION_CLOCK } from './sessions';

/** What opened a browser's session, where that is recorded. */
const openedBy = ({
  device_name: deviceName,
  method,
}: {
  readonly device_name: string | null;
  readonly method: string | null;
}): Pick<DeviceSession, 'openedBy'> =>
  deviceName === null && Value.Check(SessionAuthenticationMethod, method)
    ? { openedBy: method }
    : {};

/**
 * The caller's live sessions, this one first and then the one used last; at most `DEVICE_SESSIONS_MAX`. A session the server's
 * lifetime policy ended is not one (D-244), and each says when it ends whatever is done with it.
 */
export const deviceSessions = async (
  executor: Executor,
  userId: string,
  currentSessionId: string,
  lifetime: SessionLifetime,
): Promise<readonly DeviceSession[]> => {
  const now = SESSION_CLOCK.now();
  const { usedBy, createdBy } = lapseCutoffs(lifetime, now);
  let live = executor
    .selectFrom('sessions')
    .leftJoin('session_authentication_evidence as opening', 'opening.session_id', 'sessions.id')
    .select([
      'sessions.id',
      'sessions.device_name',
      'sessions.created_at',
      'sessions.last_used_at',
      'sessions.expires_at',
      'opening.method',
    ])
    .where('sessions.user_id', '=', userId)
    // Judged by the clock the library judges a session by (`SESSION_CLOCK`): a row it has let lapse is not a place
    // the person is signed in, whatever the sweep has or has not deleted yet.
    .where('sessions.expires_at', '>', now);
  if (usedBy !== undefined) live = live.where('sessions.last_used_at', '>', usedBy);
  if (createdBy !== undefined) live = live.where('sessions.created_at', '>', createdBy);
  const rows = await live
    // This one leads whatever was used since, so it is never the one the limit cuts.
    .orderBy((row) => row('sessions.id', '=', currentSessionId), 'desc')
    // The id breaks a tie, so two sessions used in one instant list in one order every time.
    .orderBy('sessions.last_used_at', 'desc')
    .orderBy('sessions.id', 'desc')
    .limit(DEVICE_SESSIONS_MAX)
    .execute();
  return rows.map((row) => ({
    id: row.id,
    kind: row.device_name === null ? 'browser' : 'native',
    name: row.device_name,
    ...openedBy(row),
    createdAt: row.created_at.toISOString(),
    lastUsedAt: row.last_used_at.toISOString(),
    expiresAt: fixedEnd(lifetime, {
      createdAt: row.created_at,
      expiresAt: row.expires_at,
    }).toISOString(),
    current: row.id === currentSessionId,
  }));
};

/**
 * Ends one of the caller's sessions. Its devices (push subscriptions) go with the row (0024's cascade). Returns
 * the id so the sockets it held can be told once this is committed (D-85); a session that is not the caller's, or
 * not there, is one refusal.
 */
export const endDeviceSession = async (
  executor: Executor,
  userId: string,
  sessionId: string,
): Promise<string> => {
  const ended = await executor
    .deleteFrom('sessions')
    .where('id', '=', sessionId)
    .where('user_id', '=', userId)
    .returning('id')
    .executeTakeFirst();
  if (ended === undefined) {
    throw new AppError({ code: 'SESSION_NOT_FOUND', message: 'That session is not there.' });
  }
  return ended.id;
};
