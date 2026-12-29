/**
 * What every change of a project's settings begins with (D-371, #2771): its types and statuses, its labels, its fields, its saved
 * views and its item templates.
 */
import { Value } from '@sinclair/typebox/value';
import { Uuid } from '@purlay/types';
import { AppError } from '../../platform/errors';
import type { WorkspaceContext } from '../../platform/tenancy';
import type { ProjectsDb, ProjectsTx } from './schema';
import { projectArchived } from './write-rule';

export const projectNotFound = (): AppError =>
  new AppError({ code: 'PROJECT_NOT_FOUND', message: 'Project not found.' });

/** A project whose settings a write holds: its lead, who steers them beside an admin. */
export interface ProjectHeld {
  readonly id: string;
  readonly lead_id: string | null;
}

/**
 * The project's row, this workspace's, held for the whole of a change of its settings. For no key update (`lock-order.ts`, level
 * 2): an item's write only reads the row through a key, and does not wait. An archived project is refused here as well as by the
 * routes (`write-rule.ts`), whose look may have been before an archiving this write then waited for.
 */
export const holdProjectInUse = async (
  transaction: ProjectsTx,
  context: Pick<WorkspaceContext, 'workspaceId'>,
  projectId: string,
): Promise<ProjectHeld> => {
  if (!Value.Check(Uuid, projectId)) throw projectNotFound();
  const project = await transaction
    .selectFrom('projects')
    .select(['id', 'lead_id', 'archived_at'])
    .where('id', '=', projectId)
    .where('workspace_id', '=', context.workspaceId)
    .forNoKeyUpdate()
    .executeTakeFirst();
  if (project === undefined) throw projectNotFound();
  if (project.archived_at !== null) throw projectArchived();
  return project;
};

/** The project of this workspace, archived or not; another's is as absent as one that is not. */
export const requireProject = async (
  executor: ProjectsDb,
  context: WorkspaceContext,
  projectId: string,
): Promise<void> => {
  if (!Value.Check(Uuid, projectId)) throw projectNotFound();
  const project = await executor
    .selectFrom('projects')
    .select('id')
    .where('id', '=', projectId)
    .where('workspace_id', '=', context.workspaceId)
    .executeTakeFirst();
  if (project === undefined) throw projectNotFound();
};
