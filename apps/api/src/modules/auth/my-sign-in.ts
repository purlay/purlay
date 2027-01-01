/**
 * How an account signs in, read for the person it belongs to (D-176, D-179 §5): the card "How you sign
 * in" on Sessions & account. A provider is linked by the sign-in itself, on one verified address; what is
 * linked can be removed (`remove-identity.ts`, D-507), and this says which of them may be now.
 */
import type { LinkedProvider, MySignIn } from '@purlay/types';
import type { Executor } from '@purlay/db';
import { AppError } from '../../platform/errors';
import type { PasswordResets } from './better-auth';
import { firstPasswordOffer } from './first-password';
import { listPasskeys, mayAddPasskey, passkeyLimitReached } from './passkeys';
import type { SignInPolicy } from './sign-in-policy';
import {
  leavesOnlyEmailLink,
  mayRemove,
  signInAccount,
  waysIn,
  type ConnectedProviders,
  type SignInServer,
} from './ways-in';

/** A last sign-in under its name, and nothing where none is known: no date stands in for it (D-562). */
const signedInAt = <Name extends string>(
  name: Name,
  at: Date | null,
): Partial<Record<Name, string>> =>
  at === null ? {} : ({ [name]: at.toISOString() } as Record<Name, string>);

/**
 * The ways an account signs in: its address, whether a link to it signs in (`mailedLinkFate`), only where a link is
 * sent, its GitHub account, if any, and each identity linked to it with the day it was. Each way with its last sign-in,
 * where one is known (`last-sign-in.ts`).
 * `resets` is absent on a server that sends no mail.
 */
export const mySignIn = async (
  executor: Executor,
  userId: string,
  policy: SignInPolicy,
  providers: ConnectedProviders,
  resets?: PasswordResets,
): Promise<MySignIn> => {
  const account = await signInAccount(executor, userId);
  if (account === undefined) {
    throw new AppError({
      code: 'UNAUTHENTICATED',
      message: 'This account is not signed in here any more.',
    });
  }
  const server: SignInServer = {
    providers,
    passwordSignIn: policy.passwordSignIn,
    mails: resets !== undefined,
  };
  const ways = waysIn(account, server);
  const limitReached = passkeyLimitReached(account, server);
  const hasPassword = account.passwordHash !== null;
  const offer = hasPassword ? undefined : await firstPasswordOffer(executor, userId, resets);
  const linked = (provider: LinkedProvider): boolean =>
    account.identities.some((identity) => identity.provider === provider);
  return {
    email: account.email,
    hasPassword,
    passwordSignIn: ways.password,
    canSetPassword: offer === 'now',
    passwordAfterLetter: offer === 'after-letter',
    emailLinks: ways.mailedLink,
    github: account.github_id === null ? null : { login: account.github_login },
    oidc: linked('oidc'),
    // Linked by its `sub`, whether Google made the account or it was linked by its address (D-251).
    google: linked('google'),
    ...(account.passwordTimes !== undefined && {
      passwordChosenAt: account.passwordTimes.chosenAt.toISOString(),
      ...signedInAt('passwordLastSignInAt', account.passwordTimes.lastSignInAt),
    }),
    ...signedInAt('emailLastSignInAt', account.email_sign_in_at),
    linked: account.identities.map(({ provider, linkedAt, lastSignInAt }) => ({
      provider,
      linkedAt: linkedAt.toISOString(),
      ...signedInAt('lastSignInAt', lastSignInAt),
      removable: mayRemove(account, server, provider),
      leavesOnlyEmailLink: leavesOnlyEmailLink(account, server, provider),
    })),
    passkeys: await listPasskeys(executor, userId, account, server),
    canAddPasskey: mayAddPasskey(account, server),
    ...(limitReached !== undefined && { passkeyLimitReached: limitReached }),
    twoFactor: account.two_factor_enabled,
    // Required of an account a password signs into, while one does (D-239).
    twoFactorRequired: ways.password && policy.requireTwoFactor,
  };
};
