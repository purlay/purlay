/**
 * An administrator's link to choose a password, opened and used by whoever holds it (D-503): shown without spending it,
 * then spent once with the password chosen, for the account there is or for the one its use makes.
 *
 * - **One refusal**, `PASSWORD_LINK_NOT_FOUND`, for a link never made, used, replaced, withdrawn or expired, and for one
 *   whose maker or whose account is not what it was (`password-link-rules.ts`); among them a new person's whose address got
 *   an account meanwhile, which stays as it is.
 * - **One transaction**, in the order of `auth/person-locks.ts`: the administrators' lock, so a maker who loses the role and
 *   an account that is suspended, erased or made an administrator are each before it or after it; the sessions, the native
 *   codes, the account, then the one-time rows.
 * - **It signs nobody in and leaves the second step on**: whoever only holds the link is asked for the code.
 */
import type { Executor, Transaction } from '@purlay/db';
import type { PasswordLinkConsume, PasswordLinkPreview } from '@purlay/types';
import type { Network } from '../../platform/client-key';
import type { Clock } from '../../platform/clock';
import { AppError } from '../../platform/errors';
import type { Logger } from '../../platform/logging';
import { atomicallyOn } from '../../platform/transactions';
import { recordServerAudit } from '../audit/server-audit';
import type { Auth } from '../auth/better-auth';
import {
  ADMINISTRATOR_LINK_PREFIX,
  countedTry,
  forgetAdministratorLinks,
  requireAllowedPassword,
  storedUnder,
  writePassword,
} from '../auth/chosen-password';
import { endWhatItOpened, holdForNewPassword } from '../auth/new-password';
import { hashedInTurn, type Asker } from '../auth/password-turns';
import { makePasswordAccount, takenMeanwhile } from '../auth/password-account';
import { serializeServerAdministrators } from '../auth/server-administrator';
import { accountMadeLetter, passwordChosenLetter } from './password-link-letters';
import { openAmong, type LinkAccount, type OpenLink } from './password-link-rules';
import type { PasswordLinkDependencies } from './password-links';

export interface PasswordLinkUseDependencies extends PasswordLinkDependencies {
  readonly log: Logger;
  /** The serving instance: a new person's account is made with its options and its user hook. */
  readonly auth: Auth;
  /** Tells the open pages of sessions that ended, once that is committed (D-85); with or without mail. */
  readonly sessionsEnded: (sessionIds: readonly string[]) => Promise<void>;
}

const notFound = (): AppError =>
  new AppError({
    code: 'PASSWORD_LINK_NOT_FOUND',
    message: 'That link does not open any more. Ask for a new one.',
  });

/** What the token opens now, or the one refusal; nothing is spent. */
const opened = async (
  executor: Executor,
  clock: Clock,
  passwordsOn: boolean,
  identifier: string,
): Promise<OpenLink> => {
  const rows = await executor
    .selectFrom('verifications')
    .select(['id', 'value', 'expires_at'])
    .where('identifier', '=', identifier)
    .where('expires_at', '>', clock.now())
    .execute();
  const [link] = await openAmong(executor, passwordsOn, rows);
  if (link === undefined) throw notFound();
  return link;
};

export const previewPasswordLink = async (
  dependencies: PasswordLinkUseDependencies,
  token: string,
  client: Network,
): Promise<PasswordLinkPreview> => {
  const { database, clock, passwordsOn } = dependencies;
  await countedTry(dependencies, client);
  const identifier = await storedUnder(ADMINISTRATOR_LINK_PREFIX, token);
  const { kept, account } = await opened(database, clock, passwordsOn, identifier);
  return account === undefined
    ? { email: kept.email, name: kept.name, account: 'new' }
    : { email: account.email, name: account.name, account: 'existing' };
};

/** The password of an account there is becomes the one chosen, and what the one before opened ends. */
const setPassword = async (
  { database, clock, passwordsOn, appUrl, outbox, sessionsEnded }: PasswordLinkUseDependencies,
  identifier: string,
  holder: LinkAccount,
  passwordHash: string,
): Promise<void> => {
  const { ended, proven } = await atomicallyOn(database)(async (transaction) => {
    await serializeServerAdministrators(transaction);
    await holdForNewPassword(transaction, holder.id);
    // Everything again, now that nothing of it can change.
    const { account, kept } = await opened(transaction, clock, passwordsOn, identifier);
    if (account === undefined) throw notFound();
    // One instant for the credential, the person and the trail: by it is known that the password is this use's, and whose link.
    const now = clock.now();
    const atOnce: Clock = { now: () => now };
    await writePassword(transaction, atOnce, account.id, passwordHash);
    const emailVerified = account.emailVerified || kept.delivery === 'mailed';
    await transaction
      .updateTable('users')
      .set({ email_verified: emailVerified, password_link_used_at: now, updated_at: now })
      .where('id', '=', account.id)
      .execute();
    const sessions = await endWhatItOpened(transaction, account);
    // The administrator who made the link, as of a person added: who holds a link is not known.
    await recordServerAudit(transaction, atOnce, {
      actorUserId: kept.issuedBy,
      action: 'account.password_set_by_link',
      targetUserId: account.id,
    });
    return { ended: sessions, proven: emailVerified };
  });
  await sessionsEnded(ended);
  // Never to an address nobody has proved is the person's.
  if (proven)
    outbox?.post(passwordChosenLetter(holder.email, holder.locale, appUrl), 'password-link');
};

/** The account of a new person, made in the transaction that spends their link, and whether the link proved the address. */
const makeAccount = async (
  transaction: Transaction,
  { auth, clock, passwordsOn }: PasswordLinkUseDependencies,
  identifier: string,
  chosen: { readonly name: string; readonly passwordHash: string },
): Promise<boolean> => {
  await serializeServerAdministrators(transaction);
  const { account, kept } = await opened(transaction, clock, passwordsOn, identifier);
  // The administrator who made it stays one until this ends: the role, an erasure and a suspension all wait for the lock.
  if (account !== undefined) throw notFound();
  const emailVerified = kept.delivery === 'mailed';
  const userId = await makePasswordAccount(auth, transaction, {
    email: kept.email,
    emailVerified,
    ...chosen,
  });
  // An administrator chose the person, so nobody has to approve them again. The password is their own, which no notice says
  // another chose: neither of its columns is written (`password-link-notice.ts`).
  await transaction
    .updateTable('users')
    .set({ admission_state: 'approved', admission_decided_at: clock.now() })
    .where('id', '=', userId)
    .execute();
  await forgetAdministratorLinks(transaction, { id: userId, email: kept.email });
  await recordServerAudit(transaction, clock, {
    actorUserId: kept.issuedBy,
    action: 'server.person_added',
    targetUserId: userId,
  });
  return emailVerified;
};

/** How often the account is tried again when a sign-up took the username it was to have. */
const USERNAME_ATTEMPTS_MAX = 3;

/**
 * Makes the person's account, or answers that the link opens no more: somebody who signs up otherwise at this moment has
 * the address first. They also have the username first, which is made of the address and may be what the database refuses:
 * then all of it is asked again, and either the address is theirs or another username is free.
 */
const addPerson = async (
  dependencies: PasswordLinkUseDependencies,
  identifier: string,
  chosen: { readonly name: string; readonly passwordHash: string },
): Promise<boolean> => {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await atomicallyOn(dependencies.database)(
        async (transaction) => await makeAccount(transaction, dependencies, identifier, chosen),
      );
    } catch (error) {
      const taken = takenMeanwhile(error);
      if (taken === 'address') throw notFound();
      if (taken !== 'username' || attempt === USERNAME_ATTEMPTS_MAX) throw error;
    }
  }
};

export const consumePasswordLink = async (
  dependencies: PasswordLinkUseDependencies,
  input: PasswordLinkConsume,
  asker: Asker,
): Promise<void> => {
  const { auth, database, clock, passwordsOn, appUrl, outbox } = dependencies;
  await countedTry(dependencies, asker.network);
  const identifier = await storedUnder(ADMINISTRATOR_LINK_PREFIX, input.token);
  const { kept, account } = await opened(database, clock, passwordsOn, identifier);
  // An account there is keeps its name; a new person says theirs, or has the one the administrator gave.
  const name = account === undefined ? (input.name?.trim() ?? kept.name ?? '') : account.name;
  // Before the link is touched: a password the policy refuses costs the person nothing.
  requireAllowedPassword(input.password, { email: kept.email, name });
  const passwordHash = await hashedInTurn(auth.passwordTurns, asker, input.password);
  if (account !== undefined) {
    await setPassword(dependencies, identifier, account, passwordHash);
    return;
  }
  if (await addPerson(dependencies, identifier, { name, passwordHash }))
    outbox?.post(accountMadeLetter(kept.email, kept.locale, appUrl), 'password-link');
};
