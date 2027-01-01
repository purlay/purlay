/**
 * A person changes the address of their own account (D-565): asked for on an open session, done by a link sent to the new
 * address. The library's own `/change-email` stays closed (`better-auth.ts`).
 *
 * - **Whether an address is somebody's is never said.** Asking is answered alike, and as fast, for every address: the same row
 *   is written for one that is taken, and only after the answer is it looked at (`later`). Whoever has it gets a letter that
 *   says so, with no link; the person who asked sees a change that waits, and never ends otherwise. A link whose address was
 *   taken meanwhile is refused as every other that opens nothing (`EMAIL_CHANGE_NOT_FOUND`).
 * - **Whose.** Any account but one an organisation signs in (`sign-in-owner.ts`, D-200 §6), to an address the server admits
 *   accounts of (D-278), where a way in is left afterwards (`ways-in.ts`), and while the server can send mail.
 * - **Proof** (`own-proof.ts`): the password where there is one, a code where the second step is on, and without a password a
 *   sign-in of the last minutes as well.
 * - **The token** is 256 bits, kept as its SHA-256, for an hour. One change waits for a person: a new request replaces it.
 *   **It lives no longer than the session that asked**, by the key's cascade (0146), and ends with the password
 *   (`endWhatItOpened`). Showing it spends nothing; the delete that does it returns it, once.
 * - **Two things make the change: the letter and an open session of the account.** A mistyped address is a stranger's mailbox,
 *   and whoever reads it holds the link. So the link works only in a browser that is signed in to that very account, in any of
 *   its sessions; everywhere else it says to sign in (`EMAIL_CHANGE_SESSION_NEEDED`), alike for nobody and for somebody else,
 *   names nothing, and stays unspent.
 * - **Done, in one transaction**, in the order of `person-locks.ts`: everything above asked again, the address written and
 *   marked as proven, every link sent to the old one gone, every session ended but the one it is done in, and the trail's row.
 *   `users_email_key` decides between two accounts that take one address at once. A sign-in by the old address that is under
 *   way is refused (`found-by-address.ts`).
 * - **Counted** in the database: five requests an hour from a person, ten for an address whoever asks. Both are of requests
 *   that were proved, and neither says whose the address is.
 */
import type { Executor, Transaction } from '@purlay/db';
import {
  EMAIL_CHANGE_SIGN_IN_MINUTES,
  EMAIL_CHANGE_TTL_MINUTES,
  normalisedMailbox,
  type EmailChangeNotOfferedDetails,
  type EmailChangePreview,
  type EmailChangeRequest,
  type PendingEmailChange,
} from '@purlay/types';
import type { Network } from '../../platform/client-key';
import { HOUR_MS, type Clock } from '../../platform/clock';
import { AppError } from '../../platform/errors';
import { noteSession, type Logger } from '../../platform/logging';
import { randomToken, tokenDigest } from '../../platform/tokens';
import { atomicallyOn } from '../../platform/transactions';
import { recordServerAudit } from '../audit/server-audit';
import { emailDomainAllowed, readServerPreferences } from '../auth/admission';
import type { PasswordResets } from '../auth/better-auth';
import { countedTry, tooMany } from '../auth/chosen-password';
import { counted } from '../auth/counters';
import { endWhatItOpened, holdForNewPassword } from '../auth/new-password';
import {
  holdOwnRow,
  holdOwnSessions,
  isOwnSession,
  proveOwn,
  signedOut,
  type ProofDependencies,
  type ProvingCaller,
  type RecentRule,
} from '../auth/own-proof';
import { takenMeanwhile } from '../auth/password-account';
import { SESSION_CLOCK } from '../auth/sessions';
import { signInsOf } from '../auth/sign-in-owner';
import {
  hasWayIn,
  signInAccount,
  waysIn,
  type SignInAccount,
  type SignInServer,
} from '../auth/ways-in';
import {
  askedLetter,
  changedAddressLetter,
  confirmLetter,
  takenLetter,
  type LetterLocale,
} from './email-change-letters';

/** How many changes a person may ask for in an hour. */
export const EMAIL_CHANGES_PER_PERSON = 5;
/** How many letters an address may be sent in an hour by changes to it, whoever asks. */
export const EMAIL_CHANGES_PER_ADDRESS = 10;

const PURPOSE = 'email-change';

/** The counter of a person's requests, which an erasure deletes with the rest of them. */
export const emailChangesOfKey = (userId: string): string => `purlay:email-change:person:${userId}`;
/** The counter of an address's letters, by its digest and never the address; deleted by the erasure of whoever has it. */
export const emailChangesToKey = async (address: string): Promise<string> =>
  `purlay:email-change:address:${await tokenDigest(address)}`;

/** What the routes of a change share; `resets` is the relay's outbox and the word to the sockets, absent without mail. */
export interface EmailChangeServer {
  readonly database: Executor;
  readonly clock: Clock;
  readonly log: Logger;
  readonly appUrl: string;
  readonly resets: PasswordResets | undefined;
  /** What this server signs in with, read now. */
  readonly server: SignInServer;
}

export interface EmailChangeAskDependencies extends EmailChangeServer, ProofDependencies {
  /** Where what depends on the address is left, to run after the answer (`platform/after-answer.ts`). */
  readonly later: (work: () => Promise<void>) => void;
}

const RECENT: RecentRule = {
  of: (account) => account.passwordHash === null,
  minutes: EMAIL_CHANGE_SIGN_IN_MINUTES,
  message: 'Sign in again to change your address: this session is not recent enough.',
};

const notFound = (): AppError =>
  new AppError({
    code: 'EMAIL_CHANGE_NOT_FOUND',
    message: 'That link does not open any more. The address was not changed.',
  });

const sessionNeeded = (): AppError =>
  new AppError({
    code: 'EMAIL_CHANGE_SESSION_NEEDED',
    message:
      'Open the link in a browser that is signed in to the account it was asked for. It was not used.',
  });

type Refusal = EmailChangeNotOfferedDetails['reason'];

const notOffered = (reason: Refusal): AppError =>
  new AppError({
    code: 'EMAIL_CHANGE_NOT_OFFERED',
    message:
      reason === 'domain-not-allowed'
        ? 'This server does not take accounts with an address of that domain.'
        : 'The address of this account cannot be changed here.',
    details: { reason },
  });

const refusedAddress = (says: string): AppError =>
  new AppError({
    code: 'VALIDATION_FAILED',
    message: 'Choose another address.',
    details: { fields: { email: says } },
  });

/** Why this account's address may not be changed now, whatever the new one is; `undefined` where it may. */
const refusalOf = async (
  executor: Executor,
  userId: string,
  account: SignInAccount,
  { resets, server }: Pick<EmailChangeServer, 'resets' | 'server'>,
): Promise<Refusal | undefined> => {
  if (resets === undefined) return 'no-mail';
  const signIn = (await signInsOf(executor, [{ id: userId, ...account }])).get(userId);
  if (signIn?.owner !== 'provider' && signIn?.owner !== 'linked' && signIn?.owner !== 'address')
    return 'organisation';
  // As the account will stand: the link that changes the address proves it.
  return hasWayIn({ ...account, email_verified: true }, server) ? undefined : 'no-way-in';
};

const domainAllowed = async (executor: Executor, address: string): Promise<boolean> =>
  emailDomainAllowed(address, (await readServerPreferences(executor)).allowedEmailDomains);

/** The change of the person that waits and can still be opened. */
const waitingOf = async (
  { database, clock }: Pick<EmailChangeServer, 'database' | 'clock'>,
  userId: string,
): Promise<PendingEmailChange | undefined> => {
  const row = await database
    .selectFrom('email_changes')
    .innerJoin('sessions', 'sessions.id', 'email_changes.session_id')
    .select(['email_changes.email', 'email_changes.expires_at'])
    .where('email_changes.user_id', '=', userId)
    .where('email_changes.expires_at', '>', clock.now())
    .where('sessions.expires_at', '>', SESSION_CLOCK.now())
    .executeTakeFirst();
  return row && { email: row.email, expiresAt: row.expires_at.toISOString() };
};

/** What the person's page says of their address (`GET /api/me/sign-in`): whether it may be changed, and the change that waits. */
export const emailChangeOffer = async (
  server: EmailChangeServer,
  userId: string,
): Promise<{ readonly canChangeEmail: boolean; readonly emailChange?: PendingEmailChange }> => {
  const { database } = server;
  const account = await signInAccount(database, userId);
  const canChangeEmail =
    account !== undefined && (await refusalOf(database, userId, account, server)) === undefined;
  const waiting = canChangeEmail ? await waitingOf(server, userId) : undefined;
  return { canChangeEmail, ...(waiting === undefined ? {} : { emailChange: waiting }) };
};

const localeOf = (locale: string | null): LetterLocale => (locale === 'tr' ? 'tr' : 'en');

const personsLocale = async (executor: Executor, userId: string): Promise<LetterLocale> =>
  localeOf(
    (
      await executor
        .selectFrom('users')
        .select('locale')
        .where('id', '=', userId)
        .executeTakeFirstOrThrow()
    ).locale,
  );

/** One more request of the person and for the address, or `429`. In the transaction, so a request refused later counts for nothing. */
const countRequest = async (
  transaction: Transaction,
  clock: Clock,
  userId: string,
  address: string,
): Promise<void> => {
  const now = clock.now();
  const own = await counted(transaction, emailChangesOfKey(userId), now, HOUR_MS);
  if (own.count > EMAIL_CHANGES_PER_PERSON)
    throw tooMany(own, now, 'Too many letters. Wait a little and ask again.');
  const toAddress = await counted(transaction, await emailChangesToKey(address), now, HOUR_MS);
  if (toAddress.count > EMAIL_CHANGES_PER_ADDRESS)
    throw tooMany(toAddress, now, 'Too many letters. Wait a little and ask again.');
};

/** Asks for the address to become another: nothing changes until the link sent there is opened and confirmed. */
export const askEmailChange = async (
  dependencies: EmailChangeAskDependencies,
  caller: ProvingCaller,
  sent: EmailChangeRequest,
): Promise<void> => {
  const { database, clock, appUrl, resets, later } = dependencies;
  const { userId, sessionId } = caller;
  const address = normalisedMailbox(sent.email);
  if (address === undefined) throw refusedAddress('is not an email address');

  /** The account, if its address may become this one: asked before anything is weighed or counted, and again under the locks. */
  const allowed = async (executor: Executor): Promise<SignInAccount> => {
    const account = await signInAccount(executor, userId);
    if (account === undefined) throw signedOut();
    const refusal = await refusalOf(executor, userId, account, dependencies);
    if (refusal !== undefined) throw notOffered(refusal);
    if (account.email === address) throw refusedAddress('is your address already');
    if (!(await domainAllowed(executor, address))) throw notOffered('domain-not-allowed');
    return account;
  };

  const before = await allowed(database);
  const proof = await proveOwn(dependencies, caller, before, sent, RECENT);
  const token = randomToken();
  const digest = await tokenDigest(token);

  let current: { readonly email: string; readonly locale: LetterLocale };
  try {
    current = await atomicallyOn(database)(async (transaction) => {
      await holdOwnSessions(transaction, caller);
      await countRequest(transaction, clock, userId, address);
      await holdOwnRow(transaction, userId);
      const account = await allowed(transaction);
      await proof.stillStands(transaction, account);
      await proof.spend(transaction, account);
      const now = clock.now();
      const change = {
        session_id: sessionId,
        email: address,
        token_digest: digest,
        requested_at: now,
        expires_at: new Date(now.getTime() + EMAIL_CHANGE_TTL_MINUTES * 60_000),
      };
      await transaction
        .insertInto('email_changes')
        .values({ user_id: userId, ...change })
        .onConflict((conflict) => conflict.column('user_id').doUpdateSet(change))
        .execute();
      await recordServerAudit(transaction, clock, {
        actorUserId: userId,
        action: 'account.email_change_asked',
        targetUserId: userId,
      });
      return { email: account.email, locale: await personsLocale(transaction, userId) };
    });
  } finally {
    await proof.settle();
  }

  // After the commit and the answer: which letter the address gets is all that depends on whose it is.
  later(async () => {
    const holder = await database
      .selectFrom('users')
      .select('locale')
      .where('email', '=', address)
      .executeTakeFirst();
    resets?.outbox.post(
      holder === undefined
        ? confirmLetter(address, current.locale, `${appUrl}/sign-in/address#${token}`)
        : takenLetter(address, localeOf(holder.locale), appUrl),
      PURPOSE,
    );
    resets?.outbox.post(askedLetter(current.email, current.locale, address, appUrl), PURPOSE);
  });
};

/** Gives the change that waits up; nothing to give up is as good. From any session of the person, without proof: it changes nothing. */
export const giveUpEmailChange = async (
  { database, clock }: Pick<EmailChangeServer, 'database' | 'clock'>,
  caller: Pick<ProvingCaller, 'userId' | 'sessionId'>,
): Promise<void> => {
  const { userId } = caller;
  await atomicallyOn(database)(async (transaction) => {
    await holdOwnSessions(transaction, caller);
    await holdOwnRow(transaction, userId);
    const gone = await transaction
      .deleteFrom('email_changes')
      .where('user_id', '=', userId)
      .returning('user_id')
      .executeTakeFirst();
    if (gone === undefined) return;
    await recordServerAudit(transaction, clock, {
      actorUserId: userId,
      action: 'account.email_change_given_up',
      targetUserId: userId,
    });
  });
};

/** The browser a link is opened in, where somebody is signed in to it. */
export type OpenedIn = Pick<ProvingCaller, 'userId' | 'sessionId'> | undefined;

interface OpenChange {
  readonly userId: string;
  /** The session of the person's own it is opened in. */
  readonly sessionId: string;
  readonly address: string;
  /** The account as it still is. */
  readonly account: SignInAccount;
}

/**
 * The change a token opens now, every rule asked of it again, or the one refusal. Reads; spends nothing. Whose browser it is
 * comes before every other rule: anybody else learns that the link is one, and nothing of what became of it.
 */
const opened = async (
  dependencies: EmailChangeServer,
  executor: Executor,
  digest: string,
  browser: OpenedIn,
): Promise<OpenChange> => {
  const change = await executor
    .selectFrom('email_changes')
    .innerJoin('sessions', 'sessions.id', 'email_changes.session_id')
    .innerJoin('users', 'users.id', 'email_changes.user_id')
    .select(['email_changes.user_id', 'email_changes.email'])
    .where('email_changes.token_digest', '=', digest)
    .where('users.suspended_at', 'is', null)
    .where('email_changes.expires_at', '>', dependencies.clock.now())
    .where('sessions.expires_at', '>', SESSION_CLOCK.now())
    .executeTakeFirst();
  if (change === undefined) throw notFound();
  const { user_id: userId, email: address } = change;
  if (browser?.userId !== userId || !(await isOwnSession(executor, browser))) throw sessionNeeded();
  const account = await signInAccount(executor, userId);
  if (
    account === undefined ||
    (await refusalOf(executor, userId, account, dependencies)) !== undefined ||
    !(await domainAllowed(executor, address))
  )
    throw notFound();
  const taken = await executor
    .selectFrom('users')
    .select('id')
    .where('email', '=', address)
    .executeTakeFirst();
  if (taken !== undefined) throw notFound();
  return { userId, sessionId: browser.sessionId, address, account };
};

/** Whether the address is what the person signs in by: a letter to it opens the account, or its password does. */
const signsInBy = (account: SignInAccount, server: SignInServer): boolean => {
  // As the account will stand: the link that changes the address proves it.
  const { password, mailedLink } = waysIn({ ...account, email_verified: true }, server);
  return password || mailedLink;
};

/** What the link's page shows its person before anything is done: both addresses, and what the new one will be for. */
export const previewEmailChange = async (
  dependencies: EmailChangeServer,
  token: string,
  browser: OpenedIn,
  client: Network,
): Promise<EmailChangePreview> => {
  await countedTry(dependencies, client);
  const { address, account } = await opened(
    dependencies,
    dependencies.database,
    await tokenDigest(token),
    browser,
  );
  return {
    email: address,
    currentEmail: account.email,
    signsIn: signsInBy(account, dependencies.server),
  };
};

/** Does the change the token was sent for, once. */
export const confirmEmailChange = async (
  dependencies: EmailChangeServer,
  token: string,
  browser: OpenedIn,
  client: Network,
): Promise<void> => {
  const { database, clock, appUrl, resets } = dependencies;
  await countedTry(dependencies, client);
  const digest = await tokenDigest(token);
  const { userId, sessionId } = await opened(dependencies, database, digest, browser);
  // The trail names the session it was done in.
  noteSession(sessionId);

  const done = await atomicallyOn(database)(async (transaction) => {
    await holdForNewPassword(transaction, userId, sessionId);
    // Everything again, now that nothing of it can change: the session too, which may have ended meanwhile.
    const { address, account } = await opened(dependencies, transaction, digest, browser);
    await transaction
      .updateTable('users')
      .set({
        email: address,
        email_verified: true,
        // It is of the address, and no letter to this one has signed anybody in.
        email_sign_in_at: null,
        updated_at: clock.now(),
      })
      .where('id', '=', userId)
      .execute();
    await transaction
      .deleteFrom('admin_email_verification')
      .where('user_id', '=', userId)
      .execute();
    const ended = await endWhatItOpened(
      transaction,
      { id: userId, email: account.email },
      sessionId,
    );
    await recordServerAudit(transaction, clock, {
      actorUserId: userId,
      action: 'account.email_changed',
      targetUserId: userId,
    });
    return {
      ended,
      old: account.email,
      address,
      locale: await personsLocale(transaction, userId),
    };
  }).catch((error: unknown) => {
    // Another account took the address at the same moment, and its index decided.
    throw takenMeanwhile(error) === 'address' ? notFound() : error;
  });

  // `resets` is present: without it the change was refused above.
  await resets?.sessionsEnded(done.ended);
  resets?.outbox.post(changedAddressLetter(done.old, done.locale, done.address, appUrl), PURPOSE);
};
