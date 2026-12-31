/**
 * A workspace's own saved views (D-547, #2386): filters over the items of all its projects, under a name. What a view is held to is a
 * project's view's (`saved-view-rules.ts`); what differs is whose it is.
 *
 * - **Who sees what.** A shared view: everyone who reaches projects in the workspace, a guest too. A personal view: its maker, and
 *   nobody else, admins included; another person's is answered as one that is not there (`404 SAVED_VIEW_NOT_FOUND`).
 * - **Who changes what.** A personal view: its maker. A shared view is saved, renamed or deleted by whoever shared it, or an owner or
 *   an admin (`projects.delete-any`), and made personal by its maker alone; the shared views' order is an owner's or an admin's. No
 *   project's lead steers them: they are of no one project. Any member makes a view, personal or shared. A guest changes nothing,
 *   refused by the routes before anything here runs (`write-rule.ts`, D-371).
 * - **Every write holds the workspace's row** for no key update (`lock-order.ts`, level 0): the counts and the names a write compares
 *   are read under it, so two writes at a limit or with one name take turns.
 * - **Every statement names the workspace**, the caller's own: the primary key begins with it, so another's view is never met.
 * - **Recorded:** what is done to a shared view (`saved_view.*`, on the workspace); a personal view never.
 */
import { Value } from '@sinclair/typebox/value';
import {
  Uuid,
  WORKSPACE_VIEWS_PER_PART_MAX,
  WorkspaceViewDefinition,
  savedViewName,
  type CreateWorkspaceViewRequest,
  type ReorderSavedViewsRequest,
  type SavedViewVisibility,
  type UpdateWorkspaceViewRequest,
  type WorkspaceView,
  type WorkspaceViews,
} from '@purlay/types';
import type { Expression, ExpressionBuilder, SqlBool } from '@purlay/db';
import { recordAudit, type AuditEntry } from '../../modules/audit/audit';
import { atomicallyInAsCaller } from '../../modules/auth/sessions';
import type { Clock } from '../../platform/clock';
import type { PermissionTable } from '../../platform/module-kit/permissions';
import type { WorkspaceContext } from '../../platform/tenancy';
import { invalid } from './item-row';
import { lockWorkspace } from './lock-order';
import {
  requireDefinitionFits,
  requireReadSince,
  viewForbidden,
  viewIdTaken,
  viewNameKey,
  viewNameTaken,
  viewNotFound,
  viewsChangedSince,
  viewsLimit,
} from './saved-view-rules';
import type { ProjectsDb, ProjectsSchema, ProjectsTx } from './schema';
import { PROJECTS_DELETE_ANY } from './steering';

const VIEW_COLUMNS = [
  'id',
  'visibility',
  'owner_id',
  'created_by',
  'name',
  'kind',
  'definition',
  'position',
  'created_at',
  'updated_at',
] as const;

interface ViewRow {
  readonly id: string;
  readonly visibility: string;
  readonly owner_id: string | null;
  readonly created_by: string | null;
  readonly name: string;
  readonly kind: string;
  readonly definition: unknown;
  readonly position: number;
  readonly created_at: Date;
  readonly updated_at: Date;
}

/** A row as the API answers it, or nothing for one only a later build can draw, read after a rollback. */
const toView = (row: ViewRow): WorkspaceView | null => {
  if (row.kind !== 'list' || !Value.Check(WorkspaceViewDefinition, row.definition)) return null;
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    visibility: row.visibility === 'shared' ? 'shared' : 'personal',
    definition: row.definition,
    createdBy: row.created_by,
    position: row.position,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
};

/** A view this build can draw, or a 500 for one it just wrote: what it wrote it holds to the contract. */
const written = (row: ViewRow): WorkspaceView => {
  const view = toView(row);
  if (view === null) throw new Error(`workspace view ${row.id} was written outside its contract`);
  return view;
};

type ViewsWhere = ExpressionBuilder<ProjectsSchema, 'workspace_saved_views'>;

/** Of a workspace's views, the shared ones and the caller's own: what they see, and all they may name. */
const seenBy =
  ({ userId }: WorkspaceContext) =>
  (where: ViewsWhere): Expression<SqlBool> =>
    where.or([where('visibility', '=', 'shared'), where('owner_id', '=', userId)]);

/** One part of what the caller sees: the shared views, or their own. */
const inPart =
  ({ userId }: WorkspaceContext, part: SavedViewVisibility) =>
  (where: ViewsWhere): Expression<SqlBool> =>
    part === 'shared' ? where('visibility', '=', 'shared') : where('owner_id', '=', userId);

/**
 * The shared views in their order, then the caller's own in theirs: one read. A guest's are the shared views alone, a member made a
 * guest too: what they kept as a member stays stored, unread, until they leave or are erased (D-377).
 */
export const workspaceViews = async (
  executor: ProjectsDb,
  context: WorkspaceContext,
): Promise<WorkspaceViews> => {
  const rows = await executor
    .selectFrom('workspace_saved_views')
    .select(VIEW_COLUMNS)
    .where('workspace_id', '=', context.workspaceId)
    .where(context.guest === undefined ? seenBy(context) : inPart(context, 'shared'))
    // The shared part first ('shared' after 'personal' by bytes), then the caller's own; each by its place, ties by id.
    .orderBy('visibility', 'desc')
    .orderBy('position')
    .orderBy('id')
    .execute();
  return { views: rows.map(toView).filter((view): view is WorkspaceView => view !== null) };
};

/** Whether the caller steers what is shared with the workspace: an owner or an admin. */
const steersWorkspaceViews = (permissions: PermissionTable, context: WorkspaceContext): boolean =>
  permissions.holds(context.role, PROJECTS_DELETE_ANY);

/** A view the caller sees, locked for its change; another person's personal view is not there. */
const visibleView = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  viewId: string,
): Promise<ViewRow> => {
  if (!Value.Check(Uuid, viewId)) throw viewNotFound();
  const row = await transaction
    .selectFrom('workspace_saved_views')
    .select(VIEW_COLUMNS)
    .where('workspace_id', '=', context.workspaceId)
    .where('id', '=', viewId)
    .where(seenBy(context))
    .forUpdate()
    .executeTakeFirst();
  if (row === undefined) throw viewNotFound();
  return row;
};

/** The view to change or delete: the caller's own, or a shared one that they made or steer; `refusal` says who may. */
const viewToChange = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  permissions: PermissionTable,
  viewId: string,
  refusal: string,
): Promise<ViewRow> => {
  const view = await visibleView(transaction, context, viewId);
  if (
    view.visibility === 'shared' &&
    view.created_by !== context.userId &&
    !steersWorkspaceViews(permissions, context)
  )
    throw viewForbidden(refusal);
  return view;
};

/** The key of a name the part does not hold yet; `except` is the view being renamed or moved. */
const freeNameKey = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  part: SavedViewVisibility,
  name: string,
  except?: string,
): Promise<string> => {
  const key = viewNameKey(name);
  let holder = transaction
    .selectFrom('workspace_saved_views')
    .select('id')
    .where('workspace_id', '=', context.workspaceId)
    .where(inPart(context, part))
    .where('name_key', '=', key);
  if (except !== undefined) holder = holder.where('id', '<>', except);
  if ((await holder.executeTakeFirst()) !== undefined) throw viewNameTaken();
  return key;
};

/** Room for one more view in the part, counted under the workspace's row; answers the place after its last. */
const requireRoomIn = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  part: SavedViewVisibility,
): Promise<number> => {
  const held = await transaction
    .selectFrom('workspace_saved_views')
    .select((builder) => [
      builder.fn.countAll<string>().as('count'),
      builder.fn.max<number | null>('position').as('last'),
    ])
    .where('workspace_id', '=', context.workspaceId)
    .where(inPart(context, part))
    .executeTakeFirstOrThrow();
  const max = String(WORKSPACE_VIEWS_PER_PART_MAX);
  if (Number(held.count) >= WORKSPACE_VIEWS_PER_PART_MAX)
    throw viewsLimit(
      part === 'shared'
        ? `A workspace shares at most ${max} views of its own; delete one first.`
        : `A person keeps at most ${max} views of their own over a workspace; delete one first.`,
    );
  return held.last === null ? 0 : held.last + 1;
};

/** What the trail says of a shared view: who, which view and its name. On the workspace, for it is of no one project. */
const audit = (
  context: WorkspaceContext,
  action: 'saved_view.created' | 'saved_view.updated' | 'saved_view.shared' | 'saved_view.deleted',
  view: Pick<ViewRow, 'id' | 'name'>,
  metadata: Readonly<Record<string, string>> = {},
): AuditEntry => ({
  workspaceId: context.workspaceId,
  actorUserId: context.userId,
  action,
  targetType: 'workspace',
  targetId: context.workspaceId,
  metadata: { view: view.id, name: view.name, ...metadata },
});

/** A write of the views: the member still at work in the workspace, then its row held, in one transaction of the service's own. */
const writing = async <Answer>(
  database: ProjectsDb,
  clock: Clock,
  context: WorkspaceContext,
  write: (transaction: ProjectsTx) => Promise<Answer>,
): Promise<Answer> =>
  await atomicallyInAsCaller(database, clock, context, async (transaction) => {
    await lockWorkspace(transaction, context);
    return await write(transaction);
  });

/** What a make answers: the view, and whether this request made it (`201`) or found it made by the same request (`200`). */
export interface MadeWorkspaceView {
  readonly view: WorkspaceView;
  readonly made: boolean;
}

/** A view made, last in its part. The id of one the caller sees answers that view; another person's personal view's is refused. */
export const createWorkspaceView = async (
  database: ProjectsDb,
  clock: Clock,
  context: WorkspaceContext,
  input: CreateWorkspaceViewRequest,
): Promise<MadeWorkspaceView> => {
  return await writing(database, clock, context, async (transaction) => {
    const before = await transaction
      .selectFrom('workspace_saved_views')
      .select(VIEW_COLUMNS)
      .where('workspace_id', '=', context.workspaceId)
      .where('id', '=', input.id)
      .executeTakeFirst();
    if (before !== undefined) {
      if (before.visibility !== 'shared' && before.owner_id !== context.userId) throw viewIdTaken();
      return { view: written(before), made: false };
    }
    requireDefinitionFits(input.definition);
    const name = savedViewName(input.name);
    const nameKey = await freeNameKey(transaction, context, input.visibility, name);
    const position = await requireRoomIn(transaction, context, input.visibility);
    const now = clock.now();
    const row = await transaction
      .insertInto('workspace_saved_views')
      .values({
        id: input.id,
        workspace_id: context.workspaceId,
        visibility: input.visibility,
        owner_id: input.visibility === 'personal' ? context.userId : null,
        created_by: context.userId,
        name,
        name_key: nameKey,
        kind: input.kind,
        definition: JSON.stringify(input.definition),
        position,
        created_at: now,
        updated_at: now,
      })
      .returning(VIEW_COLUMNS)
      .executeTakeFirstOrThrow();
    if (row.visibility === 'shared')
      await recordAudit(transaction, clock, audit(context, 'saved_view.created', row));
    return { view: written(row), made: true };
  });
};

/** A rename, or the view saved again. A save of what it holds answers it as it is: its time of change stays. */
export const updateWorkspaceView = async (
  database: ProjectsDb,
  clock: Clock,
  context: WorkspaceContext,
  permissions: PermissionTable,
  viewId: string,
  input: UpdateWorkspaceViewRequest,
): Promise<WorkspaceView> => {
  if (input.name === undefined && input.definition === undefined)
    throw invalid('name', 'Give a new name or definition.');
  return await writing(database, clock, context, async (transaction) => {
    const before = await viewToChange(
      transaction,
      context,
      permissions,
      viewId,
      'Only the one who shared a view, or an owner or an admin, can change it.',
    );
    requireReadSince(input.expectedUpdatedAt, before.updated_at);
    if (input.definition !== undefined) requireDefinitionFits(input.definition);
    const name = input.name === undefined ? before.name : savedViewName(input.name);
    const renamed = name !== before.name;
    // Compared as values: jsonb keeps its own order of keys, so the text of an unchanged definition differs from what was sent.
    const redefined =
      input.definition !== undefined && !Value.Equal(input.definition, before.definition);
    if (!renamed && !redefined) return written(before);
    const part = before.visibility === 'shared' ? 'shared' : 'personal';
    const row = await transaction
      .updateTable('workspace_saved_views')
      .set({
        ...(renamed
          ? { name, name_key: await freeNameKey(transaction, context, part, name, before.id) }
          : {}),
        ...(redefined ? { definition: JSON.stringify(input.definition) } : {}),
        updated_at: clock.now(),
      })
      .where('workspace_id', '=', context.workspaceId)
      .where('id', '=', before.id)
      .returning(VIEW_COLUMNS)
      .executeTakeFirstOrThrow();
    if (row.visibility === 'shared')
      await recordAudit(
        transaction,
        clock,
        audit(context, 'saved_view.updated', row, renamed ? { from: before.name } : {}),
      );
    return written(row);
  });
};

/**
 * A personal view shared with the workspace, or a shared one made personal again, last in the part it goes to; one already there
 * changes nothing. Made personal by its maker alone: handed to anybody else, it could land with a person who left or was erased, where
 * nobody ever sees it again, and the checks of their own part would tell somebody else what they keep (D-377). An owner or an admin
 * deletes a shared view instead.
 */
export const putWorkspaceViewIn = async (
  database: ProjectsDb,
  clock: Clock,
  context: WorkspaceContext,
  viewId: string,
  part: SavedViewVisibility,
): Promise<WorkspaceViews> => {
  return await writing(database, clock, context, async (transaction) => {
    const view = await visibleView(transaction, context, viewId);
    if (view.visibility !== part) {
      if (view.created_by !== context.userId)
        throw viewForbidden(
          'Only the one who shared a view can make it personal; an owner or an admin can delete it.',
        );
      await freeNameKey(transaction, context, part, view.name);
      const position = await requireRoomIn(transaction, context, part);
      await transaction
        .updateTable('workspace_saved_views')
        .set({
          visibility: part,
          owner_id: part === 'personal' ? context.userId : null,
          position,
          updated_at: clock.now(),
        })
        .where('workspace_id', '=', context.workspaceId)
        .where('id', '=', view.id)
        .execute();
      await recordAudit(
        transaction,
        clock,
        audit(context, 'saved_view.shared', view, { to: String(part === 'shared') }),
      );
    }
    return await workspaceViews(transaction, context);
  });
};

export const deleteWorkspaceView = async (
  database: ProjectsDb,
  clock: Clock,
  context: WorkspaceContext,
  permissions: PermissionTable,
  viewId: string,
): Promise<void> => {
  await writing(database, clock, context, async (transaction) => {
    const view = await viewToChange(
      transaction,
      context,
      permissions,
      viewId,
      'Only the one who shared a view, or an owner or an admin, can delete it.',
    );
    await transaction
      .deleteFrom('workspace_saved_views')
      .where('workspace_id', '=', context.workspaceId)
      .where('id', '=', view.id)
      .execute();
    if (view.visibility === 'shared')
      await recordAudit(transaction, clock, audit(context, 'saved_view.deleted', view));
  });
};

/**
 * One part put in a new order, in one statement: the shared views by an owner or an admin, the caller's own by them. The list must be
 * exactly the part as it stands, or the order was read before somebody made or deleted a view.
 */
export const reorderWorkspaceViews = async (
  database: ProjectsDb,
  clock: Clock,
  context: WorkspaceContext,
  permissions: PermissionTable,
  { visibility: part, ids }: ReorderSavedViewsRequest,
): Promise<WorkspaceViews> => {
  return await writing(database, clock, context, async (transaction) => {
    if (part === 'shared' && !steersWorkspaceViews(permissions, context))
      throw viewForbidden('Only an owner or an admin can change the order of the shared views.');
    const held = await transaction
      .selectFrom('workspace_saved_views')
      .select('id')
      .where('workspace_id', '=', context.workspaceId)
      .where(inPart(context, part))
      .forUpdate()
      .execute();
    const given = new Set(ids);
    if (held.length !== given.size || held.some((row) => !given.has(row.id)))
      throw viewsChangedSince();
    const [first, ...rest] = ids;
    if (first !== undefined)
      await transaction
        .updateTable('workspace_saved_views')
        .set((builder) => ({
          position: rest
            .reduce(
              (cases, id, at) => cases.when('id', '=', id).then(at + 1),
              builder.case().when('id', '=', first).then(0),
            )
            .else(builder.ref('position'))
            .end(),
        }))
        .where('workspace_id', '=', context.workspaceId)
        .where(inPart(context, part))
        .execute();
    return await workspaceViews(transaction, context);
  });
};
