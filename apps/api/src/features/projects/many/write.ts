/**
 * Writes what a request of many changes came to (`plan.ts`), as a single change writes it (`updateWorkItem`), in a number of
 * statements that does not grow with the items: the rows, their labels and values, the trail, the fact of each change of status,
 * the notices (`notices.ts`) and the projects' logs.
 */
import { PROJECTS_ITEM_STATUS_CHANGED } from '@purlay/types';
import { updateRows } from '@purlay/db';
import { recordAudits, type AuditEntry } from '../../../modules/audit/audit';
import type { Clock } from '../../../platform/clock';
import type { FactPublisher } from '../../../platform/ports/fact-publisher';
import type { NotificationSink, WrittenNotice } from '../../../platform/ports/notification-sink';
import type { WorkspaceContext } from '../../../platform/tenancy';
import { openDependantsOf, unblockedNotices } from '../blocking';
import { dayOf } from '../dates';
import { changeStamp } from '../item-row';
import { followersOfMany, followTheirAssignees } from '../followers';
import { recordItemChanges, watchesOf } from '../item-changes';
import { putValuesOn, takeValuesOff } from '../item-fields';
import { putLabelsOn, takeLabelsOff } from '../item-labels';
import {
  assignedEntry,
  assignedNotice,
  movedEntry,
  priorityEntry,
  stateNotice,
  statusChanged,
  statusEntry,
  statusFact,
} from '../item-trail';
import { dropOthersPlacements } from '../my-work';
import type { ProjectsTx } from '../schema';
import type { Accepted, Plan } from './judge';
import { gathered } from './notices';
import type { HeldItem, PlacedItem } from './world';

/** What a write of many needs beside its transaction. */
export interface Writer {
  readonly clock: Clock;
  readonly inbox: NotificationSink;
  readonly publishFact: FactPublisher;
}

/** Where an item ends, and its key when it was given one: what an item under one that moved is written as well. */
const placeRow = (
  item: PlacedItem,
  rank: string | null,
): { id: string; depth: number; parent_depth: number | null; rank: string | null } => ({
  id: item.id,
  depth: item.depth,
  parent_depth: item.parent_id === null ? null : item.depth - 1,
  rank,
});

/** The rows: those whose content changed, with who and when; and those that only stand elsewhere, whose time of change stays. */
const writeRows = async (
  transaction: ProjectsTx,
  plan: Plan,
  accepted: readonly Accepted[],
  now: Date,
): Promise<void> => {
  const keys = plan.orders.keys();
  const at = now.toISOString();
  const rankOf = ({ id, rank }: Pick<HeldItem, 'id' | 'rank'>): string | null =>
    keys.get(id) ?? rank;
  const changed = accepted
    .filter(({ content }) => content)
    .map(({ before, after }) => ({
      ...placeRow(plan.world.find(after.id) ?? after, rankOf(after)),
      parent_id: after.parent_id,
      status_id: after.status_id,
      state: after.state,
      priority: after.priority,
      assignee_id: after.assignee_id,
      starts_on: dayOf(after.starts_on),
      due_on: dayOf(after.due_on),
      estimate_minutes: after.estimate_minutes,
      updated_at: changeStamp(before.updated_at, now).toISOString(),
      updated_by: plan.context.userId,
      // The moment it reached done, cleared when it reopens (design §6.13).
      completed_at: after.state === 'done' ? at : null,
      turned: before.state !== after.state,
    }));
  const columns = [
    'parent_id',
    'depth',
    'parent_depth',
    'rank',
    'status_id',
    'state',
    'priority',
    'assignee_id',
    'starts_on',
    'due_on',
    'estimate_minutes',
    'updated_at',
    'updated_by',
  ] as const;
  await updateRows(
    transaction,
    'work_items',
    columns,
    changed.filter(({ turned }) => !turned),
  );
  await updateRows(
    transaction,
    'work_items',
    [...columns, 'completed_at'],
    changed.filter(({ turned }) => turned),
  );
  const written = new Set(changed.map(({ id }) => id));
  const elsewhere = plan.held.flatMap((item) => {
    const now = plan.world.find(item.id);
    const rank = rankOf(item);
    return now === undefined ||
      written.has(item.id) ||
      (now.depth === item.depth && rank === item.rank)
      ? []
      : [placeRow(now, rank)];
  });
  await updateRows(transaction, 'work_items', ['depth', 'parent_depth', 'rank'], elsewhere);
};

/** The trail's entries of one item, in the order a single change writes them. */
const entriesOf = (context: WorkspaceContext, { before, after }: Accepted): AuditEntry[] => [
  ...(after.parent_id === before.parent_id ? [] : [movedEntry(context, before, after)]),
  ...(statusChanged(before, after) ? [statusEntry(context, before, after)] : []),
  ...(after.priority === before.priority ? [] : [priorityEntry(context, before, after)]),
  ...(after.assignee_id === before.assignee_id ? [] : [assignedEntry(context, before, after)]),
];

const publishStatuses = async (
  transaction: ProjectsTx,
  plan: Plan,
  publishFact: FactPublisher,
  accepted: readonly Accepted[],
): Promise<void> => {
  const names = new Map(
    [...plan.shapes.values()].flatMap(({ statuses }) => statuses.map(({ id, name }) => [id, name])),
  );
  const nameOf = (id: string | null): string | null =>
    id === null ? null : (names.get(id) ?? null);
  const [first, ...rest] = accepted
    .filter(({ before, after }) => statusChanged(before, after))
    .map(({ before, after }) =>
      statusFact(plan.context, before, after, {
        from: nameOf(before.status_id),
        to: nameOf(after.status_id),
      }),
    );
  if (first !== undefined)
    await publishFact(transaction, plan.context, PROJECTS_ITEM_STATUS_CHANGED, first, ...rest);
};

/** Tells the people of the items: the new assignees, the followers of those finished or reopened, and whoever waited on them. */
const tell = async (
  transaction: ProjectsTx,
  { context }: Plan,
  inbox: NotificationSink,
  accepted: readonly Accepted[],
): Promise<readonly WrittenNotice[]> => {
  const given = accepted.flatMap(({ before, after }) =>
    after.assignee_id === null || after.assignee_id === before.assignee_id
      ? []
      : [assignedNotice(after, after.assignee_id)],
  );
  const turned = accepted.filter(({ before, after }) => after.state !== before.state);
  const followers = await followersOfMany(
    transaction,
    context,
    turned.map(({ after }) => after.id),
  );
  const unblocked = await unblockedNotices(
    transaction,
    context,
    await openDependantsOf(
      transaction,
      turned.filter(({ after }) => after.state === 'done').map(({ after }) => after.id),
    ),
  );
  const told: WrittenNotice[] = [];
  for (const notices of [
    given,
    turned.flatMap(({ after }) =>
      (followers.get(after.id) ?? []).map((recipientId) => stateNotice(after, recipientId)),
    ),
    unblocked,
  ])
    if (notices.length > 0)
      told.push(...(await inbox.notifyMany(transaction, context, gathered(notices))));
  return told;
};

/** Whether the change may move its project's health (`updateWorkItem`). */
const movesHealth = ({ before, after }: Accepted): boolean =>
  dayOf(after.due_on) !== dayOf(before.due_on) ||
  after.state !== before.state ||
  after.parent_id !== before.parent_id;

/** Writes the changes accepted, in their order, and answers the moment they were made at and the notices written. */
export const writeAll = async (
  transaction: ProjectsTx,
  { clock, inbox, publishFact }: Writer,
  plan: Plan,
  accepted: readonly Accepted[],
): Promise<{ readonly at: Date; readonly told: readonly WrittenNotice[] }> => {
  const { context } = plan;
  const now = clock.now();
  const changed = accepted.filter(({ content }) => content);
  // The projects' health before the first write, which their logs are judged against.
  const moving = changed.filter(movesHealth);
  const watches = await watchesOf(
    transaction,
    clock,
    context,
    moving.map(({ after }) => after.project_id),
  );
  const relabelled = changed.flatMap(({ after, labelIds }) =>
    labelIds === undefined ? [] : [{ id: after.id, project_id: after.project_id, labelIds }],
  );
  await takeLabelsOff(
    transaction,
    relabelled.map(({ id }) => id),
  );
  const valued = changed.map(({ after, writes }) => ({
    id: after.id,
    project_id: after.project_id,
    writes,
  }));
  await takeValuesOff(transaction, valued);
  await writeRows(transaction, plan, accepted, now);
  await putLabelsOn(transaction, context, relabelled);
  await putValuesOn(transaction, context, valued);
  const entries = changed.flatMap((change) => entriesOf(context, change));
  await recordAudits(transaction, clock, entries);
  await publishStatuses(transaction, plan, publishFact, changed);
  const reassigned = changed.filter(
    ({ before, after }) => after.assignee_id !== before.assignee_id,
  );
  await dropOthersPlacements(
    transaction,
    reassigned.map(({ after }) => after.id),
  );
  await followTheirAssignees(
    transaction,
    context,
    reassigned.flatMap(({ after }) =>
      after.assignee_id === null ? [] : [{ itemId: after.id, userId: after.assignee_id }],
    ),
  );
  const told = await tell(transaction, plan, inbox, changed);
  await recordItemChanges(
    transaction,
    clock,
    context,
    watches,
    moving.map(({ before, after }) => ({ id: after.id, typeId: after.type_id, before, after })),
  );
  return { at: now, told };
};
