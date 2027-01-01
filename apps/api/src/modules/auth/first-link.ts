/**
 * The first link of an outside identity to an account whose two-step verification is on (D-506): GitHub, Google or single
 * sign-on vouched for the account's address, and the account's own code is asked before that provider may sign in to it.
 *
 * - **At the callback** (`waiting`, then `challenged`) nothing is linked and nobody is signed in. The identity waits in the
 *   row that holds the first step's proof (`authentication-evidence.ts`), behind the challenge a password opens.
 * - **With the right code** (`made`) it is linked, in the transaction that spends the challenge and opens the session.
 *
 * Whether an identity may be linked is one function, asked at both: ten minutes may lie between them. Any other identity,
 * and any other account, is linked where the library makes the row, by the same rule of whose an account is.
 */
import type { BetterAuthPlugin, GenericEndpointContext } from 'better-auth';
import { APIError, createAuthEndpoint } from 'better-auth/api';
import { deleteSessionCookie } from 'better-auth/cookies';
import { generateRandomString } from 'better-auth/crypto';
import { runWithTransaction } from '@better-auth/core/context';
import type { Executor } from '@purlay/db';
import {
  FIRST_LINK_ROUTE,
  TWO_FACTOR_CHALLENGE_MINUTES,
  type LinkedProvider,
  type WaitingLink,
} from '@purlay/types';
import type { Clock } from '../../platform/clock';
import { TWO_FACTOR_COOKIE } from '../../platform/cookies';
import { recordServerAudit } from '../audit/server-audit';
import { waitingLinkOf, type FirstLink } from './authentication-evidence';
import type { GitHubProfile } from './github';
import { GOOGLE_PROVIDER_ID } from './google';
import { recordGitHubSignIn } from './identity';
import { OIDC_PROVIDER_ID } from './oidc';
import { removedSince } from './removed-identity';
import { SESSION_CLOCK } from './sessions';
import { linkedProvider } from './sign-in-owner';

/** The library's callback, as its hooks name it: the one route a first link may wait for its code from. */
export const PROVIDER_CALLBACK = '/callback/:id';

/** The library's answer to a code whose challenge is gone; the sign-in screen says to start again. */
export const challengeOver = (): APIError =>
  new APIError('UNAUTHORIZED', {
    code: 'INVALID_TWO_FACTOR_COOKIE',
    message: 'That sign-in is over. Start again.',
  });

/** Nothing is linked without the account's code: at the callback, on the way to the page that asks for it. */
export const secondStepRequired = (): APIError =>
  new APIError('FORBIDDEN', {
    code: 'second_step_required',
    message: 'That account asks for its second step first.',
  });

const identityConflict = (): APIError =>
  new APIError('FORBIDDEN', {
    code: 'identity_conflict',
    message: 'That account signs in another way.',
  });

/** An identity as the library is about to write it. */
interface OutsideAccount {
  readonly userId: string;
  readonly providerId: string;
  readonly accountId: string;
}

/** An identity a code linked, for the letter about it. */
export interface LinkMade {
  readonly userId: string;
  readonly link: FirstLink;
  /** Whether the account's password went with it (D-481 §3). */
  readonly passwordWithdrawn: boolean;
}

/** The identity that waits; none for a GitHub sign-in whose profile no request holds. */
const identityOf = (
  provider: LinkedProvider,
  vouched: Pick<FirstLink, 'accountId' | 'address'>,
  profile: GitHubProfile | undefined,
): FirstLink | undefined => {
  if (provider !== 'github') return { provider, ...vouched };
  return profile === undefined ? undefined : { provider, ...vouched, profile: { ...profile } };
};

/** The identity was removed while this sign-in was under way (D-507): the person starts again if they still want it. */
export const identityRemoved = (): APIError =>
  new APIError('FORBIDDEN', {
    code: 'identity_removed',
    message: 'That way to sign in was just removed. Start again.',
  });

/** The account the address led to has another address by now (D-565): whoever begins again is led by what is true then. */
export const addressLeft = (): APIError =>
  new APIError('FORBIDDEN', {
    code: 'address_left',
    message: 'The address of that account was just changed. Start again.',
  });

/** The account already has a GitHub identity, and it is not this one. */
const holdsAnotherGitHubIdentity = async (
  database: Executor,
  account: { readonly userId: string; readonly accountId: string },
): Promise<boolean> => {
  const linked = await database
    .selectFrom('accounts')
    .select('account_id')
    .where('user_id', '=', account.userId)
    .where('provider_id', '=', 'github')
    .execute();
  if (linked.some((row) => row.account_id !== account.accountId)) return true;
  const owner = await database
    .selectFrom('users')
    .select('github_id')
    .where('id', '=', account.userId)
    .executeTakeFirst();
  const kept = owner?.github_id ?? null;
  return kept !== null && kept !== account.accountId;
};

/** Another account holds this GitHub id in its column, which is unique, whether or not a row of `accounts` says so too. */
const isGitHubIdOfAnother = async (
  database: Executor,
  account: { readonly userId: string; readonly accountId: string },
): Promise<boolean> =>
  (await database
    .selectFrom('users')
    .select('id')
    .where('github_id', '=', account.accountId)
    .where('id', '!=', account.userId)
    .executeTakeFirst()) !== undefined;

/**
 * Whom a provider's account may be added to (D-200 §3, §6; D-179 §3; D-251):
 *
 * - **An account has one single sign-on identity.** The library links a callback it does not know to the
 *   account whose address matches, and never asks whether that account already has an identity at the provider:
 *   a new subject carrying a recycled or changed address would be added beside the old one and sign in as the
 *   person who left. The subject decides, not the address — a second subject is refused.
 * - **So has it one Google identity**, by the same rule: another `sub` of Google's on the address is refused.
 * - **So has it one GitHub identity**, by the same rule: a GitHub account is linked by its verified address
 *   only to an account that has none, its `github_id` null. Another GitHub id — beside an `accounts` row or the
 *   column `recordGitHubSignIn` would overwrite — is refused, or whoever takes over the address at GitHub
 *   signs in as the person it was.
 * - **Neither GitHub nor Google is a way past single sign-on.** An account single sign-on is linked to is signed
 *   into by it alone, as an emailed link is refused it (`magic-link.ts`): neither is linked to one by address.
 */
const conflicts = async (
  database: Executor,
  provider: LinkedProvider,
  account: Omit<OutsideAccount, 'providerId'>,
): Promise<boolean> => {
  const held = await database
    .selectFrom('accounts')
    .select(['provider_id', 'account_id'])
    .where('user_id', '=', account.userId)
    .where('provider_id', 'in', [OIDC_PROVIDER_ID, GOOGLE_PROVIDER_ID])
    .execute();
  const sso = held.filter((row) => row.provider_id === OIDC_PROVIDER_ID);
  return provider === OIDC_PROVIDER_ID
    ? sso.some((row) => row.account_id !== account.accountId)
    : provider === GOOGLE_PROVIDER_ID
      ? sso.length > 0 ||
        held.some(
          (row) => row.provider_id === GOOGLE_PROVIDER_ID && row.account_id !== account.accountId,
        )
      : sso.length > 0 || (await holdsAnotherGitHubIdentity(database, account));
};

/**
 * Single sign-on linked to an account that chose a password for itself (D-481) takes the password with it: the account is
 * signed into by the provider alone from now on (D-200 §6), and a password would still open it for somebody the provider
 * has let go. The server administrator keeps theirs, the way in when the provider is down. The person's row is held
 * first, so a password being set at the same moment is either seen here or refused there.
 */
export const passwordWithdrawn = async (
  executor: Executor,
  account: Pick<OutsideAccount, 'userId' | 'providerId'>,
): Promise<boolean> => {
  if (account.providerId !== OIDC_PROVIDER_ID) return false;
  const person = await executor
    .selectFrom('users')
    .select('is_server_admin')
    .where('id', '=', account.userId)
    .forUpdate()
    .executeTakeFirst();
  if (person === undefined || person.is_server_admin) return false;
  const withdrawn = await executor
    .deleteFrom('accounts')
    .where('user_id', '=', account.userId)
    .where('provider_id', '=', 'credential')
    .returning('id')
    .execute();
  return withdrawn.length > 0;
};

interface FirstLinkDependencies {
  readonly clock: Clock;
  /** Whether this server still takes the identity's provider; for single sign-on, the same issuer. */
  readonly connected: (link: FirstLink) => boolean;
  /** When the state of the sign-in being served runs out; `undefined` for one that has none. */
  readonly stateExpiresAt: () => Promise<number | undefined>;
}

export interface FirstLinks {
  /**
   * Asked where the library makes a provider's row, before anything is written. An identity the account may not have is
   * refused (`identity_conflict`). One that must wait for the account's code is returned; `undefined`, the library goes on.
   */
  readonly waiting: (
    executor: Executor,
    account: OutsideAccount,
    path: string | undefined,
    profile: GitHubProfile | undefined,
  ) => Promise<FirstLink | undefined>;
  /** The link itself, in the transaction of the right code, under the person's lock: all of it, or `challengeOver`. */
  readonly made: (executor: Executor, userId: string, link: FirstLink) => Promise<LinkMade>;
}

export const firstLinks = ({
  clock,
  connected,
  stateExpiresAt,
}: FirstLinkDependencies): FirstLinks => {
  /**
   * A sign-in that began before the provider was removed from the account does not link it again. Asked after what is
   * linked was read: a removal that committed before that read is on record by now, since the two are one commit.
   */
  const refuseRemoved = async (
    executor: Executor,
    of: { readonly userId: string; readonly provider: LinkedProvider },
  ): Promise<void> => {
    if (await removedSince(executor, of, await stateExpiresAt(), SESSION_CLOCK.now()))
      throw identityRemoved();
  };

  /**
   * Whether `link` may be made to the account: every rule the callback holds an existing account to. The account is live
   * and not suspended, its step is on, its address is proven and still the one the provider vouched for (which is what
   * Google's own say was weighed on, `googleAdmission`), the provider is connected, and the identity is nobody's yet.
   */
  const allowed = async (executor: Executor, userId: string, link: FirstLink): Promise<boolean> => {
    const { provider, accountId, address } = link;
    const person = await executor
      .selectFrom('users')
      .select('id')
      .where('id', '=', userId)
      .where('email', '=', address)
      .where('email_verified', '=', true)
      .where('two_factor_enabled', '=', true)
      .where('deleted_at', 'is', null)
      .where('suspended_at', 'is', null)
      .executeTakeFirst();
    if (person === undefined || !connected(link)) return false;
    const holder = await executor
      .selectFrom('accounts')
      .select('id')
      .where('provider_id', '=', provider)
      .where('account_id', '=', accountId)
      .executeTakeFirst();
    return (
      holder === undefined &&
      !(provider === 'github' && (await isGitHubIdOfAnother(executor, { userId, accountId }))) &&
      !(await conflicts(executor, provider, { userId, accountId }))
    );
  };

  return {
    waiting: async (executor, account, path, profile): Promise<FirstLink | undefined> => {
      const provider = linkedProvider(account.providerId);
      if (provider === undefined) return undefined;
      const { userId, accountId } = account;
      const person = await executor
        .selectFrom('users')
        .select(['email', 'two_factor_enabled'])
        .where('id', '=', userId)
        .executeTakeFirst();
      if (person?.two_factor_enabled !== true) {
        if (await conflicts(executor, provider, account)) throw identityConflict();
        await refuseRemoved(executor, { userId, provider });
        return undefined;
      }
      const link = identityOf(provider, { accountId, address: person.email }, profile);
      // An id token posted to the sign-in is no browser that can be sent to the page for the code.
      if (link === undefined || path !== PROVIDER_CALLBACK) throw secondStepRequired();
      if (!(await allowed(executor, userId, link))) throw identityConflict();
      await refuseRemoved(executor, { userId, provider });
      return link;
    },
    made: async (executor, userId, link): Promise<LinkMade> => {
      const { provider, accountId } = link;
      if (!(await allowed(executor, userId, link))) throw challengeOver();
      const inserted = await executor
        .insertInto('accounts')
        .values({
          user_id: userId,
          provider_id: provider,
          account_id: accountId,
          created_at: clock.now(),
          updated_at: clock.now(),
        })
        .onConflict((conflict) => conflict.columns(['provider_id', 'account_id']).doNothing())
        .returning('id')
        .executeTakeFirst();
      if (inserted === undefined) throw challengeOver();
      const withdrawn = await passwordWithdrawn(executor, { userId, providerId: provider });
      if (link.provider === 'github') {
        await recordGitHubSignIn(executor, clock, { userId, profile: link.profile, made: false });
      }
      await recordServerAudit(executor, clock, {
        actorUserId: userId,
        action: 'account.identity_linked',
        targetUserId: userId,
      });
      return { userId, link, passwordWithdrawn: withdrawn };
    },
  };
};

/**
 * The callback's way to the code: the challenge the library's plugin makes after a right password (`2fa-…`, its count of
 * tries, the signed cookie), made for a person no session was made for. The identity's row is written with it, by the hook
 * that writes every first step's proof. The rows are one transaction and the cookie comes last: a failure leaves none.
 *
 * The challenge itself names nobody: who it is for stands in the identity's row alone. Whatever reads a challenge without
 * that row, as the release before this one does while a cluster is upgraded, finds no account and says to start again.
 */
export const challenged = async (ctx: GenericEndpointContext): Promise<void> => {
  const { adapter, internalAdapter, createAuthCookie, secret } = ctx.context;
  const maxAge = TWO_FACTOR_CHALLENGE_MINUTES * 60;
  const identifier = `2fa-${generateRandomString(20)}`;
  const expiresAt = new Date(SESSION_CLOCK.now().getTime() + maxAge * 1000);
  await runWithTransaction(adapter, async () => {
    const challenge = await internalAdapter.createVerificationValue({
      value: crypto.randomUUID(),
      identifier,
      expiresAt,
    });
    const attempts = await internalAdapter.createVerificationValue({
      value: '0',
      identifier: `2fa-attempts-${identifier}`,
      expiresAt,
    });
    // The library may answer that it wrote nothing: a code is never asked for against a challenge that is not there.
    if (challenge === null || attempts === null) throw challengeOver();
  });
  // The browser may be signed in as somebody else: the code is for this person.
  deleteSessionCookie(ctx, true);
  const cookie = createAuthCookie('two_factor', { maxAge });
  await ctx.setSignedCookie(cookie.name, identifier, secret, cookie.attributes);
};

type LibraryRecords = Pick<
  GenericEndpointContext['context']['internalAdapter'],
  'findVerificationValue' | 'consumeVerificationValue'
>;

/** The library reads the challenge of a waiting identity: the person comes from the identity's row (D-506). */
export const nameTheWaitingPerson = (
  records: LibraryRecords,
  roundOf: () =>
    | {
        readonly linkedPerson?: string | undefined;
        readonly authenticationChallenge?: string | undefined;
      }
    | undefined,
): void => {
  for (const read of ['findVerificationValue', 'consumeVerificationValue'] as const) {
    const plain = records[read].bind(records);
    records[read] = async (identifier): ReturnType<typeof plain> => {
      const row = await plain(identifier);
      const round = roundOf();
      return row === null ||
        round?.linkedPerson === undefined ||
        identifier !== round.authenticationChallenge
        ? row
        : { ...row, value: round.linkedPerson };
    };
  }
};

/** What the page says is being linked: the name the person knows it by. */
const shown = (link: FirstLink): WaitingLink => ({
  provider: link.provider,
  name: link.provider === 'github' ? link.profile.login : link.address,
});

/** `GET /auth/first-link`: what waits behind this browser's own challenge, if an identity does. Nothing is spent. */
export const waitingLinkRoute = (database: Executor, secret: string): BetterAuthPlugin => ({
  id: 'purlay-first-link',
  endpoints: {
    waitingLink: createAuthEndpoint(
      FIRST_LINK_ROUTE,
      { method: 'GET', requireHeaders: true },
      async (ctx) => {
        const identifier = await ctx.getSignedCookie(TWO_FACTOR_COOKIE, secret);
        const waiting =
          typeof identifier === 'string'
            ? await waitingLinkOf(database, identifier, SESSION_CLOCK.now())
            : undefined;
        ctx.setHeader('cache-control', 'no-store');
        return await ctx.json({ link: waiting === undefined ? null : shown(waiting.link) });
      },
    ),
  },
});
