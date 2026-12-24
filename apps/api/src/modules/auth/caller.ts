/** Who asks one of the sign-in library's routes: the holder of the session the library itself acts on (D-179 §4). */
import { APIError } from 'better-auth/api';
import { sessionTokenDigest, type Executor } from '@purlay/db';
import { SESSION_COOKIE } from '../../platform/cookies';
import { SESSION_CLOCK } from './sessions';

export interface Caller {
  /** The session's id. */
  readonly id: string;
  readonly userId: string;
  readonly createdAt: Date;
  readonly lastUsedAt: Date;
}

/** The library's own reading of a signed cookie, as its hooks and endpoints hold it. */
interface SignedCookies {
  readonly getSignedCookie: (name: string, secret: string) => Promise<string | null | false>;
}

/**
 * One reading of the caller. The token is the library's to read, its signature checked. The row is read with
 * a statement of ours (aliased, so a test can tell it from the library's) and, as the library's, only while
 * it lasts.
 */
export const callerOf = async (
  database: Executor,
  request: SignedCookies,
  secret: string,
): Promise<Caller | undefined> => {
  const token = await request.getSignedCookie(SESSION_COOKIE, secret);
  if (typeof token !== 'string') return undefined;
  const row = await database
    .selectFrom('sessions as sessions_ended')
    .select([
      'sessions_ended.id',
      'sessions_ended.user_id',
      'sessions_ended.created_at',
      'sessions_ended.last_used_at',
    ])
    .where('sessions_ended.token_hash', '=', sessionTokenDigest(token))
    .where('sessions_ended.expires_at', '>', SESSION_CLOCK.now())
    .executeTakeFirst();
  return row === undefined
    ? undefined
    : { id: row.id, userId: row.user_id, createdAt: row.created_at, lastUsedAt: row.last_used_at };
};

/** The library's own answer to a route that needs a session and was sent none. */
export const nobody = (): APIError =>
  new APIError('UNAUTHORIZED', { code: 'UNAUTHORIZED', message: 'Unauthorized' });
