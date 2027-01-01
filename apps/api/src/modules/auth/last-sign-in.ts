/**
 * When a person last signed in by each way their account has (#2517, D-562). Written in the transaction that makes the
 * session, beside the record of what opened it (`authentication-evidence.ts`): that record goes with its session, and this
 * outlives it. Never in the past of what is there, so two sign-ins at once leave the later one, in whichever order they end.
 *
 * A session handed to the application, a second step confirmed in an open session and a sign-in that still waits for its code
 * are no sign-in by that way, and are not written.
 */
import { sql, type Executor } from '@purlay/db';
import type { LinkedProvider } from '@purlay/types';
import { GOOGLE_PROVIDER_ID } from './google';
import { PASSWORD_PROVIDER_ID } from './held-password';
import { OIDC_PROVIDER_ID } from './oidc';
import type { PrimaryAuthenticationProof } from './authentication-evidence';

/** The rows of `accounts` a way signs in with. */
const ROWS_OF = {
  password: PASSWORD_PROVIDER_ID,
  github: 'github' satisfies LinkedProvider,
  google: GOOGLE_PROVIDER_ID,
  server_oidc: OIDC_PROVIDER_ID,
} as const;

export const rememberSignIn = async (
  executor: Executor,
  userId: string,
  { method, authenticatedAt }: Pick<PrimaryAuthenticationProof, 'method' | 'authenticatedAt'>,
): Promise<void> => {
  // A company's sign-in is no way of the account's own; its binding keeps when it last was (`last_authenticated_at`).
  // A passkey has a row of its own and no row of `accounts`: its sign-in writes the day there (D-566).
  if (method === 'company_oidc' || method === 'passkey') return;
  if (method === 'email_link') {
    await executor
      .updateTable('users')
      .set({ email_sign_in_at: sql<Date>`greatest(email_sign_in_at, ${authenticatedAt})` })
      .where('id', '=', userId)
      .execute();
    return;
  }
  // `updated_at` stays: of a password it says when that was chosen.
  await executor
    .updateTable('accounts')
    .set({ last_sign_in_at: sql<Date>`greatest(last_sign_in_at, ${authenticatedAt})` })
    .where('user_id', '=', userId)
    .where('provider_id', '=', ROWS_OF[method])
    .execute();
};

/**
 * An erasure takes the days with it; one that ran on a server from before them left the letter's on the row, which stays.
 * The hourly sweep calls this, so it steps over a row somebody holds (`person-locks.ts`).
 */
export const forgetErasedSignIns = async (executor: Executor): Promise<void> => {
  await executor
    .updateTable('users')
    .set({ email_sign_in_at: null })
    .where('id', 'in', (query) =>
      query
        .selectFrom('users')
        .select('id')
        .where('deleted_at', 'is not', null)
        .where('email_sign_in_at', 'is not', null)
        .forUpdate()
        .skipLocked(),
    )
    .execute();
};
