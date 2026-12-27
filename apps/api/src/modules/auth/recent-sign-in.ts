/**
 * A session signed in recently enough for what cannot be undone or is lasting: erasing the account (D-139 §5) and
 * setting its first password (D-481). Whoever carries a stolen cookie has the session, not the sign-in behind it.
 */
import type { Executor } from '@purlay/db';
import { AppError } from '../../platform/errors';
import { authenticatedWithin } from './authentication-evidence';

/**
 * Refuses unless the caller's session is live and signed in within `minutes`. The session's row is held until the
 * transaction ends, as every write of the person's holds it (D-85). Issued recently is not enough: a session the
 * native handoff minted now carries the browser's sign-in, which may be old. Where the session records when it was
 * signed in, that time must be recent too (D-356). Answers when that sign-in was, the earlier of the two times.
 */
export const requireRecentSignIn = async (
  executor: Executor,
  caller: { readonly userId: string; readonly sessionId: string },
  now: Date,
  minutes: number,
  message: string,
): Promise<Date> => {
  const session = await executor
    .selectFrom('sessions')
    .select('created_at')
    .where('id', '=', caller.sessionId)
    .where('expires_at', '>', now)
    .forShare()
    .executeTakeFirst();
  if (session === undefined) {
    throw new AppError({ code: 'UNAUTHENTICATED', message: 'Sign in first.' });
  }
  const recent = minutes * 60_000;
  const evidence = await executor
    .selectFrom('session_authentication_evidence')
    .select('authenticated_at')
    .where('session_id', '=', caller.sessionId)
    .where('user_id', '=', caller.userId)
    .executeTakeFirst();
  if (
    now.getTime() - new Date(session.created_at).getTime() > recent ||
    (evidence !== undefined && !authenticatedWithin(evidence.authenticated_at, now, recent))
  ) {
    throw new AppError({ code: 'REAUTHENTICATION_REQUIRED', message });
  }
  const issued = new Date(session.created_at);
  const authenticated = evidence?.authenticated_at ?? issued;
  return authenticated < issued ? authenticated : issued;
};
