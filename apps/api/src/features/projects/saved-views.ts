/**
 * A project's saved views and the views it opens on (D-377, plan G1.V, views spec v1 §4, §6). The standard views are fixed and
 * stored nowhere; what is stored is the views people save and each person's default, beside the project's own default.
 *
 * - **Who sees what.** A shared view: everyone who can open the project. A personal view: its maker, and nobody else, admins
 *   included; another person's is answered as one that is not there (`404 SAVED_VIEW_NOT_FOUND`), so its existence never
 *   leaks.
 * - **Who changes what.** A personal view: its maker. A shared view is saved, renamed or deleted by whoever shared it, the
 *   project's lead, or an owner or an admin (`projects.delete-any`), and made personal by its maker alone; the shared views' order and the project's
 *   default are the lead's or an admin's. Any member makes a view, personal or shared, and sets their own default. A guest
 *   changes nothing, and nothing of an archived project changes (`write-rule.ts`, D-371): both are refused by the routes before
 *   anything here runs.
 * - **Every write holds the project's row** for no key update, as a project's change does (`lock-order.ts`, level 2): the
 *   counts and the names a write compares are read under it, so two writes at a limit or with one name take turns, and nothing
 *   here waits on an item.
 * - **Recorded:** what is done to a shared view, which is the project's (`saved_view.*`); a personal view is nobody's business
 *   and never on the trail.
 */
import { Value } from '@sinclair/typebox/value';
import {
  BUILT_PROJECT_VIEW_KINDS,
  PERSONAL_VIEWS_PER_PERSON_MAX,
  SAVED_VIEW_COLUMNS_MAX,
  SAVED_VIEW_COLUMN_WIDTH_STEP,
  SAVED_VIEW_DEFINITION_MAX_BYTES,
  SAVED_VIEW_NAME_KEY_MAX,
  SHARED_VIEWS_PER_PROJECT_MAX,
  SavedViewDefinition,
  Uuid,
  isStandardViewName,
  savedViewName,
  savedViewDefinitionBytes,
  savedViewNameKey,
  savedViewDefinitionFault,
  type CreateSavedViewRequest,
  type DuplicateSavedViewRequest,
  type ProjectViewKind,
  type ProjectViews,
  type PutViewDefaultRequest,
  type ReorderSavedViewsRequest,
  type SavedView,
  type SavedViewDefinitionFault,
  type SavedViewVisibility,
  type UpdateSavedViewRequest,
  type ViewChoice,
} from '@purlay/types';
import type { Expression, ExpressionBuilder, SqlBool } from '@purlay/db';
import { recordAudit, type AuditEntry } from '../../modules/audit/audit';
import type { Clock } from '../../platform/clock';
import { AppError } from '../../platform/errors';
import type { PermissionTable } from '../../platform/module-kit/permissions';
import type { WorkspaceContext } from '../../platform/tenancy';
import { invalid } from './item-row';
import type { ProjectsDb, ProjectsSchema, ProjectsTx } from './schema';
import { PROJECTS_DELETE_ANY } from './work-items';

const projectNotFound = (): AppError =>
  new AppError({ code: 'PROJECT_NOT_FOUND', message: 'Project not found.' });

const viewNotFound = (): AppError =>
  new AppError({ code: 'SAVED_VIEW_NOT_FOUND', message: 'Saved view not found.' });

const forbidden = (message: string): AppError => new AppError({ code: 'FORBIDDEN', message });

const nameTaken = (): AppError =>
  new AppError({
    code: 'SAVED_VIEW_NAME_TAKEN',
    message:
      'Another view here is already called that, or it is a standard view’s name: choose another.',
  });

const changedSince = (): AppError =>
  new AppError({
    code: 'SAVED_VIEW_CHANGED',
    message: 'Somebody changed these views since you read them: read them again.',
  });

const VIEW_COLUMNS = [
  'id',
  'project_id',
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
  readonly project_id: string;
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

/** The project a write holds: its lead, who steers its shared views beside an admin. */
interface ProjectHeld {
  readonly id: string;
  readonly lead_id: string | null;
}

const isBuiltKind = (kind: string | null): kind is ProjectViewKind =>
  kind !== null && (BUILT_PROJECT_VIEW_KINDS as readonly string[]).includes(kind);

/**
 * A row as the API answers it, or nothing for one this build cannot draw: a kind a later build shipped, or a definition of a
 * later version, read after a rollback. Every write of this build holds both to the contract, so no other row is passed over.
 */
const toView = (row: ViewRow): SavedView | null => {
  if (!isBuiltKind(row.kind) || !Value.Check(SavedViewDefinition, row.definition)) return null;
  return {
    id: row.id,
    projectId: row.project_id,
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
const written = (row: ViewRow): SavedView => {
  const view = toView(row);
  if (view === null) throw new Error(`saved view ${row.id} was written outside its contract`);
  return view;
};

const choiceOf = (kind: string | null, viewId: string | null): ViewChoice | null => {
  if (viewId !== null) return { viewId };
  return isBuiltKind(kind) ? { kind } : null;
};

const requireProjectId = (projectId: string): void => {
  if (!Value.Check(Uuid, projectId)) throw projectNotFound();
};

/**
 * The project's shared views in the lead's order, the caller's personal views in their own, and the two defaults: three reads,
 * whatever the number of views; a guest's are the shared views and the project's default. A default that names a view the
 * caller cannot draw is said as none.
 */
export const projectViews = async (
  executor: ProjectsDb,
  context: WorkspaceContext,
  projectId: string,
): Promise<ProjectViews> => {
  requireProjectId(projectId);
  const project = await executor
    .selectFrom('projects')
    .select(['default_kind', 'default_view_id'])
    .where('id', '=', projectId)
    .where('workspace_id', '=', context.workspaceId)
    .executeTakeFirst();
  if (project === undefined) throw projectNotFound();
  // A guest keeps no view and no default of their own (D-377): a member made a guest reads the project's part alone, and what
  // they kept as a member stays stored, unread, until they leave or are erased.
  const guest = context.guest !== undefined;
  const rows = await executor
    .selectFrom('project_saved_views')
    .select(VIEW_COLUMNS)
    .where('project_id', '=', projectId)
    .where((where) =>
      guest
        ? where('visibility', '=', 'shared')
        : where.or([where('visibility', '=', 'shared'), where('owner_id', '=', context.userId)]),
    )
    // The shared part first ('shared' after 'personal' by bytes), then the caller's own; each by its place, ties by id.
    .orderBy('visibility', 'desc')
    .orderBy('position')
    .orderBy('id')
    .execute();
  const mine = guest
    ? undefined
    : await executor
        .selectFrom('project_view_prefs')
        .select(['default_kind', 'default_view_id'])
        .where('project_id', '=', projectId)
        .where('user_id', '=', context.userId)
        .executeTakeFirst();
  const views = rows.map(toView).filter((view): view is SavedView => view !== null);
  const drawn = new Set(views.map((view) => view.id));
  const drawable = (choice: ViewChoice | null): ViewChoice | null =>
    choice !== null && 'viewId' in choice && !drawn.has(choice.viewId) ? null : choice;
  return {
    views,
    defaults: {
      project: drawable(choiceOf(project.default_kind, project.default_view_id)),
      mine: drawable(choiceOf(mine?.default_kind ?? null, mine?.default_view_id ?? null)),
    },
  };
};

/**
 * The project's row, this workspace's, held for no key update for the whole of a view's write (`lock-order.ts`, level 2): an
 * item's write only reads it through a key, and does not wait.
 */
const holdProject = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  projectId: string,
): Promise<ProjectHeld> => {
  requireProjectId(projectId);
  const project = await transaction
    .selectFrom('projects')
    .select(['id', 'lead_id'])
    .where('id', '=', projectId)
    .where('workspace_id', '=', context.workspaceId)
    .forNoKeyUpdate()
    .executeTakeFirst();
  if (project === undefined) throw projectNotFound();
  return project;
};

/** Whether the caller steers the project's shared views: its lead, or whoever holds `projects.delete-any`. */
const steers = (
  permissions: PermissionTable,
  context: WorkspaceContext,
  project: ProjectHeld,
): boolean =>
  project.lead_id === context.userId || permissions.holds(context.role, PROJECTS_DELETE_ANY);

/** Whether the caller may change a shared view: whoever shared it, or one who steers the project's views. */
const changesShared = (
  permissions: PermissionTable,
  context: WorkspaceContext,
  project: ProjectHeld,
  view: ViewRow,
): boolean => view.created_by === context.userId || steers(permissions, context, project);

/** A view the caller can see in the project, locked for its change; another person's personal view is not there. */
const visibleView = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  projectId: string,
  viewId: string,
): Promise<ViewRow> => {
  if (!Value.Check(Uuid, viewId)) throw viewNotFound();
  const row = await transaction
    .selectFrom('project_saved_views')
    .select(VIEW_COLUMNS)
    .where('id', '=', viewId)
    .where('project_id', '=', projectId)
    .where((where) =>
      where.or([where('visibility', '=', 'shared'), where('owner_id', '=', context.userId)]),
    )
    .forUpdate()
    .executeTakeFirst();
  if (row === undefined) throw viewNotFound();
  return row;
};

/** One part of the bar: the project's shared views, or one person's own. */
type Part = { readonly visibility: 'shared' } | { readonly ownerId: string };

const partOf = (visibility: SavedViewVisibility, ownerId: string): Part =>
  visibility === 'shared' ? { visibility } : { ownerId };

type ViewsWhere = ExpressionBuilder<ProjectsSchema, 'project_saved_views'>;

/** The project's views of one part. */
const inPart =
  (projectId: string, part: Part) =>
  (where: ViewsWhere): Expression<SqlBool> =>
    where.and([
      where('project_id', '=', projectId),
      'ownerId' in part ? where('owner_id', '=', part.ownerId) : where('visibility', '=', 'shared'),
    ]);

/** A name the part already holds, or a standard view's, is refused; `except` is the view being renamed or moved. */
const requireNameFree = async (
  transaction: ProjectsTx,
  projectId: string,
  part: Part,
  name: string,
  except?: string,
): Promise<void> => {
  if (savedViewNameKey(name).length > SAVED_VIEW_NAME_KEY_MAX)
    throw invalid('name', 'This name is too long once its letters are spelled out: shorten it.');
  if (isStandardViewName(name)) throw nameTaken();
  let holder = transaction
    .selectFrom('project_saved_views')
    .select('id')
    .where(inPart(projectId, part))
    .where('name_key', '=', savedViewNameKey(name));
  if (except !== undefined) holder = holder.where('id', '<>', except);
  if ((await holder.executeTakeFirst()) !== undefined) throw nameTaken();
};

/** Room for one more view in the part, counted under the project's row; answers the place after its last. */
const requireRoomIn = async (
  transaction: ProjectsTx,
  projectId: string,
  part: Part,
): Promise<number> => {
  const held = await transaction
    .selectFrom('project_saved_views')
    .select((builder) => [
      builder.fn.countAll<string>().as('count'),
      builder.fn.max<number | null>('position').as('last'),
    ])
    .where(inPart(projectId, part))
    .executeTakeFirstOrThrow();
  const max = 'ownerId' in part ? PERSONAL_VIEWS_PER_PERSON_MAX : SHARED_VIEWS_PER_PROJECT_MAX;
  if (Number(held.count) >= max) {
    throw new AppError({
      code: 'SAVED_VIEWS_LIMIT',
      message:
        'ownerId' in part
          ? `A person keeps at most ${String(max)} views of their own on a project; delete one first.`
          : `A project shares at most ${String(max)} views; delete one first.`,
    });
  }
  return held.last === null ? 0 : held.last + 1;
};

/** How each fault of a definition (`savedViewDefinitionFault`) is said on `definition`. */
const FAULT_WORDS: Readonly<Record<SavedViewDefinitionFault, string>> = {
  'sort-repeated': 'A view sorts by each column once: remove the repeated sort.',
  'width-off-step': `A column's width is a multiple of ${String(SAVED_VIEW_COLUMN_WIDTH_STEP)} pixels.`,
  'too-many-widths': `A view keeps the widths of at most ${String(SAVED_VIEW_COLUMNS_MAX)} columns.`,
  'field-clause-repeated': 'A view filters by each field once: remove the repeated clause.',
  'field-range-reversed': "A number filter's least value is at most its greatest.",
};

/**
 * What the shape cannot say of a definition, refused by name on `definition` (D-431), and a definition over its bound, before
 * the table's own check would answer it as a 500.
 */
const requireDefinitionFits = (definition: SavedViewDefinition): void => {
  const fault = savedViewDefinitionFault(definition);
  if (fault !== null) throw invalid('definition', FAULT_WORDS[fault]);
  if (savedViewDefinitionBytes(definition) > SAVED_VIEW_DEFINITION_MAX_BYTES)
    throw invalid(
      'definition',
      `A view's definition is at most ${String(SAVED_VIEW_DEFINITION_MAX_BYTES)} bytes: remove some people from its filter, or some columns.`,
    );
};

/** What the trail says of a shared view: who, which project, which view and its name, the project's words (D-377). */
const audit = (
  context: WorkspaceContext,
  action: 'saved_view.created' | 'saved_view.updated' | 'saved_view.shared' | 'saved_view.deleted',
  view: Pick<ViewRow, 'id' | 'project_id' | 'name'>,
  metadata: Readonly<Record<string, string>> = {},
): AuditEntry => ({
  workspaceId: context.workspaceId,
  actorUserId: context.userId,
  action,
  targetType: 'project',
  targetId: view.project_id,
  metadata: { view: view.id, name: view.name, ...metadata },
});

/** What a make answers: the view, and whether this request made it (`201`) or found it made by the same request (`200`). */
export interface MadeView {
  readonly view: SavedView;
  readonly made: boolean;
}

interface NewView {
  readonly id: string;
  readonly name: string;
  readonly kind: ProjectViewKind;
  readonly visibility: SavedViewVisibility;
  readonly definition: SavedViewDefinition;
}

/**
 * The view a make's id made before, when the caller sees it in this project (a repeated request), or null when the id is
 * free; an id of anybody else's is refused on `id`, never answered. An id another workspace made is read as no view, as
 * labels read theirs (#1902): its row is not this workspace's to read, and the write meets it on the key and answers it as
 * it answers any other taken id.
 */
const madeBefore = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  projectId: string,
  id: string,
): Promise<MadeView | null> => {
  const existing = await transaction
    .selectFrom('project_saved_views')
    .select(VIEW_COLUMNS)
    .where('id', '=', id)
    .where('workspace_id', '=', context.workspaceId)
    .executeTakeFirst();
  if (existing === undefined) return null;
  if (
    existing.project_id !== projectId ||
    (existing.visibility !== 'shared' && existing.owner_id !== context.userId)
  )
    throw invalid('id', 'This id names another view: make the view under a new id.');
  return { view: written(existing), made: false };
};

/** Makes a view last in its part, under the project's row held; an id already made is answered by `madeBefore`. */
const makeView = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  projectId: string,
  wanted: NewView,
): Promise<MadeView> => {
  const before = await madeBefore(transaction, context, projectId, wanted.id);
  if (before !== null) return before;
  requireDefinitionFits(wanted.definition);
  const name = savedViewName(wanted.name);
  const part = partOf(wanted.visibility, context.userId);
  await requireNameFree(transaction, projectId, part, name);
  const position = await requireRoomIn(transaction, projectId, part);
  const now = clock.now();
  const row = await transaction
    .insertInto('project_saved_views')
    .values({
      id: wanted.id,
      workspace_id: context.workspaceId,
      project_id: projectId,
      visibility: wanted.visibility,
      owner_id: wanted.visibility === 'personal' ? context.userId : null,
      created_by: context.userId,
      name,
      name_key: savedViewNameKey(name),
      kind: wanted.kind,
      definition: JSON.stringify(wanted.definition),
      position,
      created_at: now,
      updated_at: now,
    })
    // The same id made at this moment for another project, whose row this write does not hold: answered as above.
    .onConflict((conflict) => conflict.column('id').doNothing())
    .returning(VIEW_COLUMNS)
    .executeTakeFirst();
  if (row === undefined) {
    const raced = await madeBefore(transaction, context, projectId, wanted.id);
    if (raced === null)
      throw invalid('id', 'This id names another view: make the view under a new id.');
    return raced;
  }
  if (row.visibility === 'shared')
    await recordAudit(transaction, clock, audit(context, 'saved_view.created', row));
  return { view: written(row), made: true };
};

export const createSavedView = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  projectId: string,
  input: CreateSavedViewRequest,
): Promise<MadeView> => {
  await holdProject(transaction, context, projectId);
  return await makeView(transaction, clock, context, projectId, input);
};

/**
 * A personal copy of a view the caller sees, under the name they give it. A copy its id made before is answered first, so a
 * repeat whose source was deleted since still answers the copy, not the source's 404.
 */
export const duplicateSavedView = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  projectId: string,
  viewId: string,
  input: DuplicateSavedViewRequest,
): Promise<MadeView> => {
  await holdProject(transaction, context, projectId);
  const before = await madeBefore(transaction, context, projectId, input.id);
  if (before !== null) return before;
  const source = written(await visibleView(transaction, context, projectId, viewId));
  return await makeView(transaction, clock, context, projectId, {
    id: input.id,
    name: input.name,
    kind: source.kind,
    visibility: 'personal',
    definition: source.definition,
  });
};

/** A rename, or the view saved again. A save of what it holds answers it as it is: its time of change stays. */
export const updateSavedView = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  permissions: PermissionTable,
  projectId: string,
  viewId: string,
  input: UpdateSavedViewRequest,
): Promise<SavedView> => {
  if (input.name === undefined && input.kind === undefined && input.definition === undefined)
    throw invalid('name', 'Give a new name, type or definition.');
  const project = await holdProject(transaction, context, projectId);
  const before = await visibleView(transaction, context, projectId, viewId);
  if (before.visibility === 'shared' && !changesShared(permissions, context, project, before))
    throw forbidden(
      'Only the one who shared a view, the project’s lead, or an owner or an admin, can change it.',
    );
  if (
    input.expectedUpdatedAt !== undefined &&
    Date.parse(input.expectedUpdatedAt) !== before.updated_at.getTime()
  )
    throw changedSince();
  if (input.definition !== undefined) requireDefinitionFits(input.definition);
  const name = input.name === undefined ? undefined : savedViewName(input.name);
  const renamed = name !== undefined && name !== before.name;
  const definition = input.definition === undefined ? undefined : JSON.stringify(input.definition);
  const changes = {
    ...(renamed ? { name, name_key: savedViewNameKey(name) } : {}),
    ...(input.kind === undefined || input.kind === before.kind ? {} : { kind: input.kind }),
    // Compared as values: jsonb keeps its own order of keys, so the text of an unchanged definition differs from what was sent.
    ...(input.definition === undefined || Value.Equal(input.definition, before.definition)
      ? {}
      : { definition }),
  };
  if (Object.keys(changes).length === 0) return written(before);
  if (renamed)
    await requireNameFree(
      transaction,
      projectId,
      partOf(before.visibility === 'shared' ? 'shared' : 'personal', context.userId),
      name,
      before.id,
    );
  const row = await transaction
    .updateTable('project_saved_views')
    .set({ ...changes, updated_at: clock.now() })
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
};

/** A personal view shared with the project, last in the shared part. Sharing a shared view changes nothing. */
export const shareSavedView = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  projectId: string,
  viewId: string,
): Promise<ProjectViews> => {
  await holdProject(transaction, context, projectId);
  const view = await visibleView(transaction, context, projectId, viewId);
  if (view.visibility === 'personal') {
    const part: Part = { visibility: 'shared' };
    await requireNameFree(transaction, projectId, part, view.name);
    const position = await requireRoomIn(transaction, projectId, part);
    await transaction
      .updateTable('project_saved_views')
      .set({ visibility: 'shared', owner_id: null, position, updated_at: clock.now() })
      .where('id', '=', view.id)
      .execute();
    await recordAudit(
      transaction,
      clock,
      audit(context, 'saved_view.shared', view, { to: 'true' }),
    );
  }
  return await projectViews(transaction, context, projectId);
};

/**
 * A shared view made personal again, by whoever shared it: theirs alone, last among their own. Only its maker, since the view
 * becomes their working state: handed to anybody else, it could land with a person who left or was erased, where nobody ever
 * sees it again, and the checks of their own part would tell somebody else what they keep. The lead or an admin deletes a
 * shared view instead. Nobody else opens it after, so the project's default and anybody else's that named it are cleared.
 * Making a personal view personal changes nothing.
 */
export const unshareSavedView = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  projectId: string,
  viewId: string,
): Promise<ProjectViews> => {
  await holdProject(transaction, context, projectId);
  const view = await visibleView(transaction, context, projectId, viewId);
  if (view.visibility === 'shared') {
    if (view.created_by !== context.userId)
      throw forbidden(
        'Only the one who shared a view can make it personal; the project’s lead or an admin can delete it.',
      );
    const ownerId = context.userId;
    const part: Part = { ownerId };
    await requireNameFree(transaction, projectId, part, view.name);
    const position = await requireRoomIn(transaction, projectId, part);
    await transaction
      .updateTable('projects')
      .set({ default_view_id: null })
      .where('id', '=', projectId)
      .where('default_view_id', '=', view.id)
      .execute();
    await transaction
      .updateTable('project_view_prefs')
      .set({ default_view_id: null, updated_at: clock.now() })
      .where('project_id', '=', projectId)
      .where('default_view_id', '=', view.id)
      .where('user_id', '<>', ownerId)
      .execute();
    await transaction
      .updateTable('project_saved_views')
      .set({ visibility: 'personal', owner_id: ownerId, position, updated_at: clock.now() })
      .where('id', '=', view.id)
      .execute();
    await recordAudit(
      transaction,
      clock,
      audit(context, 'saved_view.shared', view, { to: 'false' }),
    );
  }
  return await projectViews(transaction, context, projectId);
};

/** A view deleted; the defaults that named it are cleared by its keys (`projects/0023`). */
export const deleteSavedView = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  permissions: PermissionTable,
  projectId: string,
  viewId: string,
): Promise<void> => {
  const project = await holdProject(transaction, context, projectId);
  const view = await visibleView(transaction, context, projectId, viewId);
  if (view.visibility === 'shared' && !changesShared(permissions, context, project, view))
    throw forbidden(
      'Only the one who shared a view, the project’s lead, or an owner or an admin, can delete it.',
    );
  await transaction.deleteFrom('project_saved_views').where('id', '=', view.id).execute();
  if (view.visibility === 'shared')
    await recordAudit(transaction, clock, audit(context, 'saved_view.deleted', view));
};

/**
 * One part put in a new order, in one statement: the shared views by the lead or an admin, the caller's own by them. The list
 * must be exactly the part as it stands, or the order was read before somebody made or deleted a view.
 */
export const reorderSavedViews = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  permissions: PermissionTable,
  projectId: string,
  input: ReorderSavedViewsRequest,
): Promise<ProjectViews> => {
  const project = await holdProject(transaction, context, projectId);
  if (input.visibility === 'shared' && !steers(permissions, context, project))
    throw forbidden(
      'Only the project’s lead, or an owner or an admin, can change the order of its shared views.',
    );
  const part = partOf(input.visibility, context.userId);
  const held = await transaction
    .selectFrom('project_saved_views')
    .select('id')
    .where(inPart(projectId, part))
    .forUpdate()
    .execute();
  const given = new Set(input.ids);
  if (held.length !== given.size || held.some((row) => !given.has(row.id))) throw changedSince();
  const [first, ...rest] = input.ids;
  if (first !== undefined)
    // One statement for the part, by id: its rows are this transaction's, locked above.
    await transaction
      .updateTable('project_saved_views')
      .set((builder) => ({
        position: rest
          .reduce(
            (cases, id, at) => cases.when('id', '=', id).then(at + 1),
            builder.case().when('id', '=', first).then(0),
          )
          .else(builder.ref('position'))
          .end(),
      }))
      .where('id', 'in', input.ids)
      .execute();
  return await projectViews(transaction, context, projectId);
};

/**
 * Checks a default against what may hold it: a built standard view, or a saved view of the project the caller sees, which for
 * the project's default must be a shared one. Answers the two columns to store.
 */
const defaultColumns = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  projectId: string,
  input: PutViewDefaultRequest,
): Promise<{ readonly default_kind: string | null; readonly default_view_id: string | null }> => {
  if ('kind' in input) return { default_kind: input.kind, default_view_id: null };
  if (!('viewId' in input)) return { default_kind: null, default_view_id: null };
  const view = await visibleView(transaction, context, projectId, input.viewId);
  if (input.scope === 'project' && view.visibility !== 'shared')
    throw invalid('viewId', 'A project opens on a standard view or a view shared with it.');
  return { default_kind: null, default_view_id: view.id };
};

/** The caller's own default, or the project's (its lead's or an admin's); neither given clears it. */
export const putViewDefault = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  permissions: PermissionTable,
  projectId: string,
  input: PutViewDefaultRequest,
): Promise<ProjectViews> => {
  const project = await holdProject(transaction, context, projectId);
  if (input.scope === 'project' && !steers(permissions, context, project))
    throw forbidden('Only the project’s lead, or an owner or an admin, can set its default view.');
  const columns = await defaultColumns(transaction, context, projectId, input);
  if (input.scope === 'project') {
    await transaction.updateTable('projects').set(columns).where('id', '=', projectId).execute();
  } else if (columns.default_kind === null && columns.default_view_id === null) {
    await transaction
      .deleteFrom('project_view_prefs')
      .where('project_id', '=', projectId)
      .where('user_id', '=', context.userId)
      .execute();
  } else {
    await transaction
      .insertInto('project_view_prefs')
      .values({
        workspace_id: context.workspaceId,
        project_id: projectId,
        user_id: context.userId,
        ...columns,
        updated_at: clock.now(),
      })
      .onConflict((conflict) =>
        conflict
          .columns(['project_id', 'user_id'])
          .doUpdateSet({ ...columns, updated_at: clock.now() }),
      )
      .execute();
  }
  return await projectViews(transaction, context, projectId);
};
