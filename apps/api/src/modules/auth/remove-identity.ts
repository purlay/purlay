/**
 * A person removes GitHub or Google from the ways their account signs in (D-507).
 *
 * - **Proof, as the other changes of how one signs in ask it** (`own-proof.ts`): the password where the account has one, and a
 *   code of the second step where that is on. An account with neither needs a sign-in of the last minutes, as a first
 *   password does.
 * - **Never the last way in.** The identity goes, and then `ways-in.ts` is asked what signs in to the account as it now
 *   stands; nothing left, and all of it is undone.
 * - **With it go** what the provider wrote on the account, its identities that wait for a code, the person's other
 *   sessions and the native application's codes not yet traded. A sign-in under way ends with nothing
 *   (`removed-identity.ts`).
 * - **One transaction**, under locks of the person's sessions, the native codes, their own row and the factor's, in the
 *   order the other writers take them (`person-locks.ts`); the one-time rows last. Two removals at once wait for each other.
 */
import type { Executor, Transaction } from '@purlay/db';
import { IDENTITY_REMOVAL_SIGN_IN_MINUTES, type RemoveIdentityRequest } from '@purlay/types';
import { AppError } from '../../platform/errors';
import {
  publication,
  publishAfterCommit,
  publishSessionsEnded,
  type EventBus,
} from '../../platform/events';
import { atomicallyOn } from '../../platform/transactions';
import { recordServerAudit } from '../audit/server-audit';
import { forgetWaitingLinks } from './authentication-evidence';
import { forgetSignInLetters } from './chosen-password';
import {
  holdOwnRow,
  holdOwnSessions,
  proveOwn,
  signedOut,
  type ProofDependencies,
  type ProvingCaller,
  type RecentRule,
} from './own-proof';
import { endSessionsOf } from './person-locks';
import { markRemoved } from './removed-identity';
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

export interface IdentityRemovalDependencies extends ProofDependencies {
  readonly bus: EventBus;
  /** What this server signs in with, read now. */
  readonly server: SignInServer;
  /** The letter about it, after the commit; it throws nothing. */
  readonly tell: (userId: string, provider: RemovableProvider) => Promise<void>;
}

const RECENT: RecentRule = {
  of: (account) => account.passwordHash === null && !account.two_factor_enabled,
  minutes: IDENTITY_REMOVAL_SIGN_IN_MINUTES,
  message: 'Sign in again to change how you sign in: this session is not recent enough.',
};

const lastWayIn = (): AppError =>
  new AppError({
    code: 'LAST_WAY_IN',
    message: 'Nothing else signs in to this account, so it cannot be removed.',
  });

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

export const removeIdentity = async (
  dependencies: IdentityRemovalDependencies,
  caller: ProvingCaller,
  sent: RemoveIdentityRequest,
): Promise<void> => {
  const { database, clock, log, bus, server, tell } = dependencies;
  const { userId } = caller;
  const { provider } = sent;

  // Asked before anything is counted, and again under the locks.
  const before = await linkedAccount(database, userId, provider);
  if (!mayRemove(before, server, provider)) throw lastWayIn();
  const proof = await proveOwn(dependencies, caller, before, sent, RECENT);

  const removed = async (transaction: Transaction): Promise<readonly string[]> => {
    await holdOwnSessions(transaction, caller);
    await transaction.deleteFrom('native_authorizations').where('user_id', '=', userId).execute();
    await forgetSignInLetters(transaction, userId);
    await holdOwnRow(transaction, userId);
    const account = await linkedAccount(transaction, userId, provider);
    await proof.stillStands(transaction, account);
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
    await proof.spend(transaction, account);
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

  let ended: readonly string[];
  try {
    ended = await atomicallyOn(database)(removed);
  } finally {
    await proof.settle();
  }

  await publishAfterCommit(log, [
    ended.map((sessionId) =>
      publication('SESSION_ENDED', () => publishSessionsEnded(bus, clock, [sessionId])),
    ),
  ]);
  await tell(userId, provider);
};
