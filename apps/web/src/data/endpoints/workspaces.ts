// A workspace and the people in it: membership, roles, the audit trail, presence.
import {
  AuditPage,
  canonicalTimeZone,
  ForbiddenWords,
  DeepWorkResponse,
  Membership,
  PresenceSnapshot,
  SetAwayResponse,
  Workspace,
  WorkspaceMember,
  WorkspaceMemberList,
  WorkspaceGuestPage,
  UpdatedGuestAccess,
  UrgentMessagesSetting,
  WorkspaceTimeZoneSetting,
  type WorkspaceGuestQuery,
  type UpdateGuestAccessRequest,
  type ConvertGuestRequest,
  type AuditFilter,
  type ChangeForbiddenWordsRequest,
  type CreateWorkspaceRequest,
  type SetDeepWorkRequest,
  type UserRole,
} from '@purlay/types';
import { Type } from '@sinclair/typebox';
import type { Http } from '../http';
import { at, options } from './request';

const Memberships = Type.Array(Membership);

/**
 * This device's zone by its IANA name, or nothing where the browser says none a server keeps (`Etc/Unknown`, `GMT`, `CET`): the
 * server then keeps no zone, rather than refusing a workspace over a field the person never typed.
 */
const deviceTimeZone = (): string | undefined =>
  canonicalTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone) ?? undefined;

export interface WorkspacesApi {
  readonly workspaces: (signal?: AbortSignal) => Promise<Membership[]>;
  readonly createWorkspace: (input: CreateWorkspaceRequest) => Promise<Workspace>;
  /** A new name, an owner's or an admin's; the slug stays (D-124). */
  readonly renameWorkspace: (workspaceId: string, name: string) => Promise<Workspace>;
  readonly setUrgentMessages: (
    workspaceId: string,
    enabled: boolean,
  ) => Promise<UrgentMessagesSetting>;
  /** The words the workspace does not allow (D-480), an owner's or an admin's to read and to change. */
  readonly forbiddenWords: (workspaceId: string, signal?: AbortSignal) => Promise<ForbiddenWords>;
  readonly changeForbiddenWords: (
    workspaceId: string,
    change: ChangeForbiddenWordsRequest,
  ) => Promise<ForbiddenWords>;
  /** The zone the workspace's days are read in (D-375), an owner's or an admin's; `null` clears it. */
  readonly setWorkspaceTimeZone: (
    workspaceId: string,
    timeZone: string | null,
  ) => Promise<WorkspaceTimeZoneSetting>;
  readonly members: (workspaceId: string, signal?: AbortSignal) => Promise<WorkspaceMemberList>;
  readonly guests: (
    workspaceId: string,
    query: WorkspaceGuestQuery,
    signal?: AbortSignal,
  ) => Promise<WorkspaceGuestPage>;
  readonly updateGuestAccess: (
    workspaceId: string,
    userId: string,
    input: UpdateGuestAccessRequest,
  ) => Promise<UpdatedGuestAccess>;
  readonly convertGuest: (
    workspaceId: string,
    userId: string,
    input: ConvertGuestRequest,
  ) => Promise<WorkspaceMember>;
  /** An owner's or an admin's (`ARCHITECTURE.md` §7.4): a member's new role. */
  readonly updateMemberRole: (
    workspaceId: string,
    userId: string,
    role: UserRole,
  ) => Promise<WorkspaceMember>;
  /** Out of the workspace and its channels (D-111). */
  readonly removeMember: (workspaceId: string, userId: string) => Promise<void>;
  /** The caller leaves the workspace and its channels (D-152). */
  readonly leaveWorkspace: (workspaceId: string) => Promise<void>;
  /** An owner's or an admin's: the administrative trail, newest first, narrowed (D-26, D-222). */
  readonly audit: (
    workspaceId: string,
    filter: AuditFilter,
    before?: string,
    signal?: AbortSignal,
  ) => Promise<AuditPage>;
  /** A workspace's members online now, for a member (D-136). */
  readonly presence: (workspaceId: string, signal?: AbortSignal) => Promise<PresenceSnapshot>;
  /** The caller's own Deep Work in a workspace (D-108). */
  readonly setDeepWork: (
    workspaceId: string,
    input: SetDeepWorkRequest,
  ) => Promise<DeepWorkResponse>;
  /** Chooses to appear away, or to appear active again (D-257). */
  readonly setAway: (away: boolean) => Promise<SetAwayResponse>;
}

export const createWorkspacesApi = (http: Http): WorkspacesApi => ({
  workspaces: (signal) => http.request('GET', '/api/workspaces', Memberships, options({}, signal)),
  // The creator's zone where they are now goes with it, so the workspace keeps it as its own when their profile names none
  // (D-375): its days are then never read in another person's zone, nor moved by a later profile change.
  createWorkspace: (input) =>
    http.request(
      'POST',
      '/api/workspaces',
      Workspace,
      options({ body: { timeZone: deviceTimeZone(), ...input } }),
    ),
  renameWorkspace: (workspaceId, name) =>
    http.request(
      'PATCH',
      `/api/workspaces/${at(workspaceId)}`,
      Workspace,
      options({ body: { name } }),
    ),
  setUrgentMessages: (workspaceId, enabled) =>
    http.request(
      'PUT',
      `/api/workspaces/${at(workspaceId)}/urgent-messages`,
      UrgentMessagesSetting,
      options({ body: { enabled } }),
    ),
  forbiddenWords: (workspaceId, signal) =>
    http.request(
      'GET',
      `/api/workspaces/${at(workspaceId)}/forbidden-words`,
      ForbiddenWords,
      options({}, signal),
    ),
  changeForbiddenWords: (workspaceId, change) =>
    http.request(
      'PATCH',
      `/api/workspaces/${at(workspaceId)}/forbidden-words`,
      ForbiddenWords,
      options({ body: change }),
    ),
  setWorkspaceTimeZone: (workspaceId, timeZone) =>
    http.request(
      'PUT',
      `/api/workspaces/${at(workspaceId)}/time-zone`,
      WorkspaceTimeZoneSetting,
      options({ body: { timeZone } }),
    ),
  members: (workspaceId, signal) =>
    http.request(
      'GET',
      `/api/workspaces/${at(workspaceId)}/members`,
      WorkspaceMemberList,
      options({}, signal),
    ),
  updateMemberRole: (workspaceId, userId, role) =>
    http.request(
      'PATCH',
      `/api/workspaces/${at(workspaceId)}/members/${at(userId)}`,
      WorkspaceMember,
      options({ body: { role } }),
    ),
  guests: (workspaceId, query, signal) =>
    http.request(
      'GET',
      `/api/workspaces/${at(workspaceId)}/guests`,
      WorkspaceGuestPage,
      options({ query }, signal),
    ),
  updateGuestAccess: (workspaceId, userId, input) =>
    http.request(
      'PATCH',
      `/api/workspaces/${at(workspaceId)}/guests/${at(userId)}`,
      UpdatedGuestAccess,
      options({ body: input }),
    ),
  convertGuest: (workspaceId, userId, input) =>
    http.request(
      'POST',
      `/api/workspaces/${at(workspaceId)}/guests/${at(userId)}/conversion`,
      WorkspaceMember,
      options({ body: input }),
    ),
  removeMember: (workspaceId, userId) =>
    http.send('DELETE', `/api/workspaces/${at(workspaceId)}/members/${at(userId)}`, options()),
  leaveWorkspace: (workspaceId) =>
    http.send('DELETE', `/api/workspaces/${at(workspaceId)}/membership`, options()),
  audit: (workspaceId, filter, before, signal) =>
    http.request(
      'GET',
      `/api/workspaces/${at(workspaceId)}/audit`,
      AuditPage,
      options({ query: { ...filter, ...(before === undefined ? {} : { before }) } }, signal),
    ),
  presence: (workspaceId, signal) =>
    http.request(
      'GET',
      `/api/workspaces/${at(workspaceId)}/presence`,
      PresenceSnapshot,
      options({}, signal),
    ),
  setDeepWork: (workspaceId, input) =>
    http.request(
      'PUT',
      `/api/workspaces/${at(workspaceId)}/deep-work`,
      DeepWorkResponse,
      options({ body: input }),
    ),
  setAway: (away) =>
    http.request('PUT', '/api/me/away', SetAwayResponse, options({ body: { away } })),
});
