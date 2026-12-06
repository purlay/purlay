/**
 * A workspace's projects through HTTP (D-364, design §6.6): the list, one project with its shape, make, change, delete,
 * and its types and statuses replaced whole. Nothing here tells a socket: a project has no frame, and a client reads again.
 */
import {
  CreateProjectRequest,
  ProjectQuery,
  PutProjectStatusesRequest,
  PutProjectTypesRequest,
  UpdateProjectRequest,
  type ProjectDetail,
  type ProjectPage,
} from '@purlay/types';
import { requireLiveSession } from '../../../modules/auth/sessions';
import { requireWorkspaceMembership } from '../../../platform/tenancy';
import { atomicallyOn } from '../../../platform/transactions';
import type { ModuleRouteDependencies } from '../../../ingress/http/module-routes';
import { requireSession } from '../../../ingress/http/session';
import { IN_CHARACTERS, queryOf, validated } from '../../../ingress/http/validate';
import type { ProjectsDb } from '../schema';
import { requireWriter } from '../item-row';
import { requireProjectInUse } from '../write-rule';
import {
  createProject,
  deleteProject,
  projectDetail,
  projectPage,
  replaceProjectStatuses,
  replaceProjectTypes,
  updateProject,
} from '../projects';

// As the items' routes (`handlers.ts`): who may ask is settled by the core's read of the membership, outside the module's
// share of the database, and everything after it inside the share.

/** `GET /api/workspaces/:workspaceId/projects?archived=&before=&limit=` — newest first. */
export const listProjects = async (
  { auth, database }: ModuleRouteDependencies<ProjectsDb>,
  request: Request,
  workspaceId: string,
): Promise<ProjectPage> => {
  const { userId } = await requireSession(auth, request);
  const query = validated(
    ProjectQuery,
    queryOf(new URL(request.url), { numbers: ['limit'], booleans: ['archived'] }),
  );
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  return await atomicallyOn(database)(
    async (transaction) => await projectPage(transaction, context, query),
  );
};

/** `GET /api/workspaces/:workspaceId/projects/:projectId` — the project with its types and statuses. */
export const getProject = async (
  { auth, database }: ModuleRouteDependencies<ProjectsDb>,
  request: Request,
  workspaceId: string,
  projectId: string,
): Promise<ProjectDetail> => {
  const { userId } = await requireSession(auth, request);
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  return await atomicallyOn(database)(
    async (transaction) => await projectDetail(transaction, context, projectId),
  );
};

/** `POST /api/workspaces/:workspaceId/projects` — `201` with the project, its shape copied from the template. */
export const postProject = async (
  { auth, database, clock }: ModuleRouteDependencies<ProjectsDb>,
  request: Request,
  workspaceId: string,
  body: unknown,
): Promise<ProjectDetail> => {
  const { userId, sessionId } = await requireSession(auth, request);
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  requireWriter(context);
  const input = validated(CreateProjectRequest, body, IN_CHARACTERS);
  return await atomicallyOn(database)(async (transaction) => {
    await requireLiveSession(transaction, clock, sessionId);
    return await createProject(transaction, clock, context, input);
  });
};

/**
 * Whether a change's body sets the archive mark: an archived project takes its restore, with other changes beside it, and a
 * save of the mark it holds (`updateProject` refuses any other change of it). Every other change is refused unread.
 */
const marksArchive = (body: unknown): boolean =>
  typeof body === 'object' && body !== null && 'archived' in body;

/** `PATCH /api/workspaces/:workspaceId/projects/:projectId` — the project as it is now. */
export const patchProject = async (
  { auth, database, clock, inbox, permissions }: ModuleRouteDependencies<ProjectsDb>,
  request: Request,
  workspaceId: string,
  projectId: string,
  body: unknown,
): Promise<ProjectDetail> => {
  const { userId, sessionId } = await requireSession(auth, request);
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  requireWriter(context);
  const { project, told } = await atomicallyOn(database)(async (transaction) => {
    await requireLiveSession(transaction, clock, sessionId);
    if (!marksArchive(body)) await requireProjectInUse(transaction, context, projectId);
    const input = validated(UpdateProjectRequest, body, IN_CHARACTERS);
    return await updateProject(transaction, clock, context, permissions, inbox, projectId, input);
  });
  await inbox.announce(told);
  return project;
};

/** `DELETE /api/workspaces/:workspaceId/projects/:projectId` — `204`, with its items. */
export const removeProject = async (
  { auth, database, clock, permissions }: ModuleRouteDependencies<ProjectsDb>,
  request: Request,
  workspaceId: string,
  projectId: string,
): Promise<void> => {
  const { userId, sessionId } = await requireSession(auth, request);
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  requireWriter(context);
  await atomicallyOn(database)(async (transaction) => {
    await requireLiveSession(transaction, clock, sessionId);
    await deleteProject(transaction, clock, context, permissions, projectId);
  });
};

/** `PUT /api/workspaces/:workspaceId/projects/:projectId/types` — the project with its new types. */
export const putProjectTypes = async (
  { auth, database, clock }: ModuleRouteDependencies<ProjectsDb>,
  request: Request,
  workspaceId: string,
  projectId: string,
  body: unknown,
): Promise<ProjectDetail> => {
  const { userId, sessionId } = await requireSession(auth, request);
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  requireWriter(context);
  return await atomicallyOn(database)(async (transaction) => {
    await requireLiveSession(transaction, clock, sessionId);
    await requireProjectInUse(transaction, context, projectId);
    const input = validated(PutProjectTypesRequest, body, IN_CHARACTERS);
    return await replaceProjectTypes(transaction, clock, context, projectId, input);
  });
};

/** `PUT /api/workspaces/:workspaceId/projects/:projectId/statuses` — the project with its new statuses. */
export const putProjectStatuses = async (
  { auth, database, clock }: ModuleRouteDependencies<ProjectsDb>,
  request: Request,
  workspaceId: string,
  projectId: string,
  body: unknown,
): Promise<ProjectDetail> => {
  const { userId, sessionId } = await requireSession(auth, request);
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  requireWriter(context);
  return await atomicallyOn(database)(async (transaction) => {
    await requireLiveSession(transaction, clock, sessionId);
    await requireProjectInUse(transaction, context, projectId);
    const input = validated(PutProjectStatusesRequest, body, IN_CHARACTERS);
    return await replaceProjectStatuses(transaction, clock, context, projectId, input);
  });
};
