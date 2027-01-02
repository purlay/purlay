/**
 * A workspace's deletion asked for by the server's administrator, and their own request taken back (D-570).
 *
 * - **It is the deletion an owner asks for** (`workspaces/deletion.ts`, D-242): the same name typed, grace period and purge.
 * - **A recent sign-in to ask** (D-517): it ends in an erasure. Taking it back gives back what was there, and does not ask.
 * - **One transaction**, in the order of `auth/person-locks.ts`: the administrators' lock and their session, then the
 *   workspace alone, then the administrator again.
 */
import type { Executor, Transaction } from '@purlay/db';
import { atomicallyOn } from '../../platform/transactions';
import { requireRecentAdministrator } from '../auth/administrator-recent-sign-in';
import {
  holdAdministratorSession,
  serializeServerAdministrators,
  type ServerAdminSession,
} from '../auth/server-administrator';
import type { WorkspaceChannels } from '../workspaces/channels-port';
import {
  askToDelete,
  takeBackDeletion,
  tellDeletionAsked,
  tellDeletionTakenBack,
  type Asked,
  type DeletionTelling,
} from '../workspaces/deletion';

export interface AdministratorDeletionDependencies extends DeletionTelling {
  readonly database: Executor;
  readonly workspaceChannels: WorkspaceChannels;
}

/** What asking did, and whom to write to: nobody where it was asked already. */
export interface AdministratorAsked extends Asked {
  readonly ownerIds: readonly string[];
  /** The workspace's zone, in which a letter names the day. */
  readonly timeZone: string | null;
}

const ownersOf = async (
  tx: Transaction,
  workspaceId: string,
): Promise<Pick<AdministratorAsked, 'ownerIds' | 'timeZone'>> => {
  const rows = await tx
    .selectFrom('workspace_members')
    .innerJoin('workspaces', 'workspaces.id', 'workspace_members.workspace_id')
    .select(['workspace_members.user_id', 'workspaces.time_zone'])
    .where('workspace_members.workspace_id', '=', workspaceId)
    .where('workspace_members.role', '=', 'owner')
    .orderBy('workspace_members.user_id')
    .execute();
  return { ownerIds: rows.map((row) => row.user_id), timeZone: rows[0]?.time_zone ?? null };
};

/** Asks for it, and once that is committed tells everybody's open tabs, as at an owner's request. */
export const deleteWorkspaceFor = async (
  dependencies: AdministratorDeletionDependencies,
  admin: ServerAdminSession,
  workspaceId: string,
  confirm: string,
): Promise<AdministratorAsked> => {
  const { database, clock, workspaceChannels } = dependencies;
  const asked = await atomicallyOn(database)(async (tx) => {
    await serializeServerAdministrators(tx);
    await requireRecentAdministrator(tx, admin, clock.now(), 'deleteWorkspace');
    const done = await askToDelete(tx, clock, { admin, workspaceId }, confirm, workspaceChannels);
    const owners =
      done.memberIds.length === 0
        ? { ownerIds: [], timeZone: null }
        : await ownersOf(tx, workspaceId);
    return { ...done, ...owners };
  });
  await tellDeletionAsked(dependencies, workspaceId, asked);
  return asked;
};

/** Takes back what an administrator asked for, whichever of them; an owner's request is refused. */
export const takeBackDeletionFor = async (
  dependencies: AdministratorDeletionDependencies,
  admin: ServerAdminSession,
  workspaceId: string,
): Promise<void> => {
  const { database, clock, workspaceChannels } = dependencies;
  const { memberIds } = await atomicallyOn(database)(async (tx) => {
    await holdAdministratorSession(tx);
    return await takeBackDeletion(tx, clock, { admin, workspaceId }, workspaceChannels);
  });
  await tellDeletionTakenBack(dependencies, workspaceId, memberIds);
};
