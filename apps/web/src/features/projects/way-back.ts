/**
 * What puts an item back, worked out as its Undo is pressed: as it was planned, unless the change was made over an earlier one the
 * server refused since (#3139). Planned from the row as it was drawn, it would send a value the server never held: what the
 * refused change had drawn there gives way to what was held under it, the item's place among its siblings too.
 */
import type { SnapshotItem, UpdateWorkItemRequest } from '@purlay/types';
import { ASKED_FIELDS, askedAs, type AskedField } from './changed-fields';
import { heldUnder, type Held } from './changes-in-flight';
import { inputOf, type ShownFields } from './fields/field-values';
import { sameValue } from './same-value';
import { siblingBefore } from './views/manual-order';

/** What puts an item back: what its row shows, and what is sent. */
interface Back {
  readonly shown: ShownFields;
  readonly request: UpdateWorkItemRequest;
}

/** As it was, or worked out from the project's items as they are when Undo is pressed: `null`, its place is gone. */
export type WayBack = Back | ((items: readonly SnapshotItem[]) => Back | null);

/** The fields put back to what was drawn of the refused change, put back to what was held instead. */
const fieldsHeld = (drawn: SnapshotItem, { row, definitions }: Held, back: Back): Back => {
  const isOff = (planned: unknown, was: unknown, held: unknown): boolean =>
    sameValue(planned, was) && !sameValue(was, held);
  const own = ASKED_FIELDS.filter(
    (field) => field in back.shown && isOff(back.shown[field], drawn[field], row[field]),
  );
  const places = Object.entries(back.shown.values ?? {})
    .filter(([at, planned]) => isOff(planned ?? undefined, drawn.values?.[at], row.values?.[at]))
    .map(([at]) => at);
  if (own.length + places.length === 0) return back;
  const sentOf = (field: AskedField): unknown =>
    field === 'labelRefs'
      ? (row.labelRefs ?? []).flatMap((at) => definitions.labels?.[at]?.id ?? [])
      : row[field];
  const values = Object.fromEntries(places.map((at) => [at, row.values?.[at] ?? null]));
  const fieldValues = Object.fromEntries(
    places.flatMap((at) => {
      const field = definitions.fields?.[Number(at)];
      return field === undefined ? [] : [[field.id, inputOf(field, row.values?.[at])]];
    }),
  );
  return {
    shown: {
      ...back.shown,
      ...Object.fromEntries(own.map((field) => [field, row[field]])),
      ...(own.includes('statusId') ? { state: row.state } : {}),
      ...(places.length === 0 ? {} : { values: { ...back.shown.values, ...values } }),
    },
    request: {
      ...back.request,
      ...Object.fromEntries(own.map((field) => [askedAs(field), sentOf(field)])),
      ...(places.length === 0
        ? {}
        : { fieldValues: { ...back.request.fieldValues, ...fieldValues } }),
    },
  };
};

/**
 * The place held: after the sibling the row followed there, its parent named where the item is under another now. Shown with the
 * very rank it had, by which those put back with it find their own places.
 */
const placeHeld = (row: SnapshotItem, items: readonly SnapshotItem[]): Back | null => {
  const { id, parentId } = row;
  if (parentId !== null && !items.some((each) => each.id === parentId)) return null;
  const others = items.filter((each) => each.id !== id);
  const after = siblingBefore([...others, row], row);
  const isUnder = items.some((each) => each.id === id && each.parentId === parentId);
  const parent = isUnder ? {} : { parentId };
  return {
    shown: { ...parent, rank: row.rank },
    request: { ...parent, after },
  };
};

/** What puts back `drawn`, the item as it was drawn when its change was made; `null` where its place is gone. */
export const wayBack = (
  drawn: SnapshotItem,
  back: WayBack,
  items: readonly SnapshotItem[],
): Back | null => {
  const planned = typeof back === 'function' ? back(items) : back;
  const held = heldUnder(drawn);
  if (held === null) return planned;
  if (typeof back !== 'function') return fieldsHeld(drawn, held, back);
  const { row } = held;
  const isPlaceOff = row.parentId !== drawn.parentId || row.rank !== drawn.rank;
  return isPlaceOff ? placeHeld(row, items) : planned;
};
