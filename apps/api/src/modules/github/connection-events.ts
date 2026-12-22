/**
 * What GitHub tells the App about its connections, applied (D-246 §1, §5, D-461): access ends when GitHub says it does.
 *
 * - `installation` `deleted`: every workspace that connected that installation lets it go — its links stay.
 * - `installation` `suspend` and `unsuspend`: kept, and said; a suspended installation is used for nothing.
 * - `github_app_authorization` `revoked`: the person revoked the App on GitHub; their tokens are forgotten.
 *
 * The App's one address is a module's receiver (chat's `github-app-webhook.ts`), which checks the signature, records the
 * delivery and calls this in the transaction that records it. Where no module that receives it runs, nothing hears these
 * events: a removed installation is then seen only as GitHub refusing the calls made through it.
 */
import type { Executor } from '@purlay/db';
import type { Clock } from '../../platform/clock';
import { recordAudit } from '../audit/audit';

/** A change to a connection, as GitHub's event says it. */
export type ConnectionEvent =
  | { readonly kind: 'removed'; readonly installationId: number }
  | { readonly kind: 'suspended'; readonly installationId: number; readonly suspended: boolean }
  | { readonly kind: 'revoked'; readonly githubUserId: number };

/** A change applied, in the transaction that records its delivery. */
export const applyConnectionEvent = async (
  transaction: Executor,
  clock: Clock,
  change: ConnectionEvent,
): Promise<void> => {
  switch (change.kind) {
    case 'removed': {
      const removed = await transaction
        .deleteFrom('github_app_installations')
        .where('installation_id', '=', String(change.installationId))
        .returning(['id', 'workspace_id', 'account_login'])
        .execute();
      // GitHub let it go, not a person: the trail says so with nobody as the actor.
      for (const row of removed) {
        await recordAudit(transaction, clock, {
          workspaceId: row.workspace_id,
          actorUserId: null,
          action: 'integration.app_disconnected',
          targetType: 'integration',
          targetId: row.id,
          metadata: { account: row.account_login },
        });
      }
      return;
    }
    case 'suspended':
      await transaction
        .updateTable('github_app_installations')
        .set({ suspended_at: change.suspended ? clock.now() : null })
        .where('installation_id', '=', String(change.installationId))
        .execute();
      return;
    case 'revoked':
      await transaction
        .deleteFrom('github_user_authorizations')
        .where('github_user_id', '=', String(change.githubUserId))
        .execute();
      return;
  }
};
