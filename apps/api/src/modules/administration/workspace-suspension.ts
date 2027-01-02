/**
 * A workspace that the server's administrator closes to everybody in it, with a reason, and opens again (D-569).
 *
 * - **Closed, and whole underneath**: nothing in it is changed. The guard refuses it (`platform/tenancy.ts`), and everything
 *   else asks `platform/workspace-standing.ts`.
 * - **One transaction**, in the order of `auth/person-locks.ts`: the administrators' lock and their session, the workspace
 *   alone, the administrator again. Who was at work in it has ended by then; who waited asks again and is refused.
 * - **Asked twice is asked once**: the second changes and records nothing, and the first reason stays.
 * - **On both trails, without the reason**: it names people as it likes, and a trail is never erased. The row holds it.
 */
import type { Executor, Transaction } from '@purlay/db';
import type { Clock } from '../../platform/clock';
import {
  publication,
  publishAfterCommit,
  publishWorkspaceClosed,
  publishWorkspaceUpdated,
  type EventBus,
} from '../../platform/events';
import type { Logger } from '../../platform/logging';
import { workspaceNotFound } from '../../platform/tenancy';
import { atomicallyOn } from '../../platform/transactions';
import { existingWorkspace } from '../../platform/workspace-standing';
import { recordAudit } from '../audit/audit';
import { recordServerAudit } from '../audit/server-audit';
import { holdWorkspacesAlone } from '../auth/person-locks';
import {
  holdAdministratorSession,
  lockServerAdministrator,
  type ServerAdminSession,
} from '../auth/server-administrator';
import type { WorkspaceChannels } from '../workspaces/channels-port';
import { workspaceAudience } from '../workspaces/deletion';

export interface SuspensionDependencies {
  readonly database: Executor;
  readonly clock: Clock;
  readonly bus: EventBus;
  readonly log: Logger;
  /** The channels of the workspace, whose subscriptions end with its suspension. */
  readonly workspaceChannels: WorkspaceChannels;
}

/** Who is told after the commit: nobody where nothing changed. */
interface Told {
  readonly memberIds: readonly string[];
  readonly channelIds: readonly string[];
}

const NOBODY: Told = { memberIds: [], channelIds: [] };

/** Takes the workspace alone in the locks' order, and answers whether it is suspended now. */
const holdWorkspaceFor = async (
  tx: Transaction,
  admin: ServerAdminSession,
  workspaceId: string,
): Promise<boolean> => {
  await holdAdministratorSession(tx);
  await holdWorkspacesAlone(tx, [workspaceId]);
  await lockServerAdministrator(tx, admin);
  const workspace = await tx
    .selectFrom('workspaces')
    .select('suspended_at')
    .where('id', '=', workspaceId)
    .where(existingWorkspace())
    .executeTakeFirst();
  if (workspace === undefined) throw workspaceNotFound();
  return workspace.suspended_at !== null;
};

/** What each act is called on the workspace's own trail and on the server's. */
const RECORDED = {
  suspended: {
    inside: { action: 'workspace.suspended' },
    server: { action: 'server.workspace_suspended' },
  },
  restored: {
    inside: { action: 'workspace.restored' },
    server: { action: 'server.workspace_restored' },
  },
} as const;

const record = async (
  tx: Transaction,
  clock: Clock,
  admin: ServerAdminSession,
  workspaceId: string,
  done: keyof typeof RECORDED,
): Promise<void> => {
  await recordAudit(tx, clock, {
    workspaceId,
    actorUserId: admin.userId,
    ...RECORDED[done].inside,
    targetType: 'workspace',
    targetId: workspaceId,
  });
  await recordServerAudit(tx, clock, {
    actorUserId: admin.userId,
    ...RECORDED[done].server,
    targetWorkspaceId: workspaceId,
  });
};

const suspendWithin = async (
  tx: Transaction,
  { clock, workspaceChannels }: SuspensionDependencies,
  admin: ServerAdminSession,
  workspaceId: string,
  reason: string,
): Promise<Told> => {
  if (await holdWorkspaceFor(tx, admin, workspaceId)) return NOBODY;
  const now = clock.now();
  await tx
    .updateTable('workspaces')
    .set({
      suspended_at: now,
      suspended_by: admin.userId,
      suspension_reason: reason,
      updated_at: now,
    })
    .where('id', '=', workspaceId)
    .execute();
  await record(tx, clock, admin, workspaceId, 'suspended');
  return await workspaceAudience(tx, workspaceChannels, workspaceId);
};

const restoreWithin = async (
  tx: Transaction,
  { clock, workspaceChannels }: SuspensionDependencies,
  admin: ServerAdminSession,
  workspaceId: string,
): Promise<Told> => {
  if (!(await holdWorkspaceFor(tx, admin, workspaceId))) return NOBODY;
  const now = clock.now();
  await tx
    .updateTable('workspaces')
    .set({
      suspended_at: null,
      suspended_by: null,
      suspension_reason: null,
      suspension_lifted_at: now,
      updated_at: now,
    })
    .where('id', '=', workspaceId)
    .execute();
  await record(tx, clock, admin, workspaceId, 'restored');
  return await workspaceAudience(tx, workspaceChannels, workspaceId);
};

/** Each member's open tabs read their workspaces again. */
const tellMembers = async (
  { bus, clock }: SuspensionDependencies,
  workspaceId: string,
  { memberIds }: Told,
): Promise<void> => {
  await publishWorkspaceUpdated(bus, clock, memberIds, workspaceId);
};

/**
 * Closes it. Every subscription to a channel of it ends, as at a deletion, and the members' tabs are told. The sockets stay:
 * a session may be at work in other workspaces.
 */
export const suspendWorkspace = async (
  dependencies: SuspensionDependencies,
  admin: ServerAdminSession,
  workspaceId: string,
  reason: string,
): Promise<void> => {
  const { database, clock, bus, log } = dependencies;
  const told = await atomicallyOn(database)(
    async (tx) => await suspendWithin(tx, dependencies, admin, workspaceId, reason),
  );
  await publishAfterCommit(log, [
    [
      publication('ACCESS_REVOKED', () => publishWorkspaceClosed(bus, clock, told.channelIds)),
      publication('WORKSPACE_UPDATED', () => tellMembers(dependencies, workspaceId, told)),
    ],
  ]);
};

/** Opens it again, as it was. */
export const restoreWorkspace = async (
  dependencies: SuspensionDependencies,
  admin: ServerAdminSession,
  workspaceId: string,
): Promise<void> => {
  const told = await atomicallyOn(dependencies.database)(
    async (tx) => await restoreWithin(tx, dependencies, admin, workspaceId),
  );
  await publishAfterCommit(dependencies.log, [
    [publication('WORKSPACE_UPDATED', () => tellMembers(dependencies, workspaceId, told))],
  ]);
};
