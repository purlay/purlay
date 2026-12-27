/**
 * A workspace's projects (D-364, design §6.1, §6.6, §6.7): made from a copied template, read, changed, archived and
 * deleted, and their types and statuses replaced whole. Every query is scoped to the caller's `WorkspaceContext`, so a
 * project of another workspace is as absent as one that never was (D-21).
 *
 * - **Any member** makes a project and changes its words, dates, archive mark, types and statuses; the last write wins. A
 *   guest let into projects reads them and changes none (design §6.7, `requireWriter`).
 * - **Its lead** is changed by the current lead, or by whoever holds `projects.close-any-stage`: otherwise any member could
 *   make themselves lead and pass a gate. Whoever makes a project names its lead, or nobody.
 * - **It is deleted** by the one who made it, its lead, or whoever holds `projects.delete-any`, with its items, types and
 *   statuses. Deleting is for real.
 * - **A workspace holds at most `PROJECTS_PER_WORKSPACE_MAX`**, archived ones counted, so bringing one back can never pass it.
 * - Dates are calendar days, `YYYY-MM-DD` on the wire, written as that text and read back as the day the driver means.
 */
import { Value } from '@sinclair/typebox/value';
import {
  PROJECTS_PER_WORKSPACE_MAX,
  Uuid,
  messageId as newId,
  projectKeyFrom,
  statusLooks,
  uniqueProjectKey,
  type CreateProjectRequest,
  type Project,
  type ProjectDetail,
  type ProjectPage,
  type ProjectQuery,
  type PushLocale,
  type PutProjectStatusesRequest,
  type PutProjectTypesRequest,
  type UpdateProjectRequest,
  type User,
} from '@purlay/types';
import { recordAudit, type AuditEntry } from '../../modules/audit/audit';
import type { Clock } from '../../platform/clock';
import { AppError } from '../../platform/errors';
import type { PermissionTable } from '../../platform/module-kit/permissions';
import type { NotificationSink, WrittenNotice } from '../../platform/ports/notification-sink';
import { limitOf } from '../../platform/pagination';
import type { WorkspaceContext } from '../../platform/tenancy';
import { PROJECTS_OVERRIDE_BLOCK, passHeldBack, projectsHeldBackFrom } from './blocking';
import { dayOf } from './dates';
import { numberColumns } from './fields';
import { whoReachTheItem } from './followers';
import { recordArchive, recordProjectChange, watchProject } from './events';
import { everyItem, liveItems } from './live-items';
import { holdProjects, lockItems, lockWorkspace, type HeldProjects } from './lock-order';
import type { ProjectsDb, ProjectsTx } from './schema';
import {
  STATUS_RULES,
  TYPE_RULES,
  shapeChange,
  type ShapePlan,
  type ShapeRefusal,
  type ShapeRules,
  type Wanted,
} from './shape';
import { shippedTemplate, type ShippedTemplate } from './shipped-templates';
import { requireWriter } from './item-row';
import { projectArchived } from './write-rule';
import { requireWorkspaceLinksRoom } from './links';
import { rowsFromTemplate, wordsIn } from './template-copy';
import { PROJECTS_DELETE_ANY } from './trash';
import { isAssignable, requireRoom as requireItemsRoom } from './work-items';
import { PROJECTS_CLOSE_ANY_STAGE } from './gate';

const projectNotFound = (): AppError =>
  new AppError({ code: 'PROJECT_NOT_FOUND', message: 'Project not found.' });

/** An id that is no UUID is no project, and is not sent to the database to be refused there as a 500. */
const requireProjectId = (projectId: string): void => {
  if (!Value.Check(Uuid, projectId)) throw projectNotFound();
};

const invalid = (field: string, says: string): AppError =>
  new AppError({
    code: 'VALIDATION_FAILED',
    message: 'The request did not match the contract.',
    details: { fields: { [field]: says } },
  });

const forbidden = (message: string): AppError => new AppError({ code: 'FORBIDDEN', message });

const PROJECT_COLUMNS = [
  'id',
  'name',
  'key',
  'description',
  'lead_id',
  'starts_on',
  'due_on',
  'archived_at',
  'template_name',
  'created_by',
  'created_at',
  'updated_at',
] as const;

interface ProjectRow {
  readonly id: string;
  readonly name: string;
  readonly key: string;
  readonly description: string;
  readonly lead_id: string | null;
  readonly starts_on: Date | null;
  readonly due_on: Date | null;
  readonly archived_at: Date | null;
  readonly template_name: string | null;
  readonly created_by: string | null;
  readonly created_at: Date;
  readonly updated_at: Date;
}

const toProject = (row: ProjectRow): Project => ({
  id: row.id,
  name: row.name,
  key: row.key,
  description: row.description,
  leadId: row.lead_id,
  startsOn: dayOf(row.starts_on),
  dueOn: dayOf(row.due_on),
  archivedAt: row.archived_at?.toISOString() ?? null,
  templateName: row.template_name,
  createdBy: row.created_by,
  createdAt: row.created_at.toISOString(),
  updatedAt: row.updated_at.toISOString(),
});

const typesOf = async (executor: ProjectsDb, projectId: string): Promise<ProjectDetail['types']> =>
  await executor
    .selectFrom('project_types')
    .select(['id', 'name', 'position', 'glyph', 'contains'])
    .where('project_id', '=', projectId)
    .orderBy('position')
    .$narrowType<{ glyph: ProjectDetail['types'][number]['glyph'] }>()
    .execute();

const statusesOf = async (
  executor: ProjectsDb,
  projectId: string,
): Promise<ProjectDetail['statuses']> =>
  await executor
    .selectFrom('project_statuses')
    .select([
      'id',
      'name',
      'position',
      'category',
      'tone',
      'glyph',
      'wip_limit as wipLimit',
      'wip_mode as wipMode',
    ])
    .where('project_id', '=', projectId)
    .orderBy('position')
    .$narrowType<{
      tone: ProjectDetail['statuses'][number]['tone'];
      glyph: ProjectDetail['statuses'][number]['glyph'];
      wipMode: ProjectDetail['statuses'][number]['wipMode'];
    }>()
    .execute();

/**
 * The project's work counted, tasks and sub-tasks and never a container (`projectHealth`'s one definition), and when it was
 * finished if every item, its stages too, is done (design §6.26): one aggregate of its items.
 */
const itemCountsOf = async (
  executor: ProjectsDb,
  projectId: string,
): Promise<ProjectDetail['itemCounts']> => {
  const counted = await executor
    .selectFrom(liveItems())
    .innerJoin('project_types', 'project_types.id', 'work_items.type_id')
    .select((builder) => [
      builder.fn.countAll<string>().as('all'),
      builder.fn.countAll<string>().filterWhere('work_items.state', '=', 'open').as('allOpen'),
      builder.fn.countAll<string>().filterWhere('project_types.contains', '=', false).as('total'),
      builder.fn
        .countAll<string>()
        .filterWhere((where) =>
          where.and([
            where('project_types.contains', '=', false),
            where('work_items.state', '=', 'open'),
          ]),
        )
        .as('open'),
      builder.fn.max('work_items.completed_at').as('lastCompletedAt'),
    ])
    .where('work_items.project_id', '=', projectId)
    .executeTakeFirstOrThrow();
  const total = Number(counted.total);
  const open = Number(counted.open);
  return {
    total,
    open,
    done: total - open,
    // The rule the overview's health follows (`projectHealth`): finished once it has items and none is open, stages too.
    finishedAt:
      Number(counted.all) > 0 && Number(counted.allOpen) === 0 && counted.lastCompletedAt !== null
        ? new Date(counted.lastCompletedAt).toISOString()
        : null,
  };
};

/**
 * The current members the project names, by name (`ProjectDetail.people`): its lead, its items' assignees, makers and last
 * changers, its comments' authors. One statement over the project's items; an account erased or a person who left is not
 * among them.
 */
const peopleOf = async (executor: ProjectsDb, projectId: string): Promise<User[]> => {
  const itemsOfProject = executor.selectFrom(liveItems()).where('project_id', '=', projectId);
  const named = executor
    .selectFrom('projects')
    .select('lead_id as id')
    .where('id', '=', projectId)
    .union(itemsOfProject.select('assignee_id as id'))
    .union(itemsOfProject.select('created_by as id'))
    .union(itemsOfProject.select('updated_by as id'))
    .union(
      executor
        .selectFrom('work_item_comments')
        .innerJoin(liveItems(), 'work_items.id', 'work_item_comments.item_id')
        .select('work_item_comments.author_id as id')
        .where('work_items.project_id', '=', projectId),
    );
  return await executor
    .selectFrom('users')
    .innerJoin('workspace_members', 'workspace_members.user_id', 'users.id')
    .innerJoin('projects', 'projects.workspace_id', 'workspace_members.workspace_id')
    .select([
      'users.id',
      'users.username',
      'users.display_name as displayName',
      'users.avatar_url as avatarUrl',
    ])
    .where('projects.id', '=', projectId)
    .where('users.deleted_at', 'is', null)
    .where('users.id', 'in', named.$castTo<{ id: string }>())
    .orderBy('users.id')
    .execute();
};

const detailOf = async (executor: ProjectsDb, row: ProjectRow): Promise<ProjectDetail> => ({
  ...toProject(row),
  types: await typesOf(executor, row.id),
  statuses: await statusesOf(executor, row.id),
  itemCounts: await itemCountsOf(executor, row.id),
  people: await peopleOf(executor, row.id),
});

/**
 * What the trail says of a project: who, what, which one, and for a change from what to what. Its own words only where the
 * entry is about them (a new name, key, status or type list) or where its id names nothing any more (a delete), as a
 * channel's rename and removal are recorded (D-373); never what was written in it.
 */
const audit = (
  context: WorkspaceContext,
  action:
    | 'project.created'
    | 'project.deleted'
    | 'project.archived'
    | 'project.lead_changed'
    | 'project.renamed'
    | 'project.key_changed'
    | 'project.statuses_changed'
    | 'project.types_changed',
  projectId: string,
  metadata: Readonly<Record<string, string>> = {},
): AuditEntry => ({
  workspaceId: context.workspaceId,
  actorUserId: context.userId,
  action,
  targetType: 'project',
  targetId: projectId,
  metadata,
});

const LEAD_NOT_LEADABLE = 'Choose a current member of this workspace.';

/** A lead is someone the project's items could be given to: a current member, or a guest let into projects. */
const requireLeadable = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  leadId: string,
): Promise<void> => {
  if (!(await isAssignable(transaction, context.workspaceId, leadId)))
    throw invalid('leadId', LEAD_NOT_LEADABLE);
};

/** A due date before the start is refused here, by name, rather than by the table's check as a 500. */
const requireDatesInOrder = (startsOn: string | null, dueOn: string | null): void => {
  if (startsOn !== null && dueOn !== null && dueOn < startsOn)
    throw invalid('dueOn', 'The due date is on or after the start.');
};

/**
 * Whether the workspace may hold one more, counted under the workspace's row locked so that two makes at the cap cannot
 * both be the last.
 */
const requireRoom = async (transaction: ProjectsTx, context: WorkspaceContext): Promise<void> => {
  await transaction
    .selectFrom('workspaces')
    .select('id')
    .where('id', '=', context.workspaceId)
    .forNoKeyUpdate()
    .executeTakeFirst();
  const held = await transaction
    .selectFrom('projects')
    .select((builder) => builder.fn.countAll<string>().as('count'))
    .where('workspace_id', '=', context.workspaceId)
    .executeTakeFirstOrThrow();
  if (Number(held.count) >= PROJECTS_PER_WORKSPACE_MAX) {
    throw new AppError({
      code: 'PROJECTS_LIMIT',
      message: `A workspace holds at most ${String(PROJECTS_PER_WORKSPACE_MAX)} projects, archived ones counted; delete some first.`,
    });
  }
};

/**
 * The keys the workspace's other projects hold, archived ones too, read under the workspace's row locked (`lockWorkspace`), so two
 * makes or renames at one moment cannot both take one; the unique index is the backstop (design §6.26).
 */
const keysHeld = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  except: string | null = null,
): Promise<ReadonlySet<string>> => {
  let held = transaction
    .selectFrom('projects')
    .select('key')
    .where('workspace_id', '=', context.workspaceId);
  if (except !== null) held = held.where('id', '<>', except);
  return new Set((await held.execute()).map((row) => row.key));
};

const KEY_TAKEN = 'Another project of this workspace has this key: choose another.';

/** The language the person reads Purlay in: a shipped template's names are copied in it, and the overview sorts names by it. */
export const languageOf = async (executor: ProjectsDb, userId: string): Promise<PushLocale> => {
  const person = await executor
    .selectFrom('users')
    .select('locale')
    .where('id', '=', userId)
    .executeTakeFirst();
  return person?.locale === 'tr' ? 'tr' : 'en';
};

/**
 * A project made from a template, with the template's copy (`rowsFromTemplate`) in the same transaction. The templates are the
 * shipped ones (`project_templates` has no writer yet); `templateOf` is where a test gives a definition none of them has.
 */
export const createProject = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  input: CreateProjectRequest,
  templateOf: (id: string) => ShippedTemplate | undefined = shippedTemplate,
): Promise<ProjectDetail> => {
  requireWriter(context);
  const template = templateOf(input.templateId);
  if (template === undefined)
    throw new AppError({ code: 'TEMPLATE_NOT_FOUND', message: 'Template not found.' });
  const startsOn = input.startsOn ?? null;
  const dueOn = input.dueOn ?? null;
  requireDatesInOrder(startsOn, dueOn);
  const leadId = input.leadId ?? null;
  if (leadId !== null) await requireLeadable(transaction, context, leadId);
  await requireRoom(transaction, context);
  const name = input.name.trim();
  const taken = await keysHeld(transaction, context);
  if (input.key !== undefined && taken.has(input.key)) throw invalid('key', KEY_TAKEN);
  const key = input.key ?? uniqueProjectKey(projectKeyFrom(name), taken);
  const language = input.locale ?? (await languageOf(transaction, context.userId));
  const now = clock.now();
  const { types, statuses, items, links, fields, options } = rowsFromTemplate(
    template.definition,
    startsOn,
    language,
    () => newId(now),
  );
  // Its ready-made items are the workspace's items from now on, counted as a make counts one (D-366).
  if (items.length > 0) await requireItemsRoom(transaction, context, items.length);
  // Its links too, under the workspace's row `requireRoom` holds (plan G2).
  if (links.length > 0) await requireWorkspaceLinksRoom(transaction, context, links.length);
  const row = await transaction
    .insertInto('projects')
    .values({
      id: newId(now),
      workspace_id: context.workspaceId,
      name,
      key,
      // Its ready-made items are numbered 1 to n, in the template's order.
      last_item_number: items.length,
      lead_id: leadId,
      starts_on: startsOn,
      due_on: dueOn,
      template_name: wordsIn(template.name, language),
      created_by: context.userId,
      created_at: now,
      updated_at: now,
    })
    .returning(PROJECT_COLUMNS)
    .executeTakeFirstOrThrow();
  const owned = { workspace_id: context.workspaceId, project_id: row.id };
  await transaction
    .insertInto('project_types')
    .values(types.map((type) => ({ ...type, ...owned })))
    .execute();
  await transaction
    .insertInto('project_statuses')
    .values(statuses.map((status) => ({ ...status, ...owned })))
    .execute();
  if (items.length > 0) {
    await transaction
      .insertInto('work_items')
      .values(
        items.map((item, at) => ({
          id: item.id,
          ...owned,
          number: at + 1,
          title: item.title,
          body: item.body,
          state: 'open' as const,
          created_by: context.userId,
          created_at: now,
          updated_at: now,
          updated_by: context.userId,
          type_id: item.typeId,
          status_id: item.statusId,
          parent_id: item.parentId,
          depth: item.depth,
          parent_depth: item.parentId === null ? null : item.depth - 1,
          rank: item.rank,
          starts_on: item.startsOn,
          due_on: item.dueOn,
          estimate_minutes: item.estimateMinutes,
        })),
      )
      .execute();
  }
  if (links.length > 0) {
    await transaction
      .insertInto('work_item_links')
      .values(
        links.map((link) => ({
          id: link.id,
          workspace_id: context.workspaceId,
          kind: link.kind,
          source_id: link.sourceId,
          target_id: link.targetId,
          created_by: context.userId,
          created_at: now,
        })),
      )
      .execute();
  }
  // Its fields and their options, one statement each whatever their number (D-457 point 14); never a value. Made with the
  // project, as its types and statuses are: `project.created` is their record, not `project.fields_changed`.
  if (fields.length > 0) {
    await transaction
      .insertInto('project_fields')
      .values(
        fields.map((field) => ({
          id: field.id,
          ...owned,
          name: field.name,
          name_key: field.nameKey,
          kind: field.kind,
          ...numberColumns(field.number),
          position: field.position,
          created_by: context.userId,
          created_at: now,
          updated_at: now,
        })),
      )
      .execute();
  }
  if (options.length > 0) {
    await transaction
      .insertInto('project_field_options')
      .values(
        options.map((option) => ({
          id: option.id,
          workspace_id: context.workspaceId,
          field_id: option.fieldId,
          kind: option.kind,
          name: option.name,
          name_key: option.nameKey,
          tone: option.tone,
          position: option.position,
          created_at: now,
          updated_at: now,
        })),
      )
      .execute();
  }
  await recordAudit(transaction, clock, audit(context, 'project.created', row.id));
  return await detailOf(transaction, row);
};

/** The workspace's projects in use, or only its archived ones, newest first, from the one before `query.before`. */
export const projectPage = async (
  executor: ProjectsDb,
  context: WorkspaceContext,
  query: ProjectQuery,
): Promise<ProjectPage> => {
  const limit = limitOf(query);
  let statement = executor
    .selectFrom('projects')
    .select(PROJECT_COLUMNS)
    .where('workspace_id', '=', context.workspaceId)
    .where('archived_at', query.archived === true ? 'is not' : 'is', null)
    .orderBy('id', 'desc')
    .limit(limit + 1);
  if (query.before !== undefined) statement = statement.where('id', '<', query.before);
  const rows = await statement.execute();
  const page = rows.slice(0, limit);
  return {
    data: page.map(toProject),
    nextCursor: rows.length > limit ? (page[page.length - 1]?.id ?? null) : null,
  };
};

export const projectDetail = async (
  executor: ProjectsDb,
  context: WorkspaceContext,
  projectId: string,
): Promise<ProjectDetail> => {
  requireProjectId(projectId);
  const row = await executor
    .selectFrom('projects')
    .select(PROJECT_COLUMNS)
    .where('id', '=', projectId)
    .where('workspace_id', '=', context.workspaceId)
    .executeTakeFirst();
  if (row === undefined) throw projectNotFound();
  return await detailOf(executor, row);
};

/**
 * The project's row, this workspace's, locked for the caller's change. Not `FOR UPDATE`: an item made in the project at
 * the same moment only reads the row through its key, and need not wait.
 */
const lockedProject = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  projectId: string,
): Promise<ProjectRow> => {
  requireProjectId(projectId);
  const row = await transaction
    .selectFrom('projects')
    .select(PROJECT_COLUMNS)
    .where('id', '=', projectId)
    .where('workspace_id', '=', context.workspaceId)
    .forNoKeyUpdate()
    .executeTakeFirst();
  if (row === undefined) throw projectNotFound();
  return row;
};

/** The notice the lead is sent when somebody else moves the project's due date (D-373). */
const DUE_CHANGED = 'project_due_changed';

export const updateProject = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  permissions: PermissionTable,
  inbox: NotificationSink,
  projectId: string,
  input: UpdateProjectRequest,
): Promise<{ readonly project: ProjectDetail; readonly told: readonly WrittenNotice[] }> => {
  requireWriter(context);
  // In the one order (`lock-order.ts`): whether the lead may lead, under the person's lock, as a make asks it of an assignee
  // before the workspace's row; the workspace's row, under which keys are compared; then the project's row. The lead was asked
  // for after the project's row, and a make that holds the person's lock and asks for the project's row to number its item
  // would have waited on it in a circle.
  const leadable =
    input.leadId === undefined || input.leadId === null
      ? true
      : await isAssignable(transaction, context.workspaceId, input.leadId);
  if (input.key !== undefined) await lockWorkspace(transaction, context);
  const before = await lockedProject(transaction, context, projectId);
  const leadChanges = input.leadId !== undefined && input.leadId !== before.lead_id;
  if (leadChanges) {
    if (
      before.lead_id !== context.userId &&
      !permissions.holds(context.role, PROJECTS_CLOSE_ANY_STAGE)
    ) {
      throw forbidden('Only the project’s lead, or an owner or an admin, can change its lead.');
    }
    if (!leadable) throw invalid('leadId', LEAD_NOT_LEADABLE);
  }
  const keyChanges = input.key !== undefined && input.key !== before.key;
  if (keyChanges && (await keysHeld(transaction, context, before.id)).has(input.key ?? ''))
    throw invalid('key', KEY_TAKEN);
  requireDatesInOrder(
    input.startsOn === undefined ? dayOf(before.starts_on) : input.startsOn,
    input.dueOn === undefined ? dayOf(before.due_on) : input.dueOn,
  );
  const now = clock.now();
  const wasArchived = before.archived_at !== null;
  const name = input.name?.trim();
  // Only what differs from what the project holds: archived again keeps when it was first put away.
  const changes = {
    ...(name === undefined || name === before.name ? {} : { name }),
    ...(keyChanges ? { key: input.key } : {}),
    ...(input.description === undefined || input.description === before.description
      ? {}
      : { description: input.description }),
    ...(leadChanges ? { lead_id: input.leadId } : {}),
    ...(input.startsOn === undefined || input.startsOn === dayOf(before.starts_on)
      ? {}
      : { starts_on: input.startsOn }),
    ...(input.dueOn === undefined || input.dueOn === dayOf(before.due_on)
      ? {}
      : { due_on: input.dueOn }),
    ...(input.archived === undefined || input.archived === wasArchived
      ? {}
      : { archived_at: input.archived ? now : null }),
  };
  // A save of what is already there is answered with the project as it is: its time of change stays, and the trail has nothing.
  if (Object.keys(changes).length === 0)
    return { project: await detailOf(transaction, before), told: [] };
  // Its key, which every item's key and every link to one is made of, and its archive mark, which freezes it for everybody,
  // are its maker's, its lead's and an owner's or admin's to change (D-373). Asked before the archived refusal: a member's
  // restore is refused for who they are, their change of an archived project's words for the project's state (D-371).
  const archiveChanges = 'archived_at' in changes;
  if ((keyChanges || archiveChanges) && !mayGovern(permissions, context, before)) {
    throw forbidden(
      'Only the one who made a project, its lead, or an owner or an admin, can change its key or archive it.',
    );
  }
  // An archived project changes only by its restore (D-371): archived again, it keeps what it holds.
  if (wasArchived && input.archived !== false) throw projectArchived();
  // A moved due date may move its health: what it was is read before the change (`events.ts`).
  const watch =
    'due_on' in changes && !wasArchived
      ? await watchProject(transaction, clock, context.workspaceId, before.id)
      : null;
  const row = await transaction
    .updateTable('projects')
    .set({ ...changes, updated_at: now })
    // By id alone: the row is this workspace's and locked above.
    .where('id', '=', before.id)
    .returning(PROJECT_COLUMNS)
    .executeTakeFirstOrThrow();
  const isArchived = row.archived_at !== null;
  if (isArchived !== wasArchived) {
    await recordAudit(
      transaction,
      clock,
      audit(context, 'project.archived', row.id, {
        from: String(wasArchived),
        to: String(isArchived),
      }),
    );
  }
  if (leadChanges) {
    await recordAudit(
      transaction,
      clock,
      audit(context, 'project.lead_changed', row.id, {
        from: before.lead_id ?? '',
        to: row.lead_id ?? '',
      }),
    );
  }
  if (row.name !== before.name) {
    await recordAudit(
      transaction,
      clock,
      audit(context, 'project.renamed', row.id, { from: before.name, to: row.name }),
    );
  }
  if (keyChanges) {
    await recordAudit(
      transaction,
      clock,
      audit(context, 'project.key_changed', row.id, { from: before.key, to: row.key }),
    );
  }
  const project = await detailOf(transaction, row);
  const told = await tellLeadOfDue(transaction, inbox, context, before, row);
  // Last, after every row the change holds (`events.ts`): the archive or the restore with the date it moved (a restore judges
  // the health again), or the moved date and what it did to the health.
  const due = { from: dayOf(before.due_on), to: dayOf(row.due_on) };
  if (isArchived !== wasArchived)
    await recordArchive(
      transaction,
      clock,
      context.userId,
      context.workspaceId,
      row.id,
      isArchived ? 'archived' : 'restored',
      due,
    );
  else if (!isArchived)
    await recordProjectChange(transaction, clock, context.userId, context.workspaceId, watch, {
      kind: 'project_due',
      ...due,
    });
  return { project, told };
};

/**
 * The lead told, as a line in their inbox, that somebody else moved the project's due date (D-373): from what day to what
 * day, with the project's name as it is now. Nobody when the lead moved it, when there is none, or when the lead no longer
 * reaches projects (a guest whose access changed, an erased account).
 */
const tellLeadOfDue = async (
  transaction: ProjectsTx,
  inbox: NotificationSink,
  context: WorkspaceContext,
  before: ProjectRow,
  row: ProjectRow,
): Promise<readonly WrittenNotice[]> => {
  const from = dayOf(before.due_on);
  const to = dayOf(row.due_on);
  if (from === to || row.lead_id === null || row.lead_id === context.userId) return [];
  const [lead] = await whoReachTheItem(transaction, context.workspaceId, [row.lead_id]);
  if (lead === undefined) return [];
  const written = await inbox.notify(transaction, context, {
    kind: DUE_CHANGED,
    recipientId: lead,
    subject: { type: 'project', id: row.id },
    params: { title: row.name, from: from ?? '', to: to ?? '' },
  });
  return written === undefined ? [] : [written];
};

/**
 * Whether the caller governs a project — deletes it, changes its key, archives or restores it (D-373): the one who made it,
 * its lead, or whoever holds the permission to delete any (an owner or an admin).
 */
const mayGovern = (
  permissions: PermissionTable,
  context: WorkspaceContext,
  project: ProjectRow,
): boolean =>
  project.created_by === context.userId ||
  project.lead_id === context.userId ||
  permissions.holds(context.role, PROJECTS_DELETE_ANY);

export const deleteProject = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  permissions: PermissionTable,
  projectId: string,
): Promise<void> => {
  requireWriter(context);
  // Its items go with it, and an item's write takes the item before it asks for the project or a stage (`work-items.ts`). So the
  // delete takes every row it will remove before it removes the project: the workspace's, which a make and a move take first;
  // the project's, for no key update, which no item's write waits on, before its items; then the items, those that hold no
  // others before the stages, as a write takes an item before the stage it is in or is put in: the one order of
  // `lock-order.ts`, which the departure sweep and the erasure hook take as well. Removing the project before its items were held, a write holding its item and reaching for the project
  // waited on the delete while the delete's cascade waited on it, and one of the two failed.
  await lockWorkspace(transaction, context);
  requireProjectId(projectId);
  // The projects its items' blocking links reach are held for share with it, by id, so the leads `passHeldBack` asks stay the
  // leads until the delete commits; under the workspace's row no link is made or removed and no item moves meanwhile.
  const held: HeldProjects = permissions.holds(context.role, PROJECTS_OVERRIDE_BLOCK)
    ? new Map()
    : await holdProjects(
        transaction,
        context,
        await projectsHeldBackFrom(transaction, context, { projectId }),
        projectId,
      );
  const project = await lockedProject(transaction, context, projectId);
  if (!mayGovern(permissions, context, project)) {
    throw forbidden(
      'Only the one who made a project, its lead, or an owner or an admin, can delete it.',
    );
  }
  const items = await lockItems(transaction, 'update', {
    workspaceId: context.workspaceId,
    projectId: project.id,
  });
  // Its items' links go with them: one that holds open work back in another project is the say of who may remove it (D-378).
  await passHeldBack(
    transaction,
    context,
    permissions,
    held,
    items.map((item) => item.id),
  );
  // Counted before they go: the trail says what was deleted, since the id then names nothing (D-373).
  const counted = await transaction
    .selectFrom(liveItems())
    .select((builder) => [
      builder.fn.countAll<string>().as('all'),
      builder.fn.countAll<string>().filterWhere('state', '=', 'open').as('allOpen'),
    ])
    .where('project_id', '=', project.id)
    .executeTakeFirstOrThrow();
  // Its items, types and statuses go with it, by their keys.
  await transaction.deleteFrom('projects').where('id', '=', project.id).execute();
  await recordAudit(
    transaction,
    clock,
    audit(context, 'project.deleted', project.id, {
      name: project.name,
      key: project.key,
      items: counted.all,
      open: counted.allOpen,
    }),
  );
};

const refused = (refusal: ShapeRefusal): AppError =>
  refusal.code === 'VALIDATION_FAILED'
    ? invalid(refusal.field, refusal.says)
    : new AppError({ code: refusal.code, message: refusal.message });

/**
 * The ids of the project's rows that items use, the rows locked first: an item made at the same moment checks the row it
 * names under a key-share lock, so it either committed before this read and is counted, or waits for this change to
 * commit and then finds its row there or not.
 */
const usedIn = async (
  transaction: ProjectsTx,
  table: 'project_types' | 'project_statuses',
  column: 'type_id' | 'status_id',
  projectId: string,
): Promise<ReadonlySet<string>> => {
  await transaction
    .selectFrom(table)
    .select('id')
    .where('project_id', '=', projectId)
    .forUpdate()
    .execute();
  // An item in the trash too: its row still names the type and the status it went with, and a restore puts it back in them.
  const used = await transaction
    .selectFrom(everyItem())
    .select((builder) => builder.ref(column).as('used'))
    .distinct()
    .where('project_id', '=', projectId)
    .execute();
  return new Set(used.map((row) => row.used).filter((id) => id !== null));
};

/** The plan for a replaced list, or the refusal of it as the error the route answers. */
const planned = <Row extends { readonly id: string }>(
  rules: ShapeRules<Row>,
  current: readonly NoInfer<Row>[],
  wanted: readonly NoInfer<Wanted<Row>>[],
  used: ReadonlySet<string>,
): ShapePlan<Row> => {
  const plan = shapeChange(rules, current, wanted, used);
  if ('code' in plan) throw refused(plan);
  return plan;
};

/** Whether a replaced list is the list as it is: nothing removed, nothing added, and every row as it was, in its place. */
const changesNothing = <Row extends { readonly id: string }>(
  current: readonly Row[],
  plan: ShapePlan<Row>,
): boolean =>
  plan.removed.length === 0 &&
  plan.rows.length === current.length &&
  plan.rows.every((row) => {
    const was = current.find((candidate) => candidate.id === row.id);
    if (was === undefined) return false;
    const held = new Map(Object.entries(was));
    return Object.entries(row).every(([key, value]) => held.get(key) === value);
  });

/** A type or status as it is stored: its name without the spaces at its edges, which the contract counted it without. */
const trimmedName = <Row extends { readonly name: string }>(row: Row): Row => ({
  ...row,
  name: row.name.trim(),
});

/** A list's names before and after its change, in their order, for the trail (D-373). */
const namesFromTo = (
  before: readonly { readonly name: string }[],
  after: readonly { readonly name: string }[],
): Readonly<Record<string, string>> => ({
  from: before.map((row) => row.name).join(', '),
  to: after.map((row) => row.name).join(', '),
});

export const replaceProjectTypes = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  projectId: string,
  input: PutProjectTypesRequest,
): Promise<ProjectDetail> => {
  requireWriter(context);
  const project = await lockedProject(transaction, context, projectId);
  const used = await usedIn(transaction, 'project_types', 'type_id', project.id);
  const current = await typesOf(transaction, project.id);
  const plan = planned(TYPE_RULES, current, input.types.map(trimmedName), used);
  // A save of what is already there is answered with the project as it is: its time of change stays.
  if (changesNothing(current, plan)) return await detailOf(transaction, project);
  const now = clock.now();
  await recordAudit(
    transaction,
    clock,
    audit(context, 'project.types_changed', project.id, namesFromTo(current, plan.rows)),
  );
  if (plan.removed.length > 0)
    await transaction.deleteFrom('project_types').where('id', 'in', plan.removed).execute();
  for (const { id, ...type } of plan.rows) {
    if (id === undefined) {
      await transaction
        .insertInto('project_types')
        .values({
          ...type,
          id: newId(now),
          workspace_id: context.workspaceId,
          project_id: project.id,
        })
        .execute();
    } else {
      await transaction.updateTable('project_types').set(type).where('id', '=', id).execute();
    }
  }
  return await touched(transaction, project.id, now);
};

export const replaceProjectStatuses = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  projectId: string,
  input: PutProjectStatusesRequest,
): Promise<ProjectDetail> => {
  requireWriter(context);
  const project = await lockedProject(transaction, context, projectId);
  const used = await usedIn(transaction, 'project_statuses', 'status_id', project.id);
  const current = await statusesOf(transaction, project.id);
  // A status kept without a look keeps its own; a new one without takes its place's (design §6.26).
  const looks = statusLooks(input.statuses);
  const wanted = input.statuses.map((status, at) => {
    const held = current.find((row) => row.id === status.id);
    return trimmedName({
      ...status,
      tone: status.tone ?? held?.tone ?? looks[at]?.tone ?? 'neutral',
      glyph: status.glyph ?? held?.glyph ?? looks[at]?.glyph ?? 'dashed',
      // Its work-in-progress limit the same way (D-396): left out, kept; `null` clears it; a new status has none.
      wipLimit: status.wipLimit === undefined ? (held?.wipLimit ?? null) : status.wipLimit,
      wipMode: status.wipMode ?? held?.wipMode ?? 'soft',
    });
  });
  const plan = planned(STATUS_RULES, current, wanted, used);
  // A save of what is already there is answered with the project as it is: its time of change stays.
  if (changesNothing(current, plan)) return await detailOf(transaction, project);
  const now = clock.now();
  await recordAudit(
    transaction,
    clock,
    audit(context, 'project.statuses_changed', project.id, namesFromTo(current, plan.rows)),
  );
  if (plan.removed.length > 0)
    await transaction.deleteFrom('project_statuses').where('id', 'in', plan.removed).execute();
  for (const { id, wipLimit, wipMode, ...look } of plan.rows) {
    const status = { ...look, wip_limit: wipLimit, wip_mode: wipMode };
    if (id === undefined) {
      await transaction
        .insertInto('project_statuses')
        .values({
          ...status,
          id: newId(now),
          workspace_id: context.workspaceId,
          project_id: project.id,
        })
        .execute();
    } else {
      await transaction.updateTable('project_statuses').set(status).where('id', '=', id).execute();
    }
  }
  return await touched(transaction, project.id, now);
};

/** The project as it is after a change of its shape, marked as changed now. */
const touched = async (
  transaction: ProjectsTx,
  projectId: string,
  now: Date,
): Promise<ProjectDetail> => {
  const row = await transaction
    .updateTable('projects')
    .set({ updated_at: now })
    .where('id', '=', projectId)
    .returning(PROJECT_COLUMNS)
    .executeTakeFirstOrThrow();
  return await detailOf(transaction, row);
};
