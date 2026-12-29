/**
 * A project's item templates (D-516): made from an item or a definition, renamed, changed, ordered and deleted. Making items from
 * one is `item-template-use.ts`'.
 *
 * - **Who.** Making and changing them is the project's lead's, or an owner's or an admin's (`projects.delete-any`), as its fields
 *   are; any member reads them. A guest sees none, and nothing of an archived project changes (`write-rule.ts`, D-371): both are
 *   refused by the routes before anything here runs.
 * - **What is kept** is held to the contract and to the project as it stands (`item-template-fit.ts`): what a definition names that
 *   is gone is left out and said in `left`, on a save as on a read. So an id of another project or workspace is never kept, nor
 *   told apart from one that is nobody's.
 * - **Every write holds the project's row** for no key update (`lock-order.ts`, level 2): the count and the names a make compares
 *   are read under it. It locks nobody a definition names, since it gives them nothing: who may be given an item is asked again,
 *   under their lock, by the use of the template.
 * - **Recorded:** a template made, renamed, changed or deleted (`project.item_templates_changed`), by name; an order is not.
 */
import { Value } from '@sinclair/typebox/value';
import {
  FIELDS_PER_PROJECT_MAX,
  ITEM_TEMPLATES_PER_PROJECT_MAX,
  ITEM_TEMPLATE_DEFINITION_MAX_BYTES,
  ITEM_TEMPLATE_NAME_KEY_MAX,
  ItemTemplateDefinition,
  Uuid,
  WORK_ITEM_DEPTH_MAX,
  fitsInCharacters,
  itemTemplateDefinitionFault,
  savedViewName,
  savedViewNameKey,
  type CreateItemTemplateRequest,
  type ItemTemplate,
  type ItemTemplateDefinitionFault,
  type ItemTemplateSummary,
  type ItemTemplates,
  type ReorderItemTemplatesRequest,
  type UpdateItemTemplateRequest,
} from '@purlay/types';
import { recordAudit } from '../../modules/audit/audit';
import type { Clock } from '../../platform/clock';
import { AppError } from '../../platform/errors';
import type { PermissionTable } from '../../platform/module-kit/permissions';
import type { WorkspaceContext } from '../../platform/tenancy';
import { invalid } from './item-row';
import { fitTemplate, type FittedDefinition } from './item-template-fit';
import { groundOf, partsOf } from './item-template-ground';
import { templateOfItem } from './item-template-source';
import { descriptionReferences, requireFewReferences } from './references';
import type { ProjectsDb, ProjectsTx } from './schema';
import { holdProjectInUse, projectNotFound } from './settings-hold';
import { PROJECTS_DELETE_ANY } from './trash';

const templateNotFound = (): AppError =>
  new AppError({ code: 'ITEM_TEMPLATE_NOT_FOUND', message: 'Item template not found.' });

const unreadable = (): AppError =>
  new AppError({
    code: 'ITEM_TEMPLATE_UNREADABLE',
    message: 'This item template holds what this version of the server does not read.',
  });

const forbidden = (): AppError =>
  new AppError({
    code: 'FORBIDDEN',
    message: 'Only the project’s lead, or an owner or an admin, can change its item templates.',
  });

const nameTaken = (): AppError =>
  new AppError({
    code: 'ITEM_TEMPLATE_NAME_TAKEN',
    message: 'Another item template of this project is already called that.',
  });

const changedSince = (): AppError =>
  new AppError({
    code: 'ITEM_TEMPLATE_CHANGED',
    message: 'Somebody changed these templates since you read them: read them again.',
  });

/** How each fault of a definition (`itemTemplateDefinitionFault`) is said, on what the request gave. */
const FAULT_WORDS: Readonly<Record<ItemTemplateDefinitionFault, string>> = {
  'key-repeated': 'Each item of a template has a key of its own.',
  'parent-unknown': 'Each item after the first is under one named before it.',
  'first-under-another': 'The first item of a template is under no other.',
  'too-deep': `A template goes at most ${String(WORK_ITEM_DEPTH_MAX)} levels deep.`,
  'start-after-due': 'An item starts on or before the day it is due.',
  'too-many-values': `An item holds values in at most ${String(FIELDS_PER_PROJECT_MAX)} fields.`,
  'too-large': `A template holds at most ${String(ITEM_TEMPLATE_DEFINITION_MAX_BYTES)} bytes: its descriptions are too long together.`,
};

const TEMPLATE_COLUMNS = [
  'id',
  'project_id',
  'name',
  'definition',
  'created_by',
  'created_at',
  'updated_at',
] as const;

interface TemplateRow {
  readonly id: string;
  readonly project_id: string;
  readonly name: string;
  readonly definition: unknown;
  readonly created_by: string | null;
  readonly created_at: Date;
  readonly updated_at: Date;
}

const summaryOf = (
  row: Omit<TemplateRow, 'definition' | 'project_id'>,
  contains: boolean,
  itemsUnder: number,
): ItemTemplateSummary => ({
  id: row.id,
  name: row.name,
  contains,
  itemsUnder,
  createdBy: row.created_by,
  createdAt: row.created_at.toISOString(),
  updatedAt: row.updated_at.toISOString(),
});

/**
 * A stored definition, counted as the requests that wrote it are. One this build cannot read was written by a later release, read
 * after a rollback (`docs/runbooks/item-template-rollback.md`): said by its own code, never as a template that is not there.
 */
const definitionOf = (row: Pick<TemplateRow, 'definition'>): ItemTemplateDefinition => {
  if (!fitsInCharacters(ItemTemplateDefinition, row.definition)) throw unreadable();
  return row.definition;
};

/** The project of this workspace, archived or not; another's is as absent as one that is not. */
const requireProject = async (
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

/** The project's templates in its order, their definitions left where they are: at most fifty, two statements. */
export const itemTemplates = async (
  executor: ProjectsDb,
  context: WorkspaceContext,
  projectId: string,
): Promise<ItemTemplates> => {
  await requireProject(executor, context, projectId);
  const rows = await executor
    .selectFrom('project_item_templates')
    .select((row) => [
      'id',
      'name',
      'created_by',
      'created_at',
      'updated_at',
      row.fn<string>('jsonb_extract_path_text', ['definition', row.val('contains')]).as('contains'),
      row
        .fn<number>('jsonb_array_length', [
          row.fn('jsonb_extract_path', ['definition', row.val('items')]),
        ])
        .as('items'),
    ])
    .where('project_id', '=', projectId)
    // One a later version wrote is not this build's to read (`definitionOf`).
    .where(
      (row) => row.fn<string>('jsonb_extract_path_text', ['definition', row.val('v')]),
      '=',
      '1',
    )
    .orderBy('position')
    .execute();
  return {
    projectId,
    templates: rows.map((row) => summaryOf(row, row.contains === 'true', row.items - 1)),
  };
};

/** A row as the API answers it: its definition as the project stands, and what that left out. */
const answerOf = async (
  executor: ProjectsDb,
  context: WorkspaceContext,
  row: TemplateRow,
): Promise<ItemTemplate> => {
  const stored = definitionOf(row);
  const { definition, left } = fitTemplate(
    stored,
    await groundOf(executor, context, row.project_id, stored),
  );
  return {
    ...summaryOf(row, definition.contains, definition.items.length - 1),
    definition,
    left: [...left],
  };
};

/** A template of the project, not locked; one of another project, or none, is not there. */
const templateIn = async (
  executor: ProjectsDb,
  projectId: string,
  templateId: string,
): Promise<TemplateRow> => {
  if (!Value.Check(Uuid, templateId)) throw templateNotFound();
  const row = await executor
    .selectFrom('project_item_templates')
    .select(TEMPLATE_COLUMNS)
    .where('id', '=', templateId)
    .where('project_id', '=', projectId)
    .executeTakeFirst();
  if (row === undefined) throw templateNotFound();
  return row;
};

/** What a template of the project holds, as it is stored: its project's as it was, not as it stands. */
export const storedTemplate = async (
  executor: ProjectsDb,
  projectId: string,
  templateId: string,
): Promise<ItemTemplateDefinition> =>
  definitionOf(await templateIn(executor, projectId, templateId));

export const itemTemplate = async (
  executor: ProjectsDb,
  context: WorkspaceContext,
  projectId: string,
  templateId: string,
): Promise<ItemTemplate> => {
  await requireProject(executor, context, projectId);
  return await answerOf(executor, context, await templateIn(executor, projectId, templateId));
};

/** The project's row held for the whole of a template's write, and the caller its lead or one who holds `projects.delete-any`. */
const holdProjectToSteer = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  permissions: PermissionTable,
  projectId: string,
): Promise<void> => {
  const project = await holdProjectInUse(transaction, context, projectId);
  if (project.lead_id !== context.userId && !permissions.holds(context.role, PROJECTS_DELETE_ANY))
    throw forbidden();
};

/** A template of the project, locked for its change; one of another project, or none, is not there. */
const heldTemplate = async (
  transaction: ProjectsTx,
  projectId: string,
  templateId: string,
): Promise<TemplateRow> => {
  if (!Value.Check(Uuid, templateId)) throw templateNotFound();
  const row = await transaction
    .selectFrom('project_item_templates')
    .select(TEMPLATE_COLUMNS)
    .where('id', '=', templateId)
    .where('project_id', '=', projectId)
    .forUpdate()
    .executeTakeFirst();
  if (row === undefined) throw templateNotFound();
  return row;
};

/** The name as kept, and its key: one no other template of the project has; `except` is the one being renamed. */
const freeName = async (
  transaction: ProjectsTx,
  projectId: string,
  given: string,
  except?: string,
): Promise<{ readonly name: string; readonly key: string }> => {
  const name = savedViewName(given);
  const key = savedViewNameKey(name);
  if (key.length > ITEM_TEMPLATE_NAME_KEY_MAX)
    throw invalid('name', 'This name is too long once its letters are spelled out: shorten it.');
  let holder = transaction
    .selectFrom('project_item_templates')
    .select('id')
    .where('project_id', '=', projectId)
    .where('name_key', '=', key);
  if (except !== undefined) holder = holder.where('id', '<>', except);
  if ((await holder.executeTakeFirst()) !== undefined) throw nameTaken();
  return { name, key };
};

/** What a request gives a template to hold: a definition, or an item to read one from. */
type Given = { readonly definition: ItemTemplateDefinition } | { readonly fromItemId: string };

/** What is kept of it: whole by the contract, fitted to the project; refused on the field that gave it. */
const kept = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  projectId: string,
  given: Given,
): Promise<FittedDefinition> => {
  const parts = await partsOf(transaction, projectId);
  const field = 'fromItemId' in given ? 'fromItemId' : 'definition';
  const wanted =
    'fromItemId' in given
      ? await templateOfItem(transaction, context, { id: projectId, ...parts }, given.fromItemId)
      : given.definition;
  const fault = itemTemplateDefinitionFault(wanted);
  if (fault !== null) throw invalid(field, FAULT_WORDS[fault]);
  // As a make's: what one item may not refer to, no template keeps for the next.
  for (const { body, bodyFormat } of wanted.items)
    requireFewReferences(descriptionReferences(body, bodyFormat), field);
  const fitted = fitTemplate(
    wanted,
    await groundOf(transaction, context, projectId, wanted, parts),
  );
  if (fitted.misfit) throw invalid(field, 'A value is not one its field takes.');
  if (fitted.untyped)
    throw invalid(
      field,
      wanted.contains
        ? 'This project has no type that holds other items.'
        : 'This project has no type for an item that holds none.',
    );
  // What no read would take is never written: a request's is the contract's already, an item's is held to the same limits.
  if (!fitsInCharacters(ItemTemplateDefinition, fitted.definition))
    throw new Error(`a template of project ${projectId} would not be read back`);
  return fitted;
};

/** What the trail says of a template: which, and its name before and after, empty for none; the same name twice is a change of what it holds. */
const record = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  projectId: string,
  change: { readonly template: string; readonly from: string; readonly to: string },
): Promise<void> => {
  await recordAudit(transaction, clock, {
    workspaceId: context.workspaceId,
    actorUserId: context.userId,
    action: 'project.item_templates_changed',
    targetType: 'project',
    targetId: projectId,
    metadata: { ...change },
  });
};

/** What a make answers: the template, and whether this request made it (`201`) or found it made by the same id (`200`). */
export interface MadeTemplate {
  readonly template: ItemTemplate;
  readonly made: boolean;
}

const idNamesAnother = (): AppError =>
  invalid('id', 'This id names another item template: make it under a new id.');

/**
 * The template a make's id made before in this project, or null where the id is free. One of another project is refused; one of
 * another workspace is not this one's to read, and is met by the write on its key, with the same answer (#1902).
 */
const madeBefore = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  projectId: string,
  id: string,
): Promise<MadeTemplate | null> => {
  const row = await transaction
    .selectFrom('project_item_templates')
    .select(TEMPLATE_COLUMNS)
    .where('id', '=', id)
    .where('workspace_id', '=', context.workspaceId)
    .executeTakeFirst();
  if (row === undefined) return null;
  if (row.project_id !== projectId) throw idNamesAnother();
  return { template: await answerOf(transaction, context, row), made: false };
};

/** Room for one more template, counted under the project's row; answers the place after its last. */
const requireRoom = async (transaction: ProjectsTx, projectId: string): Promise<number> => {
  const held = await transaction
    .selectFrom('project_item_templates')
    .select((builder) => [
      builder.fn.countAll<string>().as('count'),
      builder.fn.max<number | null>('position').as('last'),
    ])
    .where('project_id', '=', projectId)
    .executeTakeFirstOrThrow();
  if (Number(held.count) >= ITEM_TEMPLATES_PER_PROJECT_MAX)
    throw new AppError({
      code: 'ITEM_TEMPLATES_LIMIT',
      message: `A project keeps at most ${String(ITEM_TEMPLATES_PER_PROJECT_MAX)} item templates; delete one first.`,
    });
  return held.last === null ? 0 : held.last + 1;
};

export const createItemTemplate = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  permissions: PermissionTable,
  projectId: string,
  input: CreateItemTemplateRequest,
): Promise<MadeTemplate> => {
  await holdProjectToSteer(transaction, context, permissions, projectId);
  const before = await madeBefore(transaction, context, projectId, input.id);
  if (before !== null) return before;
  const { name, key } = await freeName(transaction, projectId, input.name);
  const position = await requireRoom(transaction, projectId);
  const { definition, left } = await kept(transaction, context, projectId, input);
  const now = clock.now();
  const row = await transaction
    .insertInto('project_item_templates')
    .values({
      id: input.id,
      workspace_id: context.workspaceId,
      project_id: projectId,
      name,
      name_key: key,
      definition: JSON.stringify(definition),
      position,
      created_by: context.userId,
      created_at: now,
      updated_at: now,
    })
    // An id another workspace's template has, or one made at this moment in another project.
    .onConflict((conflict) => conflict.column('id').doNothing())
    .returning(TEMPLATE_COLUMNS)
    .executeTakeFirst();
  if (row === undefined) throw idNamesAnother();
  await record(transaction, clock, context, projectId, { template: row.id, from: '', to: name });
  return {
    template: {
      ...summaryOf(row, definition.contains, definition.items.length - 1),
      definition,
      left: [...left],
    },
    made: true,
  };
};

/** A rename, what the template holds given anew, or both, against the template as the person read it. */
export const updateItemTemplate = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  permissions: PermissionTable,
  projectId: string,
  templateId: string,
  input: UpdateItemTemplateRequest,
): Promise<ItemTemplate> => {
  const { name: wantedName, definition: wantedDefinition, fromItemId } = input;
  if (wantedName === undefined && wantedDefinition === undefined && fromItemId === undefined)
    throw invalid('name', 'Give a new name, or what the template holds.');
  if (wantedDefinition !== undefined && fromItemId !== undefined)
    throw invalid('fromItemId', 'Give a definition or an item to read it from, not both.');
  await holdProjectToSteer(transaction, context, permissions, projectId);
  const before = await heldTemplate(transaction, projectId, templateId);
  if (Date.parse(input.expectedUpdatedAt) !== before.updated_at.getTime()) throw changedSince();
  const name =
    wantedName === undefined
      ? undefined
      : await freeName(transaction, projectId, wantedName, before.id);
  const given: Given | undefined =
    wantedDefinition !== undefined
      ? { definition: wantedDefinition }
      : fromItemId !== undefined
        ? { fromItemId }
        : undefined;
  // A rename keeps what it holds, so what cannot be read is refused before anything is written.
  if (given === undefined) definitionOf(before);
  const fitted =
    given === undefined ? undefined : await kept(transaction, context, projectId, given);
  /** The template as it stands, and what this save left out of what it was given. */
  const saidWith = async (row: TemplateRow): Promise<ItemTemplate> => {
    const answer = await answerOf(transaction, context, row);
    return fitted === undefined ? answer : { ...answer, left: [...fitted.left] };
  };
  const renamed = name !== undefined && name.name !== before.name;
  // Compared as values: jsonb keeps its own order of keys.
  const changed = fitted !== undefined && !Value.Equal(fitted.definition, before.definition);
  if (!renamed && !changed) return await saidWith(before);
  const row = await transaction
    .updateTable('project_item_templates')
    .set({
      ...(renamed ? { name: name.name, name_key: name.key } : {}),
      ...(changed ? { definition: JSON.stringify(fitted.definition) } : {}),
      updated_at: clock.now(),
    })
    .where('id', '=', before.id)
    .returning(TEMPLATE_COLUMNS)
    .executeTakeFirstOrThrow();
  await record(transaction, clock, context, projectId, {
    template: row.id,
    from: before.name,
    to: row.name,
  });
  return await saidWith(row);
};

export const deleteItemTemplate = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  permissions: PermissionTable,
  projectId: string,
  templateId: string,
): Promise<void> => {
  await holdProjectToSteer(transaction, context, permissions, projectId);
  const row = await heldTemplate(transaction, projectId, templateId);
  await transaction.deleteFrom('project_item_templates').where('id', '=', row.id).execute();
  await record(transaction, clock, context, projectId, {
    template: row.id,
    from: row.name,
    to: '',
  });
};

/** Every template in its new order, in one statement; a list that is not exactly the templates as they stand is refused. */
export const reorderItemTemplates = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  permissions: PermissionTable,
  projectId: string,
  { ids }: ReorderItemTemplatesRequest,
): Promise<ItemTemplates> => {
  await holdProjectToSteer(transaction, context, permissions, projectId);
  const held = await transaction
    .selectFrom('project_item_templates')
    .select('id')
    .where('project_id', '=', projectId)
    .forUpdate()
    .execute();
  const given = new Set(ids);
  if (held.length !== given.size || held.some((row) => !given.has(row.id))) throw changedSince();
  const [first, ...rest] = ids;
  if (first !== undefined)
    await transaction
      .updateTable('project_item_templates')
      .set((builder) => ({
        position: rest
          .reduce(
            (cases, id, at) => cases.when('id', '=', id).then(at + 1),
            builder.case().when('id', '=', first).then(0),
          )
          .else(builder.ref('position'))
          .end(),
      }))
      .where('id', 'in', ids)
      .execute();
  return await itemTemplates(transaction, context, projectId);
};
