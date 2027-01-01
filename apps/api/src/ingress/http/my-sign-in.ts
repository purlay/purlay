/**
 * How the caller's own account signs in, over HTTP: the ways it has (D-176), a provider removed (D-507), and its first
 * password (D-481, D-540). Validated, handed to `modules/auth`, and answered.
 */
import {
  RemoveIdentityRequest,
  SERVER_CHANGE_SIGN_IN_MINUTES,
  SetFirstPasswordRequest,
  type MySignIn,
} from '@purlay/types';
import {
  requestFirstPasswordLetter,
  setFirstPassword,
  type FirstPasswordDependencies,
} from '../../modules/auth/first-password';
import { mySignIn } from '../../modules/auth/my-sign-in';
import { recentSignInSeconds } from '../../modules/auth/recent-sign-in';
import { removeIdentity } from '../../modules/auth/remove-identity';
import { backupCodesLeft } from '../../modules/auth/second-step-code';
import { emailChangeOffer } from '../../modules/users/email-change';
import type { Network } from '../../platform/client-key';
import type { AuthDependencies, SignOutDependencies } from './auth';
import { lastingPasswordLink } from './password-link-notice';
import { emailChangeServer } from './email-change';
import { requireIndependentSession } from './session';
import { signInServerOf } from './sign-in-server';
import { validated } from './validate';

/** `GET /api/me/sign-in` — the ways the caller signs in, their own only (D-176). */
export const readMySignIn = async (
  dependencies: Pick<AuthDependencies, 'auth' | 'database' | 'clock' | 'log' | 'config'>,
  request: Request,
): Promise<MySignIn> => {
  const { auth, database, clock, log } = dependencies;
  const caller = await requireIndependentSession(auth, request, 'enrolment');
  return {
    ...(await mySignIn(
      database,
      caller.userId,
      auth.signInPolicy,
      auth.providers,
      auth.passwordReset,
    )),
    ...(await lastingPasswordLink({ auth, database }, caller.userId)),
    ...(await emailChangeOffer(emailChangeServer(dependencies), caller.userId)),
    // The caller's own, as everything here is: no route says it of anybody else.
    backupCodesLeft: await backupCodesLeft(
      { executor: database, secret: auth.librarySecret, log },
      caller.userId,
    ),
    // Of the session that asks and not of the account: what the console says before a form is filled (D-517).
    recentSignInSeconds: await recentSignInSeconds(
      database,
      caller,
      clock.now(),
      SERVER_CHANGE_SIGN_IN_MINUTES,
    ),
  };
};

/** `POST /api/me/sign-in/remove`: GitHub or Google stops signing in to the caller's own account (D-507). */
export const removeMyIdentity = async (
  { auth, database, clock, log, bus }: SignOutDependencies,
  request: Request,
  body: unknown,
  network: Network,
): Promise<void> => {
  const { userId, sessionId } = await requireIndependentSession(auth, request);
  await removeIdentity(
    {
      database,
      clock,
      log,
      bus,
      server: signInServerOf(auth),
      secret: auth.librarySecret,
      tell: auth.tellIdentityRemoved,
      turns: auth.passwordTurns,
    },
    { userId, sessionId, network, signal: request.signal },
    validated(RemoveIdentityRequest, body),
  );
};

type FirstPasswordRoute = Pick<AuthDependencies, 'auth' | 'database' | 'clock' | 'config'>;

const firstPasswordOf = ({
  auth,
  database,
  clock,
  config,
}: FirstPasswordRoute): FirstPasswordDependencies => ({
  database,
  clock,
  appUrl: config.APP_URL,
  passwordsOn: auth.signInPolicy.passwordSignIn,
  resets: auth.passwordReset,
  turns: auth.passwordTurns,
});

/** `POST /api/me/password/letter` — a letter to the caller's own address, before the first password of an account GitHub or Google made (D-540). */
export const askFirstPasswordLetter = async (
  dependencies: FirstPasswordRoute,
  request: Request,
): Promise<void> => {
  const caller = await requireIndependentSession(dependencies.auth, request);
  await requestFirstPasswordLetter(firstPasswordOf(dependencies), caller);
};

/** `POST /api/me/password` — the first password of the caller's own account, which has none (D-481). */
export const setMyFirstPassword = async (
  dependencies: FirstPasswordRoute,
  request: Request,
  body: unknown,
  network: Network,
): Promise<void> => {
  const caller = await requireIndependentSession(dependencies.auth, request);
  await setFirstPassword(
    firstPasswordOf(dependencies),
    caller,
    validated(SetFirstPasswordRequest, body),
    { network, signal: request.signal },
  );
};
