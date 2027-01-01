/**
 * A person's passkeys as they manage them themselves (#2517, D-566): what a device is asked for, the key it answers with,
 * and the list of those they hold.
 *
 * - **Proof before the options** (`own-proof.ts`), as for a change of address: the password where the account has one, a code
 *   of the second step where that is on, and without a password a sign-in of the last minutes. The finished addition asks for
 *   the same session and the challenge, no more, so a device asked again needs no second code.
 * - **One challenge a person, of the session that asked.** Another session's answer neither passes nor spends it. It is spent
 *   before the answer is looked at.
 * - **Twenty keys, ten additions an hour.** Both are asked before a device makes a key the server would refuse, and again
 *   with the person's row held.
 * - **A key anybody holds already** is an addition that failed, and says no more than that.
 */
import type { Executor, Transaction } from '@purlay/db';
import {
  PASSKEY_ADD_SIGN_IN_MINUTES,
  type Passkey,
  type PasskeyCreationOptions,
  type PasskeyOptionsRequest,
} from '@purlay/types';
import type { Clock } from '../../platform/clock';
import { AppError } from '../../platform/errors';
import { atomicallyOn } from '../../platform/transactions';
import { counted, openCounts, type Count } from './counters';
import { passkeyAdditionIdentifier, passkeyAdditionsKey } from './held-passkeys';
import {
  holdOwnRow,
  holdOwnSessions,
  proveOwn,
  signedOut,
  type ProofDependencies,
  type ProvingCaller,
  type RecentRule,
} from './own-proof';
import {
  checkedPasskeyAddition,
  PASSKEY_CHALLENGE_MS,
  passkeyAdditionOptions,
  type NewPasskey,
} from './passkey-ceremony';
import type { PasskeyParty } from './passkey-party';
import {
  mayRemovePasskey,
  signInAccount,
  waysIn,
  type SignInAccount,
  type SignInServer,
} from './ways-in';

export const PASSKEYS_PER_PERSON = 20;
export const PASSKEY_ADDITIONS_PER_HOUR = 10;
const HOUR_MS = 60 * 60 * 1000;

const RECENT: RecentRule = {
  of: (account) => account.passwordHash === null,
  minutes: PASSKEY_ADD_SIGN_IN_MINUTES,
  message: 'Sign in again to add a passkey: this session is not recent enough.',
};

const notAdded = (): AppError =>
  new AppError({ code: 'PASSKEY_NOT_ADDED', message: 'That passkey was not added. Try again.' });

const tooMany = ({ closes }: Count, now: Date): AppError =>
  new AppError(
    { code: 'RATE_LIMITED', message: 'Too many passkeys added. Wait a little and try again.' },
    { retryAfterSeconds: Math.max(1, Math.ceil((closes - now.getTime()) / 1000)) },
  );

/** Why the account may not hold another key; nothing where it may. */
const refusalOfAnother = (account: SignInAccount): AppError | undefined => {
  if (account.organisationSignsIn) {
    return new AppError({
      code: 'PASSKEY_NOT_OFFERED',
      message: 'Your organisation signs you in, so this account takes no passkeys.',
    });
  }
  if (account.passkeys.length >= PASSKEYS_PER_PERSON) {
    return new AppError({
      code: 'PASSKEYS_LIMIT',
      message: 'This account has as many passkeys as one may. Remove one first.',
    });
  }
  return undefined;
};

export const mayAddPasskey = (account: SignInAccount, server: SignInServer): boolean =>
  server.providers.passkeyHost !== null && refusalOfAnother(account) === undefined;

/** The most keys an account may hold, where that alone keeps this one from another; nothing where removing one makes no room. */
export const passkeyLimitReached = (
  account: SignInAccount,
  server: SignInServer,
): number | undefined =>
  server.providers.passkeyHost !== null && refusalOfAnother(account)?.body.code === 'PASSKEYS_LIMIT'
    ? PASSKEYS_PER_PERSON
    : undefined;

/** The account, where it may hold another key. */
const accountWithRoom = async (executor: Executor, userId: string): Promise<SignInAccount> => {
  const account = await signInAccount(executor, userId);
  if (account === undefined) throw signedOut();
  const refusal = refusalOfAnother(account);
  if (refusal !== undefined) throw refusal;
  return account;
};

/** The caller's keys, oldest first. */
export const listPasskeys = async (
  executor: Executor,
  userId: string,
  account: SignInAccount,
  server: SignInServer,
): Promise<Passkey[]> => {
  const rows = await executor
    .selectFrom('passkeys')
    .select(['id', 'name', 'created_at', 'last_sign_in_at'])
    .where('user_id', '=', userId)
    .orderBy('created_at')
    .orderBy('id')
    .execute();
  const usable = new Set(waysIn(account, server).passkeys.map(({ id }) => id));
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    createdAt: row.created_at.toISOString(),
    ...(row.last_sign_in_at !== null && { lastSignInAt: row.last_sign_in_at.toISOString() }),
    usable: usable.has(row.id),
    removable: mayRemovePasskey(account, server, row.id),
  }));
};

export interface PasskeyAskDependencies extends ProofDependencies {
  readonly party: PasskeyParty;
}

/** What the device is asked for, its challenge kept for the caller's session in place of any that waited. */
const challenged = async (
  transaction: Transaction,
  { party, clock }: PasskeyAskDependencies,
  { userId, sessionId }: ProvingCaller,
  email: string,
): Promise<PasskeyCreationOptions> => {
  const { display_name: displayName } = await transaction
    .selectFrom('users')
    .select('display_name')
    .where('id', '=', userId)
    .executeTakeFirstOrThrow();
  const held = await transaction
    .selectFrom('passkeys')
    .select(['credential_id', 'transports'])
    .where('user_id', '=', userId)
    .where('rp_id', '=', party.host)
    .execute();
  const options = await passkeyAdditionOptions(
    party,
    { userId, email, displayName },
    held.map((key) => ({ credentialId: key.credential_id, transports: key.transports })),
  );
  const identifier = passkeyAdditionIdentifier(userId);
  await transaction.deleteFrom('verifications').where('identifier', '=', identifier).execute();
  await transaction
    .insertInto('verifications')
    .values({
      id: crypto.randomUUID(),
      identifier,
      // The session first, which holds no colon: what spends the row asks for it.
      value: `${sessionId}:${options.challenge}`,
      expires_at: new Date(clock.now().getTime() + PASSKEY_CHALLENGE_MS),
    })
    .execute();
  return options;
};

export const askPasskeyAddition = async (
  dependencies: PasskeyAskDependencies,
  caller: ProvingCaller,
  sent: PasskeyOptionsRequest,
): Promise<PasskeyCreationOptions> => {
  const { database, clock } = dependencies;
  const { userId } = caller;

  // Asked before anything is counted, and again under the locks.
  const before = await accountWithRoom(database, userId);
  const now = clock.now();
  const [added] = await openCounts(database, [passkeyAdditionsKey(userId)], now);
  if (added !== undefined && added.count >= PASSKEY_ADDITIONS_PER_HOUR) throw tooMany(added, now);
  const proof = await proveOwn(dependencies, caller, before, sent, RECENT);

  try {
    return await atomicallyOn(database)(async (transaction) => {
      await holdOwnSessions(transaction, caller);
      await holdOwnRow(transaction, userId);
      const account = await accountWithRoom(transaction, userId);
      await proof.stillStands(transaction, account);
      const options = await challenged(transaction, dependencies, caller, account.email);
      await proof.spend(transaction, account);
      return options;
    });
  } finally {
    await proof.settle();
  }
};

/** The challenge this session asked for, gone with the asking; nothing for none, another session's and one past its time. */
const spentChallenge = async (
  executor: Executor,
  { userId, sessionId }: Pick<ProvingCaller, 'userId' | 'sessionId'>,
  now: Date,
): Promise<string | undefined> => {
  const spent = await executor
    .deleteFrom('verifications')
    .where('identifier', '=', passkeyAdditionIdentifier(userId))
    .where('value', 'like', `${sessionId}:%`)
    .returning(['value', 'expires_at'])
    .executeTakeFirst();
  return spent !== undefined && spent.expires_at > now
    ? spent.value.slice(sessionId.length + 1)
    : undefined;
};

/** Whether what a person is proved by is what it was: the address, the password and the second step. */
const isProvedAlike = (before: SignInAccount, now: SignInAccount): boolean =>
  before.email === now.email &&
  before.passwordHash === now.passwordHash &&
  before.two_factor_enabled === now.two_factor_enabled;

export interface PasskeyAddDependencies {
  readonly database: Executor;
  readonly clock: Clock;
  readonly party: PasskeyParty;
  readonly server: SignInServer;
  /** The line of the server's trail about it, in the addition's transaction: the trail's module is above this one. */
  readonly trail: (transaction: Transaction, userId: string) => Promise<void>;
  /** The letter about it, after the commit; it throws nothing. */
  readonly tell: (userId: string) => Promise<void>;
}

/** The key's row, counted among the hour's additions: a refusal here undoes the count with everything else. */
const kept = async (
  transaction: Transaction,
  { clock, party }: PasskeyAddDependencies,
  userId: string,
  key: NewPasskey,
): Promise<string> => {
  const now = clock.now();
  const additions = await counted(transaction, passkeyAdditionsKey(userId), now, HOUR_MS);
  if (additions.count > PASSKEY_ADDITIONS_PER_HOUR) throw tooMany(additions, now);
  const row = await transaction
    .insertInto('passkeys')
    .values({
      user_id: userId,
      credential_id: key.credentialId,
      public_key: key.publicKey,
      counter: key.counter,
      backup_eligible: key.backupEligible,
      transports: [...key.transports],
      rp_id: party.host,
      name: null,
      created_at: now,
      last_sign_in_at: null,
    })
    .onConflict((conflict) => conflict.column('credential_id').doNothing())
    .returning('id')
    .executeTakeFirst();
  if (row === undefined) throw notAdded();
  return row.id;
};

export const addPasskey = async (
  dependencies: PasskeyAddDependencies,
  caller: Pick<ProvingCaller, 'userId' | 'sessionId'>,
  answer: unknown,
): Promise<Passkey> => {
  const { database, clock, party, server, tell } = dependencies;
  const { userId } = caller;
  const begun = await signInAccount(database, userId);
  if (begun === undefined) throw signedOut();
  const challenge = await spentChallenge(database, caller, clock.now());
  if (challenge === undefined) throw notAdded();
  const key = await checkedPasskeyAddition(party, challenge, answer);
  if (key === undefined) throw notAdded();

  const added = await atomicallyOn(database)(async (transaction) => {
    await holdOwnSessions(transaction, caller);
    await holdOwnRow(transaction, userId);
    // A change of what proved the person ends the addition that waits; one that is being answered has spent its
    // challenge already, and is known by the account having changed under it.
    const held = await accountWithRoom(transaction, userId);
    if (!isProvedAlike(begun, held)) throw notAdded();
    const passkeyId = await kept(transaction, dependencies, userId, key);
    await dependencies.trail(transaction, userId);
    const account = await signInAccount(transaction, userId);
    const listed =
      account === undefined ? [] : await listPasskeys(transaction, userId, account, server);
    const made = listed.find((each) => each.id === passkeyId);
    if (made === undefined) throw new Error('The passkey just added is not listed.');
    return made;
  });
  await tell(userId);
  return added;
};

export const renamePasskey = async (
  executor: Executor,
  userId: string,
  passkeyId: string,
  name: string,
): Promise<void> => {
  const renamed = await executor
    .updateTable('passkeys')
    .set({ name })
    .where('id', '=', passkeyId)
    .where('user_id', '=', userId)
    .returning('id')
    .executeTakeFirst();
  if (renamed === undefined) throw passkeyNotFound();
};

export const passkeyNotFound = (): AppError =>
  new AppError({ code: 'PASSKEY_NOT_FOUND', message: 'There is no such passkey of yours.' });
