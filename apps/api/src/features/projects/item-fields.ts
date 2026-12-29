/**
 * The values an item holds in its project's own fields (D-457): given on the item's change, only the fields named, and checked
 * there against each field as it stands. A change of a value is a change of the item (`work-items.ts`): its time and author of
 * change move, so a guarded change made against an older reading is refused; a value given as it already is changes nothing.
 *
 * - **Where they live.** A text, a URL, an e-mail, a number, a day, a person or a tick is one row of `work_item_field_values`; a
 *   select's or a multi-select's options are rows of `work_item_field_choices`, in order. No row is no value (`projects/0031`).
 * - **Locks** (`lock-order.ts`). A person a value names is checked as an assignee is (`isAssignable`), at level 1 before anything
 *   but the workspace, from a lockless read of the named fields' kinds (a kind never changes). After the item, the fields and the options
 *   named are held for key share (level 4), so a field or an option deleted meanwhile waits for the change, or is gone before it
 *   reads and the change is refused.
 * - **A move** to another project, or out of every one, takes the item's values off before the row moves: they name the item by
 *   the project it is in, so the database refuses the move otherwise.
 */
import { Value } from '@sinclair/typebox/value';
import {
  FIELDS_PER_PROJECT_MAX,
  Uuid,
  clearsField,
  fieldValueFits,
  isOptionFieldKind,
  type FieldKind,
  type FieldValue,
  type FieldValueInput,
  type ItemFieldValues,
} from '@purlay/types';
import type { WorkspaceContext } from '../../platform/tenancy';
import { dayOf } from './dates';
import { invalid } from './item-row';
import type { ProjectsTx } from './schema';

/** A change's values as the contract took them: by field id, only the fields named. */
export type GivenFieldValues = Readonly<Record<string, FieldValueInput>>;

/** One value a change writes: its field and the field's kind, and the value as it is kept, or `null` for none. */
export interface FieldWrite {
  readonly fieldId: string;
  readonly kind: FieldKind;
  readonly value: FieldValue | null;
}

/** What each kind's value is, said on `fieldValues` when one is not. */
const KIND_WORDS: Readonly<Record<FieldKind, string>> = {
  text: 'one line of text, 1 to 200 characters',
  number: 'a number of at most 11 digits before the point and 4 after',
  date: 'a day that exists, YYYY-MM-DD',
  select: 'the id of one option of the field',
  multi_select: 'the ids of options of the field, each once',
  person: 'the id of a current member of this workspace',
  checkbox: 'true or false',
  url: 'an http or https address of at most 500 characters',
  email: 'an e-mail address of at most 254 characters',
};

const notOfKind = (kind: FieldKind): never => {
  throw invalid('fieldValues', `This field takes ${KIND_WORDS[kind]}.`);
};

/** A kind the tables' checks hold to the contract's (`projects/0031`). */
const asKind = (kind: string): FieldKind => kind as FieldKind;

/**
 * The persons a change names in person fields, from a lockless read of the named fields' kinds: what is checked at level 1, as
 * an assignee is, before any row but the workspace's is held. A field not found here is left to `requireFieldValues`, which refuses it, or reads it as
 * a field made since and refuses a person in it as unchecked.
 */
export const peopleNamedIn = async (
  transaction: ProjectsTx,
  context: Pick<WorkspaceContext, 'workspaceId'>,
  ...changes: readonly (GivenFieldValues | undefined)[]
): Promise<readonly string[]> => {
  const all = changes.filter((given) => given !== undefined);
  // Too many values are refused before any field is read or any person checked (each check takes an advisory lock).
  if (all.some((given) => Object.keys(given).length > FIELDS_PER_PROJECT_MAX))
    throw invalid('fieldValues', `Give at most ${String(FIELDS_PER_PROJECT_MAX)} values at once.`);
  const ids = [...new Set(all.flatMap(Object.keys))].filter((id) => Value.Check(Uuid, id));
  if (ids.length === 0) return [];
  const persons = await transaction
    .selectFrom('project_fields')
    .select('id')
    .where('id', 'in', ids)
    .where('workspace_id', '=', context.workspaceId)
    .where('kind', '=', 'person')
    .execute();
  // Only an id is asked after: anything else is no person, and is refused as one when the values are checked.
  return persons.flatMap((field) =>
    all.flatMap((given) => {
      const value = given[field.id];
      return typeof value === 'string' && Value.Check(Uuid, value) ? [value] : [];
    }),
  );
};

/** The values an item holds, by field id, each as the contract answers it: two statements by the item's key. */
export const fieldValuesOf = async (
  transaction: ProjectsTx,
  itemId: string,
): Promise<ItemFieldValues> => (await valuesHeldBy(transaction, [itemId])).get(itemId) ?? {};

/** The values each of these items holds, as `fieldValuesOf` answers one's: two statements for all; one that holds none is not answered. */
export const valuesHeldBy = async (
  transaction: ProjectsTx,
  itemIds: readonly string[],
): Promise<ReadonlyMap<string, ItemFieldValues>> => {
  if (itemIds.length === 0) return new Map();
  const values = await transaction
    .selectFrom('work_item_field_values')
    .select([
      'work_item_id',
      'field_id',
      'kind',
      'text_value',
      'number_value',
      'date_value',
      'user_id',
    ])
    .where('work_item_id', 'in', itemIds)
    .execute();
  const choices = await transaction
    .selectFrom('work_item_field_choices')
    .select(['work_item_id', 'field_id', 'kind', 'option_id'])
    .where('work_item_id', 'in', itemIds)
    .orderBy('field_id')
    .orderBy('position')
    .execute();
  const all = new Map<string, Record<string, FieldValue>>();
  const heldBy = (itemId: string): Record<string, FieldValue> => {
    const held = all.get(itemId) ?? {};
    all.set(itemId, held);
    return held;
  };
  for (const row of values) {
    const value = storedValue(row);
    if (value !== null) heldBy(row.work_item_id)[row.field_id] = value;
  }
  for (const row of choices) {
    const held = heldBy(row.work_item_id);
    const before = held[row.field_id];
    held[row.field_id] =
      row.kind === 'select'
        ? row.option_id
        : [...(Array.isArray(before) ? before : []), row.option_id];
  }
  return all;
};

/**
 * A row of `work_item_field_values` as the contract answers it, an item's and the snapshot's alike: the column its kind fills, a
 * number as a JSON number and a day as its text.
 */
export const storedValue = (row: {
  readonly kind: string;
  readonly text_value: string | null;
  readonly number_value: string | null;
  readonly date_value: Date | null;
  readonly user_id: string | null;
}): string | number | true | null => {
  switch (asKind(row.kind)) {
    case 'number':
      // NUMERIC comes back as text with its four decimals ("1250.5000"): a JSON number carries it back as it was sent.
      return row.number_value === null ? null : Number(row.number_value);
    case 'date':
      return dayOf(row.date_value);
    case 'person':
      return row.user_id;
    case 'checkbox':
      return true;
    case 'text':
    case 'url':
    case 'email':
      return row.text_value;
    // Options are rows of their own (`work_item_field_choices`); the table's check keeps these kinds out of this one.
    case 'select':
    case 'multi_select':
      return null;
  }
};

/** A value as it is kept: a text's edges trimmed, as a title's are; everything else as given. */
const keptValue = (kind: FieldKind, value: FieldValueInput): FieldValue | null => {
  if (clearsField(kind, value)) return null;
  if (!fieldValueFits(kind, value) || value === null || value === false) return notOfKind(kind);
  return kind === 'text' && typeof value === 'string' ? value.trim() : value;
};

/**
 * Checks the values a change gives against the project the item will be in, and holds the fields and options they name for key
 * share (`lock-order.ts`, level 4) so none is deleted before the change commits. Each a field of that project, each value one its
 * kind takes, each option one of its field, each person one checked at level 1; else `400` on `fieldValues`. An item in no project
 * holds none. Answers the writes, the values kept as they will be stored.
 */
export const requireFieldValues = async (
  transaction: ProjectsTx,
  projectId: string | null,
  given: GivenFieldValues,
  checkedPeople: ReadonlySet<string>,
): Promise<readonly FieldWrite[]> =>
  fieldWritesOf(
    projectId === null
      ? NO_FIELDS_HELD
      : await holdFields(transaction, [projectId], [given], checkedPeople),
    projectId,
    given,
  );

/** The fields and the options changes name, as they were held, and the people checked at level 1. */
export interface FieldsHeld {
  readonly fields: ReadonlyMap<string, { readonly projectId: string; readonly kind: FieldKind }>;
  /** The field of each option. */
  readonly options: ReadonlyMap<string, string>;
  readonly people: ReadonlySet<string>;
}

const NO_FIELDS_HELD: FieldsHeld = {
  fields: new Map(),
  options: new Map(),
  people: new Set(),
};

/**
 * Holds what changes of items of these projects name, for key share by id: the fields of those projects, then the options of those
 * fields. An id of another project or workspace is not answered, and never locked.
 */
export const holdFields = async (
  transaction: ProjectsTx,
  projectIds: readonly string[],
  changes: readonly GivenFieldValues[],
  people: ReadonlySet<string>,
): Promise<FieldsHeld> => {
  const ids = [...new Set(changes.flatMap(Object.keys))].filter((id) => Value.Check(Uuid, id));
  if (projectIds.length === 0 || ids.length === 0) return { ...NO_FIELDS_HELD, people };
  const found = await transaction
    .selectFrom('project_fields')
    .select(['id', 'project_id', 'kind'])
    .where('project_id', 'in', projectIds)
    .where('id', 'in', ids)
    .orderBy('id')
    .forKeyShare()
    .execute();
  const fields = new Map(
    found.map((row) => [row.id, { projectId: row.project_id, kind: asKind(row.kind) }] as const),
  );
  const named = changes.flatMap((given) =>
    Object.entries(given).flatMap(([id, value]) => {
      const kind = fields.get(id)?.kind;
      return kind !== undefined && isOptionFieldKind(kind) ? [value].flat() : [];
    }),
  );
  const optionIds = [...new Set(named)].filter((id): id is string => Value.Check(Uuid, id));
  if (optionIds.length === 0) return { fields, options: new Map(), people };
  const options = await transaction
    .selectFrom('project_field_options')
    .select(['id', 'field_id'])
    .where('id', 'in', optionIds)
    .where('field_id', 'in', [...fields.keys()])
    .orderBy('id')
    .forKeyShare()
    .execute();
  return { fields, options: new Map(options.map((row) => [row.id, row.field_id])), people };
};

/** The rule of `requireFieldValues`, on what was held. */
export const fieldWritesOf = (
  held: FieldsHeld,
  projectId: string | null,
  given: GivenFieldValues,
): readonly FieldWrite[] => {
  const ids = Object.keys(given);
  if (ids.length === 0) return [];
  if (ids.length > FIELDS_PER_PROJECT_MAX)
    throw invalid('fieldValues', `Give at most ${String(FIELDS_PER_PROJECT_MAX)} values at once.`);
  if (projectId === null)
    throw invalid(
      'fieldValues',
      'An item in no project holds no values: put it in a project first.',
    );
  if (ids.some((id) => held.fields.get(id)?.projectId !== projectId))
    throw invalid('fieldValues', 'Choose fields of the item’s project.');
  const writes = [...held.fields].flatMap(([fieldId, { kind }]): FieldWrite[] => {
    if (!Object.hasOwn(given, fieldId)) return [];
    const value = keptValue(kind, given[fieldId] ?? null);
    if (kind === 'person' && typeof value === 'string' && !held.people.has(value))
      throw invalid('fieldValues', 'Choose a current member of this workspace.');
    return [{ fieldId, kind, value }];
  });
  // Every option named is one of its field's: an option of another field, or a deleted one, is refused.
  if (
    writes.some((write) => optionIdsOf(write).some((id) => held.options.get(id) !== write.fieldId))
  )
    throw invalid('fieldValues', 'Choose options of the field.');
  return writes;
};

/** The options a value names, as an id or a list of them; none for any other kind. */
const optionIdsOf = (write: FieldWrite): readonly string[] => {
  if (!isOptionFieldKind(write.kind) || write.value === null) return [];
  if (Array.isArray(write.value)) return write.value;
  return typeof write.value === 'string' ? [write.value] : [];
};

/** Whether a value written is the value held: numbers compared as numbers, options in their order. */
const sameValue = (held: FieldValue | undefined, written: FieldValue | null): boolean => {
  if (held === undefined || written === null) return held === undefined && written === null;
  if (Array.isArray(held) || Array.isArray(written))
    return (
      Array.isArray(held) &&
      Array.isArray(written) &&
      held.length === written.length &&
      held.every((id, at) => id === written[at])
    );
  return held === written;
};

/** The writes that change what the item holds; a value given as it is, or a clear of none, is none. */
export const changedValues = (
  held: ItemFieldValues,
  writes: readonly FieldWrite[],
): readonly FieldWrite[] => writes.filter((write) => !sameValue(held[write.fieldId], write.value));

/** What an item holds after the writes: the values it held (none after a move), each written one replaced or cleared. */
export const valuesAfter = (
  held: ItemFieldValues,
  writes: readonly FieldWrite[],
): ItemFieldValues => {
  const after = new Map(Object.entries(held));
  for (const write of writes) {
    if (write.value === null) after.delete(write.fieldId);
    else after.set(write.fieldId, write.value);
  }
  return Object.fromEntries(after);
};

/** Takes every value off the item: before a move out of its project, whose fields its rows may then no longer name. */
export const takeEveryValueOff = async (transaction: ProjectsTx, itemId: string): Promise<void> => {
  await transaction
    .deleteFrom('work_item_field_values')
    .where('work_item_id', '=', itemId)
    .execute();
  await transaction
    .deleteFrom('work_item_field_choices')
    .where('work_item_id', '=', itemId)
    .execute();
};

/** An item and the values a change writes of it. */
interface Valued {
  readonly id: string;
  readonly writes: readonly FieldWrite[];
}

/** Takes off the items the values of the fields written, before their new values are put on: two statements for all. */
export const takeValuesOff = async (
  transaction: ProjectsTx,
  items: readonly Valued[],
): Promise<void> => {
  const written = items.flatMap(({ id, writes }) => writes.map(({ fieldId }) => [id, fieldId]));
  if (written.length === 0) return;
  await transaction
    .deleteFrom('work_item_field_values')
    .where((where) =>
      where(
        where.refTuple('work_item_id', 'field_id'),
        'in',
        written.map(([id = '', fieldId = '']) => where.tuple(id, fieldId)),
      ),
    )
    .execute();
  await transaction
    .deleteFrom('work_item_field_choices')
    .where((where) =>
      where(
        where.refTuple('work_item_id', 'field_id'),
        'in',
        written.map(([id = '', fieldId = '']) => where.tuple(id, fieldId)),
      ),
    )
    .execute();
};

/** The column a value of each single-value kind fills; the others stay empty (the table's check, `projects/0031`). */
const valueColumns = (
  write: FieldWrite,
): {
  text_value: string | null;
  number_value: number | null;
  date_value: string | null;
  user_id: string | null;
} => {
  const value = write.value;
  return {
    text_value:
      (write.kind === 'text' || write.kind === 'url' || write.kind === 'email') &&
      typeof value === 'string'
        ? value
        : null,
    number_value: write.kind === 'number' && typeof value === 'number' ? value : null,
    // A day is written as its text, the same day in every time zone, as an item's due day is (`dates.ts`).
    date_value: write.kind === 'date' && typeof value === 'string' ? value : null,
    user_id: write.kind === 'person' && typeof value === 'string' ? value : null,
  };
};

/** How many options one statement writes at most: seven values a row, under the database's limit on parameters. */
const CHOICES_PER_STATEMENT = 5_000;

/** Puts the values on the items, after `takeValuesOff`: one statement for the single values and one for the options (`CHOICES_PER_STATEMENT`). */
export const putValuesOn = async (
  transaction: ProjectsTx,
  context: Pick<WorkspaceContext, 'workspaceId'>,
  items: readonly (Valued & { readonly project_id: string | null })[],
): Promise<void> => {
  const kept = items.flatMap(({ id, project_id: projectId, writes }) =>
    projectId === null
      ? []
      : writes
          .filter((write) => write.value !== null)
          .map((write) => ({
            write,
            row: {
              workspace_id: context.workspaceId,
              project_id: projectId,
              work_item_id: id,
              field_id: write.fieldId,
              kind: write.kind,
            },
          })),
  );
  const single = kept.filter(({ write }) => !isOptionFieldKind(write.kind));
  if (single.length > 0)
    await transaction
      .insertInto('work_item_field_values')
      .values(single.map(({ write, row }) => ({ ...row, ...valueColumns(write) })))
      .execute();
  const choices = kept.flatMap(({ write, row }) =>
    optionIdsOf(write).map((optionId, position) => ({ ...row, option_id: optionId, position })),
  );
  for (let from = 0; from < choices.length; from += CHOICES_PER_STATEMENT)
    await transaction
      .insertInto('work_item_field_choices')
      .values(choices.slice(from, from + CHOICES_PER_STATEMENT))
      .execute();
};
