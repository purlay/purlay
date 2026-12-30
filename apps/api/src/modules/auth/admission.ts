/**
 * Whom the server lets in: what its administrators ask of an account, read at every sign-in and wherever one is made. Admission is
 * independent of workspace roles, and an invitation is not an exemption. Who changes it, and how, is `administration/admission.ts`.
 */
import type { Executor } from '@purlay/db';
import { isOwnAddress, type AdmissionState, type ServerPreferences } from '@purlay/types';

export const readServerPreferences = async (db: Executor): Promise<ServerPreferences> => {
  const row = await db
    .selectFrom('server_settings')
    .select([
      'allowed_email_domains',
      'require_account_approval',
      'display_name',
      'support_url',
      'privacy_url',
      'terms_url',
    ])
    .where('id', '=', true)
    .executeTakeFirst();
  return {
    allowedEmailDomains: row?.allowed_email_domains ?? [],
    requireAccountApproval: row?.require_account_approval ?? false,
    displayName: row?.display_name ?? 'Purlay',
    supportUrl: row?.support_url ?? null,
    privacyUrl: row?.privacy_url ?? null,
    termsUrl: row?.terms_url ?? null,
  };
};

/** Whether an account may be made with the address: never one of the server's own, and one of the domains where some are named. */
export const emailDomainAllowed = (email: string, allowed: readonly string[]): boolean =>
  !isOwnAddress(email) &&
  (allowed.length === 0 || allowed.includes(email.slice(email.lastIndexOf('@') + 1).toLowerCase()));

/** The library's user includes our non-input columns. Missing fields occur in pre-upgrade test doubles. */
export const admissionStateOf = (user: unknown): AdmissionState | 'verify-email' => {
  if (typeof user !== 'object' || user === null) return 'approved';
  if (
    'admissionState' in user &&
    (user.admissionState === 'pending' || user.admissionState === 'denied')
  )
    return user.admissionState;
  if (
    'admissionRequiresVerifiedEmail' in user &&
    user.admissionRequiresVerifiedEmail === true &&
    (!('emailVerified' in user) || user.emailVerified !== true)
  )
    return 'verify-email';
  return 'approved';
};

/** The server as it is now, as far as an administrator's link to choose a password goes (D-503). */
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

export const limitsDomains = (server: LinkServer): boolean => server.allowedEmailDomains.length > 0;

/**
 * Whether a link the administrator passes on themselves lets a person in: what a server that sends no mail can be run with
 * (D-503 §13). Not where only some domains are let in, since only a letter proves an address.
 */
export const copiedLinksAdmit = (server: LinkServer): boolean =>
  server.passwordsOn && !limitsDomains(server);
