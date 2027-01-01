/**
 * Signing in with a passkey (#2517, D-566): two routes of ours under the sign-in library, so that the session is made as every
 * other is, through its hooks. The person is found by the key alone: no address is asked for, and none is answered.
 *
 * - **The options** leave a challenge in `verifications`, under the digest of a token that only this browser holds in a cookie.
 *   So an answer counts where it was asked for, and nobody is signed in to somebody else's account with one that was captured.
 * - **The answer** spends its challenge before it is read, and a refusal leaves it spent. Then the signature is checked, and only
 *   then are the person's row and the key's held, in the order of `person-locks.ts`, and everything that may have changed
 *   meanwhile is asked again: the key, its counter, and whether it is a way in (`ways-in.ts`).
 * - **One refusal.** Nobody is told whether a key is unknown, its signature wrong or its account closed; the log is.
 *
 * All of an answer is one transaction, which a refusal commits too (`authentication-evidence-native.ts`): so the challenge
 * stays spent, and the day a key last signed in is written after its session, never for a sign-in that was refused.
 */
import type { BetterAuthPlugin, GenericEndpointContext } from 'better-auth';
import { APIError, createAuthEndpoint, isAPIError } from 'better-auth/api';
import { setSessionCookie } from 'better-auth/cookies';
import { sql, type Executor } from '@purlay/db';
import { PASSKEY_OPTIONS_ROUTE, PASSKEY_REFUSED, PASSKEY_SIGN_IN_ROUTE } from '@purlay/types';
import type { Network } from '../../platform/client-key';
import type { Clock } from '../../platform/clock';
import {
  clearedPasskeyCookie,
  PASSKEY_COOKIE,
  passkeyCookie,
  readCookie,
} from '../../platform/cookies';
import type { Logger } from '../../platform/logging';
import { randomToken, tokenDigest } from '../../platform/tokens';
import { atomicallyOn } from '../../platform/transactions';
import { counted } from './counters';
import {
  checkedPasskeyAnswer,
  namesPerson,
  PASSKEY_CHALLENGE_MS,
  passkeyAnswerOf,
  passkeySignInOptions,
  type SignedPasskeyAnswer,
} from './passkey-ceremony';
import type { PasskeyParty } from './passkey-party';
import { giveBack, type Attempt } from './password-attempts';
import { holdPersonRow } from './person-locks';
import { signInAccount, waysIn, type SignInServer } from './ways-in';

/** Challenges asked for, and answers sent, from one network in a window; a sign-in that worked spends neither. */
export const PASSKEY_ATTEMPTS_PER_NETWORK = 100;
const WINDOW_MS = 15 * 60 * 1000;

/** What one request knows of the answer it carries: what was counted for it, given back once it signed in. */
export interface PasskeyRound {
  passkeyAnswer?: Attempt | undefined;
}

interface PasskeySignInDependencies {
  readonly database: Executor;
  readonly clock: Clock;
  readonly log: Logger;
  /** Whom this server's passkeys are for; `null` where it offers none, and then there is no route. */
  readonly party: PasskeyParty | null;
  readonly server: SignInServer;
  /** The transaction the request is answered in. */
  readonly executor: () => Executor | undefined;
}

export interface PasskeySignIns {
  readonly plugins: readonly BetterAuthPlugin[];
  /** Counts a request to either route, before its transaction is open; past the limit it is refused. */
  readonly count: (round: PasskeyRound | undefined, path: string, from: Network) => Promise<void>;
  /** After an answer, once all of it is committed. */
  readonly settle: (round: PasskeyRound, ok: boolean) => Promise<void>;
}

/** Why an answer signs nobody in: for the log alone. */
type Reason =
  | 'no challenge of this browser'
  | 'not an answer'
  | 'unknown key'
  | 'handle of another person'
  | 'not verified'
  | 'key gone'
  | 'backup flag changed'
  | 'counter did not rise'
  | 'no way in'
  | 'no session for the account';

interface Refusal {
  readonly reason: Reason;
  /** Ids alone, and only where the signature was the key's: what comes before says nothing of whose key it is. */
  readonly of?: { readonly passkeyId: string; readonly userId: string };
}

interface ProvenKey {
  readonly id: string;
  readonly userId: string;
  readonly publicKey: Buffer;
  readonly said: SignedPasskeyAnswer;
}

const challengeIdentifier = async (token: string): Promise<string> =>
  `passkey-sign-in:${await tokenDigest(token)}`;

/** A counter of 0 is none: most synced keys keep none and say 0 every time. */
const rises = (kept: number, said: number): boolean => (kept === 0 && said === 0) || said > kept;

const attemptKeys = async (from: Network): Promise<{ start: string; answer: string }> => {
  const network = await tokenDigest(from);
  return {
    start: `purlay:passkey-sign-in:start:${network}`,
    answer: `purlay:passkey-sign-in:answer:${network}`,
  };
};

const tooMany = (closes: number, now: Date): APIError =>
  new APIError(
    'TOO_MANY_REQUESTS',
    { code: 'RATE_LIMITED', message: 'Too many sign-ins with a passkey. Wait, then try again.' },
    { 'Retry-After': String(Math.max(1, Math.ceil((closes - now.getTime()) / 1000))) },
  );

/** The challenge this browser was given, gone with the asking; nothing for none, one that was answered and one past its time. */
const spentChallenge = async (
  executor: Executor,
  token: string | undefined,
  now: Date,
): Promise<string | undefined> => {
  if (token === undefined) return undefined;
  const spent = await executor
    .deleteFrom('verifications')
    .where('identifier', '=', await challengeIdentifier(token))
    .returning(['value', 'expires_at'])
    .executeTakeFirst();
  return spent !== undefined && spent.expires_at > now ? spent.value : undefined;
};

/** The key that signed this answer to `challenge`. Nobody's row is held yet: a stranger's answer makes nobody wait. */
const provenKey = async (
  executor: Executor,
  party: PasskeyParty,
  challenge: string,
  body: unknown,
): Promise<ProvenKey | Refusal> => {
  const answer = passkeyAnswerOf(body);
  if (answer === undefined) return { reason: 'not an answer' };
  const key = await executor
    .selectFrom('passkeys')
    .select(['id', 'user_id', 'public_key'])
    .where('credential_id', '=', answer.id)
    .executeTakeFirst();
  if (key === undefined) return { reason: 'unknown key' };
  if (!namesPerson(answer.response.userHandle, key.user_id))
    return { reason: 'handle of another person' };
  const said = await checkedPasskeyAnswer(party, challenge, answer, {
    credentialId: answer.id,
    publicKey: key.public_key,
  });
  if (said === undefined) return { reason: 'not verified' };
  return { id: key.id, userId: key.user_id, publicKey: key.public_key, said };
};

/** Whether the key still signs its person in, with both rows held until the transaction ends. */
const refusalUnderLock = async (
  executor: Executor,
  server: SignInServer,
  { id, userId, publicKey, said }: ProvenKey,
): Promise<Reason | undefined> => {
  await holdPersonRow(executor, userId);
  const held = await executor
    .selectFrom('passkeys')
    .select(['counter', 'backup_eligible'])
    .where('id', '=', id)
    .where('user_id', '=', userId)
    .where('public_key', '=', publicKey)
    .forUpdate()
    .executeTakeFirst();
  if (held === undefined) return 'key gone';
  if (held.backup_eligible !== said.backupEligible) return 'backup flag changed';
  if (!rises(Number(held.counter), said.counter)) return 'counter did not rise';
  const account = await signInAccount(executor, userId);
  const isWayIn =
    account !== undefined && waysIn(account, server).passkeys.some((each) => each.id === id);
  return isWayIn ? undefined : 'no way in';
};

/** The session, by the library: its hook refuses an account that is erased or suspended, and nothing is made then. */
const sessionFor = async (
  { internalAdapter }: GenericEndpointContext['context'],
  userId: string,
): Promise<Parameters<typeof setSessionCookie>[1] | undefined> => {
  const user = await internalAdapter.findUserById(userId);
  if (user === null) return undefined;
  try {
    return { session: await internalAdapter.createSession(userId), user };
  } catch (error) {
    if (isAPIError(error) && error.status === 'UNAUTHORIZED') return undefined;
    throw error;
  }
};

export const passkeySignIns = (dependencies: PasskeySignInDependencies): PasskeySignIns => {
  const { database, clock, log, party, server } = dependencies;

  /** Said the same way whatever the reason, which only the log has. */
  const refused = ({ reason, of }: Refusal): APIError => {
    // A device that was copied looks so. It may also be a device that counts badly, so the key stays.
    if (reason === 'counter did not rise')
      log.warn('a passkey answered with a counter that did not rise', of);
    else log.info('a sign-in with a passkey was refused', { reason, ...of });
    return new APIError('UNAUTHORIZED', {
      code: PASSKEY_REFUSED,
      message: 'That passkey did not sign in.',
    });
  };

  const plugin = (of: PasskeyParty): BetterAuthPlugin => ({
    id: 'purlay-passkey-sign-in',
    endpoints: {
      passkeyOptions: createAuthEndpoint(PASSKEY_OPTIONS_ROUTE, { method: 'POST' }, async (ctx) => {
        const asked = await passkeySignInOptions(of);
        const token = randomToken();
        await database
          .insertInto('verifications')
          .values({
            id: crypto.randomUUID(),
            identifier: await challengeIdentifier(token),
            value: asked.challenge,
            expires_at: new Date(clock.now().getTime() + PASSKEY_CHALLENGE_MS),
          })
          .execute();
        ctx.setHeader('set-cookie', passkeyCookie(token, PASSKEY_CHALLENGE_MS / 1000));
        ctx.setHeader('cache-control', 'no-store');
        return await ctx.json(asked);
      }),
      signInPasskey: createAuthEndpoint(
        PASSKEY_SIGN_IN_ROUTE,
        { method: 'POST', requireHeaders: true },
        async (ctx) => {
          const executor = dependencies.executor();
          if (executor === undefined)
            throw new Error('A passkey is answered only in the transaction of its request.');
          const now = clock.now();
          const token = readCookie(ctx.headers.get('cookie'), PASSKEY_COOKIE);
          const challenge = await spentChallenge(executor, token, now);
          if (challenge === undefined) throw refused({ reason: 'no challenge of this browser' });
          const key = await provenKey(executor, of, challenge, ctx.body);
          if ('reason' in key) throw refused(key);
          const ids = { passkeyId: key.id, userId: key.userId };
          const reason = await refusalUnderLock(executor, server, key);
          if (reason !== undefined) throw refused({ reason, of: ids });
          // Before the session, and kept if that is refused: this counter was the key's own and is used.
          await executor
            .updateTable('passkeys')
            .set({ counter: key.said.counter })
            .where('id', '=', key.id)
            .execute();
          const made = await sessionFor(ctx.context, key.userId);
          if (made === undefined) throw refused({ reason: 'no session for the account', of: ids });
          await executor
            .updateTable('passkeys')
            .set({ last_sign_in_at: sql<Date>`greatest(last_sign_in_at, ${now})` })
            .where('id', '=', key.id)
            .execute();
          // Set, and so before the session's, which the library appends.
          ctx.setHeader('set-cookie', clearedPasskeyCookie());
          await setSessionCookie(ctx, made);
          return await ctx.json({ success: true });
        },
      ),
    },
  });

  return {
    plugins: party === null ? [] : [plugin(party)],
    count: async (round, path, from): Promise<void> => {
      if (path !== PASSKEY_OPTIONS_ROUTE && path !== PASSKEY_SIGN_IN_ROUTE) return;
      if (round === undefined)
        throw new APIError('INTERNAL_SERVER_ERROR', {
          message: 'A passkey is answered only through the handler.',
        });
      const now = clock.now();
      const keys = await attemptKeys(from);
      const key = path === PASSKEY_OPTIONS_ROUTE ? keys.start : keys.answer;
      await atomicallyOn(database)(async (transaction) => {
        const { count, closes } = await counted(transaction, key, now, WINDOW_MS);
        // Thrown inside the transaction, so what was refused is not counted.
        if (count > PASSKEY_ATTEMPTS_PER_NETWORK) throw tooMany(closes, now);
      });
      if (path === PASSKEY_SIGN_IN_ROUTE) round.passkeyAnswer = { keys: [keys.start, keys.answer] };
    },
    settle: async ({ passkeyAnswer }, ok): Promise<void> => {
      if (!ok || passkeyAnswer === undefined) return;
      try {
        await giveBack(database, clock, passkeyAnswer);
      } catch (error) {
        log.error('a sign-in with a passkey could not be given back to its network', {
          err: error,
        });
      }
    },
  };
};
