/**
 * A project's labels and the labels its items wear (D-439, plan PR 11, list-table spec §9.4).
 *
 * - **Who.** Whoever may change the project's items (any member, not a guest) makes a label, as they would pick one for an item.
 *   Renaming, recolouring, ordering and deleting them changes every item that wears one, so it is the project's lead's, or an
 *   owner's or an admin's (`projects.delete-any`), as the project's shared views are. A guest reads them and changes nothing, and
 *   nothing of an archived project changes (`write-rule.ts`, D-371): both are refused by the routes before anything here runs.
 * - **Names.** One a project, compared by the one folding of a project's names (`savedViewNameKey`: Turkish İ, I and ı are one
 *   letter), so "İş" and "IŞ" are one label; the table's unique key holds the same folding.
 * - **Every label write holds the project's row** for no key update, as a saved view's does (`lock-order.ts`, level 2): the count
 *   and the names a make compares are read under it, so two makes at the limit or of one name take turns.
 * - **An item's labels** (`item-labels.ts`) are its project's, given whole and in order, at most `LABELS_PER_ITEM_MAX`; the labels
 *   named are held for key share after the item (level 4), so a label deleted meanwhile waits for the change or is gone before it
 *   reads. The database refuses a label of another project or workspace whatever the code does (`projects/0029`).
 * - **Recorded:** a label made, renamed or deleted (`project.labels_changed`), the project's words; a new tone or order is not.
 */
import { Value } from '@sinclair/typebox/value';
import {
  LABEL_NAME_KEY_MAX,
  LABELS_PER_PROJECT_MAX,
  Uuid,
  savedViewName,
  savedViewNameKey,
  type CreateProjectLabelRequest,
  type ProjectLabel,
  type ProjectLabels,
  type ReorderProjectLabelsRequest,
  type StatusTone,
  type UpdateProjectLabelRequest,
} from '@purlay/types';
import { recordAudit } from '../../modules/audit/audit';
import type { Clock } from '../../platform/clock';
import { AppError } from '../../platform/errors';
import type { PermissionTable } from '../../platform/module-kit/permissions';
import type { WorkspaceContext } from '../../platform/tenancy';
import { invalid } from './item-row';
import type { ProjectsTx } from './schema';
import { PROJECTS_DELETE_ANY } from './work-items';

const projectNotFound = (): AppError =>
  new AppError({ code: 'PROJECT_NOT_FOUND', message: 'Project not found.' });

const labelNotFound = (): AppError =>
  new AppError({ code: 'LABEL_NOT_FOUND', message: 'Label not found.' });

const nameTaken = (): AppError =>
  new AppError({
    code: 'LABEL_NAME_TAKEN',
    message: 'Another label of this project is already called that.',
  });

const forbidden = (): AppError =>
  new AppError({
    code: 'FORBIDDEN',
    message: 'Only the project’s lead, or an owner or an admin, can change its labels.',
  });

const LABEL_COLUMNS = ['id', 'project_id', 'name', 'tone', 'position'] as const;

interface LabelRow {
  readonly id: string;
  readonly project_id: string;
  readonly name: string;
  readonly tone: string;
  readonly position: number;
}

interface ProjectHeld {
  readonly id: string;
  readonly lead_id: string | null;
}

/** A tone the table's check holds to `STATUS_TONES` (`projects/0029`). */
const toLabel = (row: LabelRow): ProjectLabel => ({
  id: row.id,
  name: row.name,
  tone: row.tone as StatusTone,
});

/** The project's row, this workspace's, held for no key update for the whole of a label's write (`lock-order.ts`, level 2). */
const holdProject = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  projectId: string,
): Promise<ProjectHeld> => {
  if (!Value.Check(Uuid, projectId)) throw projectNotFound();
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

/** Whether the caller steers the project's labels: its lead, or whoever holds `projects.delete-any`. */
const requireSteering = (
  permissions: PermissionTable,
  context: WorkspaceContext,
  project: ProjectHeld,
): void => {
  if (project.lead_id !== context.userId && !permissions.holds(context.role, PROJECTS_DELETE_ANY))
    throw forbidden();
};

/** A label of the project, locked for its change; one of another project, or none, is not there. */
const labelOf = async (
  transaction: ProjectsTx,
  projectId: string,
  labelId: string,
): Promise<LabelRow> => {
  if (!Value.Check(Uuid, labelId)) throw labelNotFound();
  const row = await transaction
    .selectFrom('project_labels')
    .select(LABEL_COLUMNS)
    .where('id', '=', labelId)
    .where('project_id', '=', projectId)
    .forUpdate()
    .executeTakeFirst();
  if (row === undefined) throw labelNotFound();
  return row;
};

/** The name as kept, and its key; a name whose key the table cannot hold is refused on `name`. */
const nameOf = (given: string): { readonly name: string; readonly key: string } => {
  const name = savedViewName(given);
  const key = savedViewNameKey(name);
  if (key.length > LABEL_NAME_KEY_MAX)
    throw invalid('name', 'This name is too long once its letters are spelled out: shorten it.');
  return { name, key };
};

/** A name another label of the project holds is refused; `except` is the label being renamed. */
const requireNameFree = async (
  transaction: ProjectsTx,
  projectId: string,
  key: string,
  except?: string,
): Promise<void> => {
  let holder = transaction
    .selectFrom('project_labels')
    .select('id')
    .where('project_id', '=', projectId)
    .where('name_key', '=', key);
  if (except !== undefined) holder = holder.where('id', '<>', except);
  if ((await holder.executeTakeFirst()) !== undefined) throw nameTaken();
};

/** Room for one more label, counted under the project's row; answers the place after its last. */
const requireRoom = async (transaction: ProjectsTx, projectId: string): Promise<number> => {
  const held = await transaction
    .selectFrom('project_labels')
    .select((builder) => [
      builder.fn.countAll<string>().as('count'),
      builder.fn.max<number | null>('position').as('last'),
    ])
    .where('project_id', '=', projectId)
    .executeTakeFirstOrThrow();
  if (Number(held.count) >= LABELS_PER_PROJECT_MAX)
    throw new AppError({
      code: 'LABELS_LIMIT',
      message: `A project holds at most ${String(LABELS_PER_PROJECT_MAX)} labels; delete one first.`,
    });
  return held.last === null ? 0 : held.last + 1;
};

const record = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  projectId: string,
  label: string,
  change: { readonly from: string; readonly to: string },
): Promise<void> => {
  await recordAudit(transaction, clock, {
    workspaceId: context.workspaceId,
    actorUserId: context.userId,
    action: 'project.labels_changed',
    targetType: 'project',
    targetId: projectId,
    metadata: { label, ...change },
  });
};

/** The project's labels in its order. */
export const labelsOfProject = async (
  transaction: ProjectsTx,
  projectId: string,
): Promise<readonly ProjectLabel[]> =>
  (
    await transaction
      .selectFrom('project_labels')
      .select(LABEL_COLUMNS)
      .where('project_id', '=', projectId)
      .orderBy('position')
      .execute()
  ).map(toLabel);

/** What a make answers: the label, and whether this request made it (`201`) or found it made by the same request (`200`). */
export interface MadeLabel {
  readonly label: ProjectLabel;
  readonly made: boolean;
}

/**
 * The label a make's id made before in this project (a repeated request), or null when the id is free to this workspace. An id
 * another workspace made is read as no label, never as one: its row is not this workspace's to read, and the write below meets
 * it on the key and answers it as it answers any other taken id.
 */
const madeBefore = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  projectId: string,
  id: string,
): Promise<MadeLabel | null> => {
  const existing = await transaction
    .selectFrom('project_labels')
    .select(LABEL_COLUMNS)
    .where('id', '=', id)
    .where('workspace_id', '=', context.workspaceId)
    .executeTakeFirst();
  if (existing === undefined) return null;
  if (existing.project_id !== projectId)
    throw invalid('id', 'This id names another label: make the label under a new id.');
  return { label: toLabel(existing), made: false };
};

/** A label made last in the project's order, under the project's row; an id already made is answered by `madeBefore`. */
export const createLabel = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  projectId: string,
  input: CreateProjectLabelRequest,
): Promise<MadeLabel> => {
  await holdProject(transaction, context, projectId);
  const before = await madeBefore(transaction, context, projectId, input.id);
  if (before !== null) return before;
  const { name, key } = nameOf(input.name);
  await requireNameFree(transaction, projectId, key);
  const position = await requireRoom(transaction, projectId);
  const now = clock.now();
  const row = await transaction
    .insertInto('project_labels')
    .values({
      id: input.id,
      workspace_id: context.workspaceId,
      project_id: projectId,
      name,
      name_key: key,
      tone: input.tone ?? 'neutral',
      position,
      created_by: context.userId,
      created_at: now,
      updated_at: now,
    })
    // The same id made at this moment for another project, whose row this write does not hold: answered as above.
    .onConflict((conflict) => conflict.column('id').doNothing())
    .returning(LABEL_COLUMNS)
    .executeTakeFirst();
  if (row === undefined) {
    const raced = await madeBefore(transaction, context, projectId, input.id);
    if (raced === null)
      throw invalid('id', 'This id names another label: make the label under a new id.');
    return raced;
  }
  await record(transaction, clock, context, projectId, row.id, { from: '', to: row.name });
  return { label: toLabel(row), made: true };
};

/** A label renamed, recoloured, or both, by its project's lead or an owner or an admin. */
export const updateLabel = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  permissions: PermissionTable,
  projectId: string,
  labelId: string,
  input: UpdateProjectLabelRequest,
): Promise<ProjectLabel> => {
  const project = await holdProject(transaction, context, projectId);
  const label = await labelOf(transaction, projectId, labelId);
  requireSteering(permissions, context, project);
  const renamed = input.name === undefined ? null : nameOf(input.name);
  if (renamed !== null) await requireNameFree(transaction, projectId, renamed.key, label.id);
  const name = renamed?.name ?? label.name;
  const tone = input.tone ?? label.tone;
  if (name === label.name && tone === label.tone) return toLabel(label);
  const row = await transaction
    .updateTable('project_labels')
    .set({
      name,
      ...(renamed === null ? {} : { name_key: renamed.key }),
      tone,
      updated_at: clock.now(),
    })
    .where('id', '=', label.id)
    .returning(LABEL_COLUMNS)
    .executeTakeFirstOrThrow();
  if (row.name !== label.name)
    await record(transaction, clock, context, projectId, row.id, {
      from: label.name,
      to: row.name,
    });
  return toLabel(row);
};

/**
 * A label deleted, and taken off every item that wore it by its key (`projects/0029`). Those items' times stay: the label went,
 * not a change somebody made to them; the snapshot's validator moves with the labels they wear.
 */
export const deleteLabel = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  permissions: PermissionTable,
  projectId: string,
  labelId: string,
): Promise<void> => {
  const project = await holdProject(transaction, context, projectId);
  const label = await labelOf(transaction, projectId, labelId);
  requireSteering(permissions, context, project);
  await transaction.deleteFrom('project_labels').where('id', '=', label.id).execute();
  await record(transaction, clock, context, projectId, label.id, { from: label.name, to: '' });
};

/**
 * The project's labels in a new order, in one statement, by its lead or an owner or an admin. The list must be every label as it
 * stands, or the order was read before somebody made or deleted one (`409 LABELS_CHANGED`).
 */
export const reorderLabels = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  permissions: PermissionTable,
  projectId: string,
  input: ReorderProjectLabelsRequest,
): Promise<ProjectLabels> => {
  const project = await holdProject(transaction, context, projectId);
  requireSteering(permissions, context, project);
  const held = await transaction
    .selectFrom('project_labels')
    .select('id')
    .where('project_id', '=', projectId)
    .forUpdate()
    .execute();
  const given = new Set(input.ids);
  if (held.length !== given.size || held.some((row) => !given.has(row.id)))
    throw new AppError({
      code: 'LABELS_CHANGED',
      message: 'Somebody made or deleted a label since you read them: read them again.',
    });
  const [first, ...rest] = input.ids;
  if (first !== undefined)
    // One statement for the project's labels, by id: its rows are this transaction's, locked above. The places are checked
    // unique at the commit (`projects/0029`), so two labels may swap.
    await transaction
      .updateTable('project_labels')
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
  return { projectId, labels: [...(await labelsOfProject(transaction, projectId))] };
};
