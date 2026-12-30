/** The one session a test's socket is opened with, as the hub asks for it. */
import type { Auth } from '../modules/auth/better-auth';
import { SESSION_CLOCK } from '../modules/auth/sessions';

export const SOCKET_USER = '11111111-1111-4111-8111-1111111111a1';
export const SOCKET_SESSION = '11111111-1111-4111-8111-1111111111b1';
export const SESSION_LASTS_MS = 60_000;

/** Sessions as the hub asks for them: one person's, of a company's workspace or of none, until `end`. */
export const socketSessions = (
  companyWorkspaceId: string | undefined,
): { readonly auth: Auth; readonly end: () => void } => {
  let live = true;
  // By the clock sessions are judged by: a session just used is not written to when it is read.
  const at = SESSION_CLOCK.now();
  const auth: Pick<Auth, 'sessionHeaders' | 'sessionAuthority' | 'sessionLifetime'> & {
    readonly api: { readonly getSession: () => Promise<unknown> };
  } = {
    sessionHeaders: (headers) => Promise.resolve(headers),
    sessionAuthority: (): ReturnType<Auth['sessionAuthority']> =>
      Promise.resolve(
        live ? (companyWorkspaceId === undefined ? {} : { companyWorkspaceId }) : undefined,
      ),
    sessionLifetime: { sessionIdleTimeoutHours: null, sessionMaxAgeDays: null },
    api: {
      getSession: () =>
        Promise.resolve({
          session: {
            id: SOCKET_SESSION,
            createdAt: at,
            updatedAt: at,
            expiresAt: new Date(at.getTime() + SESSION_LASTS_MS),
          },
          user: { id: SOCKET_USER, deletedAt: null, suspendedAt: null, admissionState: 'approved' },
        }),
    },
  };
  return {
    auth: auth as unknown as Auth,
    end: (): void => {
      live = false;
    },
  };
};
