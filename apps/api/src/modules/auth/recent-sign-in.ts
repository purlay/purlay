/**
 * A session signed in recently enough for what cannot be undone or is lasting: erasing the account (D-139 §5), setting its
 * first password (D-481), changing how the server sends mail or signs people in (D-517). Whoever carries a stolen cookie has
 * the session, not the sign-in behind it.
 */
import type { Executor } from '@purlay/db';
import { AppError } from '../../platform/errors';
import { authenticatedWithin } from './authentication-evidence';

interface Caller {
  readonly userId: string;
  readonly sessionId: string;
}

/** When the caller's live session was issued and, where it is recorded, signed in; `undefined` without a live session. */
const timesOf = async (
  executor: Executor,
  caller: Caller,
  now: Date,
  held: boolean,
): Promise<
  | { readonly issued: Date; readonly evidence: { authenticated_at: Date | null } | undefined }
  | undefined
> => {
  const live = executor
    .selectFrom('sessions')
    .select('created_at')
    .where('id', '=', caller.sessionId)
    .where('expires_at', '>', now);
  const session = await (held ? live.forShare() : live).executeTakeFirst();
  if (session === undefined) return undefined;
  const evidence = await executor
    .selectFrom('session_authentication_evidence')
    .select('authenticated_at')
    .where('session_id', '=', caller.sessionId)
    .where('user_id', '=', caller.userId)
    .executeTakeFirst();
  return { issued: new Date(session.created_at), evidence };
};

/**
 * Refuses unless the caller's session is live and signed in within `minutes`. The session's row is held until the
 * transaction ends, as every write of the person's holds it (D-85). Issued recently is not enough: a session the
 * native handoff minted now carries the browser's sign-in, which may be old. Where the session records when it was
 * signed in, that time must be recent too (D-356). Answers when that sign-in was, the earlier of the two times.
 */
export const requireRecentSignIn = async (
  executor: Executor,
  caller: Caller,
  now: Date,
  minutes: number,
  message: string,
): Promise<Date> => {
  const times = await timesOf(executor, caller, now, true);
  if (times === undefined) {
    throw new AppError({ code: 'UNAUTHENTICATED', message: 'Sign in first.' });
  }
  const { issued, evidence } = times;
  const recent = minutes * 60_000;
  if (
    now.getTime() - issued.getTime() > recent ||
    (evidence !== undefined && !authenticatedWithin(evidence.authenticated_at, now, recent))
  ) {
    throw new AppError({ code: 'REAUTHENTICATION_REQUIRED', message });
  }
  const authenticated = evidence?.authenticated_at ?? issued;
  return authenticated < issued ? authenticated : issued;
};

/** How many whole seconds `requireRecentSignIn` goes on taking the caller's session for, unless it ends; `0` once it does not. */
export const recentSignInSeconds = async (
  executor: Executor,
  caller: Caller,
  now: Date,
  minutes: number,
): Promise<number> => {
  const times = await timesOf(executor, caller, now, false);
  if (times === undefined) return 0;
  const { issued, evidence } = times;
  if (evidence?.authenticated_at === null) return 0;
  const signedInAt = Math.min(
    issued.getTime(),
    evidence === undefined ? issued.getTime() : evidence.authenticated_at.getTime(),
  );
  const left = Math.floor((signedInAt + minutes * 60_000 - now.getTime()) / 1000);
  return Math.min(Math.max(left, 0), minutes * 60);
};
