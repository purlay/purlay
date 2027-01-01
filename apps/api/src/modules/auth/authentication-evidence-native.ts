/** Capture evidence at genuine native authentication boundaries, including retained-session MFA. */
import { AsyncLocalStorage } from 'node:async_hooks';
import type { betterAuth } from 'better-auth';
import { isAPIError } from 'better-auth/api';
import {
  getCurrentAdapter,
  getCurrentDBAdapterAsyncLocalStorage,
  runWithTransaction,
  runWithAdapter,
  tryGetCurrentAuthEndpointContext,
} from '@better-auth/core/context';
import { isTransaction, type Executor } from '@purlay/db';
import { PASSKEY_SIGN_IN_ROUTE, type SessionAuthenticationMethod } from '@purlay/types';
import type { Clock } from '../../platform/clock';
import { heldTransaction } from './sign-up-transaction';
import { SESSION_CLOCK } from './sessions';
import { matchingWorkspaceTotpCounter } from './workspace-totp';
import {
  consumeSecondFactorPrimary,
  recordPrimaryAuthentication,
  rememberSecondFactorPrimary,
  retainUnknownAuthentication,
  waitingLinkOf,
  type FirstLink,
  type SecondStepPrimary,
} from './authentication-evidence';
import { challengeOver, nameTheWaitingPerson, type LinkMade } from './first-link';
import { noteWhomAnAddressFinds, type AddressRound } from './found-by-address';
import { rememberSignIn } from './last-sign-in';
import { holdLivePerson } from './person-locks';
import { fieldOf } from './request-field';
import { authenticatorKey, isUsedPeriod } from './second-step-code';

const PASSWORD = '/sign-in/email';
const TOTP = '/two-factor/verify-totp';
const RECOVERY = '/two-factor/verify-backup-code';
const nativeMfaPath = (path: string): boolean => path === TOTP || path === RECOVERY;

/** The ways in that ask for the second step (D-236, D-504), and what each proves by itself. */
const FIRST_STEPS: ReadonlyMap<string, 'password' | 'email_link'> = new Map([
  [PASSWORD, 'password'],
  ['/magic-link/verify', 'email_link'],
]);

/** The route that makes a key and backup codes, none of them asked for until a first code confirms the key. */
export const BEGIN_SECOND_STEP = '/two-factor/enable';

/** The changes of the second step that a code allows: weighed and made in one transaction (D-504). */
export const SECOND_STEP_CHANGES: ReadonlyMap<string, 'off' | 'new-codes'> = new Map([
  ['/two-factor/disable', 'off'],
  ['/two-factor/generate-backup-codes', 'new-codes'],
]);

/** The routes whose reads and writes are one transaction, with what the hooks around them read and write. */
const inOneTransaction = (path: string): boolean =>
  path === PASSWORD ||
  path === PASSKEY_SIGN_IN_ROUTE ||
  path === BEGIN_SECOND_STEP ||
  nativeMfaPath(path) ||
  SECOND_STEP_CHANGES.has(path);

interface PrimaryCapture {
  readonly userId: string;
  readonly proof: SecondStepPrimary;
}

interface MfaCapture {
  readonly userId: string;
  readonly retainedSessionId: string | undefined;
  /** Whether the step was on before this code, read under the person's lock: off, the code turns it on. */
  readonly wasOn: boolean;
  readonly factorId: string;
  readonly secret: string;
  readonly method: 'totp' | 'recovery';
  readonly counter: number | null;
  /** Whether the app's code is of a period that was used already. */
  readonly usedBefore: boolean;
}

/** Stored only in the native request's existing AsyncLocalStorage round. */
export interface NativeAuthenticationRound extends AddressRound {
  primaryAuthentication?: PrimaryCapture | undefined;
  authenticationChallenge?: string | undefined;
  /** Whom an identity behind that challenge waits for: the challenge's own row names nobody (D-506). */
  linkedPerson?: string | undefined;
  nativeMfa?: MfaCapture | undefined;
  /** What the page that asked for the code said it was linking, as it was sent (D-506). */
  linking?: unknown;
  /** The identity this request's code linked. */
  linked?: LinkMade | undefined;
}

interface NativeEvidenceDependencies {
  readonly database: Executor;
  readonly clock: Clock;
  readonly instance: ReturnType<typeof betterAuth>;
  readonly round: () => NativeAuthenticationRound | undefined;
  readonly verifiedMethod: (
    path: string,
  ) => Exclude<SessionAuthenticationMethod, 'company_oidc' | 'password'> | undefined;
  /** Links the identity a right code was asked for, or refuses before it writes anything (D-506). */
  readonly link: (executor: Executor, userId: string, link: FirstLink) => Promise<LinkMade>;
}

/** The session a request made, as the library has it on its context. */
interface MadeSession {
  readonly session: { readonly id: string };
  readonly user: Readonly<Record<string, unknown>>;
}

/** What a first step leaves once it made a session: the record of a password's, and when the person last signed in so. */
const keepFirstStep = async (
  executor: Executor | undefined,
  path: string,
  { session, user }: MadeSession,
  { userId, proof }: PrimaryCapture,
): Promise<void> => {
  if (executor === undefined) throw new Error('Primary authentication transaction was lost');
  if (path === PASSWORD) await recordPrimaryAuthentication(executor, session.id, userId, proof);
  // The library asks the same of the same user a moment later, and takes this session back for the code.
  if (user['twoFactorEnabled'] !== true) await rememberSignIn(executor, userId, proof);
};

interface NativeEvidenceCapture {
  readonly ready: Promise<unknown>;
  readonly around: (path: string, body: () => Promise<Response>) => Promise<Response>;
  readonly executor: () => Executor | undefined;
  readonly afterTransaction: (work: () => Promise<void>) => Promise<void>;
  /**
   * The proof written under its account, as an erasure takes its one-time rows (`person-locks.ts`), and whether the
   * challenge may be made: not where the account was erased or suspended meanwhile.
   */
  readonly challenge: (
    path: string | undefined,
    value: { readonly identifier: string; readonly value: string; readonly expiresAt: Date },
  ) => Promise<boolean>;
  readonly prepareMfa: (
    path: string,
    headers: Headers | undefined,
    body: unknown,
    readChallenge: () => Promise<string | null | false>,
  ) => Promise<void>;
  readonly after: (path: string, failed: boolean, made: MadeSession | null) => Promise<void>;
}

/** A queued after-commit hook as Better Auth keeps it; taken from its own type so a change there stops the build. */
type PendingHook = NonNullable<
  ReturnType<Awaited<ReturnType<typeof getCurrentDBAdapterAsyncLocalStorage>>['getStore']>
>['pendingHooks'][number];
interface NativeAdapterFrame {
  adapter: Awaited<ReturnType<typeof getCurrentAdapter>>;
  pendingHooks: PendingHook[];
  isTransactionActive: boolean;
}

/** This records a cryptographic fact, not admission; canonical content guards still decide access. */
const lockIndependentEvidenceSession = async (
  executor: Executor,
  sessionId: string,
  userId: string,
): Promise<boolean> => {
  const source = await executor
    .selectFrom('sessions')
    .select('company_workspace_id')
    .where('id', '=', sessionId)
    .where('user_id', '=', userId)
    .where('expires_at', '>', SESSION_CLOCK.now())
    .forShare()
    .executeTakeFirst();
  return source?.company_workspace_id === null;
};

/** Whom this browser's challenge is for, noted on the round with it; nobody when it is over. */
const challengedPerson = async (
  executor: Executor,
  round: NativeAuthenticationRound,
  identifier: string | null | false,
): Promise<string | undefined> => {
  if (typeof identifier !== 'string') return undefined;
  const now = SESSION_CLOCK.now();
  const challenge = await executor
    .selectFrom('verifications')
    .select('value')
    .where('identifier', '=', identifier)
    .where('expires_at', '>', now)
    .executeTakeFirst();
  if (challenge === undefined) return undefined;
  round.authenticationChallenge = identifier;
  round.linkedPerson = (await waitingLinkOf(executor, identifier, now))?.userId;
  return round.linkedPerson ?? challenge.value;
};

/** The app's code of this period is used: neither it nor one before it is taken again. The factor's row is locked. */
const keepAsUsed = async (executor: Executor, factorId: string, counter: number): Promise<void> => {
  await executor
    .updateTable('two_factors')
    .set({ last_assurance_counter: counter })
    .where('id', '=', factorId)
    .execute();
};

/**
 * The first step a right code follows, spent before anything is written: a request answered with a refusal commits what
 * it did (`around`). No row, one past its time or of another kind, and a page that said something else than what waits: no
 * session, by any way in, and nothing linked.
 */
const firstStepSpent = async (
  executor: Executor,
  round: NativeAuthenticationRound | undefined,
  userId: string,
  link: NativeEvidenceDependencies['link'],
): Promise<SecondStepPrimary> => {
  const identifier = round?.authenticationChallenge;
  if (round === undefined || identifier === undefined) throw challengeOver();
  const now = SESSION_CLOCK.now();
  const primary = await consumeSecondFactorPrimary(executor, identifier, userId, now);
  if (primary === undefined || primary.link?.provider !== round.linking) throw challengeOver();
  if (primary.link !== undefined) round.linked = await link(executor, userId, primary.link);
  return primary;
};

export const nativeAuthenticationEvidence = (
  dependencies: NativeEvidenceDependencies,
): NativeEvidenceCapture => {
  const { instance, database, clock } = dependencies;
  interface ActiveNativeTransaction {
    readonly executor: Executor;
    readonly adapter: Awaited<ReturnType<typeof getCurrentAdapter>>;
    readonly pendingHooks: PendingHook[];
    readonly frames: Map<NativeAdapterFrame, NativeAdapterFrame>;
    active: boolean;
  }
  interface NativeRequestTransaction {
    current: ActiveNativeTransaction | undefined;
    readonly begin: () => Promise<void>;
    readonly after: (() => Promise<void>)[];
    closed: boolean;
  }
  const nativeTransaction = new AsyncLocalStorage<NativeRequestTransaction>();
  /** The request may begin before admission, but only the exact live SQL callback supplies an executor. */
  const evidenceTransaction = (database: Executor): Executor | undefined => {
    const current = nativeTransaction.getStore()?.current;
    return (
      heldTransaction() ??
      (current?.active === true ? current.executor : isTransaction(database) ? database : undefined)
    );
  };
  // Install after native plugin initialization, which recreates the adapter at the end of init.
  const ready = instance.$context.then((context) => {
    // Native twoFactor writes directly through context.adapter. The handler also opens a fresh
    // native async frame, so retain the selected adapter only for our exact active SQL callback.
    const ordinary = context.adapter;
    const evidenceAdapter = new Proxy(ordinary, {
      get: (target, property): unknown => {
        const value: unknown = Reflect.get(target, property, target);
        if (typeof value !== 'function') return value;
        return async (...args: unknown[]): Promise<unknown> => {
          const request = nativeTransaction.getStore();
          const held = request?.current;
          const exact =
            held?.active === true && evidenceTransaction(database) === held.executor
              ? held
              : undefined;
          if (property === 'transaction') {
            if (exact !== undefined && typeof args[0] === 'function')
              return await Reflect.apply(args[0], undefined, [exact.adapter]);
            return await Reflect.apply(value, target, args);
          }
          const selected =
            exact?.adapter ??
            (request === undefined ? await getCurrentAdapter(ordinary) : ordinary);
          const current =
            selected === evidenceAdapter || selected === context.adapter ? ordinary : selected;
          const operation: unknown = Reflect.get(current, property, current);
          if (typeof operation !== 'function') throw new Error('Native adapter operation was lost');
          return await Reflect.apply(operation, current, args);
        };
      },
    });
    context.adapter = evidenceAdapter;
    nameTheWaitingPerson(context.internalAdapter, dependencies.round);
    noteWhomAnAddressFinds(context, dependencies.round);
    const create = context.internalAdapter.createSession.bind(context.internalAdapter);
    context.internalAdapter.createSession = async (
      ...args: Parameters<typeof create>
    ): ReturnType<typeof create> => {
      const round = dependencies.round();
      const path = tryGetCurrentAuthEndpointContext()?.path ?? '';
      const firstStep = FIRST_STEPS.get(path);
      const authenticatedAt = clock.now();
      if (round !== undefined && firstStep !== undefined)
        round.primaryAuthentication = {
          userId: args[0],
          proof: { method: firstStep, authenticatedAt },
        };
      return await runWithTransaction(context.adapter, async () => {
        const executor = evidenceTransaction(database);
        if (nativeMfaPath(path) && round?.nativeMfa?.retainedSessionId === undefined) {
          if (executor === undefined) throw new Error('Native authentication transaction was lost');
          let primary: SecondStepPrimary | undefined;
          try {
            primary = await firstStepSpent(executor, round, args[0], dependencies.link);
            const session = await create(...args);
            await recordPrimaryAuthentication(executor, session.id, args[0], primary);
            await rememberSignIn(executor, args[0], primary);
            return session;
          } catch (error) {
            if (!isAPIError(error)) throw error;
            // A refusal would commit the link without its session: a failure takes both back.
            if (primary?.link !== undefined)
              throw new Error('A linked identity got no session', { cause: error });
            // The code was right, so it is used, refused or not: a backup code is gone by now as well (D-506).
            const mfa = round?.nativeMfa;
            if (mfa !== undefined && mfa.counter !== null)
              await keepAsUsed(executor, mfa.factorId, mfa.counter);
            throw error;
          }
        }
        const session = await create(...args);
        if (round === undefined) return session;
        if (executor === undefined) throw new Error('Native authentication transaction was lost');
        const method = dependencies.verifiedMethod(path);
        if (method !== undefined) {
          const proof = { method, authenticatedAt };
          await recordPrimaryAuthentication(executor, session.id, args[0], proof);
          // A first step may still wait for its code, and then nobody has signed in yet (`after`).
          if (firstStep === undefined) await rememberSignIn(executor, args[0], proof);
        }
        return session;
      });
    };
    return context;
  });

  const around = async (path: string, body: () => Promise<Response>): Promise<Response> => {
    const context = await ready;
    if (!inOneTransaction(path)) return await body();
    const failure = new Error('Native authentication failed before commit');
    const admitted = Promise.withResolvers<undefined>();
    const completed = Promise.withResolvers<{
      readonly commit: boolean;
      readonly error: unknown;
    }>();
    let transaction:
      Promise<{ readonly ok: true } | { readonly ok: false; readonly error: unknown }> | undefined;
    const request: NativeRequestTransaction = {
      current: undefined,
      closed: false,
      after: [],
      begin: async (): Promise<void> => {
        transaction ??= runWithTransaction(context.adapter, async () => {
          const executor = evidenceTransaction(database);
          if (executor === undefined) throw new Error('Native authentication transaction was lost');
          const adapter = await getCurrentAdapter(context.adapter);
          const outer = (await getCurrentDBAdapterAsyncLocalStorage()).getStore();
          if (outer === undefined) throw new Error('Native authentication context was lost');
          const marker: ActiveNativeTransaction = {
            executor,
            adapter,
            pendingHooks: outer.pendingHooks,
            frames: new Map<NativeAdapterFrame, NativeAdapterFrame>(),
            active: true,
          };
          request.current = marker;
          admitted.resolve(undefined);
          try {
            const outcome = await completed.promise;
            if (!outcome.commit) throw outcome.error;
          } finally {
            marker.active = false;
            for (const [frame, original] of marker.frames) Object.assign(frame, original);
          }
        }).then(
          () => ({ ok: true as const }),
          (error: unknown) => {
            admitted.reject(error);
            return { ok: false as const, error };
          },
        );
        await admitted.promise;
      },
    };
    return await nativeTransaction.run(request, async () => {
      let response: Response | undefined;
      let failed = false;
      let bodyError: unknown;
      try {
        response = await runWithAdapter(context.adapter, body);
      } catch (error) {
        failed = true;
        bodyError = error;
      }
      completed.resolve({
        commit: !failed && response !== undefined && response.status < 500,
        error: failed ? bodyError : failure,
      });
      const settled = await transaction;
      request.closed = true;
      for (const after of request.after) await after();
      if (failed) throw bodyError;
      if (settled?.ok === false && settled.error !== failure) throw settled.error;
      if (response === undefined) throw new Error('Native authentication response was lost');
      return response;
    });
  };

  return {
    ready,
    around,
    executor: () => evidenceTransaction(database),
    afterTransaction: async (work): Promise<void> => {
      const request = nativeTransaction.getStore();
      if (request !== undefined && !request.closed) {
        request.after.push(work);
        return;
      }
      await work();
    },
    challenge: async (path, { identifier, value, expiresAt }): Promise<boolean> => {
      const primary = dependencies.round()?.primaryAuthentication;
      if (
        path === undefined ||
        primary === undefined ||
        (primary.proof.link === undefined &&
          (primary.proof.method !== FIRST_STEPS.get(path) || value !== primary.userId)) ||
        !/^2fa-[A-Za-z0-9_-]{20}$/u.test(identifier)
      )
        return true;
      const executor = evidenceTransaction(database);
      if (executor === undefined) throw new Error('Native challenge transaction was lost');
      const { userId, proof } = primary;
      if (!(await holdLivePerson(executor, userId))) return false;
      await rememberSecondFactorPrimary(executor, identifier, userId, proof, expiresAt);
      return true;
    },
    prepareMfa: async (path, headers, body, readChallenge): Promise<void> => {
      // runWithAdapter in the native handler/API resets its async transaction frame. Rebind
      // that frame to the original native transaction, including its after-commit hook queue.
      // Restoring each frame prevents delayed child work from retaining completed authority.
      const request = nativeTransaction.getStore();
      if (request !== undefined && !request.closed) await request.begin();
      const held = request?.current;
      if (held?.active === true && evidenceTransaction(database) === held.executor) {
        const frame = (await getCurrentDBAdapterAsyncLocalStorage()).getStore();
        if (frame !== undefined && !held.frames.has(frame)) {
          held.frames.set(frame, { ...frame });
          frame.adapter = held.adapter;
          frame.pendingHooks = held.pendingHooks;
          frame.isTransactionActive = true;
        }
      }
      const round = dependencies.round();
      if (!nativeMfaPath(path) || round === undefined) return;
      round.linking = fieldOf(body, 'linking');
      const executor = evidenceTransaction(database);
      if (executor === undefined) return;
      const context = await ready;
      const found = await instance.api.getSession({
        headers: headers ?? new Headers(),
        query: { disableRefresh: true },
      });
      let userId = found?.user.id;
      const retainedSessionId = found?.session.id;
      if (found !== null) {
        // Signed in already, so the code is this session's and no identity waits for it.
        if (round.linking !== undefined) throw challengeOver();
        if (!(await lockIndependentEvidenceSession(executor, found.session.id, found.user.id)))
          return;
      } else {
        userId = await challengedPerson(executor, round, await readChallenge());
      }
      if (userId === undefined) return;
      const owner = await executor
        .selectFrom('users')
        .select('two_factor_enabled')
        .where('id', '=', userId)
        .forNoKeyUpdate()
        .executeTakeFirst();
      if (owner === undefined) return;
      const factor = await executor
        .selectFrom('two_factors')
        .select(['id', 'secret', 'last_assurance_counter'])
        .where('user_id', '=', userId)
        .forUpdate()
        .executeTakeFirst();
      if (factor === undefined) return;
      let counter: number | null = null;
      let usedBefore = false;
      if (
        path === TOTP &&
        typeof body === 'object' &&
        body !== null &&
        'code' in body &&
        typeof body.code === 'string'
      ) {
        const secret = await authenticatorKey(context.secretConfig, factor.secret);
        counter = await matchingWorkspaceTotpCounter(secret, body.code, SESSION_CLOCK.now());
        usedBefore = isUsedPeriod(factor.last_assurance_counter, counter);
      }
      round.nativeMfa = {
        userId,
        retainedSessionId,
        wasOn: owner.two_factor_enabled,
        factorId: factor.id,
        secret: factor.secret,
        method: path === TOTP ? 'totp' : 'recovery',
        counter,
        usedBefore,
      };
    },
    after: async (path, failed, made): Promise<void> => {
      const madeSessionId = made?.session.id;
      const round = dependencies.round();
      if (failed || round === undefined) return;
      const executor = evidenceTransaction(database);
      if (FIRST_STEPS.has(path) && made !== null && round.primaryAuthentication !== undefined)
        await keepFirstStep(executor, path, made, round.primaryAuthentication);
      const mfa = round.nativeMfa;
      if (!nativeMfaPath(path) || mfa === undefined || executor === undefined) return;
      const sessionId = mfa.retainedSessionId ?? madeSessionId;
      if (sessionId === undefined) return;
      if (!(await lockIndependentEvidenceSession(executor, sessionId, mfa.userId))) return;
      const factor = await executor
        .selectFrom('two_factors')
        .select(['id', 'secret', 'verified', 'assurance_revision', 'last_assurance_counter'])
        .where('id', '=', mfa.factorId)
        .where('user_id', '=', mfa.userId)
        .forUpdate()
        .executeTakeFirst();
      if (factor?.verified !== true || factor.secret !== mfa.secret) return;
      if (mfa.method === 'totp') {
        if (mfa.counter === null || isUsedPeriod(factor.last_assurance_counter, mfa.counter))
          return;
        await keepAsUsed(executor, factor.id, mfa.counter);
      }
      await retainUnknownAuthentication(executor, sessionId, mfa.userId);
      const verifiedAt = clock.now();
      await executor
        .updateTable('session_authentication_evidence')
        .set({
          global_mfa_factor_id: factor.id,
          global_mfa_factor_revision: factor.assurance_revision,
          global_mfa_method: mfa.method,
          global_mfa_counter: mfa.counter,
          global_mfa_verified_at: verifiedAt,
          updated_at: verifiedAt,
        })
        .where('session_id', '=', sessionId)
        .where('user_id', '=', mfa.userId)
        .execute();
    },
  };
};
