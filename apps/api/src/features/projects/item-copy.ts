/**
 * A copy of an item (D-526): beside it, alone or with what is under it, in one make (`make-items.ts`), so all of it or none.
 *
 * - **What it keeps** is what the work is: its words, type, priority, estimate, labels, values and people, and its open status. What
 *   is gone since is left out and said, as of a template (`fitTemplate`). A due date that is past is not kept, nor the start with
 *   it: nothing is made late. A day kept in a field is no due date, and stays.
 * - **What it leaves** is what happened to the item: that it is done, its comments, history, followers, links, GitHub issue,
 *   reminders and repeat.
 * - **Who.** Any member, by the rules of a make: one that holds others is its project's lead's to make, and an archived project takes
 *   nothing. A guest makes nothing (the route's).
 * - **Once.** The copy is made under the id the client gave it, so a request sent again finds what it made, by the trail.
 * - **Locks** (`lock-order.ts`): the workspace's row; what a definition needs held (`fittedUnderLocks`), the project's row in it, under
 *   which the item's neighbours stay as they are read here; then the make, which asks for the same again.
 */
import { Value } from '@sinclair/typebox/value';
import {
  ITEM_TEMPLATE_ITEMS_UNDER_MAX,
  Uuid,
  type DuplicateWorkItemRequest,
  type FieldValue,
  type ItemTemplateLeft,
  type MadeFromItemTemplate,
} from '@purlay/types';
import type { Clock } from '../../platform/clock';
import type { PermissionTable } from '../../platform/module-kit/permissions';
import type { NotificationSink, WrittenNotice } from '../../platform/ports/notification-sink';
import type { WorkspaceContext } from '../../platform/tenancy';
import { assignableAmong } from './assignable';
import { dayOf } from './dates';
import { branchOf, nodesOf, type Branch } from './item-branch';
import { valuesHeldBy } from './item-fields';
import { itemsMadeBefore } from './item-made-together';
import { personMaking, type ItemMaker } from './item-maker';
import {
  ITEM_COLUMNS,
  invalid,
  itemIdReused,
  itemNotFound,
  toWorkItem,
  type ItemRow,
} from './item-row';
import { workspaceDay } from './item-template-ground';
import { fittedUnderLocks, itemsOfDefinition } from './item-template-make';
import { trailOfCopy } from './item-trail';
import { liveItems } from './live-items';
import { lockWorkspace } from './lock-order';
import { requireMadeId } from './made-id';
import { createWorkItems, type ItemToMake } from './make-items';
import { rankFor, requireStill, whereaboutsOf } from './rank';
import { descriptionReferences } from './references';
import type { ProjectsDb, ProjectsTx } from './schema';
import { requireProjectInUse } from './write-rule';

/** What a copy answers: the items, whether this request made them (`201`) or found them made (`200`), and the notices to announce. */
export interface CopiedItem {
  readonly answer: MadeFromItemTemplate;
  readonly made: boolean;
  readonly told: readonly WrittenNotice[];
}

/** One copy: the items to make, and what of the original is gone. */
interface Copy {
  readonly items: readonly [ItemToMake, ...ItemToMake[]];
  readonly left: readonly ItemTemplateLeft[];
}

/** One making of a copy. */
interface Making {
  readonly id: string;
  readonly now: Date;
  /** Today, in the workspace's zone. */
  readonly today: string;
  readonly trail: Readonly<Record<string, string>>;
}

/** How many items a copy with what is under it makes at the most, the size it is charged by; one for an item that is not there. */
export const itemsInBranch = async (
  executor: ProjectsDb,
  context: WorkspaceContext,
  itemId: string,
): Promise<number> => {
  if (!Value.Check(Uuid, itemId)) return 1;
  const { count } = await executor
    .selectFrom(liveItems('child'))
    .leftJoin(liveItems('grandchild'), 'grandchild.parent_id', 'child.id')
    .select((row) => [
      row.fn.count<string>('child.id').distinct().as('children'),
      row.fn.count<string>('grandchild.id').as('grandchildren'),
    ])
    .where('child.parent_id', '=', itemId)
    .where('child.workspace_id', '=', context.workspaceId)
    .executeTakeFirstOrThrow()
    .then(({ children, grandchildren }) => ({ count: Number(children) + Number(grandchildren) }));
  return 1 + Math.min(count, ITEM_TEMPLATE_ITEMS_UNDER_MAX);
};

/** The item's own dates, unless what it was planned for is past. */
const datesOf = (row: ItemRow, today: string): { startsOn?: string; dueOn?: string } => {
  const startsOn = dayOf(row.starts_on);
  const dueOn = dayOf(row.due_on);
  const end = dueOn ?? startsOn;
  if (end === null || end < today) return {};
  return { ...(startsOn === null ? {} : { startsOn }), ...(dueOn === null ? {} : { dueOn }) };
};

/** A copy of an item in no project, which has no type, status, labels, values or place. */
const copyInNoProject = async (
  transaction: ProjectsTx,
  maker: ItemMaker,
  row: ItemRow,
  { id, today, trail }: Making,
): Promise<Copy> => {
  const { title, body, bodyFormat, priority, estimateMinutes, assigneeId } = toWorkItem(row);
  const people = await assignableAmong(
    transaction,
    maker.workspaceId,
    assigneeId === null ? [] : [assigneeId],
  );
  const given = assigneeId !== null && people.has(assigneeId);
  return {
    items: [
      {
        id,
        input: {
          title,
          body,
          bodyFormat,
          priority,
          ...(estimateMinutes === null ? {} : { estimateMinutes }),
          ...(given ? { assigneeId } : {}),
          ...datesOf(row, today),
        },
        copied: new Set(descriptionReferences(body, bodyFormat)),
        trail,
      },
    ],
    left: assigneeId === null || given ? [] : [{ kind: 'person', count: 1 }],
  };
};

/** The days the items keep in the project's fields, by item: none is counted from a day, so no definition can hold them. */
const fieldDaysOf = async (
  transaction: ProjectsTx,
  projectId: string,
): Promise<ReadonlySet<string>> => {
  const fields = await transaction
    .selectFrom('project_fields')
    .select('id')
    .where('project_id', '=', projectId)
    .where('kind', '=', 'date')
    .execute();
  return new Set(fields.map((field) => field.id));
};

/** A copy in the item's project, right after it: what is under it follows in its order. */
const copyInProject = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  maker: ItemMaker,
  projectId: string,
  rows: Branch,
  { id, now, today, trail }: Making,
): Promise<Copy> => {
  const [root] = rows;
  const values = await valuesHeldBy(
    transaction,
    rows.map((row) => row.id),
  );
  const dateFields = await fieldDaysOf(transaction, projectId);
  const valuesOf = (row: ItemRow, dates: boolean): Record<string, FieldValue> =>
    Object.fromEntries(
      Object.entries(values.get(row.id) ?? {}).filter(
        ([fieldId]) => dateFields.has(fieldId) === dates,
      ),
    );
  const holds = await transaction
    .selectFrom('project_types')
    .select('contains')
    .where('id', '=', root.type_id)
    .executeTakeFirst();
  const definition = {
    v: 1 as const,
    contains: holds?.contains ?? false,
    items: await nodesOf(transaction, rows, (row) => ({ fieldValues: valuesOf(row, false) })),
  };
  const fitted = await fittedUnderLocks(transaction, maker, projectId, definition, {});
  // Where it is now that its project is held: it goes after the item there, or not at all.
  const still = await whereaboutsOf(transaction, context, root.id);
  if (still === undefined) throw itemNotFound();
  requireStill(root, still, {});
  const rank = await rankFor(
    transaction,
    { id, rank: null, project_id: null, parent_id: null, state: 'open' },
    root,
    root.id,
  );
  const dated = ({ input, ...item }: ItemToMake, row: ItemRow): ItemToMake => ({
    ...item,
    input: {
      ...input,
      ...datesOf(row, today),
      fieldValues: {
        ...input.fieldValues,
        ...Object.fromEntries(
          Object.entries(valuesOf(row, true)).filter(([fieldId]) => fitted.fields.has(fieldId)),
        ),
      },
    },
  });
  const choices = root.parent_id === null ? {} : { parentId: root.parent_id };
  const [first, ...under] = itemsOfDefinition(fitted, { id, choices, day: today, now, trail });
  return {
    items: [
      { ...dated(first, root), rank },
      ...under.map((item, at) => dated(item, rows[at + 1] ?? root)),
    ],
    left: fitted.left,
  };
};

export const copyWorkItem = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  permissions: PermissionTable,
  itemId: string,
  { id, subItems }: DuplicateWorkItemRequest,
  inbox: NotificationSink,
): Promise<CopiedItem> => {
  const trail = trailOfCopy(itemId, id);
  // What was gone was said when it was made, and by the answer that was lost.
  const found = async (): Promise<CopiedItem | null> => {
    const items = await itemsMadeBefore(transaction, context, trail, id);
    return items === null ? null : { answer: { items, left: [] }, made: false, told: [] };
  };
  // Whatever became of the item or its project since, and before anything is held: a repeat keeps nobody's make waiting.
  const before = await found();
  if (before !== null) return before;
  // As every make takes it: of one request sent twice at once the second waits here, and finds what the first made.
  await lockWorkspace(transaction, context);
  const meanwhile = await found();
  if (meanwhile !== null) return meanwhile;
  if (!Value.Check(Uuid, itemId)) throw itemNotFound();
  const root = await transaction
    .selectFrom(liveItems())
    .select(ITEM_COLUMNS)
    .where('id', '=', itemId)
    .where('workspace_id', '=', context.workspaceId)
    .executeTakeFirst();
  if (root === undefined) throw itemNotFound();
  if (id === root.id) throw itemIdReused();
  await requireProjectInUse(transaction, context, root.project_id);
  const now = clock.now();
  requireMadeId(id, now, 'item');
  const rows = subItems ? await branchOf(transaction, root) : ([root] as const);
  if (rows === null)
    throw invalid(
      'subItems',
      `At most ${String(ITEM_TEMPLATE_ITEMS_UNDER_MAX)} items under one are copied with it: this item has more.`,
    );
  const maker = personMaking(context, permissions, inbox);
  const making = { id, now, today: await workspaceDay(transaction, context, now), trail };
  const { items, left } =
    root.project_id === null
      ? await copyInNoProject(transaction, maker, root, making)
      : await copyInProject(transaction, context, maker, root.project_id, rows, making);
  const made = await createWorkItems(transaction, clock, maker, items);
  return { answer: { items: [...made.items], left: [...left] }, made: true, told: made.told };
};
