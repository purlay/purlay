/**
 * A person removes a passkey from the ways their account signs in (#2517, D-566).
 *
 * - **Proof, as every change of how one signs in asks it** (`own-proof.ts`): the password where the account has one, a code
 *   of the second step where that is on, and without a password a sign-in of the last minutes.
 * - **Never the last way in** (`mayRemovePasskey`, `ways-in.ts`), which is what the list says as `removable`. A key that
 *   signs nobody in goes wherever something else signs in.
 * - **With it go** the person's other sessions, those a passkey opened among them, the native application's codes not yet
 *   traded, the sign-in letters sent before and the addition of a key that waits.
 * - **One transaction**, under locks of the person's sessions, the native codes, their own row and the factor's, in the
 *   order the other writers take them (`person-locks.ts`). So a sign-in with the key under way either ends first, and its
 *   session is ended here, or finds no key. Two removals at once wait for each other.
 */
import type { Executor, Transaction } from '@purlay/db';
import {
  PASSKEY_REMOVAL_SIGN_IN_MINUTES,
  type PasskeyRemovalRequest,
  type RemovedPasskey,
} from '@purlay/types';
import { publication, publishAfterCommit, publishSessionsEnded } from '../../platform/events';
import type { EventBus } from '../../platform/events';
import { atomicallyOn } from '../../platform/transactions';
import { forgetSignInLetters } from './chosen-password';
import { forgetPasskeyAddition } from './held-passkeys';
import {
  holdOwnRow,
  holdOwnSessions,
  proveOwn,
  signedOut,
  type ProofDependencies,
  type ProvingCaller,
  type RecentRule,
} from './own-proof';
import { passkeyNotFound } from './passkeys';
import { endSessionsOf } from './person-locks';
import {
  lastWayIn,
  mayRemovePasskey,
  signInAccount,
  type SignInAccount,
  type SignInServer,
} from './ways-in';

export interface PasskeyRemovalDependencies extends ProofDependencies {
  readonly bus: EventBus;
  /** What this server signs in with, read now. */
  readonly server: SignInServer;
  /** The line of the server's trail about it, in the removal's transaction: the trail's module is above this one. */
  readonly trail: (transaction: Transaction, userId: string) => Promise<void>;
  /** The letter about it, after the commit; it throws nothing. */
  readonly tell: (userId: string) => Promise<void>;
}

/** What the removal's transaction leaves to be told and answered. */
interface Removal {
  /** The sessions it ended. */
  readonly ended: readonly string[];
  readonly answer: RemovedPasskey;
}

const RECENT: RecentRule = {
  of: (account) => account.passwordHash === null,
  minutes: PASSKEY_REMOVAL_SIGN_IN_MINUTES,
  message: 'Sign in again to remove a passkey: this session is not recent enough.',
};

/** The account, where this key is one of its own and something signs in without it. */
const accountThatMayLose = async (
  executor: Executor,
  userId: string,
  passkeyId: string,
  server: SignInServer,
): Promise<SignInAccount> => {
  const account = await signInAccount(executor, userId);
  if (account === undefined) throw signedOut();
  if (!account.passkeys.some(({ id }) => id === passkeyId)) throw passkeyNotFound();
  if (!mayRemovePasskey(account, server, passkeyId)) throw lastWayIn();
  return account;
};

export const removePasskey = async (
  dependencies: PasskeyRemovalDependencies,
  caller: ProvingCaller,
  passkeyId: string,
  sent: PasskeyRemovalRequest,
): Promise<RemovedPasskey> => {
  const { database, clock, log, bus, server, tell } = dependencies;
  const { userId } = caller;

  // Asked before anything is counted, and again under the locks.
  const before = await accountThatMayLose(database, userId, passkeyId, server);
  const proof = await proveOwn(dependencies, caller, before, sent, RECENT);

  const removed = async (transaction: Transaction): Promise<Removal> => {
    await holdOwnSessions(transaction, caller);
    await transaction.deleteFrom('native_authorizations').where('user_id', '=', userId).execute();
    await forgetSignInLetters(transaction, userId);
    await holdOwnRow(transaction, userId);
    const account = await accountThatMayLose(transaction, userId, passkeyId, server);
    await proof.stillStands(transaction, account);
    const key = await transaction
      .deleteFrom('passkeys')
      .where('id', '=', passkeyId)
      .where('user_id', '=', userId)
      .returning(['rp_id', 'credential_id'])
      .executeTakeFirstOrThrow();
    await forgetPasskeyAddition(transaction, userId);
    await proof.spend(transaction, account);
    const ended = await endSessionsOf(transaction, userId, caller.sessionId);
    await dependencies.trail(transaction, userId);
    return { ended, answer: { rpId: key.rp_id, credentialId: key.credential_id } };
  };

  let done: Removal;
  try {
    done = await atomicallyOn(database)(removed);
  } finally {
    await proof.settle();
  }

  await publishAfterCommit(log, [
    done.ended.map((sessionId) =>
      publication('SESSION_ENDED', () => publishSessionsEnded(bus, clock, [sessionId])),
    ),
  ]);
  await tell(userId);
  return done.answer;
};
