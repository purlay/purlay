/** Server-wide metadata, guarded independently of workspace membership. Never reads content tables. */
import { sql, type Executor } from '@purlay/db';
import {
  SERVER_SOLE_OWNERSHIPS_MAX,
  SERVER_WORKSPACE_OWNERS_MAX,
  type ServerAuditPage,
  type ServerAuditQuery,
  type ServerUser,
  type ServerUserPage,
  type ServerUsersQuery,
  type ServerUserDetail,
  type ServerWorkspace,
  type ServerWorkspaceModule,
  type ServerWorkspacePage,
  type ServerWorkspacesQuery,
} from '@purlay/types';
import { asGrants } from '../../platform/grants';
import { workspaceNotFound } from '../../platform/tenancy';
import { effectiveModules } from '../../platform/module-kit/entitlement';
import type { EntitlementCatalogue } from '../entitlements/apply';
import { administratorCandidates } from './administrator-candidate';
import { DELETION_COLUMNS, deletionView, type DeletionRow } from './deletion-view';
import { suspendedBy, suspensionView, type SuspensionRow } from './suspension-view';
import type { ServerAdminSession } from '../auth/server-administrator';
import { literalPattern } from '../../platform/like-pattern';
import { AppError } from '../../platform/errors';
import { serverRetention } from '../workspaces/retention';
import { LAST_USED_STALE_AFTER_MS } from '../auth/sessions';
import { lapseCutoffs, type SessionLifetime } from '../auth/session-lifetime';
import { snapshotOn } from '../../platform/transactions';
import { accountMaySignIn } from '../../platform/may-sign-in';
import type { SignInServer } from '../auth/ways-in';
import { whoCanSignIn } from '../workspaces/who-can-sign-in';
import { existingWorkspace } from '../../platform/workspace-standing';

/** How many owners the list names of each workspace; its own page names more. */
const LISTED_OWNERS = 3;

const userColumns = [
  'id',
  'username',
  'display_name',
  'email',
  'email_verified',
  'admission_state',
  'is_server_admin',
  'two_factor_enabled',
  'suspended_at',
  'created_at',
] as const;
const iso = (value: Date | null): string | null => (value === null ? null : value.toISOString());
interface UserRow {
  id: string;
  username: string;
  display_name: string;
  email: string;
  email_verified: boolean;
  admission_state: string;
  is_server_admin: boolean;
  two_factor_enabled: boolean;
  suspended_at: Date | null;
  created_at: Date;
}
const userView = (row: UserRow, mayAdministrate: boolean): ServerUser => ({
  id: row.id,
  username: row.username,
  displayName: row.display_name,
  email: row.email,
  emailVerified: row.email_verified,
  admissionState:
    row.admission_state === 'pending' || row.admission_state === 'denied'
      ? row.admission_state
      : 'approved',
  isServerAdmin: row.is_server_admin,
  mayAdministrate,
  twoFactor: row.two_factor_enabled,
  suspendedAt: iso(row.suspended_at),
  createdAt: row.created_at.toISOString(),
});

export const listServerUsers = async (
  db: Executor,
  _admin: ServerAdminSession,
  query: ServerUsersQuery,
  sendsMail: boolean,
): Promise<ServerUserPage> => {
  const limit = query.limit ?? 50;
  let statement = db
    .selectFrom('users')
    .select(userColumns)
    .where('deleted_at', 'is', null)
    .orderBy('id', 'desc')
    .limit(limit + 1);
  if (query.after !== undefined) statement = statement.where('id', '<', query.after);
  if (query.status === 'active') statement = statement.where(accountMaySignIn());
  if (query.status === 'pending' || query.status === 'denied')
    statement = statement.where('admission_state', '=', query.status);
  if (query.status === 'suspended') statement = statement.where('suspended_at', 'is not', null);
  if (query.status === 'admins') statement = statement.where('is_server_admin', '=', true);
  const words = query.q?.trim();
  if (words) {
    const pattern = literalPattern(words);
    statement = statement.where((eb) =>
      eb.or([
        eb('display_name', 'ilike', pattern),
        eb('username', 'ilike', pattern),
        eb('email', 'ilike', pattern),
      ]),
    );
  }
  const rows = await statement.execute();
  const shown = rows.slice(0, limit);
  const candidates = await administratorCandidates(
    db,
    shown.map(({ id }) => id),
    sendsMail,
  );
  const data = shown.map((row) => userView(row, candidates.has(row.id)));
  return { data, nextCursor: rows.length > limit ? (data.at(-1)?.id ?? null) : null };
};

/** The workspaces that have no other owner who can sign in (`workspaces/owners.ts`); a deleted one needs none. */
const soleOwnershipsOf = async (
  db: Executor,
  server: SignInServer,
  userId: string,
): Promise<ServerUserDetail['soleOwnerships']> => {
  const owned = await db
    .selectFrom('workspace_members as m')
    .innerJoin('workspaces as w', 'w.id', 'm.workspace_id')
    .select(['w.id', 'w.name'])
    .where('m.user_id', '=', userId)
    .where('m.role', '=', 'owner')
    .where(existingWorkspace('w'))
    .orderBy(sql`lower(w.name)`)
    .orderBy('w.id')
    .execute();
  const others =
    owned.length === 0
      ? []
      : await db
          .selectFrom('workspace_members')
          .select(['workspace_id', 'user_id'])
          .where(
            'workspace_id',
            'in',
            owned.map(({ id }) => id),
          )
          .where('user_id', '<>', userId)
          .where('role', '=', 'owner')
          .execute();
  const people = others.map((row) => ({ workspaceId: row.workspace_id, userId: row.user_id }));
  const can = await whoCanSignIn(db, server, people);
  const shared = new Set(people.filter(can).map((person) => person.workspaceId));
  const sole = owned.filter(({ id }) => !shared.has(id));
  return {
    count: sole.length,
    workspaceNames: sole.slice(0, SERVER_SOLE_OWNERSHIPS_MAX).map(({ name }) => name),
  };
};

/** A session's last use is written once in this step (D-60): anything finer would be a guess, and is not sent. */
const startOfStep = (lastUsed: Date | null): string | null =>
  lastUsed === null
    ? null
    : new Date(lastUsed.getTime() - (lastUsed.getTime() % LAST_USED_STALE_AFTER_MS)).toISOString();

export const serverUserDetail = async (
  db: Executor,
  _admin: ServerAdminSession,
  userId: string,
  after: string | undefined,
  now: Date,
  lifetime: SessionLifetime,
  sendsMail: boolean,
  server: SignInServer,
): Promise<ServerUserDetail> => {
  const user = await db
    .selectFrom('users')
    .select(userColumns)
    .where('id', '=', userId)
    .where('deleted_at', 'is', null)
    .executeTakeFirst();
  if (user === undefined)
    throw new AppError({ code: 'USER_NOT_FOUND', message: 'No such account.' });
  let memberships = db
    .selectFrom('workspace_members as m')
    .innerJoin('workspaces as w', 'w.id', 'm.workspace_id')
    .select(['w.id', 'w.name', 'w.slug', 'm.role'])
    .where('m.user_id', '=', userId)
    .where(existingWorkspace('w'))
    .orderBy('w.id', 'desc')
    .limit(51);
  if (after !== undefined) memberships = memberships.where('w.id', '<', after);
  const rows = await memberships.execute();
  const { usedBy, createdBy } = lapseCutoffs(lifetime, now);
  let live = db
    .selectFrom('sessions')
    .select((eb) => [
      eb.fn.countAll<string>().as('count'),
      eb.fn.max('last_used_at').as('last_used_at'),
    ])
    .where('user_id', '=', userId)
    .where('revoked_at', 'is', null)
    .where('expires_at', '>', now);
  if (usedBy !== undefined) live = live.where('last_used_at', '>', usedBy);
  if (createdBy !== undefined) live = live.where('created_at', '>', createdBy);
  const sessions = await live.executeTakeFirstOrThrow();
  const candidates = await administratorCandidates(db, [userId], sendsMail);
  return {
    user: userView(user, candidates.has(userId)),
    memberships: rows.slice(0, 50).map((row) => ({
      workspaceId: row.id,
      workspaceName: row.name,
      workspaceSlug: row.slug,
      role: row.role,
    })),
    nextCursor: rows.length > 50 ? (rows[49]?.id ?? null) : null,
    activeSessions: Number(sessions.count),
    lastSeenAt: startOfStep(sessions.last_used_at),
    soleOwnerships: await soleOwnershipsOf(db, server, userId),
  };
};

/** For each workspace, what the operator has said of each module it can be granted, and what that comes to (D-289). */
const grantsOf = async (
  tx: Executor,
  catalogue: EntitlementCatalogue,
  running: readonly string[],
  workspaceIds: readonly string[],
): Promise<Map<string, ServerWorkspaceModule[]>> => {
  const grantable = catalogue.carried.filter(({ entitlement }) => entitlement !== 'always');
  const result = new Map<string, ServerWorkspaceModule[]>();
  if (workspaceIds.length === 0 || grantable.length === 0) return result;
  const stored = await tx
    .selectFrom('workspace_modules')
    .select(['workspace_id', 'module', 'state', 'valid_until', 'source'])
    .where('workspace_id', 'in', workspaceIds)
    .execute();
  // The database's clock, as the guard judges a grant's end by (`platform/grants.ts`).
  const clock = (await sql<{ now: Date }>`select now() as now`.execute(tx)).rows[0];
  if (clock === undefined) throw new Error('the database did not tell the time');
  const { now } = clock;
  for (const workspaceId of workspaceIds) {
    const own = stored.filter((row) => row.workspace_id === workspaceId);
    // Past its end a row is no row: the console shows what the server would do, not what was once said.
    const live = own.filter((row) => row.valid_until === null || new Date(row.valid_until) > now);
    const effective = effectiveModules({
      running: catalogue.carried,
      rows: asGrants(live),
      mode: catalogue.mode,
      now,
    });
    result.set(
      workspaceId,
      grantable.map(({ id }) => {
        const row = live.find((candidate) => candidate.module === id);
        return {
          module: id,
          state: row === undefined ? 'inherit' : row.state === 'on' ? 'on' : 'off',
          effective: effective.has(id),
          validUntil: row?.valid_until == null ? null : new Date(row.valid_until).toISOString(),
          source: row?.source ?? null,
          running: running.includes(id),
        };
      }),
    );
  }
  return result;
};

/** One row of the console's inventory, as the database answers it. */
interface WorkspaceRow extends SuspensionRow, DeletionRow {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
  readonly created_at: Date;
  readonly storage_quota_bytes: string;
  readonly used: string;
  readonly members: string;
  readonly owners_count: string;
  readonly owners: Omit<ServerWorkspace['owners'][number], 'canSignIn'>[];
}

/** Which workspaces to read: one by its id, or a page of those a search and a status leave. */
interface WorkspaceSelection {
  readonly id?: string;
  readonly after?: string;
  readonly status?: ServerWorkspacesQuery['status'];
  readonly q?: string;
  readonly ownersShown: number;
  readonly limit: number;
}

// Pending uploads already consume space in the store, just as storageOf counts them for an upload.
const used = sql<string>`(w.storage_used_bytes + coalesce((select sum(a.size_bytes) from attachments a where a.workspace_id = w.id and a.claimed_at is null), 0))`;

/** What the console reads of a workspace: its own row, its size and its owners, and nothing of what is inside. */
const workspaceRows = async (
  tx: Executor,
  selection: WorkspaceSelection,
): Promise<readonly WorkspaceRow[]> => {
  let statement = tx
    .selectFrom('workspaces as w')
    .select([
      'w.id',
      'w.name',
      'w.slug',
      'w.created_at',
      'w.deleted_at',
      'w.purged_at',
      'w.suspended_at',
      'w.suspension_reason',
      'w.storage_quota_bytes',
    ])
    .select(DELETION_COLUMNS)
    .select([
      used.as('used'),
      suspendedBy.as('suspended_by'),
      sql<string>`(select count(*) from workspace_members m where m.workspace_id = w.id)`.as(
        'members',
      ),
      sql<string>`(select count(*) from workspace_members m where m.workspace_id = w.id and m.role = 'owner')`.as(
        'owners_count',
      ),
      sql<
        WorkspaceRow['owners']
      >`(select coalesce(json_agg(o), '[]'::json) from (select u.id, u.display_name as "displayName", u.email, u.suspended_at is not null as "suspended" from workspace_members m join users u on u.id = m.user_id where m.workspace_id = w.id and m.role = 'owner' order by u.id limit ${selection.ownersShown}) o)`.as(
        'owners',
      ),
    ])
    .orderBy('w.id', 'desc')
    .limit(selection.limit);
  if (selection.id !== undefined) statement = statement.where('w.id', '=', selection.id);
  if (selection.after !== undefined) statement = statement.where('w.id', '<', selection.after);
  if (selection.status === 'deleted') statement = statement.where('w.deleted_at', 'is not', null);
  else if (selection.status === 'active' || selection.status === 'full')
    statement = statement.where(existingWorkspace('w'));
  if (selection.status === 'full')
    statement = statement.where(used, '>=', sql<string>`w.storage_quota_bytes`);
  const words = selection.q?.trim();
  if (words) {
    const pattern = literalPattern(words);
    statement = statement.where((eb) =>
      eb.or([eb('w.name', 'ilike', pattern), eb('w.slug', 'ilike', pattern)]),
    );
  }
  return await statement.execute();
};

/** What a build and a server are, as far as the console's view of a workspace depends on them. */
export interface WorkspaceViewing {
  /** What the build carries and the server's mode, for the modules each workspace may use (D-289). */
  readonly catalogue: EntitlementCatalogue;
  /** The modules this process runs. */
  readonly running: readonly string[];
  /** What this server signs people in with: whether an owner has a way in. */
  readonly server: SignInServer;
}

/** Every owner of each of these workspaces, the ones a list does not name too, and who of them can sign in. */
const ownersWhoCanSignIn = async (
  tx: Executor,
  server: SignInServer,
  ids: readonly string[],
): Promise<{
  readonly canSignIn: (workspaceId: string, userId: string) => boolean;
  readonly usable: ReadonlySet<string>;
}> => {
  const owners =
    ids.length === 0
      ? []
      : await tx
          .selectFrom('workspace_members')
          .select(['workspace_id', 'user_id'])
          .where('workspace_id', 'in', ids)
          .where('role', '=', 'owner')
          .execute();
  const people = owners.map((row) => ({ workspaceId: row.workspace_id, userId: row.user_id }));
  const can = await whoCanSignIn(tx, server, people);
  return {
    canSignIn: (workspaceId, userId) => can({ workspaceId, userId }),
    usable: new Set(people.filter(can).map((person) => person.workspaceId)),
  };
};

const workspaceViews = async (
  tx: Executor,
  admin: ServerAdminSession,
  rows: readonly WorkspaceRow[],
  { catalogue, running, server }: WorkspaceViewing,
): Promise<ServerWorkspace[]> => {
  const ids = rows.map((row) => row.id);
  const retention = await serverRetention(tx, admin, ids);
  const grants = await grantsOf(tx, catalogue, running, ids);
  const owners = await ownersWhoCanSignIn(tx, server, ids);
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    slug: row.slug,
    createdAt: row.created_at.toISOString(),
    deletedAt: iso(row.deleted_at),
    purgedAt: iso(row.purged_at),
    deletion: deletionView(row),
    suspension: suspensionView(row),
    memberCount: Number(row.members),
    ownerCount: Number(row.owners_count),
    owners: row.owners.map((owner) => ({
      ...owner,
      canSignIn: owners.canSignIn(row.id, owner.id),
    })),
    hasUsableOwner: owners.usable.has(row.id),
    usedBytes: row.used,
    quotaBytes: row.storage_quota_bytes,
    retentionDays: retention.get(row.id) ?? null,
    modules: grants.get(row.id) ?? [],
  }));
};

export const readServerWorkspace = async (
  db: Executor,
  admin: ServerAdminSession,
  workspaceId: string,
  viewing: WorkspaceViewing,
): Promise<ServerWorkspace> =>
  await snapshotOn(db)(async (tx) => {
    const rows = await workspaceRows(tx, {
      id: workspaceId,
      ownersShown: SERVER_WORKSPACE_OWNERS_MAX,
      limit: 1,
    });
    const [workspace] = await workspaceViews(tx, admin, rows, viewing);
    if (workspace === undefined) throw workspaceNotFound();
    return workspace;
  });

export const listServerWorkspaces = async (
  db: Executor,
  admin: ServerAdminSession,
  query: ServerWorkspacesQuery,
  viewing: WorkspaceViewing,
): Promise<ServerWorkspacePage> =>
  await snapshotOn(db)(async (tx) => {
    const limit = query.limit ?? 50;
    const rows = await workspaceRows(tx, {
      ...query,
      ownersShown: LISTED_OWNERS,
      limit: limit + 1,
    });
    const data = await workspaceViews(tx, admin, rows.slice(0, limit), viewing);
    return { data, nextCursor: rows.length > limit ? (data.at(-1)?.id ?? null) : null };
  });

export const listServerAudit = async (
  db: Executor,
  _admin: ServerAdminSession,
  query: ServerAuditQuery,
): Promise<ServerAuditPage> => {
  if (
    query.from !== undefined &&
    query.to !== undefined &&
    Date.parse(query.from) > Date.parse(query.to)
  ) {
    throw new AppError({
      code: 'VALIDATION_FAILED',
      message: 'The start must not follow the end.',
      details: { fields: { from: 'Must not follow the end.' } },
    });
  }
  const limit = query.limit ?? 50;
  let statement = db
    .selectFrom('server_audit_log as a')
    .leftJoin('users as u', 'u.id', 'a.actor_user_id')
    .leftJoin('users as target', 'target.id', 'a.target_user_id')
    .leftJoin('workspaces as w', 'w.id', 'a.target_workspace_id')
    .select([
      'a.id',
      'a.action',
      'a.actor_user_id',
      'a.target_user_id',
      'a.target_workspace_id',
      'a.target_module',
      'a.note',
      'a.target_fact_id',
      'a.created_at',
      'u.display_name',
      'target.display_name as target_name',
      'target.deleted_at as target_erased_at',
      'w.name as workspace_name',
      'w.deleted_at as workspace_deleted_at',
    ])
    .orderBy('a.id', 'desc')
    .limit(limit + 1);
  if (query.after !== undefined) statement = statement.where('a.id', '<', query.after);
  if (query.action !== undefined) statement = statement.where('a.action', '=', query.action);
  if (query.actorUserId !== undefined)
    statement = statement.where('a.actor_user_id', '=', query.actorUserId);
  if (query.targetUserId !== undefined)
    statement = statement.where('a.target_user_id', '=', query.targetUserId);
  if (query.targetWorkspaceId !== undefined)
    statement = statement.where('a.target_workspace_id', '=', query.targetWorkspaceId);
  if (query.from !== undefined)
    statement = statement.where('a.created_at', '>=', new Date(query.from));
  if (query.to !== undefined) statement = statement.where('a.created_at', '<=', new Date(query.to));
  const rows = await statement.execute();
  const data = rows.slice(0, limit).map((row) => ({
    id: row.id,
    action: row.action,
    actorUserId: row.actor_user_id,
    actorName: row.display_name,
    targetUserId: row.target_user_id,
    targetWorkspaceId: row.target_workspace_id,
    targetModule: row.target_module,
    note: row.note,
    targetFactId: row.target_fact_id,
    createdAt: row.created_at.toISOString(),
    // An erased account's row holds a made-up name in place of the person's: no name of anybody.
    targetUserName: row.target_erased_at === null ? row.target_name : null,
    targetWorkspaceName: row.workspace_name,
    targetWorkspaceDeleted: row.workspace_name === null ? null : row.workspace_deleted_at !== null,
  }));
  return { data, nextCursor: rows.length > limit ? (data.at(-1)?.id ?? null) : null };
};
