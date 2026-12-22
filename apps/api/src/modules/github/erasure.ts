/**
 * What an erased account leaves of its GitHub App connection (D-246, D-461): the sealed tokens they gave the App, which
 * GitHub is then asked to revoke (#993), and their own login on an installation of the App on their personal account
 * (#997). Called by the account's erasure, inside its transaction, after the `users` row took its placeholder name.
 */
import type { Transaction } from '@purlay/db';
import { revokeErasedAuthorization, type RevocationServices } from './app';

/**
 * The erased person's GitHub App connection forgotten, in the erasure's transaction: what GitHub is to be asked to revoke
 * is handed to `afterCommit`, so no call to GitHub is made while the transaction holds its locks, and none can undo the
 * erasure (#993).
 */
export const forgetGitHubConnectionOf = async (
  transaction: Transaction,
  userId: string,
  afterCommit: (task: (services: RevocationServices) => Promise<void>) => void,
): Promise<void> => {
  // The login of the personal account they installed the App on, which is their own GitHub login: replaced by the
  // name their account now has (`deleted-user-…`, as it is in `users`, which the erasure has just written). The
  // installation stays the workspace's, and an organisation's login names an organisation, not a person, so it stays.
  // The trail's `{ account }` on the connect and disconnect lines is not rewritten: it is append-only (I-9).
  await transaction
    .updateTable('github_app_installations')
    .set((eb) => ({
      account_login: eb.selectFrom('users').select('username').where('users.id', '=', userId),
    }))
    .where('connected_by', '=', userId)
    .where('account_type', '=', 'User')
    .execute();
  // The sealed tokens that let the App write to GitHub as them, with their GitHub login (D-246): the row's key
  // cascades from `users`, which an erasure keeps as the tombstone, so it never fires.
  const authorizations = await transaction
    .deleteFrom('github_user_authorizations')
    .where('user_id', '=', userId)
    .returning(['id', 'access_token_encrypted', 'refresh_token_encrypted'])
    .execute();
  for (const authorization of authorizations) {
    afterCommit(async (services) => {
      await revokeErasedAuthorization(services, authorization);
    });
  }
};
