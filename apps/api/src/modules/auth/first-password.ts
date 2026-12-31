/**
 * The first password of an account that has none, chosen by the person signed in to it (D-481, which amends D-179 §4).
 * From then on it signs in, is changed and is reset as the administrator's always was. The library's own `setPassword`
 * stays uncalled: it is of the API alone, and no hook holds it to the policy.
 *
 * - **Whose.** Any account but one an organisation signs in (`sign-in-owner.ts`, D-200 §6). A password is reset by a link to
 *   the address (D-363), so giving one makes the mailbox a way in. For an account made by its address it is one already. For
 *   one GitHub or Google made it is new, and their word for the address may be old: there the person proves the mailbox
 *   first, by a letter they ask for (D-540). What the letter carries counts in a session of the same person alone, so
 *   neither a stolen session nor somebody else's mailbox is enough.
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
import type { Executor } from '@purlay/db';
import {
  FIRST_PASSWORD_SIGN_IN_MINUTES,
  PASSWORD_RESET_TTL_MINUTES,
  type PasswordNotOfferedDetails,
} from '@purlay/types';
import { HOUR_MS, type Clock } from '../../platform/clock';
import { AppError } from '../../platform/errors';
import { randomToken } from '../../platform/tokens';
import { atomicallyOn } from '../../platform/transactions';
import { recordServerAudit } from '../audit/server-audit';
import type { PasswordResets } from './better-auth';
import { hashedInTurn, type Asker, type PasswordTurns } from './password-turns';
import {
  forgetMailboxProofs,
  MAILBOX_PROOF_PREFIX,
  requireAllowedPassword,
  storedUnder,
  tooMany,
  writePassword,
} from './chosen-password';
import { counted } from './counters';
import {
  firstPasswordLetter,
  mailboxProofLetter,
  type ResetLocale,
} from './password-reset-letters';
import { endWhatItOpened, holdForNewPassword } from './new-password';
import { holdSessionsOf } from './person-locks';
import { requireRecentSignIn } from './recent-sign-in';
import { removedSinceSignIn } from './removed-identity';
import { signInsOf, type SignInOwner } from './sign-in-owner';

/** How many times a first password may be sent for an account in a window. */
export const FIRST_PASSWORD_TRIES = 10;
const FIRST_PASSWORD_WINDOW_MS = 15 * 60 * 1000;

/** The counter of an account's tries, which an erasure deletes with the rest of the person. */
export const firstPasswordKey = (userId: string): string => `purlay:first-password:${userId}`;

/** How many letters before a first password an account may ask for in an hour, as many as an address is sent resets. */
export const FIRST_PASSWORD_LETTERS_PER_HOUR = 5;

/** The counter of those letters, which an erasure deletes too. */
export const firstPasswordLetterKey = (userId: string): string =>
  `purlay:first-password-letter:${userId}`;

interface Account {
  readonly email: string;
  readonly name: string;
  readonly locale: ResetLocale;
  readonly hasPassword: boolean;
  readonly verified: boolean;
  readonly signInOwner: SignInOwner;
}

const accountOf = async (
  executor: Executor,
  userId: string,
  forUpdate = false,
): Promise<Account> => {
  const query = executor
    .selectFrom('users')
    .select([
      'id',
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
  const signIn = (await signInsOf(executor, [row])).get(userId);
  return {
    email: row.email,
    name: row.display_name,
    locale: row.locale === 'tr' ? 'tr' : 'en',
    hasPassword: signIn?.hasPassword === true,
    verified: row.email_verified,
    signInOwner: signIn?.owner ?? 'organisation',
  };
};

/** Whether the mailbox is proved by a letter first: nobody but the provider that made the account has vouched for it. */
const needsMailboxProof = (account: Account): boolean => account.signInOwner === 'provider';

/** Why this account may not be given a first password now; `undefined` where it may, after a letter or without one. */
const refusalOf = (
  account: Account,
  resets: PasswordResets | undefined,
  passwordsOn: boolean,
): PasswordNotOfferedDetails['reason'] | undefined => {
  if (account.hasPassword) return 'already-set';
  if (!passwordsOn) return 'passwords-off';
  if (resets === undefined) return 'no-mail';
  if (account.signInOwner === 'organisation') return 'other-sign-in';
  if (needsMailboxProof(account)) return undefined;
  return account.verified ? undefined : 'address-unverified';
};

/** How the person may choose a first password, for the page that offers it (`GET /api/me/sign-in`): at once, after a letter, or not. */
export const firstPasswordOffer = async (
  executor: Executor,
  userId: string,
  resets: PasswordResets | undefined,
): Promise<'now' | 'after-letter' | undefined> => {
  if (resets?.passwordsOn !== true) return undefined;
  const account = await accountOf(executor, userId);
  if (refusalOf(account, resets, true) !== undefined) return undefined;
  return needsMailboxProof(account) ? 'after-letter' : 'now';
};

export interface FirstPasswordDependencies {
  readonly database: Executor;
  readonly clock: Clock;
  readonly appUrl: string;
  readonly passwordsOn: boolean;
  /** The relay's outbox and the word to the sockets; absent where the server cannot send mail. */
  readonly resets: PasswordResets | undefined;
  readonly turns: PasswordTurns;
}

interface Caller {
  readonly userId: string;
  readonly sessionId: string;
}

const notOffered = (reason: PasswordNotOfferedDetails['reason']): AppError =>
  new AppError({
    code: 'PASSWORD_NOT_OFFERED',
    message:
      reason === 'already-set'
        ? 'This account has a password already. Change it instead.'
        : reason === 'letter-needed'
          ? 'Open the link in the letter to your address first, or ask for another.'
          : 'This account cannot be given a password here.',
    details: { reason },
  });

/** The caller's account, if it may be given a first password from the session that asks; else the reason why not. */
const allowed = async (
  { clock, passwordsOn, resets }: FirstPasswordDependencies,
  executor: Executor,
  caller: Caller,
  forUpdate = false,
): Promise<Account> => {
  const account = await accountOf(executor, caller.userId, forUpdate);
  const reason = refusalOf(account, resets, passwordsOn);
  if (reason !== undefined) throw notOffered(reason);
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

/** Where a letter's token is kept: with the address it was sent to, so that it is nobody's once the address is another. */
const proofIdentifier = async (token: string, email: string): Promise<string> =>
  await storedUnder(MAILBOX_PROOF_PREFIX, `${token}:${email}`);

/** Whether the token is of a letter sent to the caller's own address that is still open. Reads; spends nothing. */
const requireProof = async (
  executor: Executor,
  clock: Clock,
  userId: string,
  identifier: string | undefined,
): Promise<void> => {
  const open =
    identifier === undefined
      ? undefined
      : await executor
          .selectFrom('verifications')
          .select('id')
          .where('identifier', '=', identifier)
          .where('value', '=', userId)
          .where('expires_at', '>', clock.now())
          .executeTakeFirst();
  if (open === undefined) throw notOffered('letter-needed');
};

/**
 * Sends the letter that proves the mailbox of an account GitHub or Google made (D-540), to the address the account has. A new
 * one replaces the older.
 */
export const requestFirstPasswordLetter = async (
  dependencies: FirstPasswordDependencies,
  caller: Caller,
): Promise<void> => {
  const { database, clock, appUrl, resets } = dependencies;
  await allowed(dependencies, database, caller);
  const now = clock.now();
  const letters = await counted(database, firstPasswordLetterKey(caller.userId), now, HOUR_MS);
  if (letters.count > FIRST_PASSWORD_LETTERS_PER_HOUR)
    throw tooMany(letters, now, 'Too many letters. Wait a little and ask again.');
  const token = randomToken();
  const { email, locale } = await atomicallyOn(database)(async (transaction) => {
    // The sessions, then the person, then the one-time rows (`person-locks.ts`).
    await holdSessionsOf(transaction, caller.userId);
    const account = await allowed(dependencies, transaction, caller, true);
    await forgetMailboxProofs(transaction, caller.userId);
    await transaction
      .insertInto('verifications')
      .values({
        identifier: await proofIdentifier(token, account.email),
        value: caller.userId,
        expires_at: new Date(now.getTime() + PASSWORD_RESET_TTL_MINUTES * 60_000),
      })
      .execute();
    return account;
  });
  // After the commit, so a letter is never sent for a link that was not kept.
  resets?.outbox.post(
    mailboxProofLetter(email, locale, `${appUrl}/sign-in/first-password#${token}`),
    'first-password',
  );
};

export const setFirstPassword = async (
  dependencies: FirstPasswordDependencies,
  caller: Caller,
  { password, proof }: { readonly password: string; readonly proof?: string | undefined },
  asker: Asker,
): Promise<void> => {
  const { database, clock, appUrl, resets } = dependencies;
  const permitted = async (executor: Executor, forUpdate: boolean): Promise<Account> => {
    const account = await allowed(dependencies, executor, caller, forUpdate);
    if (needsMailboxProof(account)) {
      const identifier =
        proof === undefined ? undefined : await proofIdentifier(proof, account.email);
      await requireProof(executor, clock, caller.userId, identifier);
    }
    return account;
  };
  // Asked before anything is counted or hashed, and again under the locks.
  const { email, name, locale } = await permitted(database, false);
  requireAllowedPassword(password, { email, name });
  const now = clock.now();
  const attempt = await counted(
    database,
    firstPasswordKey(caller.userId),
    now,
    FIRST_PASSWORD_WINDOW_MS,
  );
  if (attempt.count > FIRST_PASSWORD_TRIES)
    throw tooMany(attempt, now, 'Too many tries. Wait a little and try again.');
  const hash = await hashedInTurn(dependencies.turns, asker, password);
  const ended = await atomicallyOn(database)(async (transaction) => {
    // The sessions first, all of them in one order, then the person's row: as an erasure and every write of the
    // person's take them, so two of these from two devices wait for each other and never cross.
    await holdForNewPassword(transaction, caller.userId, caller.sessionId);
    const account = await permitted(transaction, true);
    if (needsMailboxProof(account)) {
      // Our own letter reached it, whatever the provider had said of the address. The proofs go with the password.
      await transaction
        .updateTable('users')
        .set({ email_verified: true, updated_at: clock.now() })
        .where('id', '=', caller.userId)
        .execute();
    }
    await writePassword(transaction, clock, caller.userId, hash);
    const others = await endWhatItOpened(
      transaction,
      { id: caller.userId, email },
      caller.sessionId,
    );
    await recordServerAudit(transaction, clock, {
      actorUserId: caller.userId,
      action: 'account.password_set',
      targetUserId: caller.userId,
    });
    return others;
  });
  // After the commit, and `resets` is there: without it the account was refused above.
  await resets?.sessionsEnded(ended);
  resets?.outbox.post(firstPasswordLetter(email, locale, appUrl), 'first-password');
};
