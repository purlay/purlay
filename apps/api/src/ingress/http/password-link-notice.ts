/**
 * That an administrator's link chose the caller's password (D-503 §12): what `GET /api/me` says of it until
 * `POST /api/me/password-link/seen`, by which they have read it, and what `GET /api/me/sign-in` says until they choose another.
 */
import type { Executor } from '@purlay/db';
import { DismissPasswordLinkNoticeRequest, type MeResponse, type MySignIn } from '@purlay/types';
import {
  dismissPasswordLinkNotice,
  passwordByLinkOf,
  passwordLinkNoticeOf,
} from '../../modules/administration/password-link-notice';
import type { Auth } from '../../modules/auth/better-auth';
import { requireIndependentSession } from './session';
import { validated } from './validate';

interface NoticeDependencies {
  readonly auth: Auth;
  readonly database: Executor;
}

export const standingPasswordLinkNotice = async (
  { auth, database }: NoticeDependencies,
  userId: string,
): Promise<Pick<MeResponse, 'passwordLinkNotice'>> => {
  const passwordLinkNotice = await passwordLinkNoticeOf(database, userId, auth.passwordReset);
  return passwordLinkNotice === undefined ? {} : { passwordLinkNotice };
};

export const lastingPasswordLink = async (
  { auth, database }: NoticeDependencies,
  userId: string,
): Promise<Pick<MySignIn, 'passwordByLink'>> => {
  const passwordByLink = await passwordByLinkOf(database, userId, auth.passwordReset);
  return passwordByLink === undefined ? {} : { passwordByLink };
};

export const dismissMyPasswordLinkNotice = async (
  { auth, database }: NoticeDependencies,
  request: Request,
  body: unknown,
): Promise<void> => {
  const { userId } = await requireIndependentSession(auth, request);
  await dismissPasswordLinkNotice(
    database,
    userId,
    validated(DismissPasswordLinkNoticeRequest, body),
  );
};
