/**
 * What signs in to an account on this server as it is set now (D-507): its password, a link sent to its address, each
 * outside identity linked to it, and each passkey made for this server's host (D-566). One answer for the card that shows
 * it (`my-sign-in.ts`) and for the rule that the last of them is never removed (`remove-identity.ts`), so the two cannot
 * disagree.
 */
import type { Executor } from '@purlay/db';
import type { LinkedProvider } from '@purlay/types';
import { AppError } from '../../platform/errors';
import { grouped } from '../../platform/grouped';
import { HOLDS_PASSWORD } from './held-password';
import { mailedLinkFate, type MailedAccount } from './magic-link';
import { OIDC_PROVIDER_ID } from './oidc';
import { linkedProvider, signInsOf, type MadeBy } from './sign-in-owner';

/** An outside identity as `accounts` keeps it. */
interface HeldIdentity {
  readonly provider: LinkedProvider;
  readonly accountId: string;
  readonly linkedAt: Date;
  readonly lastSignInAt: Date | null;
}

/** A passkey as far as signing in with it goes. */
interface HeldPasskey {
  readonly id: string;
  /** The host it was made for. */
  readonly rpId: string;
}

interface PasswordTimes {
  readonly chosenAt: Date;
  readonly lastSignInAt: Date | null;
}

/** An account as far as signing in to it goes. */
export interface SignInAccount extends MailedAccount {
  readonly email: string;
  readonly github_login: string | null;
  readonly two_factor_enabled: boolean;
  /** The credential's hash; `null` without one. */
  readonly passwordHash: string | null;
  /** When that password was chosen and last signed in with; absent without one. */
  readonly passwordTimes: PasswordTimes | undefined;
  /** When a letter to the address last signed in. */
  readonly email_sign_in_at: Date | null;
  readonly identities: readonly HeldIdentity[];
  readonly passkeys: readonly HeldPasskey[];
  /** Whether an organisation signs the person in (`signInsOf`): then no passkey does. */
  readonly organisationSignsIn: boolean;
}

/** The outside providers this server signs in with now. */
export interface ConnectedProviders {
  readonly google: boolean;
  readonly singleSignOn: boolean;
  /** Whether this very identity may sign in: its provider is connected and, for single sign-on, of the same issuer. */
  readonly takes: (identity: Pick<HeldIdentity, 'provider' | 'accountId'>) => boolean;
  /** The host passkeys are taken for (`passkey-party.ts`); `null` where this server offers none. */
  readonly passkeyHost: string | null;
}

export interface SignInServer {
  readonly providers: ConnectedProviders;
  /** Whether a password signs in (D-239). */
  readonly passwordSignIn: boolean;
  /** Whether the server can send mail, so a link can be asked for. */
  readonly mails: boolean;
}

/** Those of the accounts that are there and not erased, as they are now, read in one statement each. */
export const signInAccounts = async (
  executor: Executor,
  userIds: readonly string[],
): Promise<ReadonlyMap<string, SignInAccount>> => {
  if (userIds.length === 0) return new Map();
  const people = await executor
    .selectFrom('users')
    .select([
      'id',
      'email',
      'email_verified',
      'email_sign_in_at',
      'github_id',
      'github_login',
      'github_connected_at',
      'google_made',
      'two_factor_enabled',
    ])
    .where('id', 'in', userIds)
    .where('deleted_at', 'is', null)
    .execute();
  if (people.length === 0) return new Map();
  const accounts = await executor
    .selectFrom('accounts')
    .select([
      'user_id',
      'provider_id',
      'account_id',
      'password',
      'created_at',
      'updated_at',
      'last_sign_in_at',
      HOLDS_PASSWORD.as('holds_password'),
    ])
    .where('user_id', 'in', userIds)
    .orderBy('created_at')
    .orderBy('id')
    .execute();
  const passkeys = await executor
    .selectFrom('passkeys')
    .select(['id', 'user_id', 'rp_id'])
    .where('user_id', 'in', userIds)
    .orderBy('created_at')
    .orderBy('id')
    .execute();
  const signIns = await signInsOf(executor, people);
  const accountsOf = grouped(accounts, (each) => each.user_id);
  const passkeysOf = grouped(passkeys, (each) => each.user_id);
  return new Map(
    people.map(({ id: userId, ...person }) => {
      const own = accountsOf.get(userId) ?? [];
      const password = own.find((each) => each.holds_password);
      return [
        userId,
        {
          ...person,
          passkeys: (passkeysOf.get(userId) ?? []).map(({ id, rp_id: rpId }) => ({ id, rpId })),
          organisationSignsIn: signIns.get(userId)?.owner === 'organisation',
          passwordHash: password?.password ?? null,
          passwordTimes: password && {
            chosenAt: password.updated_at,
            lastSignInAt: password.last_sign_in_at,
          },
          identities: own.flatMap((each) => {
            const provider = linkedProvider(each.provider_id);
            return provider === undefined
              ? []
              : [
                  {
                    provider,
                    accountId: each.account_id,
                    linkedAt: each.created_at,
                    lastSignInAt: each.last_sign_in_at,
                  },
                ];
          }),
        },
      ];
    }),
  );
};

/** The account as it is now; `undefined` for one that is erased or was never there. */
export const signInAccount = async (
  executor: Executor,
  userId: string,
): Promise<SignInAccount | undefined> => (await signInAccounts(executor, [userId])).get(userId);

export interface WaysIn {
  readonly password: boolean;
  readonly mailedLink: boolean;
  readonly identities: readonly HeldIdentity[];
  readonly passkeys: readonly HeldPasskey[];
}

/** The passkeys that sign in: none where an organisation does, and of the others those of this server's host (D-566). */
const passkeysThatSignIn = (
  account: Pick<SignInAccount, 'organisationSignsIn' | 'passkeys'>,
  host: string | null,
): readonly HeldPasskey[] =>
  account.organisationSignsIn ? [] : account.passkeys.filter(({ rpId }) => rpId === host);

/** Those of the people whom a passkey signs in, by the same rule, for many at once. */
export const passkeySigners = async (
  executor: Executor,
  people: readonly (MadeBy & { readonly id: string })[],
  host: string | null,
): Promise<ReadonlySet<string>> => {
  if (host === null || people.length === 0) return new Set();
  const keys = await executor
    .selectFrom('passkeys')
    .select(['id', 'user_id', 'rp_id'])
    .where(
      'user_id',
      'in',
      people.map(({ id }) => id),
    )
    .execute();
  const keysOf = grouped(keys, (key) => key.user_id);
  const holders = people.filter(({ id }) => keysOf.has(id));
  const signIns = await signInsOf(executor, holders);
  return new Set(
    holders
      .filter(({ id }) => {
        const account = {
          organisationSignsIn: signIns.get(id)?.owner === 'organisation',
          passkeys: (keysOf.get(id) ?? []).map((key) => ({ id: key.id, rpId: key.rp_id })),
        };
        return passkeysThatSignIn(account, host).length > 0;
      })
      .map(({ id }) => id),
  );
};

export const waysIn = (account: SignInAccount, server: SignInServer): WaysIn => ({
  password: account.passwordHash !== null && server.passwordSignIn,
  mailedLink:
    server.mails &&
    mailedLinkFate(account, {
      singleSignOn:
        server.providers.singleSignOn &&
        account.identities.some(({ provider }) => provider === OIDC_PROVIDER_ID),
      googleConnected: server.providers.google,
    }) === 'link',
  identities: account.identities.filter(server.providers.takes),
  passkeys: passkeysThatSignIn(account, server.providers.passkeyHost),
});

/** Whether anything signs in to the account. */
export const hasWayIn = (account: SignInAccount, server: SignInServer): boolean => {
  const { password, mailedLink, identities, passkeys } = waysIn(account, server);
  return password || mailedLink || identities.length > 0 || passkeys.length > 0;
};

/** Whether something signs in to the account without this passkey of theirs. */
export const mayRemovePasskey = (
  account: SignInAccount,
  server: SignInServer,
  passkeyId: string,
): boolean =>
  hasWayIn({ ...account, passkeys: account.passkeys.filter(({ id }) => id !== passkeyId) }, server);

/** What is said of a way in that is not removed because nothing else would be left (D-507, D-566). */
export const lastWayIn = (): AppError =>
  new AppError({
    code: 'LAST_WAY_IN',
    message: 'Nothing else signs in to this account, so it cannot be removed.',
  });

/**
 * Whether linking a company's identity leaves nothing of the account's own that signs in: an organisation signs the person
 * in from then on, and no passkey does (D-566). An account nothing signs in to loses nothing by it.
 */
export const linkingTakesTheLastWayIn = (account: SignInAccount, server: SignInServer): boolean =>
  hasWayIn(account, server) && !hasWayIn({ ...account, organisationSignsIn: true }, server);

/** The columns of the person a provider's identity wrote, as they are without it (D-507). */
export const columnsWithout = {
  github: { github_id: null, github_login: null, github_connected_at: null },
  google: { google_made: false },
} as const;

/** The providers a person removes themselves: single sign-on is the server's to decide (D-200 §6). */
export type RemovableProvider = keyof typeof columnsWithout;

export const isRemovable = (provider: LinkedProvider): provider is RemovableProvider =>
  Object.hasOwn(columnsWithout, provider);

/** The account as it is once the provider is removed. */
const without = (account: SignInAccount, provider: RemovableProvider): SignInAccount => ({
  ...account,
  ...columnsWithout[provider],
  identities: account.identities.filter((identity) => identity.provider !== provider),
});

/** Whether the person may remove the provider now: theirs to remove, and something else signs in without it. */
export const mayRemove = (
  account: SignInAccount,
  server: SignInServer,
  provider: LinkedProvider,
): boolean => isRemovable(provider) && hasWayIn(without(account, provider), server);

/** Whether removing the provider leaves nothing but a link sent to the account's address. */
export const leavesOnlyEmailLink = (
  account: SignInAccount,
  server: SignInServer,
  provider: LinkedProvider,
): boolean => {
  if (!isRemovable(provider)) return false;
  const { password, mailedLink, identities, passkeys } = waysIn(without(account, provider), server);
  return mailedLink && !password && identities.length === 0 && passkeys.length === 0;
};

/** From what an auth is made of: its providers, its policy and whether it can send mail. The one place this is put together. */
export const signInServerNow = (
  providers: ConnectedProviders,
  policy: { readonly passwordSignIn: SignInServer['passwordSignIn'] },
  mailer: object | undefined,
): SignInServer => ({
  providers,
  passwordSignIn: policy.passwordSignIn,
  mails: mailer !== undefined,
});
