/**
 * A write somebody else made between what a panel showed and the person's change (approved design, 2026-11-30; design
 * §6.25). The panel sends its change with the `updatedAt` it showed; the server refuses a stale one (`WORK_ITEM_CHANGED`) and
 * writes nothing, so the other person's value is never overwritten unseen. The panel then reads the item, shows their values,
 * names the fields they changed, and — where the person had changed the same field — offers "Use mine", which sends the
 * person's value again against the item as it now is. A project's own fields (D-457) are each a field of their own here
 * (`values.0`), never the item's values as one.
 */
import type { SnapshotItem, UpdateWorkItemRequest } from '@purlay/types';
import { ASKED_FIELDS, askedAs, type AskedField } from './changed-fields';
import { madeFrom } from './changes-in-flight';
import {
  valueField,
  valuesChanged,
  valuesMissing,
  type ShownFields,
  type ValueField,
} from './fields/field-values';
import { sameValue } from './same-value';

/** An item's own field, or one of its project's fields by its place. */
export type ConflictField = AskedField | ValueField;

/** The fields whose value differs between what was shown and what the item is now, in the panel's order, its values last. */
export const fieldsChanged = (
  shown: SnapshotItem,
  current: SnapshotItem,
): readonly ConflictField[] => [
  ...ASKED_FIELDS.filter((field) => !sameValue(shown[field], current[field])),
  ...valuesChanged(shown, current),
];

/**
 * The row a stale change is measured from, `drawn` the one it was made of: without what was refused in it, which the server never
 * held and nobody has changed since (#3139). One whose answer was lost is taken for landed where that is nearer to what was read.
 */
export const measuredFrom = (drawn: SnapshotItem, current: SnapshotItem): SnapshotItem => {
  const held = madeFrom(drawn);
  const landed = madeFrom(drawn, 'landed');
  return fieldsChanged(landed, current).length < fieldsChanged(held, current).length
    ? landed
    : held;
};

/** The fields a change sets: its request's own, and the values it shows, by their places. */
export const fieldsAsked = (
  request: UpdateWorkItemRequest,
  wanted: ShownFields = {},
): readonly ConflictField[] => [
  ...ASKED_FIELDS.filter((field) => askedAs(field) in request),
  ...Object.keys(wanted.values ?? {}).map(valueField),
];

/**
 * What a refused stale change means: `theirs`, every field the other person changed (shown with their value, named in the
 * toast); `both`, those the person's change also set — the ones "Use mine" is for. `wanted`, what the change shows, names the
 * values it sets, which its request names by field id.
 */
export const conflictOf = (
  shown: SnapshotItem,
  current: SnapshotItem,
  request: UpdateWorkItemRequest,
  wanted: ShownFields = {},
): { readonly theirs: readonly ConflictField[]; readonly both: readonly ConflictField[] } => {
  const theirs = fieldsChanged(shown, current);
  const asked = new Set(fieldsAsked(request, wanted));
  return { theirs, both: theirs.filter((field) => asked.has(field)) };
};

/** Whether the item already holds every value a change shows: nothing it asks for is missing, its values each by its field. */
export const holdsAll = (current: SnapshotItem, wanted: ShownFields): boolean => {
  const { values, ...own } = wanted;
  return (
    (Object.keys(own) as (keyof typeof own)[]).every((field) =>
      sameValue(current[field], own[field]),
    ) &&
    (values === undefined || valuesMissing(current, values).length === 0)
  );
};

/**
 * What follows a refused stale change (spec §7, review S3/S4): `held`, the item already holds what the change shows (another
 * person chose the same, or the person's own answer was lost on the way), so it is saved; `resend`, what changed meanwhile is
 * other fields only, so it is sent again against the item as it is; `ask`, a field the change sets has another value than the
 * person saw, which is theirs to decide. It asks whoever wrote last: an item knows only its last writer, and a write of the
 * person's own from another tab may lie over somebody else's they have not seen (#2745).
 */
export type ConflictCourse = 'held' | 'resend' | 'ask';

export const courseOf = (
  current: SnapshotItem,
  wanted: ShownFields,
  both: readonly ConflictField[],
): ConflictCourse => {
  if (holdsAll(current, wanted)) return 'held';
  return both.length === 0 ? 'resend' : 'ask';
};

/**
 * How a change that was taken ended: `accepted`, by the server from this person; `theirs`, so already by somebody else's write, which
 * stands as asked for with nothing of this person's to take back.
 */
export type Taken = 'accepted' | 'theirs';

/**
 * How a change ended that the item was found to hold already (`held`, or read again before Try again): the person's own, whose
 * answer was lost on the way, is `accepted` and has its Undo; what somebody else wrote is `theirs`, as asked for but not this
 * person's to take back (D-530). A writer nobody knows is somebody else.
 */
export const endOfHeld = (now: Pick<SnapshotItem, 'updatedBy'>, viewerId: string): Taken =>
  now.updatedBy === viewerId ? 'accepted' : 'theirs';

/** The fields to name to the person after it: what changed meanwhile, but for one the item holds as the person asked. */
export const fieldsToName = (
  course: ConflictCourse,
  { theirs, both }: ReturnType<typeof conflictOf>,
): readonly ConflictField[] =>
  course === 'held' ? theirs.filter((field) => !both.includes(field)) : theirs;
