/**
 * A person removes GitHub or Google from the ways their account signs in (D-507).
 *
 * - **Proof, as the other changes of how one signs in ask it** (D-504): the password where the account has one, and a code
 *   of the second step where that is on. An account with neither needs a sign-in of the last minutes
 *   (`recent-sign-in.ts`), as a first password does. Wrong ones are counted where the others are, before anything is
 *   weighed and outside the transaction, so no refusal hands a guess back.
 * - **Never the last way in.** The identity goes, and then `ways-in.ts` is asked what signs in to the account as it now
 *   stands; nothing left, and all of it is undone.
 * - **The code is weighed last**, so it is used only with the removal it allowed: any other refusal leaves the app's code
 *   and a backup code alike as they were.
 * - **With it go** what the provider wrote on the account, its identities that wait for a code, the person's other
 *   sessions and the native application's codes not yet traded. A sign-in under way ends with nothing
 *   (`removed-identity.ts`).
 * - **One transaction**, under locks of the person's sessions, the native codes, their own row and the factor's, in the
 *   order the other writers take them (`person-locks.ts`); the one-time rows last. Two removals at once wait for each other.
 */
import { verifyPassword } from 'better-auth/crypto';
import type { Executor, Transaction } from '@purlay/db';
import {
  IDENTITY_REMOVAL_SIGN_IN_MINUTES,
  PASSWORD_MAX_LENGTH,
  type RemoveIdentityRequest,
} from '@purlay/types';
import type { Clock } from '../../platform/clock';
import type { Network } from '../../platform/client-key';
import { AppError } from '../../platform/errors';
import {
  publication,
  publishAfterCommit,
  publishSessionsEnded,
  type EventBus,
} from '../../platform/events';
import type { Logger } from '../../platform/logging';
import { atomicallyOn } from '../../platform/transactions';
import { recordServerAudit } from '../audit/server-audit';
import { forgetWaitingLinks } from './authentication-evidence';
import {
  countAttempt,
  giveBack,
  spentAlready,
  type Attempt,
  type Throttled,
} from './password-attempts';
import { takenTurn, type PasswordTurns } from './password-turns';
import { forgetSignInLetters } from './chosen-password';
import { endSessionsOf, holdSessionsOf } from './person-locks';
import { requireRecentSignIn } from './recent-sign-in';
import { markRemoved } from './removed-identity';
import {
  countCodeAttempt,
  spendCode,
  weighedUnderLock,
  type LibrarySecret,
} from './second-step-code';
import { SESSION_CLOCK } from './sessions';
import {
  columnsWithout,
  hasWayIn,
  mayRemove,
  signInAccount,
  type RemovableProvider,
  type SignInAccount,
  type SignInServer,
} from './ways-in';

export interface IdentityRemovalDependencies {
  readonly database: Executor;
  readonly clock: Clock;
  readonly log: Logger;
  readonly bus: EventBus;
  /** What this server signs in with, read now. */
  readonly server: SignInServer;
  /** What the sign-in library seals its rows with. */
  readonly secret: () => Promise<LibrarySecret>;
  /** The letter about it, after the commit; it throws nothing. */
  readonly tell: (userId: string, provider: RemovableProvider) => Promise<void>;
  readonly turns: PasswordTurns;
}

interface Caller {
  readonly userId: string;
  readonly sessionId: string;
  /** The network the request came from, which wrong passwords are counted with. */
  readonly network: Network;
  /** Aborts when they hang up. */
  readonly signal?: AbortSignal | undefined;
}

const signedOut = (): AppError =>
  new AppError({ code: 'UNAUTHENTICATED', message: 'Sign in first.' });

const lastWayIn = (): AppError =>
  new AppError({
    code: 'LAST_WAY_IN',
    message: 'Nothing else signs in to this account, so it cannot be removed.',
  });

const refusedProof = (fields: Readonly<Partial<Record<'password' | 'code', string>>>): AppError =>
  new AppError({
    code: 'VALIDATION_FAILED',
    message: 'Prove that this account is yours.',
    details: { fields: { ...fields } },
  });

const WRONG_PASSWORD = { password: 'is not your password' } as const;
const WRONG_CODE = { code: 'is wrong, or was used already' } as const;

/** The account, with the provider linked to it; refused where there is nothing to remove. */
const linkedAccount = async (
  executor: Executor,
  userId: string,
  provider: RemovableProvider,
): Promise<SignInAccount> => {
  const account = await signInAccount(executor, userId);
  if (account === undefined) throw signedOut();
  if (!account.identities.some((identity) => identity.provider === provider)) {
    throw new AppError({
      code: 'IDENTITY_NOT_LINKED',
      message: 'That is not linked to this account.',
    });
  }
  return account;
};

/** What the account asks for and the request does not carry. Nothing sent is no guess, so nothing is counted for it. */
const requireProofSent = (account: SignInAccount, sent: RemoveIdentityRequest): void => {
  const missing = {
    ...(account.passwordHash !== null && (sent.password ?? '') === ''
      ? { password: 'is needed' }
      : {}),
    ...(account.two_factor_enabled && (sent.code ?? '') === '' ? { code: 'is needed' } : {}),
  };
  if (Object.keys(missing).length > 0) throw refusedProof(missing);
};

const tooManyTries = ({ retryAfterSeconds }: Throttled): AppError =>
  new AppError(
    { code: 'RATE_LIMITED', message: 'Too many tries. Wait a little and try again.' },
    { retryAfterSeconds },
  );

const counted = (attempt: Attempt | Throttled): Attempt => {
  if ('retryAfterSeconds' in attempt) throw tooManyTries(attempt);
  return attempt;
};

/** The person's sessions held in one order, the caller's own among them and live. */
const holdSessions = async (transaction: Transaction, caller: Caller): Promise<void> => {
  await holdSessionsOf(transaction, caller.userId);
  const own = await transaction
    .selectFrom('sessions')
    .select('expires_at')
    .where('id', '=', caller.sessionId)
    .where('user_id', '=', caller.userId)
    .executeTakeFirst();
  if (own === undefined || new Date(own.expires_at) <= SESSION_CLOCK.now()) throw signedOut();
};

/** The person's own row held, live and not suspended. */
const holdPerson = async (transaction: Transaction, userId: string): Promise<void> => {
  const person = await transaction
    .selectFrom('users')
    .select('id')
    .where('id', '=', userId)
    .where('deleted_at', 'is', null)
    .where('suspended_at', 'is', null)
    .forUpdate()
    .executeTakeFirst();
  if (person === undefined) throw signedOut();
};

export const removeIdentity = async (
  { database, clock, log, bus, server, secret, tell, turns }: IdentityRemovalDependencies,
  caller: Caller,
  sent: RemoveIdentityRequest,
): Promise<void> => {
  const { userId } = caller;
  const { provider } = sent;

  const requireRecent = async (executor: Executor, account: SignInAccount): Promise<void> => {
    if (account.passwordHash !== null || account.two_factor_enabled) return;
    await requireRecentSignIn(
      executor,
      caller,
      clock.now(),
      IDENTITY_REMOVAL_SIGN_IN_MINUTES,
      'Sign in again to change how you sign in: this session is not recent enough.',
    );
  };

  /** Weighed before the locks, since a hash takes long; the same hash is asked for again under them. */
  const requirePassword = async (account: SignInAccount): Promise<void> => {
    if (account.passwordHash === null) return;
    const password = sent.password ?? '';
    // Longer than any password is: no guess, and nothing is hashed for it.
    if (password.length > PASSWORD_MAX_LENGTH) throw refusedProof(WRONG_PASSWORD);
    const spent = await spentAlready(database, clock, account.email, caller.network);
    if (spent !== undefined) throw tooManyTries(spent);
    const turn = await takenTurn(turns, {
      network: caller.network,
      signal: caller.signal,
    });
    try {
      const attempt = counted(await countAttempt(database, clock, account.email, caller.network));
      if (!(await verifyPassword({ hash: account.passwordHash, password }))) {
        throw refusedProof(WRONG_PASSWORD);
      }
      await giveBack(database, clock, attempt);
    } finally {
      turn.release();
    }
  };

  // Asked before anything is counted, and again under the locks.
  const before = await linkedAccount(database, userId, provider);
  if (!mayRemove(before, server, provider)) throw lastWayIn();
  requireProofSent(before, sent);
  await requireRecent(database, before);
  await requirePassword(before);

  const weighing = { wrongCode: false };

  /** A code that was no wrong guess. Never thrown: what the request did is done by now. */
  const returned = async (attempt: Attempt): Promise<void> => {
    try {
      await giveBack(database, clock, attempt);
    } catch (error) {
      log.error('an attempt that was no wrong guess could not be given back', { err: error });
    }
  };

  const removed = async (transaction: Transaction): Promise<readonly string[]> => {
    await holdSessions(transaction, caller);
    await transaction.deleteFrom('native_authorizations').where('user_id', '=', userId).execute();
    await forgetSignInLetters(transaction, userId);
    await holdPerson(transaction, userId);
    const account = await linkedAccount(transaction, userId, provider);
    // The password or the step changed since they were asked for: to be sent again, for the account as it is.
    if (account.passwordHash !== before.passwordHash) throw refusedProof(WRONG_PASSWORD);
    if (account.two_factor_enabled && !before.two_factor_enabled)
      throw refusedProof({ code: 'is needed' });
    await requireRecent(transaction, account);
    await transaction
      .deleteFrom('accounts')
      .where('user_id', '=', userId)
      .where('provider_id', '=', provider)
      .execute();
    await transaction
      .updateTable('users')
      .set({ ...columnsWithout[provider], updated_at: clock.now() })
      .where('id', '=', userId)
      .execute();
    const left = await signInAccount(transaction, userId);
    if (left === undefined || !hasWayIn(left, server)) throw lastWayIn();
    if (account.two_factor_enabled) {
      const right = await weighedUnderLock(
        { executor: transaction, secret, log },
        userId,
        sent.code,
        SESSION_CLOCK.now(),
      );
      if (right === undefined) {
        weighing.wrongCode = true;
        throw refusedProof(WRONG_CODE);
      }
      await spendCode(transaction, await secret(), userId, right);
    }
    const others = await endSessionsOf(transaction, userId, caller.sessionId);
    await recordServerAudit(transaction, clock, {
      actorUserId: userId,
      action: 'account.identity_removed',
      targetUserId: userId,
    });
    await forgetWaitingLinks(transaction, userId, provider);
    await markRemoved(transaction, { userId, provider }, SESSION_CLOCK.now());
    return others;
  };

  const codeAttempt = before.two_factor_enabled
    ? counted(await countCodeAttempt(database, clock, userId))
    : undefined;
  let ended: readonly string[];
  try {
    ended = await atomicallyOn(database)(removed);
  } finally {
    if (codeAttempt !== undefined && !weighing.wrongCode) await returned(codeAttempt);
  }

  await publishAfterCommit(log, [
    ended.map((sessionId) =>
      publication('SESSION_ENDED', () => publishSessionsEnded(bus, clock, [sessionId])),
    ),
  ]);
  await tell(userId, provider);
};
