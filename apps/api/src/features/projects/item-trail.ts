/**
 * What a change of an item says of itself, one item's change (`work-items.ts`) and many at once (`many/`) alike: the trail's entry of
 * each thing it changed, and the fact of a change of status. Ids and states, never an item's words.
 */
import type { Static } from '@sinclair/typebox';
import type { PROJECTS_ITEM_STATUS_CHANGED } from '@purlay/types';
import type { AuditEntry } from '../../modules/audit/audit';
import type { WorkspaceContext } from '../../platform/tenancy';
import type { ItemRow, Place } from './item-row';

/** What the trail says of an item: who, what, which one, and for a change from what to what — never its words. */
export const audit = (
  context: WorkspaceContext,
  action:
    | 'work_item.created'
    | 'work_item.status_changed'
    | 'work_item.assigned'
    | 'work_item.moved'
    | 'work_item.priority_changed',
  itemId: string,
  metadata: Readonly<Record<string, string>> = {},
): AuditEntry => ({
  workspaceId: context.workspaceId,
  actorUserId: context.userId,
  action,
  targetType: 'work_item',
  targetId: itemId,
  metadata,
});

type Placed = Place & Pick<ItemRow, 'id'>;

export const movedEntry = (context: WorkspaceContext, before: Place, row: Placed): AuditEntry =>
  audit(context, 'work_item.moved', row.id, {
    fromProject: before.project_id ?? '',
    toProject: row.project_id ?? '',
    fromParent: before.parent_id ?? '',
    toParent: row.parent_id ?? '',
  });

export const statusEntry = (context: WorkspaceContext, before: Place, row: Placed): AuditEntry =>
  audit(context, 'work_item.status_changed', row.id, {
    from: before.state,
    to: row.state,
    ...(before.status_id !== null || row.status_id !== null
      ? { fromStatus: before.status_id ?? '', toStatus: row.status_id ?? '' }
      : {}),
  });

export const priorityEntry = (
  context: WorkspaceContext,
  before: Pick<ItemRow, 'priority'>,
  row: Pick<ItemRow, 'id' | 'priority'>,
): AuditEntry =>
  audit(context, 'work_item.priority_changed', row.id, {
    from: before.priority,
    to: row.priority,
  });

export const assignedEntry = (
  context: WorkspaceContext,
  before: Pick<ItemRow, 'assignee_id'>,
  row: Pick<ItemRow, 'id' | 'assignee_id'>,
): AuditEntry =>
  audit(context, 'work_item.assigned', row.id, {
    from: before.assignee_id ?? '',
    to: row.assignee_id ?? '',
  });

/**
 * Whether the item's status changed: its state, or its status within the project it stays in. A move that keeps the state only
 * maps the status to the destination's, which is no change anybody made (design §6.1).
 */
export const statusChanged = (before: Place, after: Place): boolean =>
  after.state !== before.state ||
  (after.project_id === before.project_id && after.status_id !== before.status_id);

/** The fact of a change of status, with the names the two statuses have now. */
export const statusFact = (
  context: WorkspaceContext,
  before: Place,
  row: Placed,
  names: { readonly from: string | null; readonly to: string | null },
): Static<(typeof PROJECTS_ITEM_STATUS_CHANGED)['schema']> => ({
  itemId: row.id,
  projectId: row.project_id,
  actorId: context.userId,
  fromStatus: names.from,
  toStatus: names.to,
  fromState: before.state,
  toState: row.state,
});
