/**
 * Deleting a workspace (D-242): asked for by an owner, or by the server's administrator (D-570), taken back within the grace
 * period, erased after it by `purge:workspaces` (`deletion-purge.ts`).
 *
 * - **Asked for typing its name**: the one act here that ends in an erasure. Of the owner's side an admin or a member is
 *   refused for what they are (`403`), after their membership has made the workspace exist for them; a stranger is the
 *   stranger's `404`.
 * - **Gone at once, for everybody**: `deleted_at` is set, and the tenancy guard has always refused a
 *   workspace with it — every route, every socket's next subscription, every invitation link. Its owners
 *   alone still see it, as a deletion they can take back (`closed-workspaces.ts`, read with `GET /api/me`).
 * - **Taken back by any owner**, not only the one who asked: until the job claims it, under the row's lock,
 *   which taking it back waits on too — so a cancellation and the erasure cannot both win. The administrator takes back
 *   only what an administrator asked for, whichever of them (`administratorsDeletion`).
 * - **Asked twice is asked once** (D-33): the second answers the first's schedule and records nothing, and the deletion stays
 *   whose it was; taken back twice, the same.
 * - **Not an owner's to ask of one the server's administrator suspended** (D-569). Taken back it may be, and is then
 *   suspended as before.
 * - **On the workspace's trail**, both, with when its content goes — not the name, which the row keeps — and the
 *   administrator's on the server's trail too.
 */
import type { Executor, Transaction } from '@purlay/db';
import {
  WORKSPACE_DELETION_GRACE_DAYS,
  type Workspace,
  type WorkspaceDeletion,
  type WorkspaceDeletionRefusal,
} from '@purlay/types';
import { DAY_MS, type Clock } from '../../platform/clock';
import { AppError } from '../../platform/errors';
import {
  publication,
  publishAfterCommit,
  publishWorkspaceClosed,
  publishWorkspaceUpdated,
  type EventBus,
} from '../../platform/events';
import type { Logger } from '../../platform/logging';
import { workspaceNotFound, type DeletionContext } from '../../platform/tenancy';
import { administratorsDeletion, requireNotSuspended } from '../../platform/workspace-standing';
import { recordAudit } from '../audit/audit';
import { recordServerAudit } from '../audit/server-audit';
import { holdWorkspacesAlone } from '../auth/person-locks';
import { lockServerAdministrator, type ServerAdminSession } from '../auth/server-administrator';
import type { WorkspaceChannels } from './channels-port';

/** The server's administrator, and which workspace: they are nobody of it, so there is no membership to mint. */
interface AdministratorDeletion {
  readonly admin: ServerAdminSession;
  readonly workspaceId: string;
}

/** Who asks for the deletion, or takes it back: one of the workspace's owners, or the server's administrator. */
export type DeletionAuthority = DeletionContext | AdministratorDeletion;

const isAdministrator = (authority: DeletionAuthority): authority is AdministratorDeletion =>
  'admin' in authority;

const ownersOnly = (): AppError =>
  new AppError({ code: 'FORBIDDEN', message: 'Only an owner deletes the workspace.' });

const ownerAsked = (): AppError => {
  const reason: WorkspaceDeletionRefusal = 'owner-asked';
  return new AppError({
    code: 'FORBIDDEN',
    message: 'An owner asked for this deletion, and only an owner takes it back.',
    details: { reason },
  });
};

const started = (): AppError =>
  new AppError({
    code: 'WORKSPACE_DELETION_STARTED',
    message: 'The workspace is already being erased; its deletion can no longer be taken back.',
  });

/** When a workspace whose deletion was asked for at this instant loses its content. */
export const purgeAtFor = (deletedAt: Date): string =>
  new Date(deletedAt.getTime() + WORKSPACE_DELETION_GRACE_DAYS * DAY_MS).toISOString();

const actorOf = (authority: DeletionAuthority): string =>
  isAdministrator(authority) ? authority.admin.userId : authority.userId;

/** The workspace alone, and the administrator asked again under it: the order of `auth/person-locks.ts`. */
const holdForAdministrator = async (
  executor: Transaction,
  { admin, workspaceId }: AdministratorDeletion,
): Promise<void> => {
  await holdWorkspacesAlone(executor, [workspaceId]);
  await lockServerAdministrator(executor, admin);
};

/** The role as it is now, under the lock a role change takes too. */
const requireOwner = async (executor: Transaction, context: DeletionContext): Promise<void> => {
  const member = await executor
    .selectFrom('workspace_members')
    .select('role')
    .where('workspace_id', '=', context.workspaceId)
    .where('user_id', '=', context.userId)
    .executeTakeFirst();
  if (member === undefined) throw workspaceNotFound();
  if (member.role !== 'owner') throw ownersOnly();
};

/** The row under its lock, which the job's claim and every other deletion request wait on. */
const lockedRow = async (
  executor: Transaction,
  authority: DeletionAuthority,
): Promise<{
  readonly workspace: Workspace;
  readonly deletedAt: Date | null;
  readonly administrators: boolean;
  readonly suspension: {
    readonly suspended_at: Date | null;
    readonly suspension_reason: string | null;
  };
}> => {
  const row = await executor
    .selectFrom('workspaces')
    .select([
      'id',
      'name',
      'slug',
      'avatar_url',
      'deleted_at',
      'purge_started_at',
      'suspended_at',
      'suspension_reason',
    ])
    .select(administratorsDeletion().as('administrators'))
    .where('id', '=', authority.workspaceId)
    .forUpdate()
    .executeTakeFirst();
  if (row === undefined) throw workspaceNotFound();
  // An owner demoted after the request began is not one here (#527), whatever the guard read before. The only check
  // of it: a member is refused for what they are before anything else is said.
  if (!isAdministrator(authority)) await requireOwner(executor, authority);
  if (row.purge_started_at !== null) throw started();
  return {
    workspace: { id: row.id, name: row.name, slug: row.slug, avatarUrl: row.avatar_url },
    deletedAt: row.deleted_at === null ? null : new Date(row.deleted_at),
    administrators: row.administrators,
    suspension: row,
  };
};

/** Everyone in it and every channel of it: who is told it went, or came back, after the commit. */
export const workspaceAudience = async (
  executor: Executor,
  channels: WorkspaceChannels,
  workspaceId: string,
): Promise<{ readonly memberIds: readonly string[]; readonly channelIds: readonly string[] }> => {
  const members = await executor
    .selectFrom('workspace_members')
    .select('user_id')
    .where('workspace_id', '=', workspaceId)
    .execute();
  return {
    memberIds: members.map((member) => member.user_id),
    channelIds: await channels.idsIn(executor, workspaceId),
  };
};

// The workspace's action is spelled `action:`, which is where `audit-emissions.test.ts` looks for what is written.
const ACTS = {
  asked: {
    action: 'workspace.deletion_requested',
    server: 'server.workspace_deletion_requested',
  },
  takenBack: {
    action: 'workspace.deletion_cancelled',
    server: 'server.workspace_deletion_cancelled',
  },
} as const;

/** On the workspace's trail; what the administrator did says so there, and stands on the server's trail too. */
const record = async (
  executor: Transaction,
  clock: Clock,
  authority: DeletionAuthority,
  act: keyof typeof ACTS,
  metadata: Readonly<Record<string, string>>,
): Promise<void> => {
  const { workspaceId } = authority;
  const actorUserId = actorOf(authority);
  const byAdministrator = isAdministrator(authority);
  await recordAudit(executor, clock, {
    workspaceId,
    actorUserId,
    action: ACTS[act].action,
    targetType: 'workspace',
    targetId: workspaceId,
    metadata: byAdministrator ? { ...metadata, by: 'administrator' } : metadata,
  });
  if (byAdministrator)
    await recordServerAudit(executor, clock, {
      actorUserId,
      action: ACTS[act].server,
      targetWorkspaceId: workspaceId,
    });
};

/** What asking did: the schedule, and — when it was not asked already — who and what to tell. */
export interface Asked {
  readonly deletion: WorkspaceDeletion;
  /** Empty when it was asked already: nothing changed, and nobody is told again. */
  readonly memberIds: readonly string[];
  readonly channelIds: readonly string[];
}

/**
 * The workspace is asked to be deleted, inside the caller's transaction. The typed name is compared as the workspace's is
 * stored, both in one Unicode form: a name typed on a keyboard that composes `ğ` differently is the same name.
 */
export const askToDelete = async (
  executor: Transaction,
  clock: Clock,
  authority: DeletionAuthority,
  confirm: string,
  channels: WorkspaceChannels,
): Promise<Asked> => {
  const { workspaceId } = authority;
  if (isAdministrator(authority)) await holdForAdministrator(executor, authority);
  else await holdWorkspacesAlone(executor, [workspaceId]);
  const { workspace, deletedAt, suspension } = await lockedRow(executor, authority);
  if (deletedAt === null && !isAdministrator(authority))
    requireNotSuspended(workspaceId, suspension);
  if (confirm.normalize('NFC') !== workspace.name.normalize('NFC')) {
    throw new AppError({
      code: 'VALIDATION_FAILED',
      message: 'The request did not match the contract.',
      details: { fields: { confirm: 'is not the workspace’s name' } },
    });
  }
  if (deletedAt !== null) {
    return {
      deletion: { workspace, purgeAt: purgeAtFor(deletedAt) },
      memberIds: [],
      channelIds: [],
    };
  }
  const now = clock.now();
  const asker = isAdministrator(authority) ? authority.admin : undefined;
  await executor
    .updateTable('workspaces')
    // Both instants from one `Date`: their being equal is what says whose the deletion is.
    .set({
      deleted_at: now,
      console_deletion_at: asker === undefined ? null : now,
      console_deletion_by: asker?.userId ?? null,
      updated_at: now,
    })
    .where('id', '=', workspaceId)
    .execute();
  const purgeAt = purgeAtFor(now);
  await record(executor, clock, authority, 'asked', { purgeAt });
  return {
    deletion: { workspace, purgeAt },
    ...(await workspaceAudience(executor, channels, workspaceId)),
  };
};

/**
 * What an erasure left undone because the workspace was being deleted then (D-139 §6): with nobody live left in it, its open
 * links stop opening, or whoever holds one would join a workspace nobody runs. An owner who takes it back is somebody live.
 */
const closeLinksIfNobodyIsLeft = async (
  executor: Transaction,
  clock: Clock,
  workspaceId: string,
): Promise<void> => {
  await executor
    .updateTable('workspace_invitations')
    .set({ revoked_at: clock.now() })
    .where('workspace_id', '=', workspaceId)
    .where('revoked_at', 'is', null)
    .where((eb) =>
      eb.not(
        eb.exists(
          eb
            .selectFrom('workspace_members')
            .innerJoin('users', 'users.id', 'workspace_members.user_id')
            .select('users.id')
            .where('workspace_members.workspace_id', '=', workspaceId)
            .where('users.deleted_at', 'is', null),
        ),
      ),
    )
    .execute();
};

/**
 * The deletion is taken back, inside the caller's transaction: the workspace is as it was, for everybody, and suspended if it
 * was. Answers who to tell; nobody when there was nothing to take back.
 */
export const takeBackDeletion = async (
  executor: Transaction,
  clock: Clock,
  authority: DeletionAuthority,
  channels: WorkspaceChannels,
): Promise<{ readonly memberIds: readonly string[] }> => {
  const { workspaceId } = authority;
  // The administrator is nobody of the workspace: an erasure beside this one waits at its gate.
  if (isAdministrator(authority)) await holdForAdministrator(executor, authority);
  const { deletedAt, administrators } = await lockedRow(executor, authority);
  if (deletedAt === null) return { memberIds: [] };
  if (isAdministrator(authority) && !administrators) throw ownerAsked();
  await executor
    .updateTable('workspaces')
    .set({
      deleted_at: null,
      console_deletion_at: null,
      console_deletion_by: null,
      updated_at: clock.now(),
    })
    .where('id', '=', workspaceId)
    .execute();
  if (isAdministrator(authority)) await closeLinksIfNobodyIsLeft(executor, clock, workspaceId);
  await record(executor, clock, authority, 'takenBack', {});
  const { memberIds } = await workspaceAudience(executor, channels, workspaceId);
  return { memberIds };
};

/** What a deletion's commit is told through. */
export interface DeletionTelling {
  readonly clock: Clock;
  readonly bus: EventBus;
  readonly log: Logger;
}

/**
 * After the commit of a request for a deletion: every subscription to a channel of it ends, and each member's tabs read their
 * workspaces again, in which it is no longer.
 */
export const tellDeletionAsked = async (
  { clock, bus, log }: DeletionTelling,
  workspaceId: string,
  { channelIds, memberIds }: Asked,
): Promise<void> => {
  await publishAfterCommit(log, [
    [
      publication('ACCESS_REVOKED', () => publishWorkspaceClosed(bus, clock, channelIds)),
      publication('WORKSPACE_UPDATED', () =>
        publishWorkspaceUpdated(bus, clock, memberIds, workspaceId),
      ),
    ],
  ]);
};

/** After the commit of a deletion taken back: each member's tabs read their workspaces again, in which it is once more. */
export const tellDeletionTakenBack = async (
  { clock, bus, log }: DeletionTelling,
  workspaceId: string,
  memberIds: readonly string[],
): Promise<void> => {
  await publishAfterCommit(log, [
    [
      publication('WORKSPACE_UPDATED', () =>
        publishWorkspaceUpdated(bus, clock, memberIds, workspaceId),
      ),
    ],
  ]);
};
