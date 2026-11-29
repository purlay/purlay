/**
 * Projects's rows: a list and a create. Every query is scoped to the caller's `WorkspaceContext`, so a row of another
 * workspace is as absent as one that never was (D-21).
 */
import {
  messageId as newId,
  type CreateProjectsItemRequest,
  type ProjectsItem,
} from '@purlay/types';
import type { Clock } from '../../platform/clock';
import type { WorkspaceContext } from '../../platform/tenancy';
import type { ProjectsDb, ProjectsTx } from './schema';

/** One page of a list: a page is the longest a response should be. */
export const PROJECTS_PAGE = 100;

export const listProjectsItems = async (
  database: ProjectsDb,
  context: WorkspaceContext,
): Promise<readonly ProjectsItem[]> =>
  (
    await database
      .selectFrom('projects')
      .select(['id', 'title', 'created_at'])
      .where('workspace_id', '=', context.workspaceId)
      .orderBy('id', 'desc')
      .limit(PROJECTS_PAGE)
      .execute()
  ).map((row) => ({ id: row.id, title: row.title, createdAt: row.created_at.toISOString() }));

export const createProjectsItem = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  input: CreateProjectsItemRequest,
): Promise<ProjectsItem> => {
  const row = await transaction
    .insertInto('projects')
    .values({
      id: newId(clock.now()),
      workspace_id: context.workspaceId,
      title: input.title.trim(),
    })
    .returning(['id', 'title', 'created_at'])
    .executeTakeFirstOrThrow();
  return { id: row.id, title: row.title, createdAt: row.created_at.toISOString() };
};
