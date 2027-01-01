/**
 * A workspace the server's administrator makes for somebody (D-567): it is theirs from the start, made by the
 * one piece of code that makes a workspace (D-174), and the administrator is given no membership in it.
 */
import type { Executor, Transaction } from '@purlay/db';
import type { ServerWorkspaceCreateRequest, WorkspaceOwnerRefusal } from '@purlay/types';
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
import { atomicallyOn } from '../../platform/transactions';
import { recordServerAudit } from '../audit/server-audit';
import { lockServerAdministrator, type ServerAdminSession } from '../auth/server-administrator';
import type { SignInServer } from '../auth/ways-in';
import { whoCanSignIn } from '../workspaces/who-can-sign-in';
import { createWorkspace, type WorkspaceCreated } from '../workspaces/workspaces';
import { existingWorkspace } from '../../platform/workspace-standing';

/** What making a workspace for somebody needs: what the modules start one with (D-174), and who is told. */
export interface WorkspaceMaking {
  readonly database: Executor;
  readonly clock: Clock;
  readonly bus: EventBus;
  readonly log: Logger;
  readonly workspaceCreated: WorkspaceCreated;
  /** What this server signs people in with, read now. */
  readonly server: SignInServer;
}

interface MadeWorkspace {
  readonly workspaceId: string;
  readonly ownerId: string;
  /** `false` when this same request had been answered before: nothing was written. */
  readonly created: boolean;
}

/** No workspace yet: a company's sign-in belongs to one, so only the account's own ways in count. */
const NOT_MADE_YET = '00000000-0000-0000-0000-000000000000';

const cannotOwn = (
  reason: Extract<WorkspaceOwnerRefusal, 'owner-unavailable' | 'no-way-in'>,
  why: string,
): AppError =>
  new AppError({
    code: 'FORBIDDEN',
    message: `${why}, so it cannot own a workspace.`,
    details: { reason },
  });

/**
 * The account at `email`, held so it is not suspended, erased or left without its way in before the workspace is its
 * own. Only one that can sign in (`workspaces/who-can-sign-in.ts`) can be an owner: any other would leave a
 * workspace nobody can run.
 */
const ownerAt = async (tx: Transaction, server: SignInServer, email: string): Promise<string> => {
  const account = await tx
    .selectFrom('users')
    .select(['id', accountMaySignIn().as('may_sign_in')])
    .where('email', '=', email.toLowerCase())
    .where('deleted_at', 'is', null)
    .forShare()
    .executeTakeFirst();
  if (account === undefined)
    throw new AppError({ code: 'USER_NOT_FOUND', message: 'No account has that address.' });
  if (!account.may_sign_in)
    throw cannotOwn('owner-unavailable', 'That account may not sign in now');
  const person = { workspaceId: NOT_MADE_YET, userId: account.id };
  const can = await whoCanSignIn(tx, server, [person]);
  if (!can(person)) throw cannotOwn('no-way-in', 'Nothing signs in to that account');
  return account.id;
};

/** The workspace an earlier sending of this request made, if it still is as that request asked. */
const madeBefore = async (
  tx: Transaction,
  admin: ServerAdminSession,
  request: ServerWorkspaceCreateRequest,
  ownerId: string,
): Promise<string | undefined> => {
  const row = await tx
    .selectFrom('workspaces as w')
    .innerJoin('workspace_members as m', (join) =>
      join
        .onRef('m.workspace_id', '=', 'w.id')
        .on('m.user_id', '=', ownerId)
        .on('m.role', '=', 'owner'),
    )
    .innerJoin('server_audit_log as a', (join) =>
      join
        .onRef('a.target_workspace_id', '=', 'w.id')
        .on('a.action', '=', 'server.workspace_created')
        .on('a.actor_user_id', '=', admin.userId)
        .on('a.target_user_id', '=', ownerId),
    )
    .select('w.id')
    .where('w.slug', '=', request.slug)
    .where('w.name', '=', request.name)
    .where(existingWorkspace('w'))
    .executeTakeFirst();
  return row?.id;
};

/**
 * Makes it, inside the caller's transaction. The administrator's lock comes first, so two sendings of one
 * request take turns and the second finds what the first made.
 */
const makeWithin = async (
  tx: Transaction,
  clock: Clock,
  admin: ServerAdminSession,
  request: ServerWorkspaceCreateRequest,
  hooks: WorkspaceCreated,
  server: SignInServer,
): Promise<MadeWorkspace> => {
  await lockServerAdministrator(tx, admin);
  const ownerId = await ownerAt(tx, server, request.ownerEmail);
  const before = await madeBefore(tx, admin, request, ownerId);
  if (before !== undefined) return { workspaceId: before, ownerId, created: false };
  const { id } = await createWorkspace(
    tx,
    clock,
    ownerId,
    { name: request.name, slug: request.slug },
    hooks,
  );
  await recordServerAudit(tx, clock, {
    actorUserId: admin.userId,
    action: 'server.workspace_created',
    targetUserId: ownerId,
    targetWorkspaceId: id,
  });
  return { workspaceId: id, ownerId, created: true };
};

/** Makes it, and tells the owner's open tabs to read their workspaces again, so nobody signs in again for it. */
export const makeWorkspaceFor = async (
  making: WorkspaceMaking,
  admin: ServerAdminSession,
  request: ServerWorkspaceCreateRequest,
): Promise<MadeWorkspace> => {
  const { database, clock, bus, log, workspaceCreated, server } = making;
  const made = await atomicallyOn(database)(
    async (tx) => await makeWithin(tx, clock, admin, request, workspaceCreated, server),
  );
  if (made.created) {
    await publishAfterCommit(log, [
      [
        publication('WORKSPACE_UPDATED', () =>
          publishWorkspaceUpdated(bus, clock, [made.ownerId], made.workspaceId),
        ),
      ],
    ]);
  }
  return made;
};
