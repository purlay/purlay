/**
 * `GET /api/admission`: what the server says of the caller's own account while it lets it in nowhere else (D-278). A session
 * that a denial ended may ask here once more, and is told that and nothing else (D-559).
 */
import type { OwnAdmission } from '@purlay/types';
import { readAdmissionState } from '../../modules/auth/admission';
import { presentedSessionToken } from '../../modules/auth/company-sessions';
import { takeDenialOf } from '../../modules/auth/ended-by-denial';
import { sessionFromHeaders } from '../../modules/auth/sessions';
import type { AccountDependencies } from './accounts';

/** For a request that has no session: a token this server never signed is not looked up. */
const deniedByEndedSession = async (
  deps: AccountDependencies,
  headers: Headers,
): Promise<OwnAdmission> => {
  const { secret } = await deps.auth.$context;
  const token = presentedSessionToken(headers, secret);
  const deniedAt =
    token === undefined ? undefined : await takeDenialOf(deps.database, deps.clock, token);
  return deniedAt === undefined
    ? { state: null }
    : { state: 'denied', sessionEnded: true, decidedAt: deniedAt.toISOString() };
};

/** A restricted session may discover only its own admission state. It cannot obtain a workspace context. */
export const readOwnAdmission = async (
  deps: AccountDependencies,
  request: Request,
): Promise<OwnAdmission> => {
  const owner = await sessionFromHeaders(deps.auth, request.headers, {
    allowPending: true,
    recordActivity: false,
  });
  if (owner === undefined) {
    // The router serves a HEAD by this route too, and it has no body to say the one answer in: it uses none up.
    if (request.method === 'HEAD') return { state: null };
    return await deniedByEndedSession(deps, request.headers);
  }
  return { state: await readAdmissionState(deps.database, owner.userId) };
};
