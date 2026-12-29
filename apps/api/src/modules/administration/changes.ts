/** Audited changes to server authority. Always called inside the caller's transaction. */
import { sql, type Transaction } from '@purlay/db';
import type { Clock } from '../../platform/clock';
import { AppError } from '../../platform/errors';
import { currentRequest } from '../../platform/logging';
import { recordServerAudit } from '../audit/server-audit';
import { forgetAdministratorLinks, forgetLinksMadeBy } from '../auth/chosen-password';
import { holdSessionsOf } from '../auth/person-locks';
import { revokeAllSessions } from '../auth/sessions';
import { operateQuota } from '../attachments/quota';
import type { ServerAdminSession } from '../setup/setup';
import {
  applyEntitlements,
  type EntitlementCatalogue,
  type EntitlementWrite,
} from '../entitlements/apply';
import { requireRecentAdministrator, type ActAskingRecentSignIn } from './recent-sign-in';

/** All authority changes use this lock first, then recheck the actor, before locking a target. */
export const serializeServerAdministrators = async (tx: Transaction): Promise<void> => {
  await sql`select pg_advisory_xact_lock(hashtextextended('purlay.server-administrators', 0))`.execute(
    tx,
  );
};

/**
 * The administrator, as they are now, held for the change. Their session comes before their account, as everywhere
 * (`auth/person-locks.ts`): the trail names it, and it may be ending at this moment. `ending` is whose sessions the
 * change may end, all of them held first: they may be the administrator's own.
 */
export const lockServerAdministrator = async (
  tx: Transaction,
  admin: ServerAdminSession,
  ending?: string,
): Promise<void> => {
  await serializeServerAdministrators(tx);
  if (ending !== undefined) await holdSessionsOf(tx, ending);
  const sessionId = currentRequest()?.sessionId;
  const signedIn =
    sessionId === undefined ||
    (await tx
      .selectFrom('sessions')
      .select('id')
      .where('id', '=', sessionId)
      .forKeyShare()
      .executeTakeFirst()) !== undefined;
  const actor = await tx
    .selectFrom('users')
    .select('id')
    .where('id', '=', admin.userId)
    .where('is_server_admin', '=', true)
    .where('deleted_at', 'is', null)
    .where('suspended_at', 'is', null)
    .forShare()
    .executeTakeFirst();
  if (!signedIn || actor === undefined)
    throw new AppError({ code: 'ROUTE_NOT_FOUND', message: 'No such route.' });
};

/**
 * The same for an act that asks for a recent sign-in (D-517): weighed again here, at the saving, and before the account is
 * held, since it holds the session.
 */
export const lockServerAdministratorFor = async (
  tx: Transaction,
  admin: ServerAdminSession,
  clock: Clock,
  act: ActAskingRecentSignIn,
): Promise<void> => {
  await serializeServerAdministrators(tx);
  await requireRecentAdministrator(tx, admin, clock.now(), act);
  await lockServerAdministrator(tx, admin);
};

export const changeServerAdministrator = async (
  tx: Transaction,
  clock: Clock,
  admin: ServerAdminSession,
  userId: string,
  granted: boolean,
): Promise<void> => {
  // Taking the role back asks nothing: it is what one does when an account is no longer to be trusted.
  if (granted) await lockServerAdministratorFor(tx, admin, clock, 'grantAdministrator');
  else await lockServerAdministrator(tx, admin);
  const user = await tx
    .selectFrom('users')
    .select(['id', 'email', 'is_server_admin', 'suspended_at', 'email_verified', 'admission_state'])
    .where('id', '=', userId)
    .where('deleted_at', 'is', null)
    .forUpdate()
    .executeTakeFirst();
  if (user === undefined)
    throw new AppError({ code: 'USER_NOT_FOUND', message: 'No such account.' });
  if (user.is_server_admin === granted) return;
  if (
    granted &&
    (user.suspended_at !== null || !user.email_verified || user.admission_state !== 'approved')
  ) {
    throw new AppError({
      code: 'FORBIDDEN',
      message: 'Only an active account with a verified email can administer the server.',
    });
  }
  if (!granted) {
    const others = await tx
      .selectFrom('users')
      .select('id')
      .where('id', '!=', userId)
      .where('is_server_admin', '=', true)
      .where('deleted_at', 'is', null)
      .where('suspended_at', 'is', null)
      .limit(1)
      .execute();
    if (others.length === 0)
      throw new AppError({
        code: 'FORBIDDEN',
        message: 'The server must keep at least one active administrator.',
      });
  }
  await tx
    .updateTable('users')
    .set({ is_server_admin: granted, updated_at: clock.now() })
    .where('id', '=', userId)
    .execute();
  // A link to choose a password that is dead for the role alone would open again when the role changes back (D-503).
  if (granted) await forgetAdministratorLinks(tx, user);
  else await forgetLinksMadeBy(tx, userId);
  await recordServerAudit(tx, clock, {
    actorUserId: admin.userId,
    action: granted ? 'server.admin_granted' : 'server.admin_revoked',
    targetUserId: userId,
  });
};

export const revokeServerUserSessions = async (
  tx: Transaction,
  clock: Clock,
  admin: ServerAdminSession,
  userId: string,
): Promise<readonly string[]> => {
  await lockServerAdministrator(tx, admin, userId);
  const user = await tx
    .selectFrom('users')
    .select('id')
    .where('id', '=', userId)
    .where('deleted_at', 'is', null)
    .forUpdate()
    .executeTakeFirst();
  if (user === undefined)
    throw new AppError({ code: 'USER_NOT_FOUND', message: 'No such account.' });
  // The trail first: its row names the session that asked, which is one of these when the account is one's own.
  await recordServerAudit(tx, clock, {
    actorUserId: admin.userId,
    action: 'server.sessions_revoked',
    targetUserId: userId,
  });
  return await revokeAllSessions(tx, userId);
};

/**
 * Two-step verification turned off for a person who lost their app and their backup codes (D-504): whether it was on.
 * Their sessions stay open and nothing else of the account changes. Never the administrator's own account: with a
 * session alone it would be a way around the code that turning it off asks of everybody.
 */
export const turnOffServerUserTwoFactor = async (
  tx: Transaction,
  clock: Clock,
  admin: ServerAdminSession,
  userId: string,
): Promise<boolean> => {
  await lockServerAdministratorFor(tx, admin, clock, 'turnOffTwoFactor');
  if (userId === admin.userId)
    throw new AppError({
      code: 'FORBIDDEN',
      message: 'Turn off your own two-step verification in your account settings.',
    });
  const user = await tx
    .selectFrom('users')
    .select('two_factor_enabled')
    .where('id', '=', userId)
    .where('deleted_at', 'is', null)
    .forUpdate()
    .executeTakeFirst();
  if (user === undefined)
    throw new AppError({ code: 'USER_NOT_FOUND', message: 'No such account.' });
  if (!user.two_factor_enabled) return false;
  await tx.deleteFrom('two_factors').where('user_id', '=', userId).execute();
  await tx
    .updateTable('users')
    .set({ two_factor_enabled: false, updated_at: clock.now() })
    .where('id', '=', userId)
    .execute();
  await recordServerAudit(tx, clock, {
    actorUserId: admin.userId,
    action: 'server.two_factor_turned_off',
    targetUserId: userId,
  });
  return true;
};

export const changeServerQuota = async (
  tx: Transaction,
  clock: Clock,
  admin: ServerAdminSession,
  workspaceId: string,
  quotaBytes: number,
): Promise<void> => {
  await lockServerAdministrator(tx, admin);
  const workspace = await tx
    .selectFrom('workspaces')
    .select(['slug', 'storage_quota_bytes'])
    .where('id', '=', workspaceId)
    .where('deleted_at', 'is', null)
    .forUpdate()
    .executeTakeFirst();
  if (workspace === undefined)
    throw new AppError({ code: 'WORKSPACE_NOT_FOUND', message: 'No such workspace.' });
  if (BigInt(workspace.storage_quota_bytes) === BigInt(quotaBytes)) return;
  await operateQuota(tx, clock, workspace.slug, BigInt(quotaBytes));
  await recordServerAudit(tx, clock, {
    actorUserId: admin.userId,
    action: 'server.quota_changed',
    targetWorkspaceId: workspaceId,
  });
};

/**
 * The server administrator's grant of one module to one workspace, or its withdrawal (D-289), and the people to tell when it
 * changed something: nobody when it said what the table already said.
 */
export const changeWorkspaceModule = async (
  tx: Transaction,
  clock: Clock,
  admin: ServerAdminSession,
  catalogue: EntitlementCatalogue,
  write: EntitlementWrite,
): Promise<readonly string[]> => {
  await lockServerAdministrator(tx, admin);
  const changes = await applyEntitlements(
    tx,
    clock,
    catalogue,
    { source: 'operator', userId: admin.userId },
    [write],
  );
  if (changes.length === 0) return [];
  const members = await tx
    .selectFrom('workspace_members')
    .select('user_id')
    .where('workspace_id', '=', write.workspaceId)
    .execute();
  return members.map((member) => member.user_id);
};
