/**
 * An administrator's link to choose a password (D-503): what is kept of one, for whom it may be made, an account there is or
 * a person who has none yet, and whether it still opens. One rule for the making, the list, the page that shows it and the use, so none can say another thing.
 */
import { Type, type Static } from '@sinclair/typebox';
import { Value } from '@sinclair/typebox/value';
import type { Executor } from '@purlay/db';
import { SignInLocale, type PasswordLinkRefusedDetails } from '@purlay/types';
import { tokenDigest } from '../../platform/tokens';
import { madeByGitHub, madeByGoogle } from '../auth/magic-link';
import { emailDomainAllowed, readServerPreferences } from './admission';

const EveryLink = {
  /** The address when the link was made: an account that has another one now is not the link's any more. */
  email: Type.String(),
  /** The administrator who made it, and who must still be one when it is used. */
  issuedBy: Type.String(),
  /** Whether it was mailed to the address, which proves it, or handed to the administrator to pass on. */
  delivery: Type.Union([Type.Literal('mailed'), Type.Literal('copied')]),
};

/** Kept for an account there is. */
const AccountLink = Type.Object({ ...EveryLink, userId: Type.String() });
type AccountLink = Static<typeof AccountLink>;

/** Kept for a person who has no account: it is made when the link is used. */
const PersonLink = Type.Object({
  ...EveryLink,
  userId: Type.Null(),
  /** What the administrator calls them, if they said. */
  name: Type.Union([Type.String(), Type.Null()]),
  /** The language the administrator chose for the letters: nobody has said theirs yet. */
  locale: SignInLocale,
});
type PersonLink = Static<typeof PersonLink>;

/** The row's `value`, as JSON. The token is nowhere in it: the row's `identifier` holds its digest. */
export const KeptLink = Type.Union([AccountLink, PersonLink]);
export type KeptLink = Static<typeof KeptLink>;

/** The counters of links made: by an administrator, and for an address. An erasure deletes both of the person's. */
export const linksMadeByKey = (userId: string): string => `purlay:password-link:maker:${userId}`;
export const linksForAddressKey = async (email: string): Promise<string> =>
  `purlay:password-link:address:${await tokenDigest(email.toLowerCase())}`;

/** An account as far as such a link goes. */
export interface LinkAccount {
  readonly id: string;
  readonly email: string;
  readonly name: string;
  readonly locale: 'en' | 'tr';
  readonly emailVerified: boolean;
  readonly hasPassword: boolean;
  readonly isServerAdmin: boolean;
  readonly suspended: boolean;
  readonly approved: boolean;
  /** Not let in until its address is proved, which it is not (`admissionStateOf`). */
  readonly awaitsProof: boolean;
  /** GitHub, Google, single sign-on or a company's directory made it or signs it in. */
  readonly signsInElsewhere: boolean;
}

/** The accounts among `ids` that are not erased, by id. */
export const linkAccounts = async (
  executor: Executor,
  ids: readonly string[],
): Promise<ReadonlyMap<string, LinkAccount>> => {
  if (ids.length === 0) return new Map();
  const people = await executor
    .selectFrom('users')
    .select([
      'id',
      'email',
      'display_name',
      'locale',
      'email_verified',
      'is_server_admin',
      'suspended_at',
      'admission_state',
      'admission_requires_verified_email',
      'github_id',
      'github_connected_at',
      'google_made',
    ])
    .where('id', 'in', ids)
    .where('deleted_at', 'is', null)
    .execute();
  const accounts = await executor
    .selectFrom('accounts')
    .select(['user_id', 'provider_id', 'password'])
    .where('user_id', 'in', ids)
    .execute();
  const provided = await executor
    .selectFrom('workspace_directory_identity_links')
    .select('user_id')
    .where('user_id', 'in', ids)
    .execute();
  return new Map(
    people.map((person) => {
      const own = accounts.filter((each) => each.user_id === person.id);
      return [
        person.id,
        {
          id: person.id,
          email: person.email,
          name: person.display_name,
          locale: person.locale === 'tr' ? 'tr' : 'en',
          emailVerified: person.email_verified,
          hasPassword: own.some(
            (each) => each.provider_id === 'credential' && each.password !== null,
          ),
          isServerAdmin: person.is_server_admin,
          suspended: person.suspended_at !== null,
          approved: person.admission_state === 'approved',
          awaitsProof: person.admission_requires_verified_email && !person.email_verified,
          signsInElsewhere:
            madeByGitHub(person) ||
            madeByGoogle(person) ||
            own.some((each) => each.provider_id !== 'credential') ||
            provided.some((each) => each.user_id === person.id),
        },
      ];
    }),
  );
};

/** The server as it is now, as far as such a link goes. */
export interface LinkServer {
  /** Whether a password signs in (D-239). */
  readonly passwordsOn: boolean;
  /** The only domains whose addresses are let in; none, and all are. */
  readonly allowedEmailDomains: readonly string[];
}

export const linkServer = async (
  executor: Executor,
  passwordsOn: boolean,
): Promise<LinkServer> => ({
  passwordsOn,
  allowedEmailDomains: (await readServerPreferences(executor)).allowedEmailDomains,
});

const limitsDomains = (server: LinkServer): boolean => server.allowedEmailDomains.length > 0;

/**
 * Whether a link the administrator passes on themselves lets a person in: what a server that sends no mail can be run with
 * (D-503 §13). Not where only some domains are let in, since only a letter proves an address.
 */
export const copiedLinksAdmit = (server: LinkServer): boolean =>
  server.passwordsOn && !limitsDomains(server);

/** Why no such link may be made for the account, or used for it; `undefined` where it may. */
export const refusalOf = (
  account: LinkAccount,
  server: LinkServer,
  delivery: KeptLink['delivery'],
): PasswordLinkRefusedDetails['reason'] | undefined => {
  if (!server.passwordsOn) return 'passwords-off';
  if (account.isServerAdmin) return 'administrator';
  if (account.suspended) return 'suspended';
  if (!account.approved) return 'not-approved';
  if (!account.hasPassword && account.signsInElsewhere) return 'other-sign-in';
  // Only a letter proves an address, and a copied link goes by none.
  if (delivery === 'copied' && (limitsDomains(server) || account.awaitsProof)) return 'needs-mail';
  return undefined;
};

/** The same for a person who has no account, whom the server knows by the address alone. */
export const refusalOfPerson = (
  email: string,
  server: LinkServer,
  delivery: KeptLink['delivery'],
): PasswordLinkRefusedDetails['reason'] | undefined => {
  if (!server.passwordsOn) return 'passwords-off';
  if (!emailDomainAllowed(email, server.allowedEmailDomains)) return 'domain-not-allowed';
  if (delivery === 'copied' && limitsDomains(server)) return 'needs-mail';
  return undefined;
};

/** Those of the addresses, each one mailbox as it is stored, that an account has. */
export const addressesTaken = async (
  executor: Executor,
  emails: readonly string[],
): Promise<ReadonlySet<string>> => {
  if (emails.length === 0) return new Set();
  const taken = await executor
    .selectFrom('users')
    .select('email')
    .where('email', 'in', emails)
    .execute();
  return new Set(taken.map(({ email }) => email));
};

/** A link's row in `verifications`. */
export interface LinkRow {
  readonly id: string;
  readonly value: string;
  readonly expires_at: Date;
}

/** Whom a link is for: the account as it is now, or the person whose account its use makes. */
type LinkHolder =
  | { readonly kept: AccountLink; readonly account: LinkAccount }
  | { readonly kept: PersonLink; readonly account: undefined };

export type OpenLink = LinkHolder & {
  readonly id: string;
  readonly expiresAt: Date;
  readonly madeBy: { readonly id: string; readonly displayName: string };
};

export const keptIn = (value: string): KeptLink | undefined => {
  const kept: unknown = JSON.parse(value);
  return Value.Check(KeptLink, kept) ? kept : undefined;
};

/**
 * Whom the link is for, if it may still be used for them. An address that got an account since the link was made, by whichever
 * way, is that account's: the link neither makes a second nor touches it.
 */
const holderOf = (
  kept: KeptLink,
  server: LinkServer,
  accounts: ReadonlyMap<string, LinkAccount>,
  taken: ReadonlySet<string>,
): LinkHolder | undefined => {
  if (kept.userId === null)
    return taken.has(kept.email) || refusalOfPerson(kept.email, server, kept.delivery) !== undefined
      ? undefined
      : { kept, account: undefined };
  const account = accounts.get(kept.userId);
  if (account?.email !== kept.email) return undefined;
  if (refusalOf(account, server, kept.delivery) !== undefined) return undefined;
  return { kept, account };
};

/** Those of `rows` that still open, in their order: made by somebody who is an administrator now, for whom they may be used now. */
export const openAmong = async (
  executor: Executor,
  passwordsOn: boolean,
  rows: readonly LinkRow[],
): Promise<readonly OpenLink[]> => {
  const links = rows.flatMap((row) => {
    const kept = keptIn(row.value);
    return kept === undefined ? [] : [{ row, kept }];
  });
  if (links.length === 0) return [];
  const server = await linkServer(executor, passwordsOn);
  const accounts = await linkAccounts(
    executor,
    links.flatMap(({ kept }) => (kept.userId === null ? [] : [kept.userId])),
  );
  const taken = await addressesTaken(
    executor,
    links.flatMap(({ kept }) => (kept.userId === null ? [kept.email] : [])),
  );
  const makers = await executor
    .selectFrom('users')
    .select(['id', 'display_name'])
    .where(
      'id',
      'in',
      links.map(({ kept }) => kept.issuedBy),
    )
    .where('is_server_admin', '=', true)
    .where('deleted_at', 'is', null)
    .where('suspended_at', 'is', null)
    .execute();
  return links.flatMap(({ row, kept }) => {
    const maker = makers.find((each) => each.id === kept.issuedBy);
    const holder = holderOf(kept, server, accounts, taken);
    if (maker === undefined || holder === undefined) return [];
    return [
      {
        ...holder,
        id: row.id,
        expiresAt: row.expires_at,
        madeBy: { id: maker.id, displayName: maker.display_name },
      },
    ];
  });
};
