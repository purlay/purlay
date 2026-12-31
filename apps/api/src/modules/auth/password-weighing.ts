/**
 * The password in a request to the sign-in library (D-179 §4): which of its routes weigh or set one, what is asked before
 * it is weighed, and what counts as a wrong guess after. `better-auth.ts` calls it from the library's hooks; the count is
 * `password-attempts.ts`, and the line is `password-turns.ts`.
 */
import { APIError, isAPIError } from 'better-auth/api';
import type { Executor } from '@purlay/db';
import {
  isMailbox,
  MANY_SIGNING_IN,
  PASSWORD_MAX_LENGTH,
  passwordProblem,
  type PasswordOwner,
} from '@purlay/types';
import type { Network } from '../../platform/client-key';
import type { Clock } from '../../platform/clock';
import { addressToWeigh } from './admission';
import { BEGIN_SECOND_STEP } from './authentication-evidence-native';
import { nobody, type Caller } from './caller';
import { countAttempt, spentAlready, type Attempt, type Throttled } from './password-attempts';
import { NO_TURN, type PasswordTurns, type Turn } from './password-turns';
import { fieldOf } from './request-field';

/**
 * The library's routes left open that weigh or set a password: an attempt at one is counted
 * (`password-attempts.ts`), a new one is held to the policy. The rest are closed (`CLOSED_PATHS`).
 */
export const SIGN_IN_WITH_PASSWORD = '/sign-in/email';
export const CHANGE_PASSWORD = '/change-password';
/** Two-step verification's routes (D-236), as the library's hooks see them named. */
export const DISABLE_TWO_FACTOR = '/two-factor/disable';
export const NEW_BACKUP_CODES = '/two-factor/generate-backup-codes';

/**
 * The routes that weigh the password of the person a session names: each attempt counted with the sign-in's
 * wrong guesses for the same address and client (D-179 §4, D-236).
 */
const SESSION_PASSWORD_PATHS: ReadonlySet<string> = new Set([
  CHANGE_PASSWORD,
  BEGIN_SECOND_STEP,
  DISABLE_TWO_FACTOR,
  NEW_BACKUP_CODES,
]);

/** What the library answers a wrong password with, on each route that weighs one: a guess, counted. */
const WRONG_GUESSES: ReadonlySet<string> = new Set([
  'INVALID_EMAIL_OR_PASSWORD',
  'INVALID_PASSWORD',
]);

/** Whether the library's answer says that the password was wrong. */
export const wasWrongGuess = (returned: unknown): boolean => {
  const code = isAPIError(returned) ? fieldOf(returned.body, 'code') : undefined;
  return typeof code === 'string' && WRONG_GUESSES.has(code);
};

/**
 * Whose password a request sets: the caller (a change), as their address and name — what the policy says a
 * password may not contain.
 */
const ownerSetting = async (
  database: Executor,
  { userId }: Caller,
): Promise<(PasswordOwner & { readonly id: string }) | undefined> => {
  const row = await database
    .selectFrom('users')
    .select(['id', 'email', 'display_name'])
    .where('id', '=', userId)
    .executeTakeFirst();
  return row === undefined ? undefined : { id: row.id, email: row.email, name: row.display_name };
};

/**
 * A new password the policy refuses (`passwordProblem`, D-179 §4), on the routes that set one. Its
 * length is the library's to refuse, by the same numbers (`minPasswordLength`, `maxPasswordLength`),
 * with its own codes; the rest is ours. Said to the account's own holder, so the reason is no secret.
 */
const refusedPassword = (password: unknown, owner: PasswordOwner): APIError | undefined => {
  if (typeof password !== 'string') return undefined;
  const problem = passwordProblem(password, owner);
  if (problem === undefined || problem === 'too-short' || problem === 'too-long') return undefined;
  return new APIError('BAD_REQUEST', {
    code: 'PASSWORD_TOO_WEAK',
    message: 'Choose another password: that one is too easy to guess.',
    reason: problem,
  });
};

const TOO_MANY_WRONG = 'Too many wrong passwords. Wait, then try again.';

/** A password that is not weighed now, in the library's shape. */
const tooManyRequests = (
  message: string,
  { retryAfterSeconds }: Throttled,
  why?: { readonly reason: typeof MANY_SIGNING_IN },
): APIError =>
  new APIError(
    'TOO_MANY_REQUESTS',
    { code: 'RATE_LIMITED', message, ...why },
    { 'Retry-After': String(retryAfterSeconds) },
  );

/** What one request knows of the password it carries. */
export interface WeighingRound {
  /** A password weighed in this request, counted until it proves not to have been a wrong guess. */
  attempt?: Attempt | undefined;
  /** Aborts when whoever sent the request hangs up. */
  signal?: AbortSignal | undefined;
  /** The turn a password is weighed in, held until the request's transaction is over. */
  turn?: Turn | undefined;
}

interface PasswordRequest {
  readonly path: string;
  readonly network: Network;
  readonly body: unknown;
  readonly round: WeighingRound | undefined;
  readonly readCaller: () => Promise<Caller | undefined>;
}

/** The request's body as the library is to read it, where that is not as it was sent. */
type ChangedBody = { readonly context: { readonly body: Record<string, unknown> } } | undefined;

/**
 * Before a route that weighs or sets a password (D-179 §4): a new one held to the policy, and an
 * attempt at the current one counted — refused with `429` and `Retry-After` past the throttle, before
 * the library hashes anything. Turning two-step verification on or off and new backup codes weigh the
 * session holder's password as a change does, and are counted with it (D-236). A change of password
 * always ends the person's other sessions: the
 * library's `revokeOtherSessions`, set here whatever the client sent. Only through a round
 * (`answer` and `passwordSignIn` in `better-auth.ts`), which carries the attempt to the hook after; outside one it refuses,
 * so nothing weighs a password uncounted.
 */
export const passwordWeighing =
  ({
    database,
    clock,
    turns,
  }: {
    readonly database: Executor;
    readonly clock: Clock;
    readonly turns: PasswordTurns;
  }): ((request: PasswordRequest) => Promise<ChangedBody>) =>
  async ({ path, network, body, round, readCaller }) => {
    if (path !== SIGN_IN_WITH_PASSWORD && !SESSION_PASSWORD_PATHS.has(path)) {
      return undefined;
    }
    let address: string;
    if (path === SIGN_IN_WITH_PASSWORD) {
      const email = fieldOf(body, 'email');
      const password = fieldOf(body, 'password');
      // Not a guess the library will weigh: its own refusal, before any hashing, and nothing counted.
      if (typeof email !== 'string' || typeof password !== 'string') return undefined;
      if (password.length > PASSWORD_MAX_LENGTH) return undefined;
      // As the library looks the account up.
      address = email.toLowerCase();
      // None at all: no account is looked up for it and nothing is counted. The library is handed no address, so its
      // refusal is its own for one that is none, whatever was sent.
      if (!isMailbox(address)) return { context: { body: { email: '' } } };
    } else {
      // A route for a session's holder alone: with none, nothing is weighed and the route is not reached.
      const caller = await readCaller();
      const owner = caller === undefined ? undefined : await ownerSetting(database, caller);
      if (owner === undefined) throw nobody();
      const refused = refusedPassword(fieldOf(body, 'newPassword'), owner);
      if (refused !== undefined) throw refused;
      address = owner.email;
    }
    if (round === undefined) {
      throw new APIError('INTERNAL_SERVER_ERROR', {
        message: 'A password is weighed only through the handler.',
      });
    }
    // Whoever has no attempt left is told so here, and takes no place in the line.
    const spent = await spentAlready(database, clock, address, network);
    if (spent !== undefined) throw tooManyRequests(TOO_MANY_WRONG, spent);
    const turn = await turns.take({ network, signal: round.signal });
    if ('retryAfterSeconds' in turn)
      throw tooManyRequests(NO_TURN, turn, { reason: MANY_SIGNING_IN });
    round.turn = turn;
    const attempt = await countAttempt(database, clock, address, network);
    if ('retryAfterSeconds' in attempt) throw tooManyRequests(TOO_MANY_WRONG, attempt);
    round.attempt = attempt;
    const sent = body as Readonly<Record<string, unknown>>;
    if (path === SIGN_IN_WITH_PASSWORD) {
      return {
        context: { body: { ...sent, email: await addressToWeigh(database, address) } },
      };
    }
    return path === CHANGE_PASSWORD
      ? { context: { body: { ...sent, revokeOtherSessions: false } } }
      : undefined;
  };
