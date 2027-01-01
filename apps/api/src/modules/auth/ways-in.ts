/**
 * What signs in to an account on this server as it is set now (D-507): its password, a link sent to its address, and
 * each outside identity linked to it. One answer for the card that shows it (`my-sign-in.ts`) and for the rule that the
 * last of them is never removed (`remove-identity.ts`), so the two cannot disagree.
 */
import type { Executor } from '@purlay/db';
import type { LinkedProvider } from '@purlay/types';
import { GOOGLE_PROVIDER_ID } from './google';
import { HOLDS_PASSWORD } from './held-password';
import { mailedLinkFate, type MailedAccount } from './magic-link';
import { OIDC_PROVIDER_ID } from './oidc';

/** An outside identity as `accounts` keeps it. */
interface HeldIdentity {
  readonly provider: LinkedProvider;
  readonly accountId: string;
  readonly linkedAt: Date;
  readonly lastSignInAt: Date | null;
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
}

/** The outside providers this server signs in with now. */
export interface ConnectedProviders {
  readonly google: boolean;
  readonly singleSignOn: boolean;
  /** Whether this very identity may sign in: its provider is connected and, for single sign-on, of the same issuer. */
  readonly takes: (identity: Pick<HeldIdentity, 'provider' | 'accountId'>) => boolean;
}

export interface SignInServer {
  readonly providers: ConnectedProviders;
  /** Whether a password signs in (D-239). */
  readonly passwordSignIn: boolean;
  /** Whether the server can send mail, so a link can be asked for. */
  readonly mails: boolean;
}

/** The library's name for a provider's rows, as the closed word; nothing for a password or a company's own provider. */
export const linkedProvider = (providerId: string): LinkedProvider | undefined =>
  providerId === 'github' || providerId === GOOGLE_PROVIDER_ID || providerId === OIDC_PROVIDER_ID
    ? providerId
    : undefined;

/** The account as it is now; `undefined` for one that is erased or was never there. */
export const signInAccount = async (
  executor: Executor,
  userId: string,
): Promise<SignInAccount | undefined> => {
  const person = await executor
    .selectFrom('users')
    .select([
      'email',
      'email_verified',
      'email_sign_in_at',
      'github_id',
      'github_login',
      'github_connected_at',
      'google_made',
      'two_factor_enabled',
    ])
    .where('id', '=', userId)
    .where('deleted_at', 'is', null)
    .executeTakeFirst();
  if (person === undefined) return undefined;
  const accounts = await executor
    .selectFrom('accounts')
    .select([
      'provider_id',
      'account_id',
      'password',
      'created_at',
      'updated_at',
      'last_sign_in_at',
      HOLDS_PASSWORD.as('holds_password'),
    ])
    .where('user_id', '=', userId)
    .orderBy('created_at')
    .orderBy('id')
    .execute();
  const password = accounts.find((each) => each.holds_password);
  return {
    ...person,
    passwordHash: password?.password ?? null,
    passwordTimes: password && {
      chosenAt: password.updated_at,
      lastSignInAt: password.last_sign_in_at,
    },
    identities: accounts.flatMap((each) => {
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
  };
};

export interface WaysIn {
  readonly password: boolean;
  readonly mailedLink: boolean;
  readonly identities: readonly HeldIdentity[];
}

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
});

/** Whether anything signs in to the account. */
export const hasWayIn = (account: SignInAccount, server: SignInServer): boolean => {
  const { password, mailedLink, identities } = waysIn(account, server);
  return password || mailedLink || identities.length > 0;
};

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
  const { password, mailedLink, identities } = waysIn(without(account, provider), server);
  return mailedLink && !password && identities.length === 0;
};
