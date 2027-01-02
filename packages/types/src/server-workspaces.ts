/** Workspaces as the server's administrator sees and makes them (D-278, D-567): metadata, never what is inside. */
import { Type, type Static } from '@sinclair/typebox';
import { CreateWorkspaceRequest, Page } from './api';
import { EMAIL_MAX } from './mailbox';
import { FromClient, Timestamp, UserRole, Uuid } from './models';
import { SUSPENSION_REASON_MAX } from './server-administration';

/** Makes a workspace for somebody (D-567): its name and short name, as anybody's own are judged, and whose it is to be. */
export const ServerWorkspaceCreateRequest = FromClient({
  name: CreateWorkspaceRequest.properties.name,
  slug: CreateWorkspaceRequest.properties.slug,
  ownerEmail: Type.String({ format: 'email', maxLength: EMAIL_MAX }),
});
export type ServerWorkspaceCreateRequest = Static<typeof ServerWorkspaceCreateRequest>;
/** How many owners one workspace's page names; `ownerCount` says how many there are. */
export const SERVER_WORKSPACE_OWNERS_MAX = 50;
/** What the operator has said of one module for one workspace, and what that comes to now (D-289). */
export const ServerWorkspaceModule = Type.Object({
  module: Type.String(),
  /** What the row says: `inherit` when there is none (or it has run out), and the server's mode decides. */
  state: Type.Union([Type.Literal('on'), Type.Literal('off'), Type.Literal('inherit')]),
  /** Whether the workspace may use it now, the module it requires counted. */
  effective: Type.Boolean(),
  validUntil: Type.Union([Timestamp, Type.Null()]),
  source: Type.Union([Type.String(), Type.Null()]),
  /** Whether this process runs the module: a grant for one it does not is kept and does nothing here. */
  running: Type.Boolean(),
});
export type ServerWorkspaceModule = Static<typeof ServerWorkspaceModule>;
/** A deletion asked for and not yet carried out (D-242), as the console reads it (D-570). */
export const ServerWorkspaceDeletion = Type.Object({
  purgeAt: Timestamp,
  /** The erasure has begun: nobody takes it back any more. */
  started: Type.Boolean(),
  /**
   * Who asked. An owner's request is an owner's to take back, and they are not named. An administrator's names them, `null`
   * once their account is gone, and any administrator takes it back.
   */
  by: Type.Union([
    Type.Object({ kind: Type.Literal('owner') }),
    Type.Object({
      kind: Type.Literal('administrator'),
      administrator: Type.Union([
        Type.Object({ id: Uuid, displayName: Type.String() }),
        Type.Null(),
      ]),
    }),
  ]),
});
export type ServerWorkspaceDeletion = Static<typeof ServerWorkspaceDeletion>;
export const ServerWorkspace = Type.Object({
  id: Uuid,
  name: Type.String(),
  slug: Type.String(),
  createdAt: Timestamp,
  deletedAt: Type.Union([Timestamp, Type.Null()]),
  purgedAt: Type.Union([Timestamp, Type.Null()]),
  /** `null` where none is asked for, and once the erasure is done. */
  deletion: Type.Union([ServerWorkspaceDeletion, Type.Null()]),
  /** Closed to everybody in it since then, by whom (`null`: their account is gone) and why (D-569); `null` while it is open. */
  suspension: Type.Union([
    Type.Object({
      suspendedAt: Timestamp,
      by: Type.Union([Type.Object({ id: Uuid, displayName: Type.String() }), Type.Null()]),
      reason: Type.String(),
    }),
    Type.Null(),
  ]),
  memberCount: Type.Integer({ minimum: 0 }),
  ownerCount: Type.Integer({ minimum: 0 }),
  /** A list names the first three; one workspace's page up to `SERVER_WORKSPACE_OWNERS_MAX`. */
  owners: Type.Array(
    Type.Object({
      id: Uuid,
      displayName: Type.String(),
      email: Type.String(),
      suspended: Type.Boolean(),
      /** Whether they can sign in: not erased, not suspended, admitted, and something signs in to the account. */
      canSignIn: Type.Boolean(),
    }),
  ),
  /** Whether an owner can sign in; without one nobody can invite, change a role or delete the workspace. */
  hasUsableOwner: Type.Boolean(),
  usedBytes: Type.String({ pattern: '^[0-9]+$' }),
  quotaBytes: Type.String({ pattern: '^[0-9]+$' }),
  retentionDays: Type.Union([Type.Integer(), Type.Null()]),
  /** One entry for each module of the build that a workspace can be granted (D-289). */
  modules: Type.Array(ServerWorkspaceModule),
});
export type ServerWorkspace = Static<typeof ServerWorkspace>;
export const ServerWorkspacePage = Page(ServerWorkspace);
export type ServerWorkspacePage = Static<typeof ServerWorkspacePage>;

/** Hands a workspace whose owners cannot sign in to one of its members (D-567). */
export const ServerWorkspaceOwnerRequest = FromClient({ userId: Uuid });
export type ServerWorkspaceOwnerRequest = Static<typeof ServerWorkspaceOwnerRequest>;
/** Closes a workspace to everybody in it (D-569). The reason is read by all of them, guests too. */
export const ServerWorkspaceSuspendRequest = FromClient({
  reason: Type.String({ minLength: 1, maxLength: SUSPENSION_REASON_MAX, pattern: '\\S' }),
});
export type ServerWorkspaceSuspendRequest = Static<typeof ServerWorkspaceSuspendRequest>;
/** How many members one page of those who may be given a workspace names, unless fewer are asked. */
export const SERVER_WORKSPACE_CANDIDATES = { max: 100, default: 20 } as const;
export const ServerWorkspaceCandidatesQuery = FromClient({
  after: Type.Optional(Uuid),
  limit: Type.Optional(Type.Integer({ minimum: 1, maximum: SERVER_WORKSPACE_CANDIDATES.max })),
});
export type ServerWorkspaceCandidatesQuery = Static<typeof ServerWorkspaceCandidatesQuery>;
/** A member the workspace may be handed to: who they are and their role there, and nothing of what they did. */
export const ServerWorkspaceCandidate = Type.Object({
  id: Uuid,
  displayName: Type.String(),
  email: Type.String(),
  role: UserRole,
});
export type ServerWorkspaceCandidate = Static<typeof ServerWorkspaceCandidate>;
export const ServerWorkspaceCandidatePage = Page(ServerWorkspaceCandidate);
export type ServerWorkspaceCandidatePage = Static<typeof ServerWorkspaceCandidatePage>;
