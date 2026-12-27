/** A project's trash, and that of the items in no project, read a page at a time, the last deleted first (D-508). */
import {
  TRASH_KEPT_DAYS,
  Uuid,
  type TrashEntry,
  type TrashPage,
  type TrashQuery,
} from '@purlay/types';
import { Value } from '@sinclair/typebox/value';
import { DAY_MS } from '../../platform/clock';
import { AppError } from '../../platform/errors';
import type { PermissionTable } from '../../platform/module-kit/permissions';
import { limitOf } from '../../platform/pagination';
import type { WorkspaceContext } from '../../platform/tenancy';
import { requireWriter } from './item-row';
import { everyItem } from './live-items';
import type { ProjectsDb } from './schema';
import { mayPurge, mayRestore } from './trash';

/** The project's lead and whether it is archived; none for the items in no project. */
const projectOf = async (
  executor: ProjectsDb,
  context: WorkspaceContext,
  projectId: string | null,
): Promise<{ readonly leadId: string | null; readonly archived: boolean }> => {
  if (projectId === null) return { leadId: null, archived: false };
  const project = Value.Check(Uuid, projectId)
    ? await executor
        .selectFrom('projects')
        .select(['lead_id', 'archived_at'])
        .where('id', '=', projectId)
        .where('workspace_id', '=', context.workspaceId)
        .executeTakeFirst()
    : undefined;
  if (project === undefined)
    throw new AppError({ code: 'PROJECT_NOT_FOUND', message: 'Project not found.' });
  return { leadId: project.lead_id, archived: project.archived_at !== null };
};

export const trashPage = async (
  executor: ProjectsDb,
  context: WorkspaceContext,
  permissions: PermissionTable,
  projectId: string | null,
  query: TrashQuery,
): Promise<TrashPage> => {
  // A guest reads a project's work, and not what was taken out of it.
  requireWriter(context);
  const project = await projectOf(executor, context, projectId);
  const limit = limitOf(query);
  let deletions = executor
    .selectFrom(everyItem('item'))
    .select((builder) => [
      'item.id',
      'item.number',
      'item.type_id',
      'item.title',
      'item.deletion_id',
      'item.deleted_at',
      'item.deleted_by',
      builder
        .selectFrom(everyItem('under'))
        .select((inner) => inner.fn.countAll<string>().as('count'))
        .whereRef('under.workspace_id', '=', 'item.workspace_id')
        .whereRef('under.deletion_id', '=', 'item.deletion_id')
        .where('under.depth', '>', 1)
        .as('under'),
    ])
    .where('item.workspace_id', '=', context.workspaceId)
    .where('item.project_id', projectId === null ? 'is' : '=', projectId)
    // What was asked to be deleted lies at the top of its deletion (`deletedItemOf`).
    .where('item.deletion_id', 'is not', null)
    .where('item.depth', '=', 1)
    .orderBy('item.deletion_id', 'desc')
    .limit(limit + 1);
  if (query.before !== undefined)
    deletions = deletions.where('item.deletion_id', '<', query.before);
  const rows = await deletions.$narrowType<{ deletion_id: string; deleted_at: Date }>().execute();
  const page = rows.slice(0, limit);
  return {
    data: page.map((row): TrashEntry => ({
      deletionId: row.deletion_id,
      itemId: row.id,
      number: row.number,
      typeId: row.type_id,
      title: row.title,
      subItems: Number(row.under),
      deletedAt: row.deleted_at.toISOString(),
      deletedBy: row.deleted_by,
      purgeAt: new Date(row.deleted_at.getTime() + TRASH_KEPT_DAYS * DAY_MS).toISOString(),
      mayRestore:
        !project.archived && mayRestore(permissions, context, project.leadId, row.deleted_by),
      mayPurge: !project.archived && mayPurge(permissions, context, project.leadId),
    })),
    nextCursor: rows.length > limit ? (page[page.length - 1]?.deletion_id ?? null) : null,
  };
};
