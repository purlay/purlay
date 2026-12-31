/**
 * A code of the second step weighed on an open session (D-504): beside the password, to turn two-step verification
 * off or to make new backup codes. The sign-in library weighs a code only as it signs somebody in, so this is ours,
 * over the library's own rows and under its own seal.
 *
 * - **Either kind of code**: the authenticator app's, of this period or the one beside it, or an unused backup code.
 * - **Once.** The app's code counts only past the last period that was used (`last_assurance_counter`), which a
 *   sign-in moves too; a backup code goes with the change it allowed, since both changes replace or delete them all.
 *   The caller holds the factor's row, so two requests with one code are weighed one after the other.
 * - **Counted** for the account, whichever clients send them: `TWO_FACTOR_CHANGE_FAILURES` wrong ones in a window, and
 *   then none is weighed until it closes. Apart from the sign-in's own lock, so whoever holds a session cannot use it
 *   to keep the person from signing in.
 */
import { base32 } from '@better-auth/utils/base32';
import { symmetricDecrypt, symmetricEncrypt } from 'better-auth/crypto';
import type { Executor } from '@purlay/db';
import { TWO_FACTOR_CHANGE_FAILURES, TWO_FACTOR_LOCK_MINUTES } from '@purlay/types';
import type { Clock } from '../../platform/clock';
import type { Logger } from '../../platform/logging';
import { counted, uncounted } from './counters';
import type { Attempt, Throttled } from './password-attempts';
import { matchingWorkspaceTotpCounter } from './workspace-totp';

const WINDOW_MS = TWO_FACTOR_LOCK_MINUTES * 60 * 1000;

/** The counter of an account's codes on an open session, which an erasure deletes with the rest of the person. */
export const secondStepAttemptsKey = (userId: string): string => `purlay:second-step:${userId}`;

/** One code about to be weighed, counted now; the caller gives it back unless it was wrong (`giveBack`). */
export const countCodeAttempt = async (
  database: Executor,
  clock: Clock,
  userId: string,
): Promise<Attempt | Throttled> => {
  const now = clock.now();
  const key = secondStepAttemptsKey(userId);
  const { count, closes } = await counted(database, key, now, WINDOW_MS);
  if (count <= TWO_FACTOR_CHANGE_FAILURES) return { keys: [key] };
  // Refused, not weighed: no guess was made, so nothing stays counted for it.
  await uncounted(database, key, now);
  return { retryAfterSeconds: Math.max(1, Math.ceil((closes - now.getTime()) / 1000)) };
};

/** What the library seals its rows with, as its context hands it over. */
export type LibrarySecret = Parameters<typeof symmetricDecrypt>[0]['key'];

/** What weighing a code needs: the transaction it is weighed in, the library's secret, and a log. */
export interface CodeWeighing {
  readonly executor: Executor;
  readonly secret: () => Promise<LibrarySecret>;
  readonly log: Pick<Logger, 'error'>;
}

/** The authenticator app's key, opened: an imported one is kept in base32, one the library made as it is. */
export const authenticatorKey = async (key: LibrarySecret, sealed: string): Promise<Uint8Array> => {
  const clear = await symmetricDecrypt({ key, data: sealed });
  return clear.startsWith('base32:')
    ? base32.decode(clear.slice(7).toUpperCase())
    : new TextEncoder().encode(clear);
};

/** An account's second step as its row holds it, read under the caller's lock. */
export interface SecondFactor {
  readonly secret: string;
  readonly backup_codes: string;
  readonly last_assurance_counter: string | number | bigint | null;
}

/** What a right code was: the app's, with the period it is of, or a backup code, with those left once it is used. */
export type RightCode =
  | { readonly kind: 'app'; readonly counter: number }
  | { readonly kind: 'backup'; readonly left: readonly unknown[] };

/**
 * Whether the app's code of a period counts as used: not past the last period that was, or of no period in reach. The
 * library reads the clock again after this, so a code it would take there could not be kept as used.
 */
export const isUsedPeriod = (
  last: SecondFactor['last_assurance_counter'],
  counter: number | null,
): boolean => counter === null || (last !== null && BigInt(counter) <= BigInt(last));

/** The unused backup codes as the row seals them: a JSON list under the library's seal. */
const keptBackupCodes = async (key: LibrarySecret, sealed: string): Promise<readonly unknown[]> => {
  const kept: unknown = JSON.parse(await symmetricDecrypt({ key, data: sealed }));
  if (!Array.isArray(kept)) throw new TypeError('the backup codes are no list');
  return kept as readonly unknown[];
};

/**
 * How many backup codes of an account are unused (#2533); `null` where its step is off, or where they cannot be opened.
 * The number leaves here and no code does. A plain read: what a sign-in spends at this moment is in the next one.
 */
export const backupCodesLeft = async (
  { executor, secret, log }: CodeWeighing,
  userId: string,
): Promise<number | null> => {
  const factor = await executor
    .selectFrom('two_factors')
    .innerJoin('users', 'users.id', 'two_factors.user_id')
    .select('two_factors.backup_codes')
    .where('two_factors.user_id', '=', userId)
    // Begun and never confirmed leaves a row with codes, and no step.
    .where('users.two_factor_enabled', '=', true)
    .executeTakeFirst();
  if (factor === undefined) return null;
  try {
    return (await keptBackupCodes(await secret(), factor.backup_codes)).length;
  } catch {
    // The log line says what happened, not the parser's text.
    log.error('backup codes could not be opened, so their number is not told');
    return null;
  }
};

/** Whether `code` is one the person may use now; `undefined` for a wrong, an expired or a used one. */
const weighedCode = async (
  key: LibrarySecret,
  factor: SecondFactor,
  code: string,
  now: Date,
): Promise<RightCode | undefined> => {
  const counter = await matchingWorkspaceTotpCounter(
    await authenticatorKey(key, factor.secret),
    code,
    now,
  );
  if (counter !== null) {
    return isUsedPeriod(factor.last_assurance_counter, counter)
      ? undefined
      : { kind: 'app', counter };
  }
  const kept = await keptBackupCodes(key, factor.backup_codes);
  return kept.includes(code)
    ? { kind: 'backup', left: kept.filter((each) => each !== code) }
    : undefined;
};

/**
 * The code a person sent, weighed against their factor's row, which stays held until the transaction ends; `undefined`
 * for one that is not right.
 */
export const weighedUnderLock = async (
  { executor, secret, log }: CodeWeighing,
  userId: string,
  code: unknown,
  now: Date,
): Promise<RightCode | undefined> => {
  const factor = await executor
    .selectFrom('two_factors')
    .select(['secret', 'backup_codes', 'last_assurance_counter'])
    .where('user_id', '=', userId)
    .forUpdate()
    .executeTakeFirst();
  if (factor === undefined || typeof code !== 'string') return undefined;
  try {
    return await weighedCode(await secret(), factor, code, now);
  } catch {
    // Sealed under another key (a rotated `ENCRYPTION_KEY`): no code is right, and an administrator is the way back.
    // The log line says what happened, not the parser's text.
    log.error('a second step could not be opened, so no code is right for it');
    return undefined;
  }
};

/** A right code is used now, for a change that leaves the factor as it is. Its row is held since it was weighed. */
export const spendCode = async (
  executor: Executor,
  secret: LibrarySecret,
  userId: string,
  right: RightCode,
): Promise<void> => {
  await executor
    .updateTable('two_factors')
    .set(
      right.kind === 'app'
        ? { last_assurance_counter: right.counter }
        : {
            // As the library writes them: a JSON list under its own seal.
            backup_codes: await symmetricEncrypt({ key: secret, data: JSON.stringify(right.left) }),
          },
    )
    .where('user_id', '=', userId)
    .execute();
};
