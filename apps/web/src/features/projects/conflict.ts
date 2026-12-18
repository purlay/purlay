/**
 * A write somebody else made between what a panel showed and the person's change (approved design, 2026-11-30; design
 * §6.25). The panel sends its change with the `updatedAt` it showed; the server refuses a stale one (`WORK_ITEM_CHANGED`) and
 * writes nothing, so the other person's value is never overwritten unseen. The panel then reads the item, shows their values,
 * names the fields they changed, and — where the person had changed the same field — offers "Use mine", which sends the
 * person's value again against the item as it now is.
 */
import type { SnapshotItem, UpdateWorkItemRequest } from '@purlay/types';
import { sameValue } from './same-value';

/** The fields of an item a person sees in the panel and another person's write can change. */
const FIELDS = [
  'title',
  'statusId',
  'assigneeId',
  'parentId',
  'startsOn',
  'dueOn',
  'estimateMinutes',
  'priority',
  'labelRefs',
] as const satisfies readonly (keyof SnapshotItem)[];

export type ConflictField = (typeof FIELDS)[number];

/** The request's name for each field, where it differs: a status is sent as `status`, the labels worn as their ids. */
const ASKED_AS: Readonly<Record<ConflictField, keyof UpdateWorkItemRequest>> = {
  title: 'title',
  statusId: 'status',
  assigneeId: 'assigneeId',
  parentId: 'parentId',
  startsOn: 'startsOn',
  dueOn: 'dueOn',
  estimateMinutes: 'estimateMinutes',
  priority: 'priority',
  labelRefs: 'labelIds',
};

/** The fields whose value differs between what was shown and what the item is now, in the panel's order. */
export const fieldsChanged = (
  shown: SnapshotItem,
  current: SnapshotItem,
): readonly ConflictField[] => FIELDS.filter((field) => !sameValue(shown[field], current[field]));

/** The fields a request sets, by the field they show in. */
export const fieldsAsked = (request: UpdateWorkItemRequest): readonly ConflictField[] =>
  FIELDS.filter((field) => ASKED_AS[field] in request);

/**
 * What a refused stale change means: `theirs`, every field the other person changed (shown with their value, named in the
 * toast); `both`, those the person's change also set — the ones "Use mine" is for.
 */
export const conflictOf = (
  shown: SnapshotItem,
  current: SnapshotItem,
  request: UpdateWorkItemRequest,
): { readonly theirs: readonly ConflictField[]; readonly both: readonly ConflictField[] } => {
  const theirs = fieldsChanged(shown, current);
  const asked = new Set(fieldsAsked(request));
  return { theirs, both: theirs.filter((field) => asked.has(field)) };
};
