/**
 * Every endpoint the client calls, typed by the contract and spelled once.
 *
 * `API.md` is the list and `@purlay/types` the shapes; the files in `endpoints/` join them to a path, one
 * for each domain, so a path that is wrong is wrong in one place and a shape the server changes fails the
 * response check there, not three screens away. Each method returns what the contract says and throws an
 * `ApiError` — it never returns half of a response. This file is the one door the rest of the client uses.
 *
 * **The shell builds `ShellApi`; a module's client loads with the module.** Projects' endpoints and their schemas are not
 * in the first page: the module builds its client from the same `Http` when its chunk loads (`useProjectsApi`). `Api`
 * is both together, the surface a test fakes by hand in one object.
 */
import type { Http } from './http';
import {
  createWorkspaceDirectoryApi,
  type WorkspaceDirectoryApi,
} from './endpoints/workspace-directory';
import {
  createWorkspaceProvisioningApi,
  type WorkspaceProvisioningApi,
} from './endpoints/workspace-provisioning';
import {
  createWorkspaceSecurityApi,
  type WorkspaceSecurityApi,
} from './endpoints/workspace-security';
import { createServerApi, type ServerApi } from './endpoints/server';
import { createWorkspacesApi, type WorkspacesApi } from './endpoints/workspaces';
import { createInvitationsApi, type InvitationsApi } from './endpoints/invitations';
import { createBlocksApi, type BlocksApi } from './endpoints/blocks';
import { createChannelsApi, type ChannelsApi } from './endpoints/channels';
import { createMessagesApi, type MessagesApi } from './endpoints/messages';
import { createScheduledApi, type ScheduledApi } from './endpoints/scheduled';
import { createIncidentsApi, type IncidentsApi } from './endpoints/incidents';
import { createSearchApi, type SearchApi } from './endpoints/search';
import { createRemindersApi, type RemindersApi } from './endpoints/reminders';
import type { ProjectsApi } from './endpoints/projects';
import type { IdeasApi } from './endpoints/ideas';
import { createNotificationsApi, type NotificationsApi } from './endpoints/notifications';
import { createGitHubApi, type GitHubApi } from './endpoints/github';
import { createAccountApi, type AccountApi } from './endpoints/account';
import { createReportsApi, type ReportsApi } from './endpoints/reports';
import { createRetentionApi, type RetentionApi } from './endpoints/retention';
import { createItemReferencesApi, type ItemReferencesApi } from './endpoints/item-references';
import { createCompanyIdentityApi, type CompanyIdentityApi } from './endpoints/company-identity';

export type { SetupStatusAnswer } from './endpoints/server';

/** What the shell builds and `useApi` hands out: every endpoint but those a module's chunk brings. */
export interface ShellApi
  extends
    ServerApi,
    WorkspacesApi,
    InvitationsApi,
    BlocksApi,
    ChannelsApi,
    MessagesApi,
    ScheduledApi,
    IncidentsApi,
    SearchApi,
    RemindersApi,
    NotificationsApi,
    GitHubApi,
    AccountApi,
    CompanyIdentityApi,
    ReportsApi,
    RetentionApi,
    WorkspaceSecurityApi,
    WorkspaceProvisioningApi,
    WorkspaceDirectoryApi,
    ItemReferencesApi {}

/** The shell's endpoints and the modules' clients together: what a test hands the provider, faked by hand. */
export interface Api extends ShellApi, ProjectsApi, IdeasApi {}

export const createApi = (http: Http): ShellApi => ({
  ...createServerApi(http),
  ...createWorkspacesApi(http),
  ...createInvitationsApi(http),
  ...createBlocksApi(http),
  ...createChannelsApi(http),
  ...createMessagesApi(http),
  ...createScheduledApi(http),
  ...createIncidentsApi(http),
  ...createSearchApi(http),
  ...createRemindersApi(http),
  ...createNotificationsApi(http),
  ...createGitHubApi(http),
  ...createAccountApi(http),
  ...createReportsApi(http),
  ...createRetentionApi(http),
  ...createCompanyIdentityApi(http),
  ...createWorkspaceSecurityApi(http),
  ...createWorkspaceProvisioningApi(http),
  ...createWorkspaceDirectoryApi(http),
  ...createItemReferencesApi(http),
});
