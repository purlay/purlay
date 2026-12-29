/**
 * An item's values in its project's fields, between the two shapes they travel in (D-457 point 7): the API's, keyed by field id,
 * an option by its id; and the snapshot's compact one an item's row keeps, keyed by its field's place in the snapshot's `fields`,
 * an option by its place among its field's options. Pure: the held snapshot (`project-store.ts`), a cell's save and the panel
 * read it alike.
 */
import type {
  FieldValue,
  FieldValueInput,
  ProjectField,
  ProjectSnapshot,
  SnapshotFieldValue,
  SnapshotItem,
} from '@purlay/types';
import { sameValue } from '../same-value';

/** An item's values as its row keeps them: by its field's place (`"0"` the first). */
export type RowValues = NonNullable<SnapshotItem['values']>;

/** The key a field's value is kept under in a row: its place among the snapshot's fields. */
export const placeKey = (place: number): string => String(place);

/** A value as the snapshot keeps it, from the API's; `null` where it names an option the field does not hold (made since). */
export const compactOf = (field: ProjectField, value: FieldValue): SnapshotFieldValue | null => {
  if (field.kind === 'select') {
    const at =
      typeof value === 'string' ? field.options.findIndex((each) => each.id === value) : -1;
    return at < 0 ? null : at;
  }
  if (field.kind === 'multi_select') {
    if (!Array.isArray(value)) return null;
    const places = value.map((id) => field.options.findIndex((each) => each.id === id));
    return places.includes(-1) ? null : places;
  }
  // Only a multi-select's value is a list: any other kind holding one is no value of its own.
  return Array.isArray(value) ? null : value;
};

/**
 * A row's value as the API writes it (an option by its id), for a request: `null` for none, and for a value of the wrong shape
 * or an option the field no longer holds, which no request should carry.
 */
export const inputOf = (
  field: ProjectField,
  compact: SnapshotFieldValue | undefined,
): FieldValueInput => {
  if (compact === undefined) return null;
  if (field.kind === 'select')
    return typeof compact === 'number' ? (field.options[compact]?.id ?? null) : null;
  if (field.kind === 'multi_select') {
    if (!Array.isArray(compact)) return null;
    const ids = compact.flatMap((at) => {
      const option = field.options[at];
      return option === undefined ? [] : [option.id];
    });
    return ids.length === 0 ? null : ids;
  }
  return Array.isArray(compact) ? null : compact;
};

/**
 * An answer's values (by field id, the API's) as a row keeps them. `unknown` says one names a field or an option the held fields
 * do not hold, made since the snapshot was read: the snapshot is to be read again, and the row's own kept meanwhile.
 */
export const rowValuesOf = (
  fields: readonly ProjectField[],
  answered: Readonly<Record<string, FieldValue>>,
): { readonly values: RowValues; readonly unknown: boolean } => {
  const places = new Map(fields.map((field, at) => [field.id, at] as const));
  const values: Record<string, SnapshotFieldValue> = {};
  let unknown = false;
  for (const [fieldId, value] of Object.entries(answered)) {
    const place = places.get(fieldId);
    const field = place === undefined ? undefined : fields[place];
    const compact = field === undefined ? null : compactOf(field, value);
    if (place === undefined || compact === null) unknown = true;
    else values[placeKey(place)] = compact;
  }
  return { values, unknown };
};

/** One row's values under `fields`, read from `held`'s places by the ids; the row itself where no value moves. */
const rowUnder = (
  row: SnapshotItem,
  held: readonly ProjectField[],
  fields: readonly ProjectField[],
  places: ReadonlyMap<string, number>,
): SnapshotItem => {
  if (row.values === undefined) return row;
  const values: Record<string, SnapshotFieldValue> = {};
  let same = true;
  for (const [key, compact] of Object.entries(row.values)) {
    const old = held[Number(key)];
    const place = old === undefined ? undefined : places.get(old.id);
    const field = place === undefined ? undefined : fields[place];
    const value = old === undefined ? null : inputOf(old, compact);
    const kept =
      value === null || value === false || field === undefined ? null : compactOf(field, value);
    const at = place === undefined ? key : placeKey(place);
    if (kept !== null) values[at] = kept;
    same &&= at === key && kept !== null && sameValue(kept, compact);
  }
  return same ? row : withRowValues(row, values);
};

/**
 * A snapshot under its fields as they now stand (D-514): every value found by its field's and its option's id and kept at
 * their new places, one of a field or an option no longer there left out. The server has changed no item's value.
 */
export const underFields = (
  snapshot: ProjectSnapshot,
  fields: readonly ProjectField[],
): ProjectSnapshot => {
  const held = snapshot.fields ?? [];
  const places = new Map(fields.map((field, at) => [field.id, at] as const));
  const items = snapshot.items.map((row) => rowUnder(row, held, fields, places));
  return {
    ...snapshot,
    fields: [...fields],
    items: items.every((row, at) => row === snapshot.items[at]) ? snapshot.items : items,
  };
};

/** A row holding `values`: none is no `values` at all, as the snapshot sends a row that holds none. */
export const withRowValues = (row: SnapshotItem, values: RowValues | undefined): SnapshotItem => {
  if (values !== undefined && Object.keys(values).length > 0) return { ...row, values };
  if (row.values === undefined) return row;
  const rest = { ...row };
  delete rest.values;
  return rest;
};

/** A row's values with one field's set (`null` clears it): a new record, the row's left as it was. */
const valuesWith = (
  values: RowValues | undefined,
  key: string,
  value: SnapshotFieldValue | null,
): RowValues => {
  const rest = Object.fromEntries(Object.entries(values ?? {}).filter(([held]) => held !== key));
  return value === null ? rest : { ...rest, [key]: value };
};

/**
 * The values a change shows, by place: only the fields it sets, `null` for one it clears. A change of one field is never laid
 * over a row as the whole record, so another person's value of another field, written meanwhile, is never put back by it.
 */
export type ValuesPatch = Readonly<Record<string, SnapshotFieldValue | null>>;

/** What a change shows on a row: the item's own fields it sets, and the values of the fields it sets (`ValuesPatch`). */
export type ShownFields = Partial<Omit<SnapshotItem, 'values'>> & {
  readonly values?: ValuesPatch;
};

/** A row with what a change shows laid over it: its own fields replaced, its values only where the change sets them. */
export const withShown = (row: SnapshotItem, shown: ShownFields): SnapshotItem => {
  const { values: patch, ...own } = shown;
  const laid = { ...row, ...own };
  if (patch === undefined) return laid;
  let values = row.values;
  for (const [key, value] of Object.entries(patch)) values = valuesWith(values, key, value);
  return withRowValues(laid, values);
};

/**
 * One field's value as a change names what it set or what another person changed (`values.0` the first field's), beside an item's
 * own fields (`dueOn`): so a conflict is about the one field both changed, never about every value of the item.
 */
export type ValueField = `values.${string}`;
export const valueField = (key: string): ValueField => `values.${key}`;
export const isValueField = (field: string): field is ValueField => field.startsWith('values.');
/** The place a value's field holds, read from its name; -1 for a name of no value. */
export const placeOfValueField = (field: string): number =>
  isValueField(field) ? Number(field.slice('values.'.length)) : -1;

/** The fields whose values differ between two rows, by place. */
export const valuesChanged = (a: SnapshotItem, b: SnapshotItem): readonly ValueField[] =>
  [...new Set([...Object.keys(a.values ?? {}), ...Object.keys(b.values ?? {})])]
    .filter((key) => !sameValue(a.values?.[key], b.values?.[key]))
    .toSorted((x, y) => Number(x) - Number(y))
    .map(valueField);

/** The places a change's values set whose value a row holds otherwise: none where it holds all of them. */
export const valuesMissing = (row: SnapshotItem, patch: ValuesPatch): readonly string[] =>
  Object.entries(patch)
    .filter(([key, value]) => !sameValue(row.values?.[key], value ?? undefined))
    .map(([key]) => key);
