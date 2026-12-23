/**
 * How an account signs in, read for the person it belongs to (D-176, D-179 §5): the card "How you sign
 * in" on Sessions & account. Read-only: a GitHub account is linked by the sign-in itself, on one
 * verified address, and there is nothing to press.
 */
import type { MySignIn } from '@purlay/types';
import type { Executor } from '@purlay/db';
import { AppError } from '../../platform/errors';
import type { PasswordResets, SignInPolicy } from './better-auth';
import { mayChooseFirstPassword } from './first-password';
import { madeByGitHub, madeByGoogle } from './magic-link';
import { GOOGLE_PROVIDER_ID } from './google';
import { OIDC_PROVIDER_ID } from './oidc';

/**
 * The ways an account signs in: its address, whether a link to it signs in — an account made by
 * email, linked to GitHub or not, and never one GitHub made (D-138 §2), nor one Google made while
 * Google is connected (D-251), and only where a link is sent: by a server that sends mail, to an address
 * that is verified (D-179 §4) — and its GitHub account, if any.
 * `resets` is absent on a server that sends none.
 */
export const mySignIn = async (
  executor: Executor,
  userId: string,
  policy: SignInPolicy,
  googleConnected: boolean,
  resets?: PasswordResets,
): Promise<MySignIn> => {
  const row = await executor
    .selectFrom('users')
    .select([
      'email',
      'email_verified',
      'github_id',
      'github_login',
      'github_connected_at',
      'google_made',
      'two_factor_enabled',
    ])
    .where('id', '=', userId)
    .where('deleted_at', 'is', null)
    .executeTakeFirst();
  if (row === undefined) {
    throw new AppError({
      code: 'UNAUTHENTICATED',
      message: 'This account is not signed in here any more.',
    });
  }
  const credential = await executor
    .selectFrom('accounts')
    .select('id')
    .where('user_id', '=', userId)
    .where('provider_id', '=', 'credential')
    .where('password', 'is not', null)
    .executeTakeFirst();
  const providers = new Set(
    (
      await executor
        .selectFrom('accounts')
        .select('provider_id')
        .where('user_id', '=', userId)
        .where('provider_id', 'in', [OIDC_PROVIDER_ID, GOOGLE_PROVIDER_ID])
        .execute()
    ).map((account) => account.provider_id),
  );
  return {
    email: row.email,
    hasPassword: credential !== undefined,
    passwordSignIn: credential !== undefined && policy.passwordSignIn,
    canSetPassword:
      credential === undefined && (await mayChooseFirstPassword(executor, userId, resets)),
    emailLinks:
      resets !== undefined &&
      row.email_verified &&
      !madeByGitHub(row) &&
      !(googleConnected && madeByGoogle(row)),
    github: row.github_id === null ? null : { login: row.github_login },
    oidc: providers.has(OIDC_PROVIDER_ID),
    // Linked by its `sub`, whether Google made the account or it was linked by its address (D-251).
    google: providers.has(GOOGLE_PROVIDER_ID),
    twoFactor: row.two_factor_enabled,
    // Required of an account a password signs into, while one does (D-239).
    twoFactorRequired: credential !== undefined && policy.requireTwoFactor && policy.passwordSignIn,
  };
};
