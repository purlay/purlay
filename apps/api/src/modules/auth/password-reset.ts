/**
 * Choosing a new password by a mailed link (D-363, which amends D-179 §4): what is decided before a link
 * is made and before it is spent. The library's own reset is closed (`better-auth.ts`): it keeps its token
 * unhashed, carries it in a path and has no preview. This is the sign-in link's shape (`magic-link.ts`),
 * for the one thing a link must not do there — open a session.
 *
 * - **The same answer whatever the address** (§2): asking is answered `202` by the caller whatever this
 *   decides, in the same time, since only what is the same for every address is done before the answer;
 *   showing or spending a link that does not open is one refusal — `PASSWORD_RESET_NOT_FOUND`.
 * - **Who is sent a letter.** An account that has a password (a `credential` row holding a hash), whose address
 *   was verified, that is not erased or suspended, while password sign-in is on (D-239). Nobody else, and
 *   nothing to say so: no reset ever makes a password (D-179 §3).
 * - **The token** is 256 bits from the platform's generator, kept as its SHA-256 digest, with the account's id
 *   as its value; one live link per account (a new request deletes the older ones under the account's row lock),
 *   spent once by the delete that returns it.
 * - **Counts, in the database** (`counters.ts`): twenty requests an hour from a client, five letters an hour for
 *   an address from one client, ten for it from every client; the address is counted *with* the client, as in
 *   `magic-link.ts`, so a stranger spends the stranger's own five. Showing and spending are counted per client
 *   too, sixty in fifteen minutes, and answer `429` with `Retry-After`.
 * - **Spending** holds the password to the policy before the token is touched, then, in one transaction,
 *   spends the token, writes the credential as the library reads it, ends every session of the account and
 *   leaves a row on the server's trail. It opens no session and turns two-step verification off for nobody:
 *   a mailbox is one factor (§7). The sockets of the sessions it ended are told once it has committed (D-85).
 */
import { hashPassword } from 'better-auth/crypto';
import type { Executor } from '@purlay/db';
import {
  normalisedMailbox,
  PASSWORD_RESET_TTL_MINUTES,
  passwordProblem,
  type PasswordResetPreview,
  type PasswordResetRequest,
} from '@purlay/types';
import { HOUR_MS, type Clock } from '../../platform/clock';
import { limitKeyFor } from '../../platform/client-key';
import { AppError } from '../../platform/errors';
import type { Logger } from '../../platform/logging';
import { randomToken, tokenDigest } from '../../platform/tokens';
import { atomicallyOn } from '../../platform/transactions';
import { recordServerAudit } from '../audit/server-audit';
import { counted } from './counters';
import { holdSessionsOf } from './person-locks';
import type { PasswordResets } from './better-auth';
import { changedLetter, resetLetter, type ResetLocale } from './password-reset-letters';

/** How many letters an address may be sent in an hour at one client's asking. */
export const PASSWORD_RESETS_PER_ADDRESS_AND_CLIENT = 5;
/** How many letters an address may be sent in an hour, whichever clients ask. */
export const PASSWORD_RESETS_PER_ADDRESS = 10;
/** How many links one client may ask for in an hour, whatever the addresses. */
export const PASSWORD_RESET_REQUESTS_PER_HOUR = 20;
/** How many times a client may show or spend a link in a window. */
export const PASSWORD_RESET_TRIES_PER_CLIENT = 60;
/** The window of those tries. */
const PASSWORD_RESET_TRIES_WINDOW_MS = 15 * 60 * 1000;

export const TOKEN_PREFIX = 'purlay-password-reset:';

/** What a counter of ours is kept under in `rate_limits`: a purpose and a digest, never an address. */
const counterKey = async (what: 'address' | 'client' | 'tries', value: string): Promise<string> =>
  `purlay:password-reset:${what}:${await tokenDigest(value)}`;

/**
 * The counter of an address's letters, which an erasure deletes with the rest of the person — and the
 * prefix of its counters from each client, which it deletes by.
 */
export const resetAddressCounterKey = async (email: string): Promise<string> =>
  await counterKey('address', email);

/** Where a link is kept: the prefix and the token's SHA-256, base64url without padding. */
const storedIdentifier = async (token: string): Promise<string> =>
  `${TOKEN_PREFIX}${Buffer.from(await tokenDigest(token), 'hex').toString('base64url')}`;

const notFound = (): AppError =>
  new AppError({
    code: 'PASSWORD_RESET_NOT_FOUND',
    message: 'That password-reset link does not open any more. Ask for another.',
  });

interface Owner {
  readonly id: string;
  readonly email: string;
  readonly name: string;
  readonly locale: ResetLocale;
}

/**
 * The account a link may be made for or spent on, read now — asked again when a link is shown and spent,
 * since the account can change in between. Nothing here says why an account is not one.
 */
const ownerOf = async (
  executor: Executor,
  by: { readonly email: string } | { readonly id: string },
  forUpdate = false,
): Promise<Owner | undefined> => {
  let query = executor
    .selectFrom('users')
    .innerJoin('accounts', 'accounts.user_id', 'users.id')
    .select(['users.id', 'users.email', 'users.display_name', 'users.locale'])
    .where('accounts.provider_id', '=', 'credential')
    .where('accounts.password', 'is not', null)
    .where('users.email_verified', '=', true)
    .where('users.deleted_at', 'is', null)
    .where('users.suspended_at', 'is', null);
  query =
    'email' in by ? query.where('users.email', '=', by.email) : query.where('users.id', '=', by.id);
  const row = await (forUpdate ? query.forUpdate('users') : query).executeTakeFirst();
  if (row === undefined) return undefined;
  return {
    id: row.id,
    email: row.email,
    name: row.display_name,
    locale: row.locale === 'tr' ? 'tr' : 'en',
  };
};

export interface PasswordResetDependencies {
  readonly database: Executor;
  readonly clock: Clock;
  readonly log: Logger;
  readonly appUrl: string;
  /** The reset's seams; absent where the server has no relay to mail a link through (D-363 §2). */
  readonly resets: PasswordResets | undefined;
  /** Where what a request comes to is left, to run after its answer (`platform/after-answer.ts`). */
  readonly later: (work: () => Promise<void>) => void;
}

/** One reset link for `owner`, replacing the older: under the account's row lock, so two at once leave one. */
const issue = async (
  { database, clock, appUrl, resets }: PasswordResetDependencies,
  address: string,
  locale: ResetLocale,
): Promise<void> => {
  if (!resets?.passwordsOn) return;
  const token = randomToken();
  const identifier = await storedIdentifier(token);
  const now = clock.now();
  const owner = await atomicallyOn(database)(async (transaction) => {
    // Locked, then read: a second request for the account waits for this one's rows, and replaces them.
    const found = await ownerOf(transaction, { email: address }, true);
    if (found === undefined) return undefined;
    await transaction
      .deleteFrom('verifications')
      .where('identifier', 'like', `${TOKEN_PREFIX}%`)
      .where('value', '=', found.id)
      .execute();
    await transaction
      .insertInto('verifications')
      .values({
        identifier,
        value: found.id,
        expires_at: new Date(now.getTime() + PASSWORD_RESET_TTL_MINUTES * 60_000),
      })
      .execute();
    return found;
  });
  if (owner === undefined) return;
  // After the commit, so a letter is never sent for a link that was not kept.
  resets.outbox.post(
    resetLetter(owner.email, locale, `${appUrl}/sign-in/reset#${token}`),
    'password-reset',
  );
};

/**
 * A link to the address, if one may be sent: counted, answered, and only then decided and made. Returns
 * nothing either way, so its caller's answer cannot say which it was — neither in what it says nor in how
 * long it takes; past any limit nothing is made or sent, and the log says so without the address.
 */
export const requestPasswordReset = async (
  dependencies: PasswordResetDependencies,
  input: PasswordResetRequest,
  client: string,
): Promise<void> => {
  const { database, clock, log, resets, later } = dependencies;
  if (resets === undefined) {
    throw new AppError({
      code: 'PASSWORD_RESET_UNAVAILABLE',
      message: 'This server cannot send a link to choose a new password.',
    });
  }
  const email = normalisedMailbox(input.email);
  if (email === undefined) {
    throw new AppError({
      code: 'VALIDATION_FAILED',
      message: 'That is not an email address.',
      details: { fields: { email: 'is not an email address' } },
    });
  }
  const now = clock.now();
  if (
    (await counted(database, await counterKey('client', client), now, HOUR_MS)).count >
    PASSWORD_RESET_REQUESTS_PER_HOUR
  ) {
    log.warn('password reset refused: the client has asked for its links for the hour');
    return;
  }
  // Every request for an address counts, whatever it comes to; first from this client, so a stranger's
  // asking spends the stranger's count, then from every client (D-231 §2).
  const addressKey = await resetAddressCounterKey(email);
  if (
    (await counted(database, `${addressKey}:client:${await tokenDigest(client)}`, now, HOUR_MS))
      .count > PASSWORD_RESETS_PER_ADDRESS_AND_CLIENT
  ) {
    log.warn('password reset refused: the address has had its links from this client for the hour');
    return;
  }
  if ((await counted(database, addressKey, now, HOUR_MS)).count > PASSWORD_RESETS_PER_ADDRESS) {
    log.warn('password reset refused: the address has had its links for the hour');
    return;
  }
  later(async () => {
    await issue(dependencies, email, input.locale);
  });
};

/** A show or a spend, counted for its client: past the window's sixty it is `429` with the wait. */
const countedTry = async (
  { database, clock, log }: PasswordResetDependencies,
  client: string,
): Promise<void> => {
  const now = clock.now();
  const attempt = await counted(
    database,
    await counterKey('tries', limitKeyFor(client)),
    now,
    PASSWORD_RESET_TRIES_WINDOW_MS,
  );
  if (attempt.count <= PASSWORD_RESET_TRIES_PER_CLIENT) return;
  log.warn('password reset refused: the client has tried its links for the window');
  throw new AppError(
    { code: 'RATE_LIMITED', message: 'Too many tries. Wait a little and try again.' },
    {
      retryAfterSeconds: Math.max(1, Math.ceil((attempt.closes - now.getTime()) / 1000)),
    },
  );
};

/** The account a link stands for, or the one refusal; nothing is spent. */
const linked = async (
  { database, clock, resets }: PasswordResetDependencies,
  token: string,
): Promise<Owner> => {
  if (!resets?.passwordsOn) throw notFound();
  const row = await database
    .selectFrom('verifications')
    .select('value')
    .where('identifier', '=', await storedIdentifier(token))
    .where('expires_at', '>', clock.now())
    .executeTakeFirst();
  const owner = row === undefined ? undefined : await ownerOf(database, { id: row.value });
  if (owner === undefined) throw notFound();
  return owner;
};

/**
 * The address a link was made for, for the page to show before a password is chosen (D-363 §5). Reads;
 * spends nothing, so a mail scanner that opens the page changes nothing.
 */
export const previewPasswordReset = async (
  dependencies: PasswordResetDependencies,
  token: string,
  client: string,
): Promise<PasswordResetPreview> => {
  await countedTry(dependencies, client);
  return { email: (await linked(dependencies, token)).email };
};

/**
 * The link spent with the password chosen. The policy is weighed first, so a weak password costs the person
 * nothing and the page can say which rule; then one transaction spends the token, writes the credential, ends
 * the account's sessions and leaves the trail's row. Nothing is returned: no session is opened (D-363 §7).
 */
export const consumePasswordReset = async (
  dependencies: PasswordResetDependencies,
  input: { readonly token: string; readonly password: string },
  client: string,
): Promise<void> => {
  const { database, clock, resets } = dependencies;
  await countedTry(dependencies, client);
  const owner = await linked(dependencies, input.token);
  const problem = passwordProblem(input.password, { email: owner.email, name: owner.name });
  if (problem !== undefined) {
    throw new AppError({
      code: 'PASSWORD_REJECTED',
      message: 'Choose another password.',
      details: { reason: problem },
    });
  }
  const hash = await hashPassword(input.password);
  const identifier = await storedIdentifier(input.token);
  const ended = await atomicallyOn(database)(async (transaction) => {
    // The sessions it ends, then the account, as a request for a link takes it, then the token (`person-locks.ts`).
    await holdSessionsOf(transaction, owner.id);
    const current = await ownerOf(transaction, { id: owner.id }, true);
    const spent = await transaction
      .deleteFrom('verifications')
      .where('identifier', '=', identifier)
      .where('expires_at', '>', clock.now())
      .returning('id')
      .executeTakeFirst();
    if (current === undefined || spent === undefined) throw notFound();
    await transaction
      .updateTable('accounts')
      .set({ password: hash, updated_at: clock.now() })
      .where('user_id', '=', owner.id)
      .where('provider_id', '=', 'credential')
      .execute();
    const sessions = await transaction
      .deleteFrom('sessions')
      .where('user_id', '=', owner.id)
      .returning('id')
      .execute();
    await recordServerAudit(transaction, clock, {
      actorUserId: owner.id,
      action: 'server.password_reset_by_mail',
      targetUserId: owner.id,
    });
    return sessions.map((session) => session.id);
  });
  // `resets` is present: a link was found. After the commit, never thrown: the reset is already written.
  await resets?.sessionsEnded(ended);
  resets?.outbox.post(
    changedLetter(owner.email, owner.locale, dependencies.appUrl),
    'password-reset',
  );
};
