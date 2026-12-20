/**
 * The values an item holds in its project's own fields (D-457): given on the item's change, only the fields named, and checked
 * there against each field as it stands. A change of a value is a change of the item (`work-items.ts`): its time and author of
 * change move, so a guarded change made against an older reading is refused; a value given as it already is changes nothing.
 *
 * - **Where they live.** A text, a URL, an e-mail, a number, a day, a person or a tick is one row of `work_item_field_values`; a
 *   select's or a multi-select's options are rows of `work_item_field_choices`, in order. No row is no value (`projects/0031`).
 * - **Locks** (`lock-order.ts`). A person a value names is checked as an assignee is (`isAssignable`), at level 0 before anything
 *   else, from a lockless read of the named fields' kinds (a kind never changes). After the item, the fields and the options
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
 * The persons a change names in person fields, from a lockless read of the named fields' kinds: what is checked at level 0, as
 * an assignee is, before any row is held. A field not found here is left to `requireFieldValues`, which refuses it, or reads it as
 * a field made since and refuses a person in it as unchecked.
 */
export const peopleNamedIn = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  given: GivenFieldValues | undefined,
): Promise<readonly string[]> => {
  // Too many values are refused before any field is read or any person checked (each check takes an advisory lock).
  if (Object.keys(given ?? {}).length > FIELDS_PER_PROJECT_MAX)
    throw invalid('fieldValues', `Give at most ${String(FIELDS_PER_PROJECT_MAX)} values at once.`);
  const ids = Object.keys(given ?? {}).filter((id) => Value.Check(Uuid, id));
  if (given === undefined || ids.length === 0) return [];
  const persons = await transaction
    .selectFrom('project_fields')
    .select('id')
    .where('id', 'in', ids)
    .where('workspace_id', '=', context.workspaceId)
    .where('kind', '=', 'person')
    .execute();
  // Only an id is asked after: anything else is no person, and is refused as one when the values are checked.
  return persons.flatMap((field) => {
    const value = given[field.id];
    return typeof value === 'string' && Value.Check(Uuid, value) ? [value] : [];
  });
};

/** The values an item holds, by field id, each as the contract answers it: two statements by the item's key. */
export const fieldValuesOf = async (
  transaction: ProjectsTx,
  itemId: string,
): Promise<ItemFieldValues> => {
  const values = await transaction
    .selectFrom('work_item_field_values')
    .select(['field_id', 'kind', 'text_value', 'number_value', 'date_value', 'user_id'])
    .where('work_item_id', '=', itemId)
    .execute();
  const choices = await transaction
    .selectFrom('work_item_field_choices')
    .select(['field_id', 'kind', 'option_id'])
    .where('work_item_id', '=', itemId)
    .orderBy('field_id')
    .orderBy('position')
    .execute();
  const held: Record<string, FieldValue> = {};
  for (const row of values) {
    const value = storedValue(row);
    if (value !== null) held[row.field_id] = value;
  }
  for (const row of choices) {
    const before = held[row.field_id];
    held[row.field_id] =
      row.kind === 'select'
        ? row.option_id
        : [...(Array.isArray(before) ? before : []), row.option_id];
  }
  return held;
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
 * kind takes, each option one of its field, each person one checked at level 0; else `400` on `fieldValues`. An item in no project
 * holds none. Answers the writes, the values kept as they will be stored.
 */
export const requireFieldValues = async (
  transaction: ProjectsTx,
  projectId: string | null,
  given: GivenFieldValues,
  checkedPeople: ReadonlySet<string>,
): Promise<readonly FieldWrite[]> => {
  const ids = Object.keys(given);
  if (ids.length === 0) return [];
  if (ids.length > FIELDS_PER_PROJECT_MAX)
    throw invalid('fieldValues', `Give at most ${String(FIELDS_PER_PROJECT_MAX)} values at once.`);
  if (projectId === null)
    throw invalid(
      'fieldValues',
      'An item in no project holds no values: put it in a project first.',
    );
  const fields = await transaction
    .selectFrom('project_fields')
    .select(['id', 'kind'])
    .where('project_id', '=', projectId)
    .where('id', 'in', ids)
    .forKeyShare()
    .execute();
  if (fields.length !== ids.length)
    throw invalid('fieldValues', 'Choose fields of the item’s project.');
  const writes = fields.map((field): FieldWrite => {
    const kind = asKind(field.kind);
    const value = keptValue(kind, given[field.id] ?? null);
    if (kind === 'person' && typeof value === 'string' && !checkedPeople.has(value))
      throw invalid('fieldValues', 'Choose a current member of this workspace.');
    return { fieldId: field.id, kind, value };
  });
  await requireOptionsOf(transaction, writes);
  return writes;
};

/** The options a value names, as an id or a list of them; none for any other kind. */
const optionIdsOf = (write: FieldWrite): readonly string[] => {
  if (!isOptionFieldKind(write.kind) || write.value === null) return [];
  if (Array.isArray(write.value)) return write.value;
  return typeof write.value === 'string' ? [write.value] : [];
};

/** Every option named is one of its field's, held for key share: an option of another field, or a deleted one, is refused. */
const requireOptionsOf = async (
  transaction: ProjectsTx,
  writes: readonly FieldWrite[],
): Promise<void> => {
  const named = writes.flatMap((write) =>
    optionIdsOf(write).map((optionId) => ({ optionId, fieldId: write.fieldId })),
  );
  if (named.length === 0) return;
  const found = await transaction
    .selectFrom('project_field_options')
    .select(['id', 'field_id'])
    .where(
      'id',
      'in',
      named.map((each) => each.optionId),
    )
    // Only the written fields' options are held: an id of another field, project or workspace is refused below, never locked.
    .where(
      'field_id',
      'in',
      writes.map((write) => write.fieldId),
    )
    .forKeyShare()
    .execute();
  const fieldOfOption = new Map(found.map((row) => [row.id, row.field_id] as const));
  if (named.some((each) => fieldOfOption.get(each.optionId) !== each.fieldId))
    throw invalid('fieldValues', 'Choose options of the field.');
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

/**
 * Takes the item's values off: every one before a move out of its project (`fieldIds` absent), whose fields its rows may then no
 * longer name; else those of the fields named, before their new values are put on.
 */
export const takeValuesOff = async (
  transaction: ProjectsTx,
  itemId: string,
  fieldIds?: readonly string[],
): Promise<void> => {
  if (fieldIds?.length === 0) return;
  let values = transaction.deleteFrom('work_item_field_values').where('work_item_id', '=', itemId);
  let choices = transaction
    .deleteFrom('work_item_field_choices')
    .where('work_item_id', '=', itemId);
  if (fieldIds !== undefined) {
    values = values.where('field_id', 'in', fieldIds);
    choices = choices.where('field_id', 'in', fieldIds);
  }
  await values.execute();
  await choices.execute();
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

/** Puts the values on the item, after `takeValuesOff`: one statement for the single values and one for the options, at most. */
export const putValuesOn = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  item: { readonly id: string; readonly project_id: string | null },
  writes: readonly FieldWrite[],
): Promise<void> => {
  const projectId = item.project_id;
  const kept = writes.filter((write) => write.value !== null);
  if (kept.length === 0 || projectId === null) return;
  const owner = { workspace_id: context.workspaceId, project_id: projectId, work_item_id: item.id };
  const single = kept.filter((write) => !isOptionFieldKind(write.kind));
  if (single.length > 0)
    await transaction
      .insertInto('work_item_field_values')
      .values(
        single.map((write) => ({
          ...owner,
          field_id: write.fieldId,
          kind: write.kind,
          ...valueColumns(write),
        })),
      )
      .execute();
  const choices = kept.flatMap((write) =>
    optionIdsOf(write).map((optionId, position) => ({
      ...owner,
      field_id: write.fieldId,
      kind: write.kind,
      option_id: optionId,
      position,
    })),
  );
  if (choices.length > 0)
    await transaction.insertInto('work_item_field_choices').values(choices).execute();
};
