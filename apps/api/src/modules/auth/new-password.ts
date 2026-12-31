/**
 * A password became another one: what the one before opened, or left waiting, ends with it. One rule for every way it
 * happens: a reset (D-363), an administrator's link (D-503), a first password (D-481), the operator's command and the
 * person's own change (D-179 §3), which the library writes and `libraryPassword` holds to it.
 *
 * - **What ends**: the person's sessions, but the one that chose the password; the codes handed to the native application
 *   that did not come from that one; every sign-in that waits for its code; resets, administrators' links and sign-in
 *   letters that are open.
 * - **A sign-in or a change under way** checked the password before it could know. Each asks again, with the person's row
 *   held, whether what it checked is still the account's (`isStillThePassword`): so it is before the new password, and
 *   ended with the rest, or after it, and refused.
 *
 * The order is that of `person-locks.ts`: `holdForNewPassword` first, then the new password, then `endWhatItOpened`.
 */
import { APIError } from 'better-auth/api';
import { verifyPassword } from 'better-auth/crypto';
import type { Executor, Transaction } from '@purlay/db';
import type { Logger } from '../../platform/logging';
import { atomicallyOn } from '../../platform/transactions';
import { forgetWaitingSteps } from './authentication-evidence';
import {
  forgetAdministratorLinks,
  forgetMailboxProofs,
  forgetSignInLetters,
  RESET_LINK_PREFIX,
} from './chosen-password';
import { endSessionsOf, holdPersonRow, holdSessionsOf } from './person-locks';

/** Holds the person against every sign-in until the transaction ends; `keeping` is the session that chooses the password. */
export const holdForNewPassword = async (
  transaction: Transaction,
  userId: string,
  keeping?: string,
): Promise<void> => {
  await holdSessionsOf(transaction, userId);
  // A code for the native application is a session not made yet, and is spent before the person's row is taken.
  const codes = transaction.deleteFrom('native_authorizations').where('user_id', '=', userId);
  await (
    keeping === undefined
      ? codes
      : codes.where('authentication_source_session_id', 'is distinct from', keeping)
  ).execute();
  await forgetSignInLetters(transaction, userId);
  await holdPersonRow(transaction, userId);
};

/** Ends what the password before opened or left waiting, and says which sessions; the person is held (`holdForNewPassword`). */
export const endWhatItOpened = async (
  transaction: Transaction,
  person: { readonly id: string; readonly email: string },
  keeping?: string,
): Promise<readonly string[]> => {
  await forgetAdministratorLinks(transaction, person);
  await forgetMailboxProofs(transaction, person.id);
  await transaction
    .deleteFrom('verifications')
    .where('identifier', 'like', `${RESET_LINK_PREFIX}%`)
    .where('value', '=', person.id)
    .execute();
  await forgetWaitingSteps(transaction, person.id);
  return await endSessionsOf(transaction, person.id, keeping);
};

/** Whether the hash a password was checked against is the account's now. Asked with the person's row held. */
const isStillThePassword = async (
  executor: Executor,
  userId: string,
  hash: string,
): Promise<boolean> =>
  (await executor
    .selectFrom('accounts')
    .select('id')
    .where('user_id', '=', userId)
    .where('provider_id', '=', 'credential')
    .where('password', '=', hash)
    .executeTakeFirst()) !== undefined;

/** What the request being served knows of a password: the hash it was right for, and who changes theirs from which session. */
export interface PasswordRound {
  weighedHash?: string | undefined;
  keeping?: { readonly userId: string; readonly sessionId: string } | undefined;
}

export interface LibraryPassword {
  /** The library's own check, which notes the hash a right password was checked against. */
  readonly verify: (given: {
    readonly hash: string;
    readonly password: string;
  }) => Promise<boolean>;
  /** Whether a session may be made: not by a password that was changed since it was checked. The person's row is held. */
  readonly opens: (executor: Executor, userId: string) => Promise<boolean>;
  /** Before the library writes a credential: a change stands on the password it checked, or is refused as a wrong one. */
  readonly changes: (
    transaction: Transaction | undefined,
    account: { readonly password?: string | null | undefined },
  ) => Promise<void>;
  /** After a change is committed. A failure is written down and answered with what is true: the password did change. */
  readonly changed: (by: { readonly userId: string; readonly sessionId: string }) => Promise<void>;
}

export const libraryPassword = ({
  database,
  log,
  round,
  sessionsEnded,
}: {
  readonly database: Executor;
  readonly log: Logger;
  readonly round: () => PasswordRound | undefined;
  readonly sessionsEnded: (sessionIds: readonly string[]) => Promise<void>;
}): LibraryPassword => ({
  verify: async ({ hash, password }): Promise<boolean> => {
    const right = await verifyPassword({ hash, password });
    const current = round();
    if (right && current !== undefined) current.weighedHash = hash;
    return right;
  },
  opens: async (executor, userId): Promise<boolean> => {
    const hash = round()?.weighedHash;
    return hash === undefined || (await isStillThePassword(executor, userId, hash));
  },
  changes: async (transaction, { password }): Promise<void> => {
    const { weighedHash, keeping } = round() ?? {};
    // Only a change by the person stands on a password: `keeping` is there for one, and for nothing else.
    if (password === undefined || password === null || keeping === undefined) return;
    // The library writes it in a transaction of its own; without one the answer below could be old by the write.
    if (transaction === undefined) throw new Error('A password is changed in a transaction');
    await holdPersonRow(transaction, keeping.userId);
    if (
      weighedHash !== undefined &&
      (await isStillThePassword(transaction, keeping.userId, weighedHash))
    )
      return;
    throw new APIError('BAD_REQUEST', { code: 'INVALID_PASSWORD', message: 'Invalid password' });
  },
  changed: async ({ userId, sessionId }): Promise<void> => {
    let ended: readonly string[];
    try {
      ended = await atomicallyOn(database)(async (transaction) => {
        await holdForNewPassword(transaction, userId, sessionId);
        const person = await transaction
          .selectFrom('users')
          .select(['id', 'email'])
          .where('id', '=', userId)
          .executeTakeFirstOrThrow();
        return await endWhatItOpened(transaction, person, sessionId);
      });
    } catch (error) {
      log.error('the password changed but the other sessions could not be ended', { err: error });
      throw new APIError('INTERNAL_SERVER_ERROR', {
        code: 'OTHER_SESSIONS_NOT_ENDED',
        message:
          'Your password changed, but your other sessions could not be signed out. Use "Sign out everywhere".',
      });
    }
    await sessionsEnded(ended);
  },
});
