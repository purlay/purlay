/**
 * What every way of choosing a password by a link or without the old one shares: a reset the person asks for (D-363), a
 * first password (D-481) and a link a server administrator sends (D-503). Where a token is kept, what counts a client's
 * tries, how the policy refuses and how a credential is written. What each may do for whom is its own file's to say.
 */
import { sql, type Executor, type Transaction } from '@purlay/db';
import { passwordProblem, type PasswordLinkLimitDetails } from '@purlay/types';
import type { Clock } from '../../platform/clock';
import { limitKeyFor } from '../../platform/client-key';
import { AppError } from '../../platform/errors';
import type { Logger } from '../../platform/logging';
import { tokenDigest } from '../../platform/tokens';
import { counted, type Count } from './counters';

/** How many times a client may show or spend a link in a window, whichever kind it is. */
export const PASSWORD_LINK_TRIES_PER_CLIENT = 60;
const TRIES_WINDOW_MS = 15 * 60 * 1000;

/** What a password reset is kept under in `verifications`, before the token's digest (D-363). */
export const RESET_LINK_PREFIX = 'purlay-password-reset:';

/**
 * What a letter that proves the mailbox before a first password is kept under in `verifications`, before the digest of its
 * token and the address together (D-540): with another address on the account it is no row at all.
 */
export const MAILBOX_PROOF_PREFIX = 'purlay-first-password:';

/** What an administrator's link is kept under in `verifications`, before the token's digest (D-503). */
export const ADMINISTRATOR_LINK_PREFIX = 'purlay-password-link:';

/** The counters of links made: by an administrator, and for an address. An erasure deletes both of the person's. */
export const linksMadeByKey = (userId: string): string => `purlay:password-link:maker:${userId}`;
export const linksForAddressKey = async (email: string): Promise<string> =>
  `purlay:password-link:address:${await tokenDigest(email.toLowerCase())}`;

/** Where a token is kept: the prefix of its kind and its SHA-256, base64url without padding. */
export const storedUnder = async (prefix: string, token: string): Promise<string> =>
  `${prefix}${Buffer.from(await tokenDigest(token), 'hex').toString('base64url')}`;

/** Past a limit: `429`, with how long the window it is counted in still lasts. */
export const tooMany = (
  count: Count,
  now: Date,
  message: string,
  details?: PasswordLinkLimitDetails,
): AppError =>
  new AppError(
    { code: 'RATE_LIMITED', message, ...(details === undefined ? {} : { details }) },
    { retryAfterSeconds: Math.max(1, Math.ceil((count.closes - now.getTime()) / 1000)) },
  );

/** A show or a spend, counted for its client: past the window's sixty it is `429` with the wait. */
export const countedTry = async (
  { database, clock, log }: { database: Executor; clock: Clock; log: Logger },
  client: string,
): Promise<void> => {
  const now = clock.now();
  const attempt = await counted(
    database,
    `purlay:password-reset:tries:${await tokenDigest(limitKeyFor(client))}`,
    now,
    TRIES_WINDOW_MS,
  );
  if (attempt.count <= PASSWORD_LINK_TRIES_PER_CLIENT) return;
  log.warn('password link refused: the client has tried its links for the window');
  throw tooMany(attempt, now, 'Too many tries. Wait a little and try again.');
};

/** Refuses a password the policy does, and says which rule (D-179 §4). */
export const requireAllowedPassword = (
  password: string,
  person: { readonly email: string; readonly name: string },
): void => {
  const problem = passwordProblem(password, { email: person.email, name: person.name });
  if (problem === undefined) return;
  throw new AppError({
    code: 'PASSWORD_REJECTED',
    message: 'Choose another password.',
    details: { reason: problem },
  });
};

/**
 * The account's password, whether it had one or not, as the library reads it. A credential row without a hash is not a
 * password: it is replaced, never left beside the new one. The person's row is held by the caller. The row gets a new id:
 * the library's change of a password writes to the id it read before, and `libraryPassword` refuses it there first
 * (`changes`, `new-password.ts`), since the hash it weighed is not the account's any more.
 */
export const writePassword = async (
  transaction: Transaction,
  clock: Clock,
  userId: string,
  hash: string,
): Promise<void> => {
  await transaction
    .deleteFrom('accounts')
    .where('user_id', '=', userId)
    .where('provider_id', '=', 'credential')
    .execute();
  await transaction
    .insertInto('accounts')
    .values({
      user_id: userId,
      account_id: userId,
      provider_id: 'credential',
      password: hash,
      created_at: clock.now(),
      updated_at: clock.now(),
    })
    .execute();
};

/** The person's open letters before a first password: gone. Their row is held by the caller. */
export const forgetMailboxProofs = async (
  transaction: Transaction,
  userId: string,
): Promise<void> => {
  await transaction
    .deleteFrom('verifications')
    .where('identifier', 'like', `${MAILBOX_PROOF_PREFIX}%`)
    .where('value', '=', userId)
    .execute();
};

/**
 * The sign-in letters sent to the person's address: they sign nobody in any more. Whatever ends the person's sessions
 * takes these with it, and an erasure too. The library keeps no address in `identifier` (`magic-link:<digest>`): it is
 * read out of the `value`'s JSON and compared whole, and a value that is not JSON is stepped over, never cast. Before
 * the person's row is held: whoever spends a letter holds it and then makes a session, which waits for that row.
 */
export const forgetSignInLetters = async (
  transaction: Transaction,
  userId: string,
): Promise<void> => {
  await sql`delete from verifications
    where identifier like 'magic-link:%'
      and case when pg_input_is_valid(value, 'jsonb')
               then lower((value::jsonb) ->> 'email') end
        = (select email from users where id = ${userId})`.execute(transaction);
};

/**
 * The administrators' links that are open for the person, by the account and by the address: gone. The person's row is
 * held by the caller, as whoever makes or spends one holds it. Somebody with no account yet goes by the address alone, and
 * has no row: whoever makes or spends a link holds the administrators' lock.
 */
export const forgetAdministratorLinks = async (
  transaction: Transaction,
  person: { readonly id: string | null; readonly email: string },
): Promise<void> => {
  await sql`delete from verifications
    where identifier like ${`${ADMINISTRATOR_LINK_PREFIX}%`}
      and case when pg_input_is_valid(value, 'jsonb')
               then (value::jsonb) ->> 'userId' = ${person.id}
                 or lower((value::jsonb) ->> 'email') = ${person.email.toLowerCase()} end`.execute(
    transaction,
  );
};

/**
 * The links an administrator made for others, open or not: gone with the role, so that none opens again when the role comes
 * back. Under the administrators' lock, which whoever makes, withdraws or uses one takes too.
 */
export const forgetLinksMadeBy = async (
  transaction: Transaction,
  administratorId: string,
): Promise<void> => {
  await sql`delete from verifications
    where identifier like ${`${ADMINISTRATOR_LINK_PREFIX}%`}
      and case when pg_input_is_valid(value, 'jsonb')
               then (value::jsonb) ->> 'issuedBy' = ${administratorId} end`.execute(transaction);
};
