/**
 * Two-step verification around the sign-in library (D-236, D-504): the plugin as Purlay sets it, asked after a mailed
 * link as after a password; and what the library does not do on an open session — a code weighed beside the password
 * before the step is turned off or its backup codes are made again, the wrong ones counted, nothing begun again over
 * a step that is on, and the person told.
 *
 * `better-auth.ts` calls the guard from its hooks, in the order of its methods: `count` before anything is weighed,
 * `weigh` inside the change's transaction, `answered` and `spend` after the library's answer, `settle` once all of it
 * is committed. What one request learnt is on its round, never here.
 */
import { APIError, isAPIError } from 'better-auth/api';
import { twoFactor } from 'better-auth/plugins/two-factor';
import {
  TWO_FACTOR_CHALLENGE_MINUTES,
  TWO_FACTOR_FAILURES_BEFORE_LOCK,
  TWO_FACTOR_LOCK_MINUTES,
} from '@purlay/types';
import type { Executor } from '@purlay/db';
import type { Clock } from '../../platform/clock';
import type { Logger } from '../../platform/logging';
import type { MailMessage, Outbox } from '../../platform/mail';
import {
  BEGIN_SECOND_STEP,
  SECOND_STEP_CHANGES,
  type NativeAuthenticationRound,
} from './authentication-evidence-native';
import { nobody, type Caller } from './caller';
import { giveBack, type Attempt } from './password-attempts';
import { fieldOf } from './request-field';
import {
  countCodeAttempt,
  weighedUnderLock,
  type LibrarySecret,
  type RightCode,
} from './second-step-code';
import { accountLetter, decisionStands, type AccountDecision } from './account-letters';
import { identityLinkedLetter, identityRemovedLetter } from './identity-letters';
import { secondStepLetter, type SecondStepChange } from './second-step-letters';
import type { SignInLocale } from './sign-in-letters';
import { SESSION_CLOCK } from './sessions';
import type { RemovableProvider } from './ways-in';

/** The two routes that take a code: at sign-in, and the first of them to turn the step on. */
export const VERIFY_CODE = '/two-factor/verify-totp';
export const VERIFY_BACKUP_CODE = '/two-factor/verify-backup-code';

/** What the library answers a wrong code with, and the guard with it: a guess, counted. */
const WRONG_CODES: ReadonlySet<string> = new Set(['INVALID_CODE', 'INVALID_BACKUP_CODE']);

/** A code that turns nothing off and makes nothing new, in the library's shape and by its name for one. */
const wrongCode = (): APIError =>
  new APIError('BAD_REQUEST', {
    code: 'INVALID_CODE',
    message: 'That code is wrong, or it was used already.',
  });

/** The library's own refusal to begin a step that is on, by Purlay's reading of what is on. */
const alreadyOn = (): APIError =>
  new APIError('BAD_REQUEST', {
    code: 'TOTP_ALREADY_ENABLED',
    message: 'Two-step verification is already on.',
  });

/**
 * The library's plugin for an account with a password (D-236): a code from an authenticator app, or a backup code. It
 * asks of its own password routes alone; what it does there — the session undone, the challenge made — is the same for
 * the route that spends a mailed link, which is added here.
 */
export const twoFactorPlugin = (
  issuer: string,
  linkSpendPath: string,
): ReturnType<typeof twoFactor> => {
  const plugin = twoFactor({
    issuer,
    schema: {
      user: { fields: { twoFactorEnabled: 'two_factor_enabled' } },
      twoFactor: {
        modelName: 'two_factors',
        fields: {
          userId: 'user_id',
          backupCodes: 'backup_codes',
          failedVerificationCount: 'failed_verification_count',
          lockedUntil: 'locked_until',
        },
      },
    },
    // Sealed under the server's derived secret, as the key is: a copy of the table spends no code.
    backupCodeOptions: { storeBackupCodes: 'encrypted' },
    // The library's own numbers, said here so a change of its defaults is not a change of ours: ten wrong
    // codes in a row at sign-in, across challenges, lock the second step for fifteen minutes.
    accountLockout: {
      enabled: true,
      maxFailedAttempts: TWO_FACTOR_FAILURES_BEFORE_LOCK,
      durationSeconds: TWO_FACTOR_LOCK_MINUTES * 60,
    },
    twoFactorCookieMaxAge: TWO_FACTOR_CHALLENGE_MINUTES * 60,
  });
  return {
    ...plugin,
    hooks: {
      after: plugin.hooks.after.map((asks) => ({
        ...asks,
        matcher: (context) => context.path === linkSpendPath || asks.matcher(context),
      })),
    },
  };
};

/** What one request through the library learnt of the second step. */
export interface SecondStepRound extends NativeAuthenticationRound {
  /** A password weighed in this request, counted until it proves not to have been a wrong guess. */
  attempt?: Attempt | undefined;
  /** Who asks for a change of the second step, read before its transaction is open. */
  changing?: string | undefined;
  /** A code weighed on an open session: counted, and given back after the answer unless it was wrong. */
  code?: { readonly userId: string; readonly attempt: Attempt; wrong: boolean } | undefined;
  /** The change of the second step a right code allows, and the app's period that code was of. */
  secondStep?:
    | {
        readonly userId: string;
        readonly change: 'off' | 'new-codes';
        readonly counter: number | undefined;
      }
    | undefined;
}

/** A request as the library's hook sees it. */
interface HookedRequest {
  readonly path: string;
  readonly body?: unknown;
}

interface SecondStepDependencies {
  readonly database: Executor;
  readonly clock: Clock;
  readonly log: Pick<Logger, 'error'>;
  readonly mailer: Outbox | undefined;
  readonly baseUrl: string;
  /** What the single sign-on button is called here; unset, its default in the person's language. */
  readonly oidc: { readonly name?: string | undefined } | undefined;
  /** Where the request's own statements go: the transaction its change is made in, while one is open. */
  readonly executor: () => Executor;
  /** What the library seals its rows with. */
  readonly secret: () => Promise<LibrarySecret>;
}

export interface SecondStepGuard {
  readonly count: (
    round: SecondStepRound | undefined,
    request: HookedRequest,
    readCaller: () => Promise<Caller | undefined>,
  ) => Promise<void>;
  readonly weigh: (round: SecondStepRound | undefined, request: HookedRequest) => Promise<void>;
  readonly answered: (round: SecondStepRound | undefined, returned: unknown) => void;
  readonly spend: (round: SecondStepRound | undefined, returned: unknown) => Promise<void>;
  readonly settle: (round: SecondStepRound, ok: boolean) => Promise<void>;
  readonly tell: (userId: string, change: SecondStepChange) => Promise<void>;
  /** The same for a provider the person removed (D-507). */
  readonly tellRemoved: (userId: string, provider: RemovableProvider) => Promise<void>;
  /** The same for what an administrator decided about the account (D-560). */
  readonly tellDecision: (userId: string, decision: AccountDecision) => Promise<void>;
}

/** The recipient's account as a letter is about to be made. */
interface AccountNow {
  readonly admission_state: string;
  readonly is_server_admin: boolean;
  readonly suspended_at: Date | null;
}

/** What a request that was answered well did to the second step of the person who sent it. */
const changeMade = (
  round: SecondStepRound,
): { readonly userId: string; readonly change: SecondStepChange } | undefined => {
  if (round.secondStep !== undefined) return round.secondStep;
  const code = round.nativeMfa;
  return code?.method === 'totp' && code.retainedSessionId !== undefined && !code.wasOn
    ? { userId: code.userId, change: 'on' }
    : undefined;
};

export const secondStepGuard = (deps: SecondStepDependencies): SecondStepGuard => {
  const { database, clock, log, mailer } = deps;

  /** Whether an account's second step is on, read outside the request's own transaction. */
  const isOn = async (userId: string): Promise<boolean> =>
    (await database
      .selectFrom('users')
      .select('id')
      .where('id', '=', userId)
      .where('two_factor_enabled', '=', true)
      .executeTakeFirst()) !== undefined;

  /**
   * Before a code is weighed on an open session of an account with the step on: counted for the account, refused with
   * `429` and `Retry-After` past the allowance. Turning the step off and new backup codes ask for one; the sign-in's
   * own two routes take one with a session as well. A sign-in's code has no session, and the library's lock is its own.
   *
   * What needs a connection of its own is read here, while no transaction is open: a request holds one at a time.
   */
  const count: SecondStepGuard['count'] = async (round, { path, body }, readCaller) => {
    const changes = SECOND_STEP_CHANGES.has(path);
    const forItsHolder = changes || path === BEGIN_SECOND_STEP;
    if (round === undefined) return;
    if (!forItsHolder && path !== VERIFY_CODE && path !== VERIFY_BACKUP_CODE) return;
    const userId = (await readCaller())?.userId;
    if (userId === undefined) {
      if (forItsHolder) throw nobody();
      return;
    }
    if (forItsHolder) round.changing = userId;
    if (path === BEGIN_SECOND_STEP || !(await isOn(userId))) return;
    // None sent is no guess: refused, and nothing counted.
    if (changes && (fieldOf(body, 'code') ?? '') === '') throw wrongCode();
    const attempt = await countCodeAttempt(database, clock, userId);
    if ('retryAfterSeconds' in attempt) {
      throw new APIError(
        'TOO_MANY_REQUESTS',
        { code: 'RATE_LIMITED', message: 'Too many wrong codes. Wait, then try again.' },
        { 'Retry-After': String(attempt.retryAfterSeconds) },
      );
    }
    round.code = { userId, attempt, wrong: false };
  };

  /** The code a body holds, weighed against the locked row; `undefined` for one that is not right. */
  const rightCode = async (userId: string, body: unknown): Promise<RightCode | undefined> =>
    await weighedUnderLock(
      { executor: deps.executor(), secret: deps.secret, log },
      userId,
      fieldOf(body, 'code'),
      SESSION_CLOCK.now(),
    );

  /** Whether the step is on, read under the person's row lock, which every change of the step takes first. */
  const isOnUnderLock = async (userId: string): Promise<boolean> =>
    (
      await deps
        .executor()
        .selectFrom('users')
        .select('two_factor_enabled')
        .where('id', '=', userId)
        .forNoKeyUpdate()
        .executeTakeFirst()
    )?.two_factor_enabled === true;

  /** A refusal thrown before the library acts reaches no hook after, so a wrong guess is said here. */
  const refusedCode = (round: SecondStepRound): APIError => {
    if (round.code !== undefined) round.code.wrong = true;
    return wrongCode();
  };

  /**
   * What the second step asks of a request, decided under the locks of the person and their factor, in the
   * transaction the library then acts in, so what is so here is so until the request is through.
   *
   * - Begun while it is on, it is refused, whatever the factor's row says: a step that lost its row is an
   *   administrator's to turn off.
   * - Turning it off and new backup codes take the code beside the password, so one code allows one change. Turned
   *   on since the request came, the step asks for a code no request has counted yet: refused, to be sent again.
   *   The code is spent only with the change: a password that turns out wrong leaves it unused.
   */
  const weigh: SecondStepGuard['weigh'] = async (round, { path, body }) => {
    const userId = round?.changing;
    if (round === undefined || userId === undefined || !(await isOnUnderLock(userId))) return;
    const change = SECOND_STEP_CHANGES.get(path);
    if (change === undefined) throw alreadyOn();
    const right = round.code === undefined ? undefined : await rightCode(userId, body);
    if (right === undefined) throw refusedCode(round);
    round.secondStep = {
      userId,
      change,
      counter: right.kind === 'app' ? right.counter : undefined,
    };
  };

  /** The library's own refusal of a code: a wrong one stays counted. */
  const answered: SecondStepGuard['answered'] = (round, returned) => {
    if (round?.code === undefined || !isAPIError(returned)) return;
    const code = fieldOf(returned.body, 'code');
    if (typeof code === 'string' && WRONG_CODES.has(code)) round.code.wrong = true;
  };

  /** The app's code is used now, for new backup codes as for a sign-in; turned off, there is no row to say it on. */
  const spend: SecondStepGuard['spend'] = async (round, returned) => {
    const made = round?.secondStep;
    if (made?.counter === undefined || isAPIError(returned)) return;
    await deps
      .executor()
      .updateTable('two_factors')
      .set({ last_assurance_counter: made.counter })
      .where('user_id', '=', made.userId)
      .execute();
  };

  /**
   * Tells the person by a letter what changed about their sign-in, once that is committed: in their language, to an
   * address that was proven, and nothing where the server sends no mail. Never thrown: the change is made. `letter`
   * sees the account as it is just before sending, and may find that there is nothing to say any more.
   */
  const write = async (
    userId: string,
    letter: (to: string, locale: SignInLocale, account: AccountNow) => MailMessage | undefined,
    told = {
      purpose: 'second-step',
      failed: 'a change of how a person signs in could not be told by mail',
    },
  ): Promise<void> => {
    if (mailer === undefined) return;
    try {
      const person = await database
        .selectFrom('users')
        .select(['email', 'locale', 'admission_state', 'is_server_admin', 'suspended_at'])
        .where('id', '=', userId)
        .where('email_verified', '=', true)
        .where('deleted_at', 'is', null)
        .executeTakeFirst();
      if (person === undefined) return;
      const message = letter(person.email, person.locale === 'tr' ? 'tr' : 'en', person);
      if (message !== undefined) mailer.post(message, told.purpose);
    } catch (error) {
      log.error(told.failed, { err: error });
    }
  };

  const tell: SecondStepGuard['tell'] = async (userId, change) => {
    await write(userId, (to, locale) => secondStepLetter(to, locale, change, deps.baseUrl));
  };

  const tellRemoved: SecondStepGuard['tellRemoved'] = async (userId, provider) => {
    await write(userId, (to, locale) => identityRemovedLetter(to, locale, provider, deps.baseUrl));
  };

  /** After an answer: what was counted in it and was no wrong guess is given back, and a change made is told. */
  const settle: SecondStepGuard['settle'] = async (round, ok) => {
    // A password is settled by the hook after its route; one still here was never weighed: its code was refused first.
    const unspent = [
      ...(round.attempt === undefined ? [] : [round.attempt]),
      ...(round.code === undefined || round.code.wrong ? [] : [round.code.attempt]),
    ];
    try {
      for (const attempt of unspent) await giveBack(database, clock, attempt);
    } catch (error) {
      log.error('an attempt that was no wrong guess could not be given back', { err: error });
    }
    const made = ok ? changeMade(round) : undefined;
    if (made !== undefined) await tell(made.userId, made.change);
    const linked = ok ? round.linked : undefined;
    if (linked !== undefined) {
      await write(linked.userId, (to, locale) =>
        identityLinkedLetter(to, locale, { ...linked, oidcName: deps.oidc?.name }, deps.baseUrl),
      );
    }
  };

  /**
   * Read just before the letter is made: a denial and an approval committed one after the other must not arrive the other
   * way round, and a suspended person could not open what a letter offers (D-560).
   */
  const tellDecision: SecondStepGuard['tellDecision'] = async (userId, decision) => {
    await write(
      userId,
      (to, locale, account) =>
        account.suspended_at === null && decisionStands(decision, account)
          ? accountLetter(to, locale, decision, deps.baseUrl)
          : undefined,
      {
        purpose: 'account-decision',
        failed: 'an administrator’s decision could not be told by mail',
      },
    );
  };

  return { count, weigh, answered, spend, settle, tell, tellRemoved, tellDecision };
};
