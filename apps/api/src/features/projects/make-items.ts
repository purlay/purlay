/**
 * Making items: one, an epic with its sub-items, an idea's work. A request's items are made set by set, in a number of statements
 * that does not grow with them, in three steps: what they are judged by is held, a level at a time in the order of `lock-order.ts`
 * (`holdGround`); each is judged in the order given, by what was held and by those before it (`judged`), so what refuses one refuses
 * all of them with the words a make of that one alone would have; and they are written (`writeMade`).
 *
 * Their rows, numbers, ranks, trail, followers and notices are what makes of one after another would leave. The project's log is
 * written once, last of all (level 5), with the first item as its cause.
 */
import {
  messageId as newId,
  type CreateWorkItemRequest,
  type UpdateWorkItemRequest,
  type WorkItem,
} from '@purlay/types';
import { recordAudits } from '../../modules/audit/audit';
import type { Clock } from '../../platform/clock';
import type { PermissionTable } from '../../platform/module-kit/permissions';
import type { NotificationSink, WrittenNotice } from '../../platform/ports/notification-sink';
import type { WorkspaceContext } from '../../platform/tenancy';
import { assignableAmong, requireAssigneeAmong } from './assignable';
import { requireStartNotAfterDue } from './dates-in-order';
import { followAsMade } from './followers';
import { recordItemChange, watchesOf } from './item-changes';
import {
  fieldWritesOf,
  holdFields,
  peopleNamedIn,
  putValuesOn,
  type FieldWrite,
} from './item-fields';
import { holdLabels, putLabelsOn, requireLabelsAmong } from './item-labels';
import {
  ITEM_COLUMNS,
  placeColumns,
  requireWriter,
  toWorkItem,
  type ItemRow,
  type Place,
} from './item-row';
import { assignedNotice, audit } from './item-trail';
import { lockWorkspace } from './lock-order';
import { holdsOthers, nextItemNumbers, requireRoom } from './place';
import { holdPlaces, placeOfNew, statusesFilledBy, type HeldPlaces } from './place-of-new';
import { lastRanks, nextRank } from './rank';
import {
  addReferences,
  descriptionReferences,
  holdReferable,
  requireReferableAmong,
  type Referable,
} from './references';
import type { ProjectsTx } from './schema';
import { cardComesTo, holdHardLimits, type HardLimits } from './wip-limit';

/** One item of a make: what it is sent, with what only a make of the product's own gives, and the id it is made under. */
export interface ItemToMake {
  readonly id: string;
  readonly input: CreateWorkItemRequest &
    Pick<UpdateWorkItemRequest, 'estimateMinutes' | 'labelIds' | 'fieldValues'>;
}

type ItemsToMake = readonly [ItemToMake, ...ItemToMake[]];

/** The items made, in the order given, and the notices written with them, for the caller to announce after the commit. */
export interface MadeItems {
  readonly items: readonly [WorkItem, ...WorkItem[]];
  readonly told: readonly WrittenNotice[];
}

/** An item and the items its description refers to, each of this workspace (D-391). */
interface Worded extends ItemToMake {
  readonly references: readonly string[];
}

/** An item that may be made: where it goes, and what it is given there. */
interface Judged extends Worded {
  readonly place: Place;
  readonly rank: string | null;
  readonly writes: readonly FieldWrite[];
}

/** What the items are judged by, held against a change until the make commits. */
interface Ground {
  readonly referable: Referable;
  /** The project they go to; none for items in no project. */
  readonly places: HeldPlaces | null;
  /** The last rank under each parent they name, `null` for the top of the project. */
  readonly lastRanks: ReadonlyMap<string | null, string | null>;
  readonly labels: ReadonlyMap<string, string>;
  readonly fields: Awaited<ReturnType<typeof holdFields>>;
  readonly limits: HardLimits;
}

const known = <Id>(ids: readonly (Id | null | undefined)[]): Id[] => [
  ...new Set(ids.filter((id) => id !== null && id !== undefined)),
];

/** Holds whoever the items name, all by id (level 1), then asks of each item its dates and its assignee. Answers who may be given. */
const holdPeople = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  items: ItemsToMake,
): Promise<ReadonlySet<string>> => {
  const named = await peopleNamedIn(
    transaction,
    context,
    ...items.map(({ input }) => input.fieldValues),
  );
  const people = await assignableAmong(
    transaction,
    context.workspaceId,
    known([...items.map(({ input }) => input.assigneeId), ...named]),
  );
  for (const { input } of items) {
    requireStartNotAfterDue(input.startsOn ?? null, input.dueOn ?? null, true);
    requireAssigneeAmong(people, input.assigneeId ?? null);
  }
  return people;
};

/** The one project the items go to, or none. */
const projectOf = ([first, ...rest]: ItemsToMake): string | undefined => {
  if (rest.some(({ input }) => input.projectId !== first.input.projectId))
    throw new Error('the items of one make are of one project');
  return first.input.projectId;
};

const holdGround = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  items: ItemsToMake,
  worded: readonly Worded[],
  people: ReadonlySet<string>,
): Promise<Ground> => {
  const making = new Set(items.map(({ id }) => id));
  const referable = await holdReferable(
    transaction,
    context.workspaceId,
    worded.map(({ references }) => references.filter((id) => !making.has(id))),
  );
  // What the first item's words refuse is said before what its project does.
  requireReferableAmong(referable, worded[0]?.references ?? []);
  const projectId = projectOf(items);
  const inputs = items.map(({ input }) => input);
  const projectIds = projectId === undefined ? [] : [projectId];
  const outside = known(inputs.map(({ parentId }) => parentId)).filter((id) => !making.has(id));
  const places =
    projectId === undefined ? null : await holdPlaces(transaction, context, projectId, outside);
  return {
    referable,
    places,
    lastRanks:
      projectId === undefined
        ? new Map()
        : await lastRanks(transaction, projectId, [
            ...(inputs.some(({ parentId }) => parentId === undefined) ? [null] : []),
            ...outside,
          ]),
    labels: await holdLabels(
      transaction,
      projectIds,
      known(inputs.flatMap(({ labelIds }) => labelIds ?? [])),
    ),
    fields: await holdFields(
      transaction,
      projectIds,
      inputs.flatMap(({ fieldValues }) => (fieldValues === undefined ? [] : [fieldValues])),
      people,
    ),
    // Last before the writing (`lock-order.ts`).
    limits:
      places === null
        ? new Map()
        : await holdHardLimits(transaction, statusesFilledBy(places, inputs)),
  };
};

/** Asks of each item, in the order given, what a make of it alone would after those before it were made. */
const judged = (
  context: WorkspaceContext,
  permissions: PermissionTable,
  items: readonly Worded[],
  ground: Ground,
): readonly Judged[] => {
  const made = new Map<string, Place>();
  const ranks = new Map(ground.lastRanks);
  const coming = new Map<string, number>();
  return items.map((item) => {
    const { id, input, references } = item;
    // An item may refer to one made before it.
    requireReferableAmong(ground.referable, references, made);
    const place = placeOfNew(context, permissions, ground.places, made, input);
    const rank =
      place.project_id === null
        ? null
        : nextRank(
            { projectId: place.project_id, parentId: place.parent_id },
            ranks.get(place.parent_id) ?? null,
          );
    ranks.set(place.parent_id, rank);
    requireLabelsAmong(ground.labels, place.project_id, input.labelIds ?? []);
    const writes = fieldWritesOf(ground.fields, place.project_id, input.fieldValues ?? {});
    if (ground.places !== null && !holdsOthers(ground.places.shape, place.type_id))
      cardComesTo(ground.limits, coming, place.status_id);
    made.set(id, place);
    return { ...item, place, rank, writes };
  });
};

/** The rows, in one statement, answered in the order given. */
const insertRows = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  items: readonly Judged[],
  firstNumber: number | null,
  now: Date,
): Promise<readonly ItemRow[]> => {
  const rows = await transaction
    .insertInto('work_items')
    .values(
      items.map(({ id, input, place, rank }, at) => ({
        id,
        workspace_id: context.workspaceId,
        number: firstNumber === null ? null : firstNumber + at,
        rank,
        title: input.title.trim(),
        body: input.body ?? '',
        body_format: input.bodyFormat ?? 'plain',
        priority: input.priority ?? 'none',
        assignee_id: input.assigneeId ?? null,
        created_by: context.userId,
        created_at: now,
        updated_at: now,
        updated_by: context.userId,
        ...placeColumns(place),
        // Made done, it was finished as it was made.
        completed_at: place.state === 'done' ? now : null,
        starts_on: input.startsOn ?? null,
        due_on: input.dueOn ?? null,
        estimate_minutes: input.estimateMinutes ?? null,
      })),
    )
    .returning(ITEM_COLUMNS)
    .execute();
  const written = new Map(rows.map((row) => [row.id, row]));
  return items.flatMap(({ id }) => written.get(id) ?? []);
};

/** Tells each assignee of each item they are given; the maker's own are theirs to know (`NotificationSink`). */
const tellAssignees = async (
  transaction: ProjectsTx,
  inbox: NotificationSink,
  context: WorkspaceContext,
  rows: readonly ItemRow[],
): Promise<readonly WrittenNotice[]> => {
  const notices = rows.flatMap((row) =>
    row.assignee_id === null ? [] : [assignedNotice(row, row.assignee_id)],
  );
  return notices.length === 0 ? [] : await inbox.notifyMany(transaction, context, notices);
};

const writeMade = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  items: readonly Judged[],
  projectId: string | undefined,
  inbox: NotificationSink,
): Promise<MadeItems> => {
  const firstNumber =
    projectId === undefined ? null : await nextItemNumbers(transaction, projectId, items.length);
  // The project's health before the make's first row, which its log is judged against.
  const watches = await watchesOf(transaction, clock, context, [projectId ?? null]);
  const now = clock.now();
  const rows = await insertRows(transaction, context, items, firstNumber, now);
  const [first, ...rest] = rows;
  if (first === undefined) throw new Error('a make makes at least one item');
  const placed = items.map(({ id, input, place, writes }) => ({
    id,
    project_id: place.project_id,
    labelIds: input.labelIds ?? [],
    writes,
  }));
  await putLabelsOn(transaction, context, placed);
  await putValuesOn(transaction, context, placed);
  await addReferences(transaction, context, items, now);
  await recordAudits(
    transaction,
    clock,
    rows.map((row) => audit(context, 'work_item.created', row.id)),
  );
  // Its maker and its assignee follow it (design §6.16), in the lock order: the new rows are this transaction's own.
  await followAsMade(transaction, context, rows);
  const told = await tellAssignees(transaction, inbox, context, rows);
  // Last, after every row the make holds (`events.ts`).
  await recordItemChange(transaction, clock, context, watches, {
    id: first.id,
    typeId: first.type_id,
    before: null,
    after: first,
  });
  return { items: [toWorkItem(first), ...rest.map(toWorkItem)], told };
};

/**
 * Makes items in one project (or in none), in the order given, so a later one may name an earlier one as its parent or in its
 * words. All of them, or none.
 */
export const createWorkItems = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  permissions: PermissionTable,
  items: ItemsToMake,
  inbox: NotificationSink,
): Promise<MadeItems> => {
  requireWriter(context);
  await lockWorkspace(transaction, context);
  const people = await holdPeople(transaction, context, items);
  await requireRoom(transaction, context, items.length);
  const worded = items.map((item): Worded => ({
    ...item,
    references: descriptionReferences(item.input.body ?? '', item.input.bodyFormat ?? 'plain'),
  }));
  const ground = await holdGround(transaction, context, items, worded, people);
  const allowed = judged(context, permissions, worded, ground);
  return await writeMade(transaction, clock, context, allowed, projectOf(items), inbox);
};

/**
 * The id of the item at `at` of a make: a version 7 id whose first twelve random bits count instead, so the items of one moment, which
 * the lists order by id, stand in the order they were given.
 */
export const idInMake = (now: Date, at: number): string =>
  newId(now, (bytes) => {
    crypto.getRandomValues(bytes);
    bytes[0] = at >> 4;
    bytes[1] = ((at & 0xf) << 4) | ((bytes[1] ?? 0) & 0xf);
  });
