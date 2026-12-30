/**
 * Several items asked for at once (D-535), the lines of a pasted list: one make (`make-items.ts`), so all of them or none, by the
 * rules of a make of one. All go to one project and under one parent, each last there, in the order given.
 *
 * - **Once.** Each is made under the id the client gave it, and the trail says of each which request made it (`trailOfBatch`), so the
 *   same request again finds what it made, whatever became of some of it since. An id of anything else is refused on the key.
 * - **A refusal of one item's own fields names it** (`items/3/title`); what refuses the list as a whole, a full project or a
 *   status's hard limit, says so as it does of one.
 */
import type { CreateWorkItemsRequest, WorkItem } from '@purlay/types';
import type { Clock } from '../../platform/clock';
import type { PermissionTable } from '../../platform/module-kit/permissions';
import type { NotificationSink, WrittenNotice } from '../../platform/ports/notification-sink';
import type { WorkspaceContext } from '../../platform/tenancy';
import { personMaking } from './item-maker';
import { ITEM_COLUMNS, invalid, naming, toWorkItem } from './item-row';
import { madeTogether, trailOfBatch } from './item-trail';
import { liveItems } from './live-items';
import { lockWorkspace } from './lock-order';
import { requireMadeId } from './made-id';
import { createWorkItems, type ItemToMake } from './make-items';
import type { ProjectsTx } from './schema';
import { requireProjectInUse } from './write-rule';

type AskedItems = CreateWorkItemsRequest['items'];

export interface MadeBatch {
  readonly items: readonly WorkItem[];
  /** Whether this request made them (`201`), or they were there (`200`). */
  readonly made: boolean;
  readonly told: readonly WrittenNotice[];
}

/** How a request names one of its items, and so how a refusal of it does. */
const nameOf = (at: number): string => `items/${String(at)}`;

/** What is asked of the items beside each other: an id each, one project, one parent. */
const requireOneList = (items: AskedItems): void => {
  const ids = new Set<string>();
  for (const [at, { id, projectId, parentId }] of items.entries())
    naming(nameOf(at), () => {
      if (ids.has(id)) throw invalid('id', 'Give each item an id of its own.');
      ids.add(id);
      if (projectId !== items[0]?.projectId)
        throw invalid('projectId', 'The items of one request go to one project.');
      if (parentId !== items[0]?.parentId)
        throw invalid('parentId', 'The items of one request go under one item.');
    });
};

/**
 * What this request made before, as it is now, without what was deleted since; `null` where it made nothing, or where nothing of it
 * is in use any more. A request that names an item besides those it made is another one, and is made or refused as such.
 */
const madeBefore = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  items: AskedItems,
  trail: Readonly<Record<string, string>>,
): Promise<MadeBatch | null> => {
  const ids = items.map(({ id }) => id);
  const rows = await transaction
    .selectFrom(liveItems())
    .select(ITEM_COLUMNS)
    .where('id', 'in', ids)
    .where('workspace_id', '=', context.workspaceId)
    .where('created_by', '=', context.userId)
    .execute();
  const [some] = rows;
  if (some === undefined) return null;
  const made = new Set(await madeTogether(transaction, context, trail, some));
  if (ids.some((id) => !made.has(id))) return null;
  const now = new Map(rows.map((row) => [row.id, toWorkItem(row)]));
  return { items: ids.flatMap((id) => now.get(id) ?? []), made: false, told: [] };
};

export const makeWorkItems = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  permissions: PermissionTable,
  { items }: CreateWorkItemsRequest,
  inbox: NotificationSink,
): Promise<MadeBatch> => {
  const maker = personMaking(context, permissions, inbox);
  requireOneList(items);
  const [first, ...rest] = items;
  if (first === undefined) throw invalid('items', 'Give at least one item.');
  const trail = trailOfBatch(first.id);
  // Whatever became of the project since, and before anything is held: a repeat keeps nobody's make waiting.
  const before = await madeBefore(transaction, context, items, trail);
  if (before !== null) return before;
  // As every make takes it: of one request sent twice at once the second waits here, and finds what the first made.
  await lockWorkspace(transaction, context);
  const meanwhile = await madeBefore(transaction, context, items, trail);
  if (meanwhile !== null) return meanwhile;
  await requireProjectInUse(transaction, context, first.projectId ?? null);
  const now = clock.now();
  const toMake = (input: AskedItems[number], at: number): ItemToMake => {
    const named = nameOf(at);
    naming(named, () => {
      requireMadeId(input.id, now, 'item');
    });
    return { id: input.id, input, trail, named };
  };
  const made = await createWorkItems(transaction, clock, maker, [
    toMake(first, 0),
    ...rest.map((input, at) => toMake(input, at + 1)),
  ]);
  return { items: made.items, made: true, told: made.told };
};
