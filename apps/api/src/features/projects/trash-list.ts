/** A project's trash, and that of the items in no project, read a page at a time, the last deleted first; and one item in it (D-508). */
import {
  TRASH_KEPT_DAYS,
  Uuid,
  type TrashEntry,
  type TrashPage,
  type TrashedItem,
  type TrashQuery,
} from '@purlay/types';
import { Value } from '@sinclair/typebox/value';
import { DAY_MS } from '../../platform/clock';
import { AppError } from '../../platform/errors';
import type { PermissionTable } from '../../platform/module-kit/permissions';
import { limitOf } from '../../platform/pagination';
import type { WorkspaceContext } from '../../platform/tenancy';
import { itemNotFound, requireWriter } from './item-row';
import { everyItem } from './live-items';
import type { ProjectsDb } from './schema';
import { mayPurge, mayRestore } from './trash';

/** What a project says of who may do what in its trash. */
interface TrashProject {
  readonly leadId: string | null;
  readonly archived: boolean;
}

/** The project's lead and whether it is archived; none for the items in no project. */
const projectOf = async (
  executor: ProjectsDb,
  context: WorkspaceContext,
  projectId: string | null,
): Promise<TrashProject> => {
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

/** A deletion, by the item that was asked to be deleted, which lies at its top (`deletedItemOf`). */
interface DeletionRow {
  readonly id: string;
  readonly number: number | null;
  readonly type_id: string | null;
  readonly title: string;
  readonly project_id: string | null;
  readonly deletion_id: string;
  readonly deleted_at: Date;
  readonly deleted_by: string | null;
  /** How many went with it, as `count` gives it. */
  readonly under: string | null;
}

/** Which deletions: a trash's, the last first, or the one that holds an item, its own or that of an item over it. */
type Asked =
  | {
      readonly projectId: string | null;
      readonly before: string | undefined;
      readonly limit: number;
    }
  | { readonly itemId: string };

const deletionsOf = async (
  executor: ProjectsDb,
  context: WorkspaceContext,
  asked: Asked,
): Promise<readonly DeletionRow[]> => {
  let deletions = executor
    .selectFrom(everyItem('item'))
    .select((builder) => [
      'item.id',
      'item.number',
      'item.type_id',
      'item.title',
      'item.project_id',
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
    .where('item.deletion_id', 'is not', null)
    .where('item.depth', '=', 1)
    .$narrowType<{ deletion_id: string; deleted_at: Date }>();
  if ('itemId' in asked)
    return await deletions
      .where('item.deletion_id', '=', (where) =>
        where
          .selectFrom(everyItem('asked'))
          .select('asked.deletion_id')
          .where('asked.workspace_id', '=', context.workspaceId)
          .where('asked.id', '=', asked.itemId),
      )
      .execute();
  const { projectId, before, limit } = asked;
  if (before !== undefined) deletions = deletions.where('item.deletion_id', '<', before);
  return await deletions
    .where('item.project_id', projectId === null ? 'is' : '=', projectId)
    .orderBy('item.deletion_id', 'desc')
    .limit(limit)
    .execute();
};

const entryOf = (
  permissions: PermissionTable,
  context: WorkspaceContext,
  project: TrashProject,
  row: DeletionRow,
): TrashEntry => ({
  deletionId: row.deletion_id,
  itemId: row.id,
  number: row.number,
  typeId: row.type_id,
  title: row.title,
  subItems: Number(row.under),
  deletedAt: row.deleted_at.toISOString(),
  deletedBy: row.deleted_by,
  purgeAt: new Date(row.deleted_at.getTime() + TRASH_KEPT_DAYS * DAY_MS).toISOString(),
  mayRestore: !project.archived && mayRestore(permissions, context, project.leadId, row.deleted_by),
  mayPurge: !project.archived && mayPurge(permissions, context, project.leadId),
});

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
  const rows = await deletionsOf(executor, context, {
    projectId,
    before: query.before,
    limit: limit + 1,
  });
  const page = rows.slice(0, limit);
  const { items } = await executor
    .selectFrom(everyItem())
    .select((builder) => builder.fn.countAll<string>().as('items'))
    .where('workspace_id', '=', context.workspaceId)
    .where('project_id', projectId === null ? 'is' : '=', projectId)
    .where('deletion_id', 'is not', null)
    .executeTakeFirstOrThrow();
  return {
    data: page.map((row) => entryOf(permissions, context, project, row)),
    items: Number(items),
    nextCursor: rows.length > limit ? (page[page.length - 1]?.deletion_id ?? null) : null,
  };
};

/** The deletion an item is in, its own or that of an item over it; not found for one in use, gone, or never here. */
export const trashedItem = async (
  executor: ProjectsDb,
  context: WorkspaceContext,
  permissions: PermissionTable,
  itemId: string,
): Promise<TrashedItem> => {
  requireWriter(context);
  if (!Value.Check(Uuid, itemId)) throw itemNotFound();
  const [row] = await deletionsOf(executor, context, { itemId });
  if (row === undefined) throw itemNotFound();
  const project = await projectOf(executor, context, row.project_id);
  return { projectId: row.project_id, entry: entryOf(permissions, context, project, row) };
};
