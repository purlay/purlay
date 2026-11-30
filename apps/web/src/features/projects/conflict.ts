/**
 * "Use mine" (approved design, 2026-11-30): when a change's answer shows another person changed a field of the item while
 * the panel showed an older value, the panel shows theirs and offers to send back the value the person was looking at — a
 * second change, as any other. Only what a request can set is offered: a start, an estimate or what remains are not.
 */
import type { SnapshotItem, UpdateWorkItemRequest } from '@purlay/types';

type Shown = Partial<
  Pick<SnapshotItem, 'title' | 'statusId' | 'state' | 'assigneeId' | 'dueOn' | 'parentId'>
>;

/** The change that puts back the values in `seen` for `fields`; null when none of them can be sent. */
export const mineOf = (
  seen: SnapshotItem,
  fields: readonly string[],
): { readonly shown: Shown; readonly request: UpdateWorkItemRequest } | null => {
  const shown: Shown = {};
  const request: UpdateWorkItemRequest = {};
  for (const field of fields) {
    switch (field) {
      case 'title':
        shown.title = seen.title;
        request.title = seen.title;
        break;
      case 'statusId':
      case 'state':
        shown.statusId = seen.statusId;
        shown.state = seen.state;
        request.status = seen.statusId;
        break;
      case 'assigneeId':
        shown.assigneeId = seen.assigneeId;
        request.assigneeId = seen.assigneeId;
        break;
      case 'dueOn':
        shown.dueOn = seen.dueOn;
        request.dueOn = seen.dueOn;
        break;
      case 'parentId':
        shown.parentId = seen.parentId;
        request.parentId = seen.parentId;
        break;
      default:
        break;
    }
  }
  return Object.keys(request).length === 0 ? null : { shown, request };
};
