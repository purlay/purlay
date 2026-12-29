/**
 * An administrator's link to choose a password (D-503): what is kept of one, for whom it may be made, and whether it
 * still opens. One rule for the making, the list, the page that shows it and the use, so none can say another thing.
 */
import { Type, type Static } from '@sinclair/typebox';
import { Value } from '@sinclair/typebox/value';
import type { Executor } from '@purlay/db';
import type { PasswordLinkRefusedDetails } from '@purlay/types';
import { tokenDigest } from '../../platform/tokens';
import { madeByGitHub, madeByGoogle } from '../auth/magic-link';
import { readServerPreferences } from './admission';

/** The row's `value`, as JSON. The token is nowhere in it: the row's `identifier` holds its digest. */
export const KeptLink = Type.Object({
  userId: Type.String(),
  /** The account's address when the link was made: another one now, and the link is not for it any more. */
  email: Type.String(),
  /** The administrator who made it, and who must still be one when it is used. */
  issuedBy: Type.String(),
  /** Whether it was mailed to the address, which proves it, or handed to the administrator to pass on. */
  delivery: Type.Union([Type.Literal('mailed'), Type.Literal('copied')]),
});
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
  /** Whether only the addresses of some domains are let in. */
  readonly limitsDomains: boolean;
}

export const linkServer = async (
  executor: Executor,
  passwordsOn: boolean,
): Promise<LinkServer> => ({
  passwordsOn,
  limitsDomains: (await readServerPreferences(executor)).allowedEmailDomains.length > 0,
});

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
  if (delivery === 'copied' && (server.limitsDomains || account.awaitsProof)) return 'needs-mail';
  return undefined;
};

/** A link's row in `verifications`. */
export interface LinkRow {
  readonly id: string;
  readonly value: string;
  readonly expires_at: Date;
}

export interface OpenLink {
  readonly id: string;
  readonly expiresAt: Date;
  readonly kept: KeptLink;
  readonly account: LinkAccount;
  readonly madeBy: { readonly id: string; readonly displayName: string };
}

export const keptIn = (value: string): KeptLink | undefined => {
  const kept: unknown = JSON.parse(value);
  return Value.Check(KeptLink, kept) ? kept : undefined;
};

/** Those of `rows` that still open, in their order: made by somebody who is an administrator now, for an account as it is now. */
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
    links.map(({ kept }) => kept.userId),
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
    const account = accounts.get(kept.userId);
    const maker = makers.find((each) => each.id === kept.issuedBy);
    if (account === undefined || maker === undefined || account.email !== kept.email) return [];
    if (refusalOf(account, server, kept.delivery) !== undefined) return [];
    return [
      {
        id: row.id,
        expiresAt: row.expires_at,
        kept,
        account,
        madeBy: { id: maker.id, displayName: maker.display_name },
      },
    ];
  });
};
