/**
 * A workspace none of whose owners can sign in, handed to one of its members by the server's administrator (D-567).
 *
 * - **Only then.** One owner who can sign in (`who-can-sign-in.ts`) keeps it theirs: they hand it over themselves.
 * - **To a full member who can sign in**, not a guest and not the administrator. Former owners keep their place and role.
 * - **One transaction**, in the order of `auth/person-locks.ts`: the administrators' lock and their session, the
 *   workspace alone, then the rows of its owners and of the chosen member for update, which also holds off a password,
 *   a passkey or a linked identity being given to one of them. Everything is asked again under these.
 */
import type { Executor, Transaction } from '@purlay/db';
import type {
  ServerWorkspaceCandidatePage,
  ServerWorkspaceCandidatesQuery,
  WorkspaceOwnerRefusal,
} from '@purlay/types';
import { SERVER_WORKSPACE_CANDIDATES } from '@purlay/types';
import type { Clock } from '../../platform/clock';
import { AppError } from '../../platform/errors';
import {
  publication,
  publishAfterCommit,
  publishWorkspaceUpdated,
  type EventBus,
} from '../../platform/events';
import type { Logger } from '../../platform/logging';
import { accountMaySignIn } from '../../platform/may-sign-in';
import { workspaceNotFound } from '../../platform/tenancy';
import { atomicallyOn, snapshotOn } from '../../platform/transactions';
import { recordAudit } from '../audit/audit';
import { recordServerAudit } from '../audit/server-audit';
import { requireRecentAdministrator } from '../auth/administrator-recent-sign-in';
import { holdWorkspacesAlone } from '../auth/person-locks';
import {
  lockServerAdministrator,
  serializeServerAdministrators,
  type ServerAdminSession,
} from '../auth/server-administrator';
import type { SignInServer } from '../auth/ways-in';
import {
  roleChangesByHand,
  synchronizeLegacyManualRole,
} from '../workspaces/provisioning/legacy-writers';
import { whoCanSignIn } from '../workspaces/who-can-sign-in';
import { existingWorkspace } from '../../platform/workspace-standing';

export interface HandoverDependencies {
  readonly database: Executor;
  readonly clock: Clock;
  readonly bus: EventBus;
  readonly log: Logger;
  /** What this server signs people in with, read now. */
  readonly server: SignInServer;
}

export interface Handover {
  readonly workspace: { readonly name: string; readonly slug: string };
  readonly formerOwnerIds: readonly string[];
  /** `false` when this same request had been answered before: nothing was written. */
  readonly changed: boolean;
}

const refused = (reason: WorkspaceOwnerRefusal, message: string): AppError =>
  new AppError({ code: 'FORBIDDEN', message, details: { reason } });

const stillOwned = (): AppError =>
  refused('owner-can-sign-in', 'An owner of this workspace can sign in, and hands it over.');

const liveWorkspace = async (
  executor: Executor,
  workspaceId: string,
): Promise<{ readonly name: string; readonly slug: string }> => {
  const workspace = await executor
    .selectFrom('workspaces')
    .select(['name', 'slug'])
    .where('id', '=', workspaceId)
    .where(existingWorkspace())
    .executeTakeFirst();
  if (workspace === undefined) throw workspaceNotFound();
  return workspace;
};

const ownersOf = async (executor: Executor, workspaceId: string): Promise<readonly string[]> =>
  (
    await executor
      .selectFrom('workspace_members')
      .select('user_id')
      .where('workspace_id', '=', workspaceId)
      .where('role', '=', 'owner')
      .orderBy('user_id')
      .execute()
  ).map((row) => row.user_id);

/** Whether this administrator handed it to this member, who still owns it: the request sent again. */
const handedBefore = async (
  tx: Transaction,
  admin: ServerAdminSession,
  workspaceId: string,
  userId: string,
): Promise<boolean> =>
  (await tx
    .selectFrom('server_audit_log as a')
    .innerJoin('workspace_members as m', (join) =>
      join
        .onRef('m.workspace_id', '=', 'a.target_workspace_id')
        .onRef('m.user_id', '=', 'a.target_user_id')
        .on('m.role', '=', 'owner'),
    )
    .select('a.id')
    .where('a.target_workspace_id', '=', workspaceId)
    .where('a.target_user_id', '=', userId)
    .where('a.actor_user_id', '=', admin.userId)
    .where('a.action', '=', 'server.workspace_handed_over')
    .executeTakeFirst()) !== undefined;

const handOverWithin = async (
  tx: Transaction,
  { clock, server }: Pick<HandoverDependencies, 'clock' | 'server'>,
  admin: ServerAdminSession,
  workspaceId: string,
  userId: string,
): Promise<Handover> => {
  await serializeServerAdministrators(tx);
  await requireRecentAdministrator(tx, admin, clock.now(), 'handOverWorkspace');
  await holdWorkspacesAlone(tx, [workspaceId]);
  await lockServerAdministrator(tx, admin);
  const workspace = await liveWorkspace(tx, workspaceId);
  const owners = await ownersOf(tx, workspaceId);
  if (await handedBefore(tx, admin, workspaceId, userId))
    return { workspace, formerOwnerIds: [], changed: false };
  await tx
    .selectFrom('users')
    .select('id')
    .where('id', 'in', [...owners, userId])
    .orderBy('id')
    .forUpdate()
    .execute();
  const can = await whoCanSignIn(
    tx,
    server,
    [...owners, userId].map((id) => ({ workspaceId, userId: id })),
  );
  if (owners.some((id) => can({ workspaceId, userId: id }))) throw stillOwned();
  const member = await tx
    .selectFrom('workspace_members')
    .select(['role', 'access_kind'])
    .where('workspace_id', '=', workspaceId)
    .where('user_id', '=', userId)
    .executeTakeFirst();
  if (member === undefined)
    throw new AppError({
      code: 'USER_NOT_FOUND',
      message: 'That person is not in this workspace.',
    });
  if (userId === admin.userId)
    throw refused('oneself', 'An administrator does not make themselves the owner.');
  if (member.access_kind === 'guest')
    throw refused('guest', 'A guest cannot own a workspace: make them a member first.');
  if (!can({ workspaceId, userId }))
    throw refused('owner-unavailable', 'That person cannot sign in now.');
  await synchronizeLegacyManualRole(tx, clock, { workspaceId }, userId, 'owner');
  await tx
    .updateTable('workspace_members')
    .set({ role: 'owner' })
    .where('workspace_id', '=', workspaceId)
    .where('user_id', '=', userId)
    .execute();
  await recordAudit(tx, clock, {
    workspaceId,
    actorUserId: admin.userId,
    action: 'workspace.handed_over',
    targetType: 'user',
    targetId: userId,
    metadata: { from: member.role },
  });
  await recordServerAudit(tx, clock, {
    actorUserId: admin.userId,
    action: 'server.workspace_handed_over',
    targetUserId: userId,
    targetWorkspaceId: workspaceId,
  });
  return { workspace, formerOwnerIds: owners, changed: true };
};

/** Hands it over, and tells the new owner's open tabs, as a role changed by a member does. */
export const handOverWorkspace = async (
  dependencies: HandoverDependencies,
  admin: ServerAdminSession,
  workspaceId: string,
  userId: string,
): Promise<Handover> => {
  const { database, clock, bus, log } = dependencies;
  const handover = await atomicallyOn(database)(
    async (tx) => await handOverWithin(tx, dependencies, admin, workspaceId, userId),
  );
  if (handover.changed) {
    await publishAfterCommit(log, [
      [
        publication('WORKSPACE_UPDATED', () =>
          publishWorkspaceUpdated(bus, clock, [userId], workspaceId),
        ),
      ],
    ]);
  }
  return handover;
};

/**
 * How many members are asked about at a time, whatever the page's size: a page of one past thousands who have no way
 * in costs a few steps, not one for each of them.
 */
const ASKED_AT_ONCE = 500;

/**
 * The full members the workspace may be handed to, by name, and only while it may be. A page's members are those with a
 * way in, so a page may be short; it is never empty while more are left to ask about. One a directory alone keeps is not
 * offered: their role is not changed from here.
 */
export const workspaceOwnerCandidates = async (
  database: Executor,
  server: SignInServer,
  admin: ServerAdminSession,
  workspaceId: string,
  query: ServerWorkspaceCandidatesQuery,
): Promise<ServerWorkspaceCandidatePage> =>
  await snapshotOn(database)(async (tx) => {
    await liveWorkspace(tx, workspaceId);
    const owners = (await ownersOf(tx, workspaceId)).map((userId) => ({ workspaceId, userId }));
    const ownerCan = await whoCanSignIn(tx, server, owners);
    if (owners.some(ownerCan)) throw stillOwned();
    const limit = query.limit ?? SERVER_WORKSPACE_CANDIDATES.default;
    let after = query.after;
    for (;;) {
      let statement = tx
        .selectFrom('workspace_members as m')
        .innerJoin('users as u', 'u.id', 'm.user_id')
        .select(['u.id', 'u.display_name', 'u.email', 'm.role'])
        .where('m.workspace_id', '=', workspaceId)
        .where('m.access_kind', '=', 'member')
        .where('u.id', '<>', admin.userId)
        .where(accountMaySignIn('u'))
        .where(roleChangesByHand('m'))
        .orderBy((eb) => eb.fn<string>('lower', ['u.display_name']))
        .orderBy('u.id')
        .limit(ASKED_AT_ONCE + 1);
      if (after !== undefined) {
        const last = after;
        statement = statement.where((eb) =>
          eb(
            eb.refTuple(eb.fn<string>('lower', ['u.display_name']), 'u.id'),
            '>',
            eb
              .selectFrom('users as l')
              .select((inner) => [inner.fn<string>('lower', ['l.display_name']).as('name'), 'l.id'])
              .where('l.id', '=', last)
              .$asTuple('name', 'id'),
          ),
        );
      }
      const rows = await statement.execute();
      const asked = rows.slice(0, ASKED_AT_ONCE);
      const can = await whoCanSignIn(
        tx,
        server,
        asked.map((row) => ({ workspaceId, userId: row.id })),
      );
      const able = asked.filter((row) => can({ workspaceId, userId: row.id }));
      const more = rows.length > ASKED_AT_ONCE;
      if (able.length === 0 && more) {
        after = asked.at(-1)?.id;
        continue;
      }
      const data = able.slice(0, limit).map((row) => ({
        id: row.id,
        displayName: row.display_name,
        email: row.email,
        role: row.role,
      }));
      // The next page begins after the last one named, or after the last one asked about.
      const last = able.length > limit ? data.at(-1)?.id : more ? asked.at(-1)?.id : undefined;
      return { data, nextCursor: last ?? null };
    }
  });
