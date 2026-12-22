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
  SnapshotFieldValue,
  SnapshotItem,
} from '@purlay/types';

/** An item's values as its row keeps them: by its field's place (`"0"` the first). */
export type RowValues = NonNullable<SnapshotItem['values']>;

/** The key a field's value is kept under in a row: its place among the snapshot's fields. */
export const placeKey = (place: number): string => String(place);

/** A value as the snapshot keeps it, from the API's; `null` where it names an option the field does not hold (made since). */
export const compactOf = (field: ProjectField, value: FieldValue): SnapshotFieldValue | null => {
  if (field.kind === 'select') {
    const at = typeof value === 'string' ? field.options.findIndex((each) => each.id === value) : -1;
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
export const inputOf = (field: ProjectField, compact: SnapshotFieldValue | undefined): FieldValueInput => {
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

/** A row holding `values`: none is no `values` at all, as the snapshot sends a row that holds none. */
export const withRowValues = (row: SnapshotItem, values: RowValues | undefined): SnapshotItem => {
  if (values !== undefined && Object.keys(values).length > 0) return { ...row, values };
  if (row.values === undefined) return row;
  const { values: _dropped, ...rest } = row;
  return rest;
};

/** A row's values with one field's set (`null` clears it): a new record, the row's left as it was. */
export const valuesWith = (
  values: RowValues | undefined,
  key: string,
  value: SnapshotFieldValue | null,
): RowValues => {
  const { [key]: _was, ...rest } = values ?? {};
  return value === null ? rest : { ...rest, [key]: value };
};
