/**
 * A server administrator makes a link by which a person chooses the password of their account, or gets one with it, lists the
 * open ones and withdraws one (D-503). The administrator never learns the password. Using a link is `password-link-use.ts`.
 *
 * - **The server decides how it travels**: mailed where it can send mail, and then never answered; otherwise answered this
 *   once, to be passed on, and then one for an account there is asks for a recent sign-in (D-517), since whoever holds it
 *   enters the account.
 * - **A new person has nothing yet**: the address is kept with the link and nowhere else until the link is used.
 * - **One open link for an address.** The administrators' lock puts two makers in turn, and the newer replaces the older.
 * - **Counted** in the database before anything is made: sixty an hour for an administrator, five for an address.
 */
import type { Executor, Transaction } from '@purlay/db';
import {
  messageId,
  normalisedMailbox,
  PASSWORD_LINK_TTL_HOURS,
  type PasswordLinkMade,
  type ServerPasswordLinkPage,
  type ServerPasswordLinkRequest,
  type ServerPasswordLinksQuery,
  type ServerPersonRequest,
} from '@purlay/types';
import { HOUR_MS, type Clock } from '../../platform/clock';
import { AppError } from '../../platform/errors';
import type { MailMessage, Outbox } from '../../platform/mail';
import { randomToken } from '../../platform/tokens';
import { atomicallyOn } from '../../platform/transactions';
import { recordServerAudit } from '../audit/server-audit';
import {
  ADMINISTRATOR_LINK_PREFIX,
  forgetAdministratorLinks,
  storedUnder,
  tooMany,
} from '../auth/chosen-password';
import { counted } from '../auth/counters';
import type { ServerAdminSession } from '../setup/setup';
import { lockServerAdministrator, lockServerAdministratorFor } from './changes';
import { passwordLinkLetter, personLinkLetter } from './password-link-letters';
import {
  addressesTaken,
  keptIn,
  linkAccounts,
  linksForAddressKey,
  linksMadeByKey,
  linkServer,
  openAmong,
  refusalOf,
  refusalOfPerson,
  type KeptLink,
  type LinkAccount,
  type LinkRow,
} from './password-link-rules';
import { requireRecentAdministrator } from './recent-sign-in';

/** How many links an administrator may make in an hour. */
export const PASSWORD_LINKS_PER_MAKER = 60;
/** How many links may be made for an address in an hour, by every administrator together. */
export const PASSWORD_LINKS_PER_ADDRESS = 5;

export interface PasswordLinkDependencies {
  readonly database: Executor;
  readonly clock: Clock;
  readonly appUrl: string;
  readonly passwordsOn: boolean;
  /** Where a letter goes; absent where the server cannot send mail. */
  readonly outbox: Outbox | undefined;
}

/** The account such a link may be made for now, or why it may not. */
const allowedAccount = async (
  executor: Executor,
  passwordsOn: boolean,
  userId: string,
  delivery: KeptLink['delivery'],
): Promise<LinkAccount> => {
  const account = (await linkAccounts(executor, [userId])).get(userId);
  if (account === undefined)
    throw new AppError({ code: 'USER_NOT_FOUND', message: 'No such account.' });
  const reason = refusalOf(account, await linkServer(executor, passwordsOn), delivery);
  if (reason !== undefined)
    throw new AppError({
      code: 'PASSWORD_LINK_REFUSED',
      message: 'No link to choose a password can be made for this account.',
      details: { reason },
    });
  return account;
};

/** Refuses an address that has an account, or whose person the server does not let in by such a link. */
const requireAllowedPerson = async (
  executor: Executor,
  passwordsOn: boolean,
  email: string,
  delivery: KeptLink['delivery'],
): Promise<void> => {
  if ((await addressesTaken(executor, [email])).size > 0)
    throw new AppError({
      code: 'EMAIL_TAKEN',
      message: 'An account has that address already. Send it a link to choose a password instead.',
    });
  const reason = refusalOfPerson(email, await linkServer(executor, passwordsOn), delivery);
  if (reason !== undefined)
    throw new AppError({
      code: 'PASSWORD_LINK_REFUSED',
      message: 'No link can be made for this address.',
      details: { reason },
    });
};

const countLink = async (
  { database, clock }: PasswordLinkDependencies,
  admin: ServerAdminSession,
  email: string,
): Promise<void> => {
  const now = clock.now();
  const made = await counted(database, linksMadeByKey(admin.userId), now, HOUR_MS);
  if (made.count > PASSWORD_LINKS_PER_MAKER)
    throw tooMany(made, now, 'You have made many links this hour. Wait a little.', {
      reason: 'links-by-maker',
    });
  const forAddress = await counted(database, await linksForAddressKey(email), now, HOUR_MS);
  if (forAddress.count > PASSWORD_LINKS_PER_ADDRESS)
    throw tooMany(
      forAddress,
      now,
      'Many links were made for this address this hour. Wait a little.',
      { reason: 'links-for-address' },
    );
};

/** Held against everything that ends or changes the account, before the one-time rows (`auth/person-locks.ts`). */
const holdAccount = async (transaction: Transaction, userId: string): Promise<void> => {
  await transaction.selectFrom('users').select('id').where('id', '=', userId).forUpdate().execute();
};

/** A link of a new token: where it is kept, and the page it opens with the token in the fragment. */
const newLink = async (appUrl: string): Promise<{ identifier: string; url: string }> => {
  const token = randomToken();
  return {
    identifier: await storedUnder(ADMINISTRATOR_LINK_PREFIX, token),
    url: `${appUrl}/sign-in/password#${token}`,
  };
};

/** Keeps the link in the place of an older one for the same address, and says when it ends. */
const keepLink = async (
  transaction: Transaction,
  clock: Clock,
  identifier: string,
  kept: KeptLink,
): Promise<string> => {
  const now = clock.now();
  const expires = new Date(now.getTime() + PASSWORD_LINK_TTL_HOURS * HOUR_MS);
  await forgetAdministratorLinks(transaction, { id: kept.userId, email: kept.email });
  await transaction
    .insertInto('verifications')
    .values({
      // An id of its time, so the list is newest first.
      id: messageId(now),
      identifier,
      value: JSON.stringify(kept),
      expires_at: expires,
    })
    .execute();
  return expires.toISOString();
};

/** The link on its way, after the commit, so none is sent that was not kept: by the letter, or in this one answer. */
const handedOver = (
  outbox: Outbox | undefined,
  letter: MailMessage,
  url: string,
  expiresAt: string,
): PasswordLinkMade => {
  if (outbox === undefined) return { delivery: 'copy', url, expiresAt };
  outbox.post(letter, 'password-link');
  return { delivery: 'mailed', expiresAt };
};

export const makePasswordLink = async (
  dependencies: PasswordLinkDependencies,
  admin: ServerAdminSession,
  userId: string,
  { locale }: ServerPasswordLinkRequest,
): Promise<PasswordLinkMade> => {
  const { database, clock, appUrl, passwordsOn, outbox } = dependencies;
  const delivery = outbox === undefined ? 'copied' : 'mailed';
  // Asked before anything is counted, and again under the locks.
  if (delivery === 'copied')
    await requireRecentAdministrator(database, admin, clock.now(), 'copyPasswordLink');
  const { email } = await allowedAccount(database, passwordsOn, userId, delivery);
  await countLink(dependencies, admin, email);
  const { identifier, url } = await newLink(appUrl);
  const { address, expiresAt } = await atomicallyOn(database)(async (transaction) => {
    if (delivery === 'copied')
      await lockServerAdministratorFor(transaction, admin, clock, 'copyPasswordLink');
    else await lockServerAdministrator(transaction, admin);
    await holdAccount(transaction, userId);
    const account = await allowedAccount(transaction, passwordsOn, userId, delivery);
    const ends = await keepLink(transaction, clock, identifier, {
      userId,
      email: account.email,
      issuedBy: admin.userId,
      delivery,
    });
    if (delivery === 'copied')
      await recordServerAudit(transaction, clock, {
        actorUserId: admin.userId,
        action: 'server.password_link_copied',
        targetUserId: userId,
      });
    else
      await recordServerAudit(transaction, clock, {
        actorUserId: admin.userId,
        action: 'server.password_link_mailed',
        targetUserId: userId,
      });
    return { address: account.email, expiresAt: ends };
  });
  return handedOver(outbox, passwordLinkLetter(address, locale, url), url, expiresAt);
};

/** Adds a person: nothing of them is made but the link, whose use makes their account. */
export const makePersonLink = async (
  dependencies: PasswordLinkDependencies,
  admin: ServerAdminSession,
  { email: typed, name, locale }: ServerPersonRequest,
): Promise<PasswordLinkMade> => {
  const { database, clock, appUrl, passwordsOn, outbox } = dependencies;
  const delivery = outbox === undefined ? 'copied' : 'mailed';
  const email = normalisedMailbox(typed);
  if (email === undefined)
    throw new AppError({
      code: 'VALIDATION_FAILED',
      message: 'The request did not match the contract.',
      details: { fields: { email: 'Is not an address a letter can be sent to.' } },
    });
  // Asked before anything is counted, and again under the lock.
  await requireAllowedPerson(database, passwordsOn, email, delivery);
  await countLink(dependencies, admin, email);
  const { identifier, url } = await newLink(appUrl);
  const expiresAt = await atomicallyOn(database)(async (transaction) => {
    await lockServerAdministrator(transaction, admin);
    await requireAllowedPerson(transaction, passwordsOn, email, delivery);
    const ends = await keepLink(transaction, clock, identifier, {
      userId: null,
      email,
      name: name?.trim() ?? null,
      locale,
      issuedBy: admin.userId,
      delivery,
    });
    await recordServerAudit(transaction, clock, {
      actorUserId: admin.userId,
      action: delivery === 'copied' ? 'server.person_link_copied' : 'server.person_link_mailed',
    });
    return ends;
  });
  return handedOver(outbox, personLinkLetter(email, locale, url), url, expiresAt);
};

/** How many rows are read at once while a page of open links is filled. */
const LINKS_READ = 100;

/** The links that still open, newest first. Never the link: only its digest is kept. */
export const listPasswordLinks = async (
  {
    database,
    clock,
    passwordsOn,
  }: Pick<PasswordLinkDependencies, 'database' | 'clock' | 'passwordsOn'>,
  _admin: ServerAdminSession,
  query: ServerPasswordLinksQuery,
): Promise<ServerPasswordLinkPage> => {
  const limit = query.limit ?? 50;
  const rowsAfter = async (after: string | undefined): Promise<readonly LinkRow[]> => {
    let statement = database
      .selectFrom('verifications')
      .select(['id', 'value', 'expires_at'])
      .where('identifier', 'like', `${ADMINISTRATOR_LINK_PREFIX}%`)
      .where('expires_at', '>', clock.now())
      .orderBy('id', 'desc')
      .limit(LINKS_READ);
    if (after !== undefined) statement = statement.where('id', '<', after);
    return await statement.execute();
  };
  const open = [];
  let rows = await rowsAfter(query.after);
  // One that no longer opens is not listed, so a page may need more rows than it shows.
  while (rows.length > 0 && open.length <= limit) {
    open.push(...(await openAmong(database, passwordsOn, rows)));
    rows = rows.length < LINKS_READ ? [] : await rowsAfter(rows.at(-1)?.id);
  }
  const data = open.slice(0, limit).map(({ id, expiresAt, kept, account, madeBy }) => ({
    id,
    email: kept.email,
    name: account === undefined ? kept.name : account.name,
    userId: kept.userId,
    madeBy,
    expiresAt: expiresAt.toISOString(),
  }));
  return { data, nextCursor: open.length > limit ? (data.at(-1)?.id ?? null) : null };
};

/** The link stops opening. One that is gone already is done already, and leaves nothing on the trail. */
export const withdrawPasswordLink = async (
  transaction: Transaction,
  clock: Clock,
  admin: ServerAdminSession,
  linkId: string,
): Promise<void> => {
  await lockServerAdministrator(transaction, admin);
  const link = transaction
    .selectFrom('verifications')
    .select('value')
    .where('id', '=', linkId)
    .where('identifier', 'like', `${ADMINISTRATOR_LINK_PREFIX}%`);
  const row = await link.executeTakeFirst();
  const kept = row === undefined ? undefined : keptIn(row.value);
  if (kept === undefined) return;
  // The account before its row: a reset holds the account when it comes to delete the same one.
  if (kept.userId !== null) await holdAccount(transaction, kept.userId);
  const withdrawn = await transaction
    .deleteFrom('verifications')
    .where('id', '=', linkId)
    .returning('id')
    .executeTakeFirst();
  if (withdrawn === undefined) return;
  await recordServerAudit(transaction, clock, {
    actorUserId: admin.userId,
    action: 'server.password_link_withdrawn',
    ...(kept.userId === null ? {} : { targetUserId: kept.userId }),
  });
};
