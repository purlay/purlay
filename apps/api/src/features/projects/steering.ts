/**
 * Who steers a project (D-371): its lead, or whoever holds `projects.delete-any`, an owner or an admin. Its fields, labels,
 * item templates, shared views and trash all ask this one rule; what also lets a maker in says so beside its call.
 */
import type { PermissionTable } from '../../platform/module-kit/permissions';
import type { AppError } from '../../platform/errors';
import type { WorkspaceContext } from '../../platform/tenancy';
import type { ProjectsTx } from './schema';
import { holdProjectInUse } from './settings-hold';

/** The permission to delete what somebody else made, as the manifest declares it (`module.ts`). */
export const PROJECTS_DELETE_ANY = 'projects.delete-any';

export const steersProject = (
  permissions: PermissionTable,
  context: Pick<WorkspaceContext, 'role' | 'userId'>,
  leadId: string | null,
): boolean => leadId === context.userId || permissions.holds(context.role, PROJECTS_DELETE_ANY);

/** The project's row held for the whole of a write, and the caller one who steers it; `refusal` says what only they may do. */
export const holdProjectToSteer = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  permissions: PermissionTable,
  projectId: string,
  refusal: () => AppError,
): Promise<void> => {
  const project = await holdProjectInUse(transaction, context, projectId);
  if (!steersProject(permissions, context, project.lead_id)) throw refusal();
};
