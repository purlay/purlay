/**
 * The proof a person gives, on an open session, before how they sign in is changed: a provider removed (D-507), the address
 * changed (D-565). The password where the account has one, and a code of the second step where that is on (D-504); a
 * sign-in of the last minutes where the change says so (`recent-sign-in.ts`), since whoever carries a stolen cookie has the
 * session and not the sign-in behind it.
 *
 * - **Counted where the other tries are**, before anything is weighed and outside the transaction, so that no refusal hands a
 *   guess back.
 * - **Asked twice**: before the locks, since a hash takes long, and of the account as it is under them (`stillStands`).
 * - **The code last** (`spend`), so it is used only with the change it allowed: any other refusal leaves the app's code and a
 *   backup code alike as they were.
 */
import { verifyPassword } from 'better-auth/crypto';
import type { Executor, Transaction } from '@purlay/db';
import { PASSWORD_MAX_LENGTH } from '@purlay/types';
import type { Network } from '../../platform/client-key';
import type { Clock } from '../../platform/clock';
import { AppError } from '../../platform/errors';
import type { Logger } from '../../platform/logging';
import {
  countAttempt,
  giveBack,
  spentAlready,
  type Attempt,
  type Throttled,
} from './password-attempts';
import { takenTurn, type PasswordTurns } from './password-turns';
import { forgetSignInLetters } from './chosen-password';
import { holdSessionsOf, holdSessionsWith } from './person-locks';
import { requireRecentSignIn } from './recent-sign-in';
import {
  countCodeAttempt,
  spendCode,
  weighedUnderLock,
  type LibrarySecret,
} from './second-step-code';
import { SESSION_CLOCK } from './sessions';
import type { SignInAccount } from './ways-in';

export interface ProofDependencies {
  readonly database: Executor;
  readonly clock: Clock;
  readonly log: Logger;
  /** What the sign-in library seals its rows with. */
  readonly secret: () => Promise<LibrarySecret>;
  readonly turns: PasswordTurns;
}

export interface ProvingCaller {
  readonly userId: string;
  readonly sessionId: string;
  /** The network the request came from, which wrong passwords are counted with. */
  readonly network: Network;
  /** Aborts when they hang up. */
  readonly signal?: AbortSignal | undefined;
}

export interface SentProof {
  readonly password?: string | undefined;
  readonly code?: string | undefined;
}

/** When a change also wants a sign-in of the last minutes, and what is said without one. */
export interface RecentRule {
  readonly of: (account: SignInAccount) => boolean;
  readonly minutes: number;
  readonly message: string;
}

export interface OwnProof {
  /** Whether what was proved is still so of the account read under the locks; refused where it is not. */
  readonly stillStands: (transaction: Transaction, account: SignInAccount) => Promise<void>;
  /** The code weighed and used, last of all, where the account asks for one. */
  readonly spend: (transaction: Transaction, account: SignInAccount) => Promise<void>;
  /** After the transaction, however it ended: a code that was no wrong guess is given back. Never thrown. */
  readonly settle: () => Promise<void>;
}

export const signedOut = (): AppError =>
  new AppError({ code: 'UNAUTHENTICATED', message: 'Sign in first.' });

const refusedProof = (fields: Readonly<Partial<Record<'password' | 'code', string>>>): AppError =>
  new AppError({
    code: 'VALIDATION_FAILED',
    message: 'Prove that this account is yours.',
    details: { fields: { ...fields } },
  });

const WRONG_PASSWORD = { password: 'is not your password' } as const;
const WRONG_CODE = { code: 'is wrong, or was used already' } as const;

/** What the account asks for and the request does not carry. Nothing sent is no guess, so nothing is counted for it. */
const requireProofSent = (account: SignInAccount, sent: SentProof): void => {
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

/** Whether the session is there, the person's own and live. */
export const isOwnSession = async (
  executor: Executor,
  { userId, sessionId }: Pick<ProvingCaller, 'userId' | 'sessionId'>,
): Promise<boolean> => {
  const own = await executor
    .selectFrom('sessions')
    .select('expires_at')
    .where('id', '=', sessionId)
    .where('user_id', '=', userId)
    .executeTakeFirst();
  return own !== undefined && new Date(own.expires_at) > SESSION_CLOCK.now();
};

const requireOwnSession = async (
  transaction: Transaction,
  caller: Pick<ProvingCaller, 'userId' | 'sessionId'>,
): Promise<void> => {
  if (!(await isOwnSession(transaction, caller))) throw signedOut();
};

/** The person's sessions held in one order, the caller's own among them and live. */
export const holdOwnSessions = async (
  transaction: Transaction,
  caller: Pick<ProvingCaller, 'userId' | 'sessionId'>,
): Promise<void> => {
  await holdSessionsOf(transaction, caller.userId);
  await requireOwnSession(transaction, caller);
};

/** The person's own row held, live and not suspended. */
export const holdOwnRow = async (transaction: Transaction, userId: string): Promise<void> => {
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

/**
 * The same of both for a way in that is removed, which ends the person's other sessions: what could still open one goes
 * between the two, the native application's codes and the sign-in letters sent before.
 */
export const holdOwnForRemoval = async (
  transaction: Transaction,
  caller: Pick<ProvingCaller, 'userId' | 'sessionId'>,
): Promise<void> => {
  const { userId } = caller;
  await holdSessionsWith(transaction, userId, async () => {
    await requireOwnSession(transaction, caller);
    await transaction.deleteFrom('native_authorizations').where('user_id', '=', userId).execute();
    await forgetSignInLetters(transaction, userId);
    await holdOwnRow(transaction, userId);
  });
};

/** Refuses unless the caller proved that the account is theirs; `before` is the account as it was read for it. */
export const proveOwn = async (
  { database, clock, log, secret, turns }: ProofDependencies,
  caller: ProvingCaller,
  before: SignInAccount,
  sent: SentProof,
  recent: RecentRule,
): Promise<OwnProof> => {
  const { userId } = caller;

  const requireRecent = async (executor: Executor, account: SignInAccount): Promise<void> => {
    if (!recent.of(account)) return;
    await requireRecentSignIn(executor, caller, clock.now(), recent.minutes, recent.message);
  };

  /** Weighed before the locks, since a hash takes long; the same hash is asked for again under them. */
  const requirePassword = async (): Promise<void> => {
    if (before.passwordHash === null) return;
    const password = sent.password ?? '';
    // Longer than any password is: no guess, and nothing is hashed for it.
    if (password.length > PASSWORD_MAX_LENGTH) throw refusedProof(WRONG_PASSWORD);
    const spent = await spentAlready(database, clock, before.email, caller.network);
    if (spent !== undefined) throw tooManyTries(spent);
    const turn = await takenTurn(turns, {
      network: caller.network,
      signal: caller.signal,
    });
    try {
      const attempt = counted(await countAttempt(database, clock, before.email, caller.network));
      if (!(await verifyPassword({ hash: before.passwordHash, password }))) {
        throw refusedProof(WRONG_PASSWORD);
      }
      await giveBack(database, clock, attempt);
    } finally {
      turn.release();
    }
  };

  requireProofSent(before, sent);
  await requireRecent(database, before);
  await requirePassword();
  const codeAttempt = before.two_factor_enabled
    ? counted(await countCodeAttempt(database, clock, userId))
    : undefined;
  let wrongCode = false;

  return {
    stillStands: async (transaction, account): Promise<void> => {
      // The password or the step changed since they were asked for: to be sent again, for the account as it is.
      if (account.passwordHash !== before.passwordHash) throw refusedProof(WRONG_PASSWORD);
      if (account.two_factor_enabled && !before.two_factor_enabled)
        throw refusedProof({ code: 'is needed' });
      await requireRecent(transaction, account);
    },
    spend: async (transaction, account): Promise<void> => {
      if (!account.two_factor_enabled) return;
      const right = await weighedUnderLock(
        { executor: transaction, secret, log },
        userId,
        sent.code,
        SESSION_CLOCK.now(),
      );
      if (right === undefined) {
        wrongCode = true;
        throw refusedProof(WRONG_CODE);
      }
      await spendCode(transaction, await secret(), userId, right);
    },
    settle: async (): Promise<void> => {
      if (codeAttempt === undefined || wrongCode) return;
      try {
        await giveBack(database, clock, codeAttempt);
      } catch (error) {
        log.error('an attempt that was no wrong guess could not be given back', { err: error });
      }
    },
  };
};
