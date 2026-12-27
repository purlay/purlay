/**
 * The first password of an account that has none, chosen by the person signed in to it (D-481, which amends D-179 §4).
 * From then on it signs in, is changed and is reset as the administrator's always was. The library's own `setPassword`
 * stays uncalled: it is of the API alone, and no hook holds it to the policy.
 *
 * - **Whose.** An account a link sent to its address signs in (`magic-link.ts`): made by email, its address verified, and
 *   no single sign-on identity on it. A password is reset by a link to that address (D-363), so it is given only where
 *   the mailbox is a way in already — never past the provider that owns the account's sign-in (D-138 §2, D-200 §6).
 *   Only while passwords sign in (D-239) and the server can send mail: without it nobody is told, and nobody is let back in.
 * - **A stolen session.** It must have been signed in minutes ago (`recent-sign-in.ts`), as erasing the account asks, and
 *   after the last removal of GitHub or Google from the account (D-507), so by a way in that is still there; every
 *   other session of the person ends with it, so the owner is signed out where they were; and a letter to the
 *   address says a password was set and how to choose another, which ends every session. None of it is said by the caller.
 * - **One transaction**, under locks of the person's sessions and then of their row, as an erasure takes them: the checks
 *   again, the credential as the library reads it, the sessions' end and the row on the server's trail. Two at once
 *   leave one password; the second is told there is one.
 * - **Counted** per account, before anything is hashed: ten in fifteen minutes, then `429` with `Retry-After`.
 */
import { hashPassword } from 'better-auth/crypto';
import type { Executor } from '@purlay/db';
import {
  FIRST_PASSWORD_SIGN_IN_MINUTES,
  passwordProblem,
  type PasswordNotOfferedDetails,
} from '@purlay/types';
import type { Clock } from '../../platform/clock';
import { AppError } from '../../platform/errors';
import { atomicallyOn } from '../../platform/transactions';
import { recordServerAudit } from '../audit/server-audit';
import type { PasswordResets } from './better-auth';
import { counted } from './counters';
import { madeByGitHub, madeByGoogle } from './magic-link';
import { OIDC_PROVIDER_ID } from './oidc';
import { firstPasswordLetter, type ResetLocale } from './password-reset-letters';
import { requireRecentSignIn } from './recent-sign-in';
import { removedSinceSignIn } from './removed-identity';

/** How many times a first password may be sent for an account in a window. */
export const FIRST_PASSWORD_TRIES = 10;
const FIRST_PASSWORD_WINDOW_MS = 15 * 60 * 1000;

/** The counter of an account's tries, which an erasure deletes with the rest of the person. */
export const firstPasswordKey = (userId: string): string => `purlay:first-password:${userId}`;

interface Account {
  readonly email: string;
  readonly name: string;
  readonly locale: ResetLocale;
  readonly hasPassword: boolean;
  readonly verified: boolean;
  /** GitHub or Google made it, or single sign-on is linked to it: how it signs in is not ours to add to. */
  readonly signsInElsewhere: boolean;
}

const accountOf = async (
  executor: Executor,
  userId: string,
  forUpdate = false,
): Promise<Account> => {
  const query = executor
    .selectFrom('users')
    .select([
      'email',
      'email_verified',
      'display_name',
      'locale',
      'github_id',
      'github_connected_at',
      'google_made',
    ])
    .where('id', '=', userId)
    .where('deleted_at', 'is', null);
  const row = await (forUpdate ? query.forUpdate() : query).executeTakeFirst();
  if (row === undefined) {
    throw new AppError({ code: 'UNAUTHENTICATED', message: 'Sign in first.' });
  }
  const accounts = await executor
    .selectFrom('accounts')
    .select(['provider_id', 'password'])
    .where('user_id', '=', userId)
    .where('provider_id', 'in', ['credential', OIDC_PROVIDER_ID])
    .execute();
  return {
    email: row.email,
    name: row.display_name,
    locale: row.locale === 'tr' ? 'tr' : 'en',
    hasPassword: accounts.some(
      (each) => each.provider_id === 'credential' && each.password !== null,
    ),
    verified: row.email_verified,
    signsInElsewhere:
      madeByGitHub(row) ||
      madeByGoogle(row) ||
      accounts.some((each) => each.provider_id === OIDC_PROVIDER_ID),
  };
};

/** Why this account may not be given a first password now; `undefined` where it may. */
const refusalOf = (
  account: Account,
  resets: PasswordResets | undefined,
  passwordsOn: boolean,
): PasswordNotOfferedDetails['reason'] | undefined => {
  if (account.hasPassword) return 'already-set';
  if (!passwordsOn) return 'passwords-off';
  if (resets === undefined) return 'no-mail';
  if (account.signsInElsewhere) return 'other-sign-in';
  return account.verified ? undefined : 'address-unverified';
};

/** Whether the person may choose a first password, for the page that offers it (`GET /api/me/sign-in`). */
export const mayChooseFirstPassword = async (
  executor: Executor,
  userId: string,
  resets: PasswordResets | undefined,
): Promise<boolean> =>
  resets?.passwordsOn === true &&
  refusalOf(await accountOf(executor, userId), resets, true) === undefined;

export interface FirstPasswordDependencies {
  readonly database: Executor;
  readonly clock: Clock;
  readonly appUrl: string;
  readonly passwordsOn: boolean;
  /** The relay's outbox and the word to the sockets; absent where the server cannot send mail. */
  readonly resets: PasswordResets | undefined;
}

export const setFirstPassword = async (
  { database, clock, appUrl, passwordsOn, resets }: FirstPasswordDependencies,
  caller: { readonly userId: string; readonly sessionId: string },
  password: string,
): Promise<void> => {
  const allowed = async (executor: Executor, forUpdate: boolean): Promise<Account> => {
    const account = await accountOf(executor, caller.userId, forUpdate);
    const reason = refusalOf(account, resets, passwordsOn);
    if (reason !== undefined) {
      throw new AppError({
        code: 'PASSWORD_NOT_OFFERED',
        message:
          reason === 'already-set'
            ? 'This account has a password already. Change it instead.'
            : 'This account cannot be given a password here.',
        details: { reason },
      });
    }
    const signedInAt = await requireRecentSignIn(
      executor,
      caller,
      clock.now(),
      FIRST_PASSWORD_SIGN_IN_MINUTES,
      'Sign in again to set a password: this session is not recent enough.',
    );
    if (await removedSinceSignIn(executor, caller.userId, signedInAt)) {
      throw new AppError({
        code: 'REAUTHENTICATION_REQUIRED',
        message: 'Sign in again to set a password: how you sign in was changed since you did.',
      });
    }
    return account;
  };
  // Asked before anything is counted or hashed, and again under the locks.
  const { email, name, locale } = await allowed(database, false);
  const problem = passwordProblem(password, { email, name });
  if (problem !== undefined) {
    throw new AppError({
      code: 'PASSWORD_REJECTED',
      message: 'Choose another password.',
      details: { reason: problem },
    });
  }
  const now = clock.now();
  const attempt = await counted(
    database,
    firstPasswordKey(caller.userId),
    now,
    FIRST_PASSWORD_WINDOW_MS,
  );
  if (attempt.count > FIRST_PASSWORD_TRIES) {
    throw new AppError(
      { code: 'RATE_LIMITED', message: 'Too many tries. Wait a little and try again.' },
      { retryAfterSeconds: Math.max(1, Math.ceil((attempt.closes - now.getTime()) / 1000)) },
    );
  }
  const hash = await hashPassword(password);
  const ended = await atomicallyOn(database)(async (transaction) => {
    // The sessions first, all of them in one order, then the person's row: as an erasure and every write of the
    // person's take them, so two of these from two devices wait for each other and never cross.
    await transaction
      .selectFrom('sessions')
      .select('id')
      .where('user_id', '=', caller.userId)
      .orderBy('id')
      .forUpdate()
      .execute();
    await allowed(transaction, true);
    // A credential row without a hash is not a password: it is replaced, never left beside the new one.
    await transaction
      .deleteFrom('accounts')
      .where('user_id', '=', caller.userId)
      .where('provider_id', '=', 'credential')
      .execute();
    await transaction
      .insertInto('accounts')
      .values({
        user_id: caller.userId,
        account_id: caller.userId,
        provider_id: 'credential',
        password: hash,
        created_at: clock.now(),
        updated_at: clock.now(),
      })
      .execute();
    const others = await transaction
      .deleteFrom('sessions')
      .where('user_id', '=', caller.userId)
      .where('id', '<>', caller.sessionId)
      .returning('id')
      .execute();
    await recordServerAudit(transaction, clock, {
      actorUserId: caller.userId,
      action: 'account.password_set',
      targetUserId: caller.userId,
    });
    return others.map((session) => session.id);
  });
  // After the commit, and `resets` is there: without it the account was refused above.
  await resets?.sessionsEnded(ended);
  resets?.outbox.post(firstPasswordLetter(email, locale, appUrl), 'first-password');
};
