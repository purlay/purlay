/**
 * The acts of the server's administrator that ask for a recent sign-in (D-517): how the server sends mail or signs people
 * in, and who administers it. The one list of them. `ingress/http/server-recent-sign-in.integration.test.ts` goes over every
 * route of the administrator and says of each whether it asks or why it does not, so a new one is weighed before it is served.
 */
import type { Executor } from '@purlay/db';
import { SERVER_CHANGE_SIGN_IN_MINUTES } from '@purlay/types';
import { AppError, routeNotFound } from '../../platform/errors';
import { requireRecentSignIn } from './recent-sign-in';
import type { ServerAdminSession } from './server-administrator';

/** Each act, and what its refusal calls it. */
export const ACTS_ASKING_RECENT_SIGN_IN = {
  smtp: 'change how the server sends mail',
  oidc: 'change single sign-on',
  github: 'change sign-in with GitHub',
  google: 'change sign-in with Google',
  passwordSignIn: 'let passwords sign in',
  grantAdministrator: 'make somebody an administrator',
  turnOffTwoFactor: 'turn off somebody’s two-step verification',
  copyPasswordLink: 'copy a link that sets somebody’s password',
  handOverWorkspace: 'hand a workspace to another owner',
  deleteWorkspace: 'delete a workspace',
} as const;

export type ActAskingRecentSignIn = keyof typeof ACTS_ASKING_RECENT_SIGN_IN;

/**
 * Refuses the act unless the administrator's session was signed in within `SERVER_CHANGE_SIGN_IN_MINUTES`. Holds the
 * session's row, so inside a transaction it belongs where sessions are held (`person-locks.ts`):
 * `lockServerAdministratorFor` does it there. A session that has ended is no administrator's, as on every route here.
 */
export const requireRecentAdministrator = async (
  executor: Executor,
  admin: ServerAdminSession,
  now: Date,
  act: ActAskingRecentSignIn,
): Promise<void> => {
  try {
    await requireRecentSignIn(
      executor,
      admin,
      now,
      SERVER_CHANGE_SIGN_IN_MINUTES,
      `Sign in again to ${ACTS_ASKING_RECENT_SIGN_IN[act]}: this session is not recent enough.`,
    );
  } catch (error) {
    if (error instanceof AppError && error.body.code === 'UNAUTHENTICATED') throw routeNotFound();
    throw error;
  }
};
