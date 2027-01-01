/**
 * Who an account's sign-in belongs to (D-540): the one answer for whether its person may choose a first password
 * (`first-password.ts`) and whether an administrator's link may give it one (`administration/password-link-rules.ts`).
 *
 * It says nothing of an account that has a password: nobody loses one by it.
 */
import type { Executor } from '@purlay/db';
import type { LinkedProvider } from '@purlay/types';
import { grouped } from '../../platform/grouped';
import { GOOGLE_PROVIDER_ID } from './google';
import { HOLDS_PASSWORD, PASSWORD_PROVIDER_ID } from './held-password';
import { madeByGitHub, madeByGoogle, type MailedAccount } from './magic-link';
import { OIDC_PROVIDER_ID } from './oidc';

/** The library's name for a provider's rows, as the closed word; nothing for a password or a company's own provider. */
export const linkedProvider = (providerId: string): LinkedProvider | undefined =>
  providerId === 'github' || providerId === GOOGLE_PROVIDER_ID || providerId === OIDC_PROVIDER_ID
    ? providerId
    : undefined;

/**
 * `organisation` — single sign-on, a company's own provider or its directory signs the person in, and decides who still
 * works there (D-200 §6). `provider` — GitHub or Google made the account, on their word for the address. `linked` — it was
 * made by its address, and GitHub or Google signs in to it as well. `address` — its address alone.
 */
export type SignInOwner = 'organisation' | 'provider' | 'linked' | 'address';

export type MadeBy = Pick<MailedAccount, 'github_id' | 'github_connected_at' | 'google_made'>;

const ownerOf = (
  account: MadeBy,
  providerIds: readonly string[],
  inDirectory: boolean,
): SignInOwner => {
  const outside = providerIds.filter((id) => id !== PASSWORD_PROVIDER_ID);
  // A provider this does not know by name is a company's own, or one added later: never opened by mistake.
  const known = (id: string): boolean =>
    linkedProvider(id) !== undefined && id !== OIDC_PROVIDER_ID;
  if (inDirectory || !outside.every(known)) return 'organisation';
  if (madeByGitHub(account) || madeByGoogle(account)) return 'provider';
  return outside.length > 0 ? 'linked' : 'address';
};

/** What is read of each account's ways in: whose they are, and whether one of them is a password. */
export interface HeldSignIn {
  readonly owner: SignInOwner;
  readonly hasPassword: boolean;
}

export const signInsOf = async (
  executor: Executor,
  people: readonly (MadeBy & { readonly id: string })[],
): Promise<ReadonlyMap<string, HeldSignIn>> => {
  const ids = people.map(({ id }) => id);
  if (ids.length === 0) return new Map();
  const accounts = await executor
    .selectFrom('accounts')
    .select(['user_id', 'provider_id', HOLDS_PASSWORD.as('holds_password')])
    .where('user_id', 'in', ids)
    .execute();
  const provided = await executor
    .selectFrom('workspace_directory_identity_links')
    .select('user_id')
    .where('user_id', 'in', ids)
    .execute();
  const accountsOf = grouped(accounts, (each) => each.user_id);
  const inDirectory = new Set(provided.map((each) => each.user_id));
  return new Map(
    people.map((person) => {
      const own = accountsOf.get(person.id) ?? [];
      return [
        person.id,
        {
          owner: ownerOf(
            person,
            own.map((each) => each.provider_id),
            inDirectory.has(person.id),
          ),
          hasPassword: own.some((each) => each.holds_password),
        },
      ];
    }),
  );
};
