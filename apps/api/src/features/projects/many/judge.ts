/**
 * One change of a request of many, judged: the rules of a single change (`updateWorkItem`), in its order, by the same refusals, on
 * what the request read under its locks and on where the changes accepted before it left the items. Pure: no statement, no clock.
 */
import {
  WORK_ITEM_DEPTH_MAX,
  type ChangeWorkItemsRequest,
  type ItemFieldValues,
} from '@purlay/types';
import { AppError } from '../../../platform/errors';
import type { PermissionTable } from '../../../platform/module-kit/permissions';
import type { WorkspaceContext } from '../../../platform/tenancy';
import { blockedBy, leadRequired, sayOver, type OpenBlocker } from '../blocking';
import { dateOf, dayOf } from '../dates';
import { itemsOpenUnder, parentDone, requireCloser } from '../gate';
import { changedValues, fieldWritesOf, type FieldWrite, type FieldsHeld } from '../item-fields';
import { requireLabelsAmong, sameLabels } from '../item-labels';
import { changedMeanwhile, invalid, itemNotFound, type Place } from '../item-row';
import type { HeldProjects } from '../lock-order';

import {
  depthBelow,
  firstStatusOf,
  holdsOthers,
  requireNothingOfAProject,
  statusOf,
  underItself,
  type Shape,
} from '../place';
import { AFTER_REFUSALS, type SiblingSet } from '../rank';
import { requireStartNotAfterDue } from '../dates-in-order';
import { wipLimitReached } from '../wip-limit';
import { projectArchived } from '../write-rule';
import type { Orders } from './orders';
import type { WaitsOn } from './turns';
import type { Waits } from './waits';
import type { HeldItem, World } from './world';

/** One change of the request. */
export type Change = ChangeWorkItemsRequest['changes'][number];

/** A project's types and statuses, each status with its hard limit, `null` for none. */
export interface HeldShape extends Pick<Shape, 'types'> {
  readonly statuses: readonly (Shape['statuses'][number] & { readonly hardLimit: number | null })[];
}

/** An item at the far end of a `blocks` link, with its state as it was read. */
export interface FarEnd {
  readonly id: string;
  readonly project_id: string | null;
  readonly state: 'open' | 'done';
}

/** What the request read under its locks, and what the changes accepted so far make of it: `world`, `orders`, `cards` and `waits`. */
export interface Plan {
  readonly context: WorkspaceContext;
  readonly permissions: PermissionTable;
  /** The items named, by id: of this workspace and in use. */
  readonly items: ReadonlyMap<string, HeldItem>;
  /** Every item held: those named, the branches that move, and the parents asked. */
  readonly held: readonly HeldItem[];
  readonly projects: HeldProjects;
  readonly shapes: ReadonlyMap<string, HeldShape>;
  /** The people named who may be given an item. */
  readonly people: ReadonlySet<string>;
  readonly blockers: ReadonlyMap<string, readonly (OpenBlocker & FarEnd)[]>;
  readonly dependants: ReadonlyMap<string, readonly FarEnd[]>;
  readonly worn: ReadonlyMap<string, readonly string[]>;
  readonly labels: ReadonlyMap<string, string>;
  readonly values: ReadonlyMap<string, ItemFieldValues>;
  readonly fields: FieldsHeld;
  readonly world: World;
  readonly orders: Orders;
  readonly waits: Waits;
  /** How many cards each status with a hard limit holds, of those a change may bring one to. */
  readonly cards: Map<string, number>;
}

/** What a change accepted makes of its item. */
export interface Accepted {
  readonly before: HeldItem;
  readonly after: HeldItem;
  /** The labels it is to wear, when they change. */
  readonly labelIds?: readonly string[];
  readonly writes: readonly FieldWrite[];
  /** Whether anything of the item but its place among its siblings changes. */
  readonly content: boolean;
}

/**
 * A refusal for how another item stands, or for what is full: it may come right as others are changed, and `waitsOn` says which. An
 * item is named by its id, for its state and its place; what is under one by `under`; the room in a status by the status's id.
 */
export class NotYet extends Error {
  readonly refusal: AppError;
  readonly waitsOn: WaitsOn;
  constructor(refusal: AppError, waitsOn: WaitsOn) {
    super(refusal.message);
    this.refusal = refusal;
    this.waitsOn = waitsOn;
  }
}

/** The branch under an item: something in it was finished or reopened, came or went. */
const under = (itemId: string): string => `under ${itemId}`;

/** Waits on these as long as `refused` holds. */
const whileIt =
  (refused: () => boolean, keys: () => readonly string[]): WaitsOn =>
  () =>
    refused() ? keys() : null;

/** Waits until none of these is in `state` any more, on one after the other: an item is finished or reopened once in a request. */
const untilNone = (
  ends: readonly FarEnd[],
  state: FarEnd['state'],
  stateOf: (end: FarEnd) => FarEnd['state'],
): WaitsOn => {
  let at = 0;
  return () => {
    for (let end = ends[at]; end !== undefined; end = ends[(at += 1)])
      if (stateOf(end) === state) return [end.id];
    return null;
  };
};

/** What the change asks of the item's status, before any rule is asked: its state, and in a project its status. */
const standingOf = (
  shape: HeldShape | null,
  item: Place,
  set: Change['set'],
): Pick<Place, 'status_id' | 'state'> => {
  if (shape === null) {
    requireNothingOfAProject(set);
    return { status_id: null, state: set.state ?? item.state };
  }
  const status =
    set.status !== undefined
      ? statusOf(shape, set.status, 'status')
      : set.state !== undefined && set.state !== item.state
        ? firstStatusOf(shape, set.state)
        : undefined;
  return status === undefined
    ? { status_id: item.status_id, state: item.state }
    : { status_id: status.id, state: status.category };
};

/** The item the change names, held, of a project in use. */
const itemOf = (plan: Plan, itemId: string): HeldItem => {
  const held = plan.items.get(itemId);
  if (held === undefined) throw itemNotFound();
  // One above it may have been moved, and taken it along.
  const item = { ...held, depth: plan.world.find(itemId)?.depth ?? held.depth };
  if (item.project_id === null) return item;
  const project = plan.projects.get(item.project_id);
  // Moved to another project between the look and the lock: that one is not held.
  if (project === undefined) throw changedMeanwhile();
  if (project.archived) throw projectArchived();
  return item;
};

/** The item with the fields the change gives, those it does not name as they are. */
const withFields = (plan: Plan, item: HeldItem, set: Change['set']): HeldItem => {
  if (set.state !== undefined && set.status !== undefined)
    throw invalid('status', 'Give a status or a state, not both.');
  if (set.assigneeId !== undefined && set.assigneeId !== null && !plan.people.has(set.assigneeId))
    throw invalid('assigneeId', 'Choose a current member of this workspace.');
  const shape = item.project_id === null ? null : (plan.shapes.get(item.project_id) ?? null);
  if (item.project_id === null && set.after !== undefined)
    throw invalid('after', AFTER_REFUSALS.noProject);
  return {
    ...item,
    ...standingOf(shape, item, set),
    parent_id: set.parentId === undefined ? item.parent_id : set.parentId,
    priority: set.priority ?? item.priority,
    assignee_id: set.assigneeId === undefined ? item.assignee_id : set.assigneeId,
    starts_on: dayGiven(set.startsOn, item.starts_on),
    due_on: dayGiven(set.dueOn, item.due_on),
    estimate_minutes:
      set.estimateMinutes === undefined ? item.estimate_minutes : set.estimateMinutes,
  };
};

/** Whether a field of the item's own row differs. */
const differs = (item: HeldItem, after: HeldItem): boolean =>
  (
    ['status_id', 'state', 'parent_id', 'priority', 'assignee_id', 'estimate_minutes'] as const
  ).some((column) => after[column] !== item[column]) ||
  dayOf(after.starts_on) !== dayOf(item.starts_on) ||
  dayOf(after.due_on) !== dayOf(item.due_on);

/** The item as the change asks, before any rule of its place is asked: `null` when it is so already. */
const askedOf = (plan: Plan, item: HeldItem, set: Change['set']): Accepted | null => {
  const after = withFields(plan, item, set);
  if (set.labelIds !== undefined) requireLabelsAmong(plan.labels, item.project_id, set.labelIds);
  const labelIds =
    set.labelIds === undefined || sameLabels(set.labelIds, plan.worn.get(item.id) ?? [])
      ? undefined
      : set.labelIds;
  const writes = changedValues(
    plan.values.get(item.id) ?? {},
    set.fieldValues === undefined
      ? []
      : fieldWritesOf(plan.fields, item.project_id, set.fieldValues),
  );
  const content = labelIds !== undefined || writes.length > 0 || differs(item, after);
  if (!content && (set.after === undefined || isAfter(plan, item, set.after))) return null;
  return { before: item, after, ...(labelIds === undefined ? {} : { labelIds }), writes, content };
};

const dayGiven = (given: string | null | undefined, held: Date | null): Date | null =>
  given === undefined ? held : given === null ? null : dateOf(given);

/** The siblings an item is among where it stands, `null` for one in no project. */
const siblingsOf = ({ project_id: projectId, parent_id: parentId }: Place): SiblingSet | null =>
  projectId === null ? null : { projectId, parentId };

/** Whether the item is right after the sibling named already, or the first when none is. */
const isAfter = (plan: Plan, item: HeldItem, after: string | null): boolean => {
  const set = siblingsOf(item);
  return set !== null && plan.orders.before(set, item.id) === after;
};

/** Where the item's own branch is put: the depth it takes under its new parent, none of it over the parent, and no circle closed. */
const depthOf = (plan: Plan, { before, after }: Accepted): number => {
  if (after.parent_id === before.parent_id) return before.depth;
  if (after.parent_id === null) return 1;
  const { world } = plan;
  const parentId = after.parent_id;
  const parentAndAbove = (): readonly string[] => [parentId, ...world.above(parentId)];
  const inItself = (): boolean => parentAndAbove().includes(before.id);
  if (inItself()) throw new NotYet(underItself(), whileIt(inItself, parentAndAbove));
  const parent = world.find(parentId);
  const shape = plan.shapes.get(after.project_id ?? '');
  try {
    return depthBelow(
      parent?.project_id === after.project_id ? parent : undefined,
      shape !== undefined && holdsOthers(shape, after.type_id),
      world.heightOf(before.id),
    );
  } catch (error) {
    // What is above the parent, or under the item, may move and make room.
    if (error instanceof AppError && error.body.code === 'DEPTH_LIMIT')
      throw new NotYet(
        error,
        whileIt(
          () =>
            (world.find(parentId)?.depth ?? 0) + world.heightOf(before.id) > WORK_ITEM_DEPTH_MAX,
          () => [under(before.id), ...parentAndAbove()],
        ),
      );
    throw error;
  }
};

/** An item put under another, or reopened there, needs that one open (`requireOpenParent`). */
const passParent = (plan: Plan, { before, after }: Accepted): void => {
  const { parent_id: parentId } = after;
  const reopens = before.state === 'done' && after.state === 'open';
  if (parentId === null || (parentId === before.parent_id && !reopens)) return;
  const parent = plan.world.find(parentId);
  if (parent === undefined) throw changedMeanwhile();
  if (parent.state !== 'done') return;
  throw new NotYet(
    parentDone(isContainer(plan, parent)),
    whileIt(
      () => plan.world.find(parentId)?.state === 'done',
      () => [parentId],
    ),
  );
};

const isContainer = (plan: Plan, { project_id: projectId, type_id: typeId }: Place): boolean => {
  const shape = projectId === null ? undefined : plan.shapes.get(projectId);
  return shape !== undefined && holdsOthers(shape, typeId);
};

/** A container's close and reopen are its gatekeeper's, and nothing finishes over an open item under it (`passContainerGate`). */
const passGate = (plan: Plan, { before, after }: Accepted): void => {
  if (after.state === before.state || after.project_id === null) return;
  const container = isContainer(plan, after);
  if (container) requireCloser(plan.context, plan.permissions, plan.projects, after.project_id);
  if (after.state === 'open') return;
  const open = plan.world.openUnder(after.id);
  if (open === 0) return;
  const done = plan.shapes
    .get(after.project_id)
    ?.statuses.filter(({ category }) => category === 'done');
  throw new NotYet(
    itemsOpenUnder(open, container, (done?.length ?? 0) > 1),
    whileIt(
      () => plan.world.openUnder(after.id) > 0,
      () => [under(after.id)],
    ),
  );
};

/** What blocks the item is done before it finishes, and what waits on it is open, or is its lead's, before it reopens (`blocking.ts`). */
const passLinks = (plan: Plan, { before, after }: Accepted): void => {
  if (after.state === before.state) return;
  const { context, permissions, projects, world } = plan;
  const stateOf = (end: FarEnd): 'open' | 'done' => world.find(end.id)?.state ?? end.state;
  if (after.state === 'done') {
    const open = (plan.blockers.get(after.id) ?? []).filter((end) => stateOf(end) === 'open');
    if (open.length === 0) return;
    const { allowed } = sayOver(context, permissions, projects, [before.project_id]);
    throw new NotYet(blockedBy(open, allowed), untilNone(open, 'open', stateOf));
  }
  const done = (plan.dependants.get(after.id) ?? []).filter((end) => stateOf(end) === 'done');
  if (done.length === 0) return;
  const sayOf = (ends: readonly FarEnd[]): ReturnType<typeof sayOver> =>
    sayOver(
      context,
      permissions,
      projects,
      ends.map((end) => end.project_id),
    );
  const say = sayOf(done);
  if (say.allowed) return;
  const inTheWay = done.filter((end) => !sayOf([end]).allowed);
  throw new NotYet(leadRequired('reopen', say.leadless), untilNone(inTheWay, 'done', stateOf));
};

/** The sibling the item is put after is one where it lands (`rankFor`). */
const passOrder = (plan: Plan, after: HeldItem, sibling: string | null | undefined): void => {
  if (sibling === undefined || sibling === null) return;
  if (sibling === after.id) throw invalid('after', AFTER_REFUSALS.itself);
  const set = siblingsOf(after);
  if (set === null || plan.orders.holds(set, sibling)) return;
  throw new NotYet(
    invalid('after', AFTER_REFUSALS.noSibling),
    whileIt(
      () => !plan.orders.holds(set, sibling),
      () => [sibling],
    ),
  );
};

/** The status the item comes to has room for one card more under its hard limit (`requireWipRoom`). */
const passLimit = (plan: Plan, { before, after }: Accepted): void => {
  const { status_id: statusId, project_id: projectId } = after;
  if (statusId === null || projectId === null || statusId === before.status_id) return;
  const limit =
    plan.shapes.get(projectId)?.statuses.find(({ id }) => id === statusId)?.hardLimit ?? null;
  if (limit === null || isContainer(plan, after)) return;
  const count = plan.cards.get(statusId) ?? 0;
  if (count < limit) return;
  throw new NotYet(
    wipLimitReached(statusId, limit, count, 1),
    whileIt(
      () => (plan.cards.get(statusId) ?? 0) >= limit,
      () => [statusId],
    ),
  );
};

/** What the change makes of its item, `null` when it is as asked already; a refusal is thrown, `NotYet` for one that may come right. */
export const judge = (plan: Plan, { itemId, expectedUpdatedAt, set }: Change): Accepted | null => {
  const item = itemOf(plan, itemId);
  const asked = askedOf(plan, item, set);
  // Before the look it was made against: a request sent twice finds its own work done, and is told so.
  if (asked === null) return null;
  if (
    expectedUpdatedAt !== undefined &&
    Date.parse(expectedUpdatedAt) !== item.updated_at.getTime()
  )
    throw changedMeanwhile();
  requireStartNotAfterDue(
    dayOf(asked.after.starts_on),
    dayOf(asked.after.due_on),
    set.startsOn !== undefined,
  );
  const placed: Accepted = { ...asked, after: { ...asked.after, depth: depthOf(plan, asked) } };
  passParent(plan, placed);
  if (placed.after.parent_id !== null && placed.after.parent_id !== item.parent_id)
    plan.waits.requireNoCircle(item.id, placed.after.parent_id);
  passGate(plan, placed);
  passLinks(plan, placed);
  passOrder(plan, placed.after, set.after);
  passLimit(plan, placed);
  return placed;
};

/** Moves the card between the counts of its two statuses, and answers the one that has more room for it. */
const moveCard = (plan: Plan, { before, after }: Accepted): readonly string[] => {
  if (after.status_id === before.status_id || isContainer(plan, after)) return [];
  for (const [statusId, by] of [
    [before.status_id, -1],
    [after.status_id, 1],
  ] as const) {
    const count = statusId === null ? undefined : plan.cards.get(statusId);
    if (statusId !== null && count !== undefined) plan.cards.set(statusId, count + by);
  }
  return before.status_id === null ? [] : [before.status_id];
};

/**
 * Lets the others be judged with the change made: where the item and its branch are, its place, and the cards of its status. Answers
 * what stands otherwise since, by the names a `NotYet` waits on.
 */
export const accept = (plan: Plan, accepted: Accepted, set: Change['set']): readonly string[] => {
  const { before, after } = accepted;
  const { world } = plan;
  const to = siblingsOf(after);
  const moves = after.parent_id !== before.parent_id;
  const places = to !== null && (moves || !isPlaced(plan, before, set.after));
  const levels = after.depth - before.depth;
  const below = levels === 0 ? [] : world.branchOf(before.id).slice(1);
  const aboveBefore = world.above(before.id);
  world.put(after);
  for (const item of below) world.put({ ...item, depth: item.depth + levels });
  if (moves) plan.waits.moved(after.id);
  if (places) plan.orders.place(after.id, to, set.after);
  return [
    after.id,
    ...new Set([...aboveBefore, ...world.above(after.id)].map(under)),
    ...moveCard(plan, accepted),
  ];
};

/** Whether an item that stays among its siblings keeps its key: no place is given, or it has it. */
const isPlaced = (plan: Plan, item: HeldItem, after: string | null | undefined): boolean =>
  after === undefined || isAfter(plan, item, after);
