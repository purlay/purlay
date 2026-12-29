/**
 * Who may save a change of the server's settings, asked in the transaction that saves it and before anything is written:
 * still an administrator and still signed in, and for a way in or the mail server signed in a short while ago (D-517).
 */
import type { Transaction } from '@purlay/db';
import type { ServerPolicyRequest } from '@purlay/types';
import {
  lockServerAdministrator,
  lockServerAdministratorFor,
  serializeServerAdministrators,
} from '../administration/changes';
import type { ActAskingRecentSignIn } from '../administration/recent-sign-in';
import type { SettingsChange } from './runtime';
import type { ServerAdminSession } from './setup';

/** The administrator, held as they are now. */
export const authorizedChange = (
  change: SettingsChange,
  admin: ServerAdminSession,
): SettingsChange => ({
  ...change,
  beforeSave: async (transaction): Promise<void> => {
    await lockServerAdministrator(transaction, admin);
  },
});

/**
 * The same for a way in or the mail server (D-517). The caller has asked already, before anything was tried; this asks
 * again in the transaction that saves, since the try may have taken the session past its fifteen minutes.
 */
export const recentlyAuthorizedChange = (
  change: SettingsChange,
  admin: ServerAdminSession,
  act: ActAskingRecentSignIn,
): SettingsChange => ({
  ...change,
  beforeSave: async (transaction): Promise<void> => {
    await lockServerAdministratorFor(transaction, admin, change.clock, act);
  },
});

const arePasswordsOff = async (transaction: Transaction): Promise<boolean> =>
  (await transaction
    .selectFrom('server_settings')
    .select('id')
    .where('password_sign_in', '=', false)
    .executeTakeFirst()) !== undefined;

/**
 * The same for one rule of the sign-in policy: letting passwords sign in where they did not opens a way in, and asks
 * (D-517). Read under the lock every change of the settings takes, so that no change in between is missed.
 */
export const authorizedPolicyChange = (
  change: SettingsChange,
  admin: ServerAdminSession,
  policy: ServerPolicyRequest,
): SettingsChange => ({
  ...change,
  beforeSave: async (transaction): Promise<void> => {
    await serializeServerAdministrators(transaction);
    if ('passwordSignIn' in policy && policy.passwordSignIn && (await arePasswordsOff(transaction)))
      await lockServerAdministratorFor(transaction, admin, change.clock, 'passwordSignIn');
    else await lockServerAdministrator(transaction, admin);
  },
});
