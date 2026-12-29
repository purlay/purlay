/**
 * A project's own fields and their options (D-457): what the project's lead, an owner or an admin defines; the values an item
 * holds in them are `item-fields.ts`'.
 *
 * - **Who.** Making, renaming, re-formatting, ordering and deleting a field or an option is the project's lead's, or an owner's or
 *   an admin's (`projects.delete-any`): a field and its options change every item at once. Unlike a label, a member does not
 *   make one (D-457 point 5). A guest reads them and changes nothing, and nothing of an archived project changes (`write-rule.ts`,
 *   D-371): both are refused by the routes before anything here runs.
 * - **Names.** A field's once a project, an option's once a field, compared by the one folding of a project's names
 *   (`savedViewNameKey`: Turkish İ, I and ı are one letter); the tables' unique keys hold the same folding.
 * - **A kind is fixed** when the field is made: a number's look may change, never its kind (`projects/0031`).
 * - **Every write holds the project's row** for no key update (`lock-order.ts`, level 2), then the field's row; the counts and the
 *   names a make compares are read under them, so two makes at a limit or of one name take turns.
 * - **A delete** takes the values off every item by the database's key; the items' times stay (the field went, nobody changed
 *   the item).
 * - **Recorded:** a field or an option made, renamed or deleted (`project.fields_changed`), the project's words, a field's first
 *   options each as an option made later is; a new look, tone or order is not.
 */
import { Value } from '@sinclair/typebox/value';
import {
  FIELD_NAME_KEY_MAX,
  FIELD_OPTIONS_MAX,
  FIELDS_PER_PROJECT_MAX,
  Uuid,
  isOptionFieldKind,
  savedViewName,
  savedViewNameKey,
  type CreateFieldOptionRequest,
  type CreateProjectFieldRequest,
  type FieldKind,
  type FieldNumberFormat,
  type ProjectField,
  type ProjectFieldOption,
  type ProjectFields,
  type ReorderFieldOptionsRequest,
  type ReorderProjectFieldsRequest,
  type StatusTone,
  type UpdateFieldOptionRequest,
  type UpdateProjectFieldRequest,
} from '@purlay/types';
import { recordAudits } from '../../modules/audit/audit';
import type { Clock } from '../../platform/clock';
import { AppError } from '../../platform/errors';
import type { PermissionTable } from '../../platform/module-kit/permissions';
import type { WorkspaceContext } from '../../platform/tenancy';
import { invalid } from './item-row';
import type { ProjectsTx } from './schema';
import { PROJECTS_DELETE_ANY } from './trash';

const projectNotFound = (): AppError =>
  new AppError({ code: 'PROJECT_NOT_FOUND', message: 'Project not found.' });

const fieldNotFound = (): AppError =>
  new AppError({ code: 'FIELD_NOT_FOUND', message: 'Field not found.' });

const optionNotFound = (): AppError =>
  new AppError({ code: 'FIELD_OPTION_NOT_FOUND', message: 'Option not found.' });

const forbidden = (): AppError =>
  new AppError({
    code: 'FORBIDDEN',
    message: 'Only the project’s lead, or an owner or an admin, can change its fields.',
  });

export const FIELD_COLUMNS = [
  'id',
  'project_id',
  'name',
  'kind',
  'number_format',
  'currency',
  'decimals',
  'position',
] as const;

const OPTION_COLUMNS = ['id', 'field_id', 'name', 'tone', 'position'] as const;

interface FieldRow {
  readonly id: string;
  readonly project_id: string;
  readonly name: string;
  readonly kind: string;
  readonly number_format: string | null;
  readonly currency: string | null;
  readonly decimals: number | null;
  readonly position: number;
}

interface OptionRow {
  readonly id: string;
  readonly field_id: string;
  readonly name: string;
  readonly tone: string;
  readonly position: number;
}

interface ProjectHeld {
  readonly id: string;
  readonly lead_id: string | null;
}

/** A kind and a tone the tables' checks hold to the contract's (`projects/0031`). */
const kindOf = (row: Pick<FieldRow, 'kind'>): FieldKind => row.kind as FieldKind;

const toOption = (row: OptionRow): ProjectFieldOption => ({
  id: row.id,
  name: row.name,
  tone: row.tone as StatusTone,
});

/** A number field's look as its three columns hold it; a currency only with its code (`project_fields_currency`). */
const numberFormatOf = (row: FieldRow): FieldNumberFormat => {
  const decimals = row.decimals ?? 0;
  if (row.number_format === 'currency')
    return { style: 'currency', currency: row.currency ?? '', decimals };
  return { style: row.number_format === 'percent' ? 'percent' : 'plain', decimals };
};

/** A field as the contract says it: a number with its look, a select or multi-select with its options in their order. */
export const toField = (row: FieldRow, options: readonly OptionRow[]): ProjectField => {
  const kind = kindOf(row);
  if (kind === 'number') return { id: row.id, name: row.name, kind, number: numberFormatOf(row) };
  if (isOptionFieldKind(kind))
    return { id: row.id, name: row.name, kind, options: options.map(toOption) };
  return { id: row.id, name: row.name, kind };
};

/** The three columns a number's look is kept in; none for any other kind. A project made from a template writes them too. */
export const numberColumns = (
  format: FieldNumberFormat | undefined,
): { number_format: string | null; currency: string | null; decimals: number | null } =>
  format === undefined
    ? { number_format: null, currency: null, decimals: null }
    : {
        number_format: format.style,
        currency: format.style === 'currency' ? format.currency : null,
        decimals: format.decimals,
      };

/** The project's row, this workspace's, held for no key update for the whole of a field's write (`lock-order.ts`, level 2). */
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

/** The project held, and the caller its lead or one who holds `projects.delete-any`: every write of a field asks both. */
const holdProjectToSteer = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  permissions: PermissionTable,
  projectId: string,
): Promise<void> => {
  const project = await holdProject(transaction, context, projectId);
  if (project.lead_id !== context.userId && !permissions.holds(context.role, PROJECTS_DELETE_ANY))
    throw forbidden();
};

/** A field of the project, locked for its change; one of another project, or none, is not there. */
const fieldOf = async (
  transaction: ProjectsTx,
  projectId: string,
  fieldId: string,
): Promise<FieldRow> => {
  if (!Value.Check(Uuid, fieldId)) throw fieldNotFound();
  const row = await transaction
    .selectFrom('project_fields')
    .select(FIELD_COLUMNS)
    .where('id', '=', fieldId)
    .where('project_id', '=', projectId)
    .forUpdate()
    .executeTakeFirst();
  if (row === undefined) throw fieldNotFound();
  return row;
};

/** A field that has options, locked for the write of one of them; a field of another kind has none to change. */
const optionFieldOf = async (
  transaction: ProjectsTx,
  projectId: string,
  fieldId: string,
): Promise<FieldRow> => {
  const field = await fieldOf(transaction, projectId, fieldId);
  if (!isOptionFieldKind(kindOf(field)))
    throw invalid('fieldId', 'Only a select or a multi-select field has options.');
  return field;
};

/** An option of the field, locked for its change; one of another field, or none, is not there. */
const optionOf = async (
  transaction: ProjectsTx,
  fieldId: string,
  optionId: string,
): Promise<OptionRow> => {
  if (!Value.Check(Uuid, optionId)) throw optionNotFound();
  const row = await transaction
    .selectFrom('project_field_options')
    .select(OPTION_COLUMNS)
    .where('id', '=', optionId)
    .where('field_id', '=', fieldId)
    .forUpdate()
    .executeTakeFirst();
  if (row === undefined) throw optionNotFound();
  return row;
};

/** The name as kept, and its key; a name whose key the table cannot hold is refused on `field`. */
const nameOf = (given: string, field = 'name'): { readonly name: string; readonly key: string } => {
  const name = savedViewName(given);
  const key = savedViewNameKey(name);
  if (key.length > FIELD_NAME_KEY_MAX)
    throw invalid(field, 'This name is too long once its letters are spelled out: shorten it.');
  return { name, key };
};

const fieldNameTaken = (): AppError =>
  new AppError({
    code: 'FIELD_NAME_TAKEN',
    message: 'Another field of this project is already called that.',
  });

const optionNameTaken = (): AppError =>
  new AppError({
    code: 'FIELD_OPTION_NAME_TAKEN',
    message: 'Another option of this field is already called that.',
  });

/** A name another field of the project holds is refused; `except` is the field being renamed. */
const requireFieldNameFree = async (
  transaction: ProjectsTx,
  projectId: string,
  key: string,
  except?: string,
): Promise<void> => {
  let holder = transaction
    .selectFrom('project_fields')
    .select('id')
    .where('project_id', '=', projectId)
    .where('name_key', '=', key);
  if (except !== undefined) holder = holder.where('id', '<>', except);
  if ((await holder.executeTakeFirst()) !== undefined) throw fieldNameTaken();
};

/** A name another option of the field holds is refused; `except` is the option being renamed. */
const requireOptionNameFree = async (
  transaction: ProjectsTx,
  fieldId: string,
  key: string,
  except?: string,
): Promise<void> => {
  let holder = transaction
    .selectFrom('project_field_options')
    .select('id')
    .where('field_id', '=', fieldId)
    .where('name_key', '=', key);
  if (except !== undefined) holder = holder.where('id', '<>', except);
  if ((await holder.executeTakeFirst()) !== undefined) throw optionNameTaken();
};

/** Room for one more field, counted under the project's row; answers the place after its last. */
const requireFieldRoom = async (transaction: ProjectsTx, projectId: string): Promise<number> => {
  const held = await transaction
    .selectFrom('project_fields')
    .select((builder) => [
      builder.fn.countAll<string>().as('count'),
      builder.fn.max<number | null>('position').as('last'),
    ])
    .where('project_id', '=', projectId)
    .executeTakeFirstOrThrow();
  if (Number(held.count) >= FIELDS_PER_PROJECT_MAX)
    throw new AppError({
      code: 'FIELDS_LIMIT',
      message: `A project holds at most ${String(FIELDS_PER_PROJECT_MAX)} fields; delete one first.`,
    });
  return held.last === null ? 0 : held.last + 1;
};

const optionsLimit = (): AppError =>
  new AppError({
    code: 'FIELD_OPTIONS_LIMIT',
    message: `A field holds at most ${String(FIELD_OPTIONS_MAX)} options; delete one first.`,
  });

/** Room for one more option, counted under the field's row; answers the place after its last. */
const requireOptionRoom = async (transaction: ProjectsTx, fieldId: string): Promise<number> => {
  const held = await transaction
    .selectFrom('project_field_options')
    .select((builder) => [
      builder.fn.countAll<string>().as('count'),
      builder.fn.max<number | null>('position').as('last'),
    ])
    .where('field_id', '=', fieldId)
    .executeTakeFirstOrThrow();
  if (Number(held.count) >= FIELD_OPTIONS_MAX) throw optionsLimit();
  return held.last === null ? 0 : held.last + 1;
};

/** A line of the trail of a field or an option: which, and its name before and after, empty for none. */
interface FieldsChange {
  readonly field: string;
  readonly option?: string;
  readonly from: string;
  readonly to: string;
}

/** What the trail says of fields and options changed by one request, in one statement whatever their number. */
const recordChanges = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  projectId: string,
  changes: readonly FieldsChange[],
): Promise<void> => {
  await recordAudits(
    transaction,
    clock,
    changes.map((change) => ({
      workspaceId: context.workspaceId,
      actorUserId: context.userId,
      action: 'project.fields_changed',
      targetType: 'project',
      targetId: projectId,
      metadata: { ...change },
    })),
  );
};

/** What the trail says of a field or an option: which, and its name before and after, empty for none. */
const record = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  projectId: string,
  subject: { readonly field: string; readonly option?: string },
  change: { readonly from: string; readonly to: string },
): Promise<void> => {
  await recordChanges(transaction, clock, context, projectId, [{ ...subject, ...change }]);
};

/** The options of the given fields, each field's in its order, in one statement. */
const optionsOf = async (
  transaction: ProjectsTx,
  fieldIds: readonly string[],
): Promise<ReadonlyMap<string, readonly OptionRow[]>> => {
  if (fieldIds.length === 0) return new Map();
  const rows = await transaction
    .selectFrom('project_field_options')
    .select(OPTION_COLUMNS)
    .where('field_id', 'in', fieldIds)
    .orderBy('field_id')
    .orderBy('position')
    .execute();
  const byField = new Map<string, OptionRow[]>();
  for (const row of rows) byField.set(row.field_id, [...(byField.get(row.field_id) ?? []), row]);
  return byField;
};

/** One field as it stands, with its options. */
const fieldAsItStands = async (transaction: ProjectsTx, row: FieldRow): Promise<ProjectField> =>
  toField(
    row,
    isOptionFieldKind(kindOf(row))
      ? ((await optionsOf(transaction, [row.id])).get(row.id) ?? [])
      : [],
  );

/** The project's fields in its order, each with its options in theirs: two statements, whatever their number. */
export const fieldsOfProject = async (
  transaction: ProjectsTx,
  projectId: string,
): Promise<readonly ProjectField[]> => {
  const rows = await transaction
    .selectFrom('project_fields')
    .select(FIELD_COLUMNS)
    .where('project_id', '=', projectId)
    .orderBy('position')
    .execute();
  const options = await optionsOf(
    transaction,
    rows.filter((row) => isOptionFieldKind(kindOf(row))).map((row) => row.id),
  );
  return rows.map((row) => toField(row, options.get(row.id) ?? []));
};

/** What a make answers: what it made or found, and whether this request made it (`201`) or the same id made it before (`200`). */
export interface Made<Thing> {
  readonly made: boolean;
  readonly value: Thing;
}

const idNamesAnother = (thing: 'field' | 'option'): AppError =>
  invalid('id', `This id names another ${thing}: make the ${thing} under a new id.`);

/**
 * The field a make's id made before in this project (a repeated request), or null when the id is free to this workspace. An id
 * another workspace made is read as no field, never as one: its row is not this workspace's to read, and the write below meets
 * it on the key and answers it as it answers any other taken id.
 */
const fieldMadeBefore = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  projectId: string,
  id: string,
): Promise<Made<ProjectField> | null> => {
  const existing = await transaction
    .selectFrom('project_fields')
    .select(FIELD_COLUMNS)
    .where('id', '=', id)
    .where('workspace_id', '=', context.workspaceId)
    .executeTakeFirst();
  if (existing === undefined) return null;
  if (existing.project_id !== projectId) throw idNamesAnother('field');
  return { value: await fieldAsItStands(transaction, existing), made: false };
};

/** The options a field is made with: each id and each name once among them, their names' keys within the table's bound. */
const firstOptionsOf = (
  input: CreateProjectFieldRequest,
): readonly {
  readonly id: string;
  readonly name: string;
  readonly key: string;
  readonly tone: StatusTone;
}[] => {
  const given = 'options' in input ? (input.options ?? []) : [];
  const options = given.map((option) => ({
    id: option.id,
    ...nameOf(option.name, 'options'),
    tone: option.tone ?? 'neutral',
  }));
  if (new Set(options.map((option) => option.id)).size !== options.length)
    throw invalid('options', 'Give each option its own id.');
  if (new Set(options.map((option) => option.key)).size !== options.length) throw optionNameTaken();
  return options;
};

/** A field made last in the project's order, with its first options when it has some, by the project's lead, an owner or an admin. */
export const createField = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  permissions: PermissionTable,
  projectId: string,
  input: CreateProjectFieldRequest,
): Promise<Made<ProjectField>> => {
  await holdProjectToSteer(transaction, context, permissions, projectId);
  const before = await fieldMadeBefore(transaction, context, projectId, input.id);
  if (before !== null) return before;
  const { name, key } = nameOf(input.name);
  const options = firstOptionsOf(input);
  await requireFieldNameFree(transaction, projectId, key);
  const position = await requireFieldRoom(transaction, projectId);
  const now = clock.now();
  const row = await transaction
    .insertInto('project_fields')
    .values({
      id: input.id,
      workspace_id: context.workspaceId,
      project_id: projectId,
      name,
      name_key: key,
      kind: input.kind,
      ...numberColumns('number' in input ? input.number : undefined),
      position,
      created_by: context.userId,
      created_at: now,
      updated_at: now,
    })
    // The same id made at this moment for another project, whose row this write does not hold: answered as above.
    .onConflict((conflict) => conflict.column('id').doNothing())
    .returning(FIELD_COLUMNS)
    .executeTakeFirst();
  if (row === undefined) {
    const raced = await fieldMadeBefore(transaction, context, projectId, input.id);
    if (raced === null) throw idNamesAnother('field');
    return raced;
  }
  const made =
    options.length === 0
      ? []
      : await transaction
          .insertInto('project_field_options')
          .values(
            options.map((option, at) => ({
              id: option.id,
              workspace_id: context.workspaceId,
              field_id: row.id,
              kind: input.kind,
              name: option.name,
              name_key: option.key,
              tone: option.tone,
              position: at,
              created_at: now,
              updated_at: now,
            })),
          )
          // An option id another field holds: the whole make is refused below, so nothing of it stays.
          .onConflict((conflict) => conflict.column('id').doNothing())
          .returning(OPTION_COLUMNS)
          .execute();
  if (made.length !== options.length)
    throw invalid('options', 'An option id names another option: make it under a new id.');
  // The field and each of its first options, as an option made later is recorded.
  await recordChanges(transaction, clock, context, projectId, [
    { field: row.id, from: '', to: row.name },
    ...made.map((option) => ({ field: row.id, option: option.id, from: '', to: option.name })),
  ]);
  return {
    value: toField(
      row,
      made.toSorted((a, b) => a.position - b.position),
    ),
    made: true,
  };
};

/** A field renamed, given a new look (a number's), or both. A kind never changes. */
export const updateField = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  permissions: PermissionTable,
  projectId: string,
  fieldId: string,
  input: UpdateProjectFieldRequest,
): Promise<ProjectField> => {
  await holdProjectToSteer(transaction, context, permissions, projectId);
  const field = await fieldOf(transaction, projectId, fieldId);
  if (input.number !== undefined && kindOf(field) !== 'number')
    throw invalid('number', 'Only a number field has a format.');
  const renamed = input.name === undefined ? null : nameOf(input.name);
  if (renamed !== null) await requireFieldNameFree(transaction, projectId, renamed.key, field.id);
  const name = renamed?.name ?? field.name;
  const look = input.number === undefined ? null : numberColumns(input.number);
  const sameLook =
    look === null ||
    (look.number_format === field.number_format &&
      look.currency === field.currency &&
      look.decimals === field.decimals);
  if (name === field.name && sameLook) return await fieldAsItStands(transaction, field);
  const row = await transaction
    .updateTable('project_fields')
    .set({
      name,
      ...(renamed === null ? {} : { name_key: renamed.key }),
      ...look,
      updated_at: clock.now(),
    })
    .where('id', '=', field.id)
    .returning(FIELD_COLUMNS)
    .executeTakeFirstOrThrow();
  if (row.name !== field.name)
    await record(
      transaction,
      clock,
      context,
      projectId,
      { field: row.id },
      { from: field.name, to: row.name },
    );
  return await fieldAsItStands(transaction, row);
};

/**
 * A field deleted, with its options, and taken off every item that held a value in it by the keys (`projects/0031`). Those items'
 * times stay: the field went, not a change somebody made to them; the snapshot's validator moves with the fields' own share.
 */
export const deleteField = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  permissions: PermissionTable,
  projectId: string,
  fieldId: string,
): Promise<void> => {
  await holdProjectToSteer(transaction, context, permissions, projectId);
  const field = await fieldOf(transaction, projectId, fieldId);
  await transaction.deleteFrom('project_fields').where('id', '=', field.id).execute();
  await record(
    transaction,
    clock,
    context,
    projectId,
    { field: field.id },
    { from: field.name, to: '' },
  );
};

/** Every row given, each once, is every row held: else a row was made or deleted since the order was read. */
const sameRows = (held: readonly { readonly id: string }[], ids: readonly string[]): boolean => {
  const given = new Set(ids);
  return held.length === given.size && held.every((row) => given.has(row.id));
};

/** One statement that gives each row named its place in `ids`; the places are checked unique at the commit, so two may swap. */
const placeInOrder = async (
  transaction: ProjectsTx,
  table: 'project_fields' | 'project_field_options',
  ids: readonly string[],
): Promise<void> => {
  const [first, ...rest] = ids;
  if (first === undefined) return;
  await transaction
    .updateTable(table)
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
};

/**
 * The project's fields in a new order, in one statement, by its lead or an owner or an admin. The list must be every field as it
 * stands, or the order was read before somebody made or deleted one (`409 FIELDS_CHANGED`).
 */
export const reorderFields = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  permissions: PermissionTable,
  projectId: string,
  input: ReorderProjectFieldsRequest,
): Promise<ProjectFields> => {
  await holdProjectToSteer(transaction, context, permissions, projectId);
  const held = await transaction
    .selectFrom('project_fields')
    .select('id')
    .where('project_id', '=', projectId)
    .forUpdate()
    .execute();
  if (!sameRows(held, input.ids))
    throw new AppError({
      code: 'FIELDS_CHANGED',
      message: 'Somebody made or deleted a field since you read them: read them again.',
    });
  // By id: the rows are this project's, locked above.
  await placeInOrder(transaction, 'project_fields', input.ids);
  return { projectId, fields: [...(await fieldsOfProject(transaction, projectId))] };
};

/**
 * The option a make's id made before in this field (a repeated request), or null when the id is free to this workspace; read
 * as `fieldMadeBefore` reads a field.
 */
const optionMadeBefore = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  fieldId: string,
  id: string,
): Promise<Made<ProjectFieldOption> | null> => {
  const existing = await transaction
    .selectFrom('project_field_options')
    .select(OPTION_COLUMNS)
    .where('id', '=', id)
    .where('workspace_id', '=', context.workspaceId)
    .executeTakeFirst();
  if (existing === undefined) return null;
  if (existing.field_id !== fieldId) throw idNamesAnother('option');
  return { value: toOption(existing), made: false };
};

/** An option made last in its field's order, under the project's row and the field's. */
export const createOption = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  permissions: PermissionTable,
  projectId: string,
  fieldId: string,
  input: CreateFieldOptionRequest,
): Promise<Made<ProjectFieldOption>> => {
  await holdProjectToSteer(transaction, context, permissions, projectId);
  const field = await optionFieldOf(transaction, projectId, fieldId);
  const before = await optionMadeBefore(transaction, context, field.id, input.id);
  if (before !== null) return before;
  const { name, key } = nameOf(input.name);
  await requireOptionNameFree(transaction, field.id, key);
  const position = await requireOptionRoom(transaction, field.id);
  const now = clock.now();
  const row = await transaction
    .insertInto('project_field_options')
    .values({
      id: input.id,
      workspace_id: context.workspaceId,
      field_id: field.id,
      kind: field.kind,
      name,
      name_key: key,
      tone: input.tone ?? 'neutral',
      position,
      created_at: now,
      updated_at: now,
    })
    .onConflict((conflict) => conflict.column('id').doNothing())
    .returning(OPTION_COLUMNS)
    .executeTakeFirst();
  if (row === undefined) {
    const raced = await optionMadeBefore(transaction, context, field.id, input.id);
    if (raced === null) throw idNamesAnother('option');
    return raced;
  }
  await record(
    transaction,
    clock,
    context,
    projectId,
    { field: field.id, option: row.id },
    { from: '', to: row.name },
  );
  return { value: toOption(row), made: true };
};

/** An option renamed, given a new tone, or both. */
export const updateOption = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  permissions: PermissionTable,
  projectId: string,
  fieldId: string,
  optionId: string,
  input: UpdateFieldOptionRequest,
): Promise<ProjectFieldOption> => {
  await holdProjectToSteer(transaction, context, permissions, projectId);
  const field = await optionFieldOf(transaction, projectId, fieldId);
  const option = await optionOf(transaction, field.id, optionId);
  const renamed = input.name === undefined ? null : nameOf(input.name);
  if (renamed !== null) await requireOptionNameFree(transaction, field.id, renamed.key, option.id);
  const name = renamed?.name ?? option.name;
  const tone = input.tone ?? option.tone;
  if (name === option.name && tone === option.tone) return toOption(option);
  const row = await transaction
    .updateTable('project_field_options')
    .set({
      name,
      ...(renamed === null ? {} : { name_key: renamed.key }),
      tone,
      updated_at: clock.now(),
    })
    .where('id', '=', option.id)
    .returning(OPTION_COLUMNS)
    .executeTakeFirstOrThrow();
  if (row.name !== option.name)
    await record(
      transaction,
      clock,
      context,
      projectId,
      { field: field.id, option: row.id },
      { from: option.name, to: row.name },
    );
  return toOption(row);
};

/** An option deleted, and taken off every item that ticked it by its key; their times stay, as for a field's delete. */
export const deleteOption = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  permissions: PermissionTable,
  projectId: string,
  fieldId: string,
  optionId: string,
): Promise<void> => {
  await holdProjectToSteer(transaction, context, permissions, projectId);
  const field = await optionFieldOf(transaction, projectId, fieldId);
  const option = await optionOf(transaction, field.id, optionId);
  await transaction.deleteFrom('project_field_options').where('id', '=', option.id).execute();
  await record(
    transaction,
    clock,
    context,
    projectId,
    { field: field.id, option: option.id },
    { from: option.name, to: '' },
  );
};

/**
 * A field's options in a new order, in one statement; the list must be every option as it stands (`409 FIELD_OPTIONS_CHANGED`).
 * Answers the field as it now stands.
 */
export const reorderOptions = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  permissions: PermissionTable,
  projectId: string,
  fieldId: string,
  input: ReorderFieldOptionsRequest,
): Promise<ProjectField> => {
  await holdProjectToSteer(transaction, context, permissions, projectId);
  const field = await optionFieldOf(transaction, projectId, fieldId);
  const held = await transaction
    .selectFrom('project_field_options')
    .select('id')
    .where('field_id', '=', field.id)
    .forUpdate()
    .execute();
  if (!sameRows(held, input.ids))
    throw new AppError({
      code: 'FIELD_OPTIONS_CHANGED',
      message: 'Somebody made or deleted an option since you read them: read them again.',
    });
  await placeInOrder(transaction, 'project_field_options', input.ids);
  return await fieldAsItStands(transaction, field);
};
