/**
 * Where an item goes (D-364 design §6.1, D-366 design §6.11): a project and its type, status and parent there, or none of them;
 * its depth under its parent; what a move between projects maps it to (`move.ts`); and the room of the project and of the
 * workspace for more.
 */
import {
  WORK_ITEMS_PER_PROJECT_MAX,
  WORK_ITEMS_PER_WORKSPACE_MAX,
  WORK_ITEM_DEPTH_MAX,
  type CreateWorkItemRequest,
  type UpdateWorkItemRequest,
  type WorkItemState,
} from '@purlay/types';
import { AppError } from '../../platform/errors';
import type { PermissionTable } from '../../platform/module-kit/permissions';
import { limitFor, passes } from '../../platform/quotas';
import type { WorkspaceContext } from '../../platform/tenancy';
import {
  MAKE_CONTAINER_REFUSAL,
  MAKE_DONE_REFUSAL,
  requireGatekeeper,
  requireOpenParent,
} from './gate';
import { invalid, type ItemRow, type Place } from './item-row';
import { liveItems } from './live-items';
import { lockWorkspace, type LockedItem } from './lock-order';
import { heightOf, isInBranch, moveTarget, type BranchItem, type Destination } from './move';
import type { ProjectsTx } from './schema';
import { projectArchived } from './write-rule';

/**
 * Whether the project may hold `adding` more items (one, but for a restore of several), counted under the workspace's row locked, as the workspace's count is: a make and
 * a move into the same project at once cannot both be the last.
 */
export const requireProjectRoom = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  projectId: string,
  adding = 1,
): Promise<void> => {
  await lockWorkspace(transaction, context);
  const held = await transaction
    .selectFrom(liveItems())
    .select((builder) => builder.fn.countAll<string>().as('count'))
    .where('project_id', '=', projectId)
    .executeTakeFirstOrThrow();
  if (Number(held.count) + adding > WORK_ITEMS_PER_PROJECT_MAX) throw projectFull();
};

export const projectFull = (): AppError =>
  new AppError({
    code: 'PROJECT_ITEMS_LIMIT',
    message: `A project holds at most ${String(WORK_ITEMS_PER_PROJECT_MAX)} items; move or delete some first.`,
  });

/**
 * Whether the workspace may hold `adding` more items, counted under its row, which the caller has locked (`lockWorkspace`), so
 * that two makes at the cap cannot both be the last: one for a make, a template's ready-made items for a project made from one.
 */
export const requireRoom = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  adding = 1,
): Promise<void> => {
  const { held, limit } = await workspaceItems(transaction, context);
  if (passes(limit, held, adding)) throw workspaceFull(limit);
};

/** How many items in use the workspace holds, and how many it may. */
export const workspaceItems = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
): Promise<{ readonly held: number; readonly limit: number | null }> => {
  const held = await transaction
    .selectFrom(liveItems())
    .select((builder) => builder.fn.countAll<string>().as('count'))
    .where('workspace_id', '=', context.workspaceId)
    .executeTakeFirstOrThrow();
  // The workspace's own limit when the operator set one (`quota:set`), else the same for every workspace.
  const limit = await limitFor(
    transaction,
    context.workspaceId,
    'projects:items',
    WORK_ITEMS_PER_WORKSPACE_MAX,
  );
  return { held: Number(held.count), limit };
};

export const workspaceFull = (limit: number | null): AppError =>
  new AppError({
    code: 'WORK_ITEMS_LIMIT',
    message: `A workspace holds at most ${String(limit)} work items; delete some first.`,
  });

/** A project's types and statuses, each in its order, as an item is placed by them, and whether it is archived. */
export interface Shape extends Destination {
  readonly statuses: readonly (Destination['statuses'][number] & { readonly name: string })[];
  readonly archived: boolean;
  /** Its lead: held for a make, which locks the row for no key update, and so what a make's gate reads (`requireGatekeeper`). */
  readonly leadId: string | null;
}

/**
 * The project of this workspace an item is placed in, with its types and statuses, under a key-share lock: a change of the
 * project's types or statuses (`projects.ts`, `usedIn`) locks its rows for update, so it either sees this item or waits for it,
 * and the category read here is the one the item is written with. A project of another workspace is as absent as one that is not.
 * A make holds the project's row for no key update instead, which it numbers its item under (`nextItemNumber`): taken here,
 * before its types, as a change of the shape takes the project before them, and before any item (`lock-order.ts`).
 */
const requireShape = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  projectId: string,
  numbering = false,
): Promise<Shape> => {
  const found = transaction
    .selectFrom('projects')
    .select(['archived_at', 'lead_id'])
    .where('id', '=', projectId)
    .where('workspace_id', '=', context.workspaceId);
  const project = await (
    numbering ? found.forNoKeyUpdate() : found.forKeyShare()
  ).executeTakeFirst();
  if (project === undefined) throw invalid('projectId', 'Choose a project of this workspace.');
  const types = await transaction
    .selectFrom('project_types')
    .select(['id', 'position', 'contains'])
    .where('project_id', '=', projectId)
    .orderBy('position')
    .forKeyShare()
    .execute();
  const statuses = await transaction
    .selectFrom('project_statuses')
    .select(['id', 'position', 'category', 'name'])
    .where('project_id', '=', projectId)
    .orderBy('position')
    .forKeyShare()
    .execute();
  return {
    projectId,
    types,
    statuses,
    archived: project.archived_at !== null,
    leadId: project.lead_id,
  };
};

/**
 * An archived project is out of sight (design §6.4): nothing is made in it or moved into it, where nobody would see it arrive.
 * The routes refuse it before they read the body (`write-rule.ts`, D-371); this holds the make or move that read the project
 * in use just before an archiving committed, with the same answer. One that read it before the archiving began lands, and
 * is then one more of the project's, hidden with the rest.
 */
const requireNotArchived = (shape: Shape): void => {
  if (shape.archived) throw projectArchived();
};

/** The project's first status of a category: what a state given in a project means. */
export const firstStatusOf = <Status extends Shape['statuses'][number]>(
  shape: { readonly statuses: readonly Status[] },
  state: WorkItemState,
): Status => {
  const status = shape.statuses.find((row) => row.category === state);
  // A project keeps at least one status of each category (`shape.ts`), so there is always one.
  if (status === undefined) throw invalid('state', `This project has no ${state} status.`);
  return status;
};

/** A status of the project, named on a make as `statusId` and on a change as `status`. */
export const statusOf = <Status extends Shape['statuses'][number]>(
  shape: { readonly statuses: readonly Status[] },
  statusId: string,
  field: 'statusId' | 'status',
): Status => {
  const status = shape.statuses.find((row) => row.id === statusId);
  if (status === undefined) throw invalid(field, 'Choose a status of this project.');
  return status;
};

export const holdsOthers = (shape: Pick<Shape, 'types'>, typeId: string | null): boolean =>
  shape.types.find((row) => row.id === typeId)?.contains === true;

/**
 * A parent is an item of the same project (D-366, design §6.11): a stage, or any item that is no stage, so that a task holds
 * sub-tasks; an item that holds others (a stage, an epic, a milestone) sits only at the top. The item goes one level below its
 * parent, and with the `height` levels of its own branch it stays within `WORK_ITEM_DEPTH_MAX`, else `409 DEPTH_LIMIT` says
 * where it would land and how tall its branch is. Read under a key-share lock, so the parent is not deleted between this read
 * and the write that names it; the same lock the gate's read of it then takes (`requireOpenParent`), so one row is never asked
 * for in two strengths. Answers the depth the item takes.
 */
const requireParent = async (
  transaction: ProjectsTx,
  projectId: string,
  parentId: string,
  childHoldsOthers: boolean,
  height = 1,
): Promise<number> =>
  depthBelow(
    childHoldsOthers
      ? undefined
      : await transaction
          .selectFrom(liveItems())
          .select('depth')
          .where('id', '=', parentId)
          .where('project_id', '=', projectId)
          .forKeyShare()
          .executeTakeFirst(),
    childHoldsOthers,
    height,
  );

/** The rule of `requireParent`, on the parent as it was read: `undefined` for none of the item's project. */
export const depthBelow = (
  parent: { readonly depth: number } | undefined,
  childHoldsOthers: boolean,
  height: number,
): number => {
  if (childHoldsOthers)
    throw invalid(
      'parentId',
      'An item that holds others sits at the top of its project, not inside another.',
    );
  if (parent === undefined) throw invalid('parentId', 'Choose an item of the same project.');
  const depth = parent.depth + 1;
  if (depth + height - 1 > WORK_ITEM_DEPTH_MAX) {
    throw new AppError({
      code: 'DEPTH_LIMIT',
      message: `Items nest ${String(WORK_ITEM_DEPTH_MAX)} levels at most; this would put ${height === 1 ? 'it' : `a branch ${String(height)} levels tall`} at level ${String(depth)}.`,
      details: { depth, height },
    });
  }
  return depth;
};

/**
 * The depth an item put back from the trash takes under the parent it was deleted from (`trash-restore.ts`), or `null` when that
 * takes it no longer: it is gone or in the trash itself, in another project, done over an open item, or too deep for the `height`
 * levels of the item's own branch. Held for key share, as a make under it is.
 */
export const depthUnder = async (
  transaction: ProjectsTx,
  projectId: string,
  parentId: string,
  state: WorkItemState,
  height: number,
): Promise<number | null> => {
  const parent = await transaction
    .selectFrom(liveItems())
    .select(['depth', 'state'])
    .where('id', '=', parentId)
    .where('project_id', '=', projectId)
    .forKeyShare()
    .executeTakeFirst();
  if (parent === undefined || (parent.state === 'done' && state === 'open')) return null;
  const depth = parent.depth + 1;
  return depth + height - 1 > WORK_ITEM_DEPTH_MAX ? null : depth;
};

/**
 * The items under a moved item follow it by as many levels as it moved, in one statement; the depth key checks the branch at the
 * commit, when it is whole (`projects/0008`). They were locked with it, deepest first.
 */
export const moveBranchBelow = async (
  transaction: ProjectsTx,
  itemId: string,
  branch: readonly LockedItem[],
  levels: number,
): Promise<void> => {
  const below = branch.filter((row) => row.id !== itemId).map((row) => row.id);
  if (levels === 0 || below.length === 0) return;
  await transaction
    .updateTable('work_items')
    .set((builder) => ({
      depth: builder('depth', '+', levels),
      parent_depth: builder('parent_depth', '+', levels),
    }))
    .where('id', 'in', below)
    .execute();
};

const NO_PROJECT = {
  project_id: null,
  type_id: null,
  status_id: null,
  parent_id: null,
  depth: 1,
} as const;

/** Where a new item goes: in no project, open; or in the project named, by what was given and the project's first rows. */
export const placeOfNew = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  permissions: PermissionTable,
  input: CreateWorkItemRequest,
): Promise<Place> => {
  if (input.projectId === undefined) {
    for (const field of ['typeId', 'statusId', 'parentId'] as const) {
      if (input[field] !== undefined)
        throw invalid(field, 'Only an item in a project has one: name the project.');
    }
    return { ...NO_PROJECT, state: 'open' };
  }
  const shape = await requireShape(transaction, context, input.projectId, true);
  requireNotArchived(shape);
  await requireProjectRoom(transaction, context, shape.projectId);
  const type =
    input.typeId === undefined
      ? shape.types.find((row) => !row.contains)
      : shape.types.find((row) => row.id === input.typeId);
  if (type === undefined) throw invalid('typeId', 'Choose a type of this project.');
  const status =
    input.statusId === undefined
      ? firstStatusOf(shape, 'open')
      : statusOf(shape, input.statusId, 'statusId');
  if (type.contains)
    requireGatekeeper(
      context,
      permissions,
      shape.leadId,
      status.category === 'done' ? MAKE_DONE_REFUSAL : MAKE_CONTAINER_REFUSAL,
    );
  const depth =
    input.parentId === undefined
      ? 1
      : await requireParent(transaction, shape.projectId, input.parentId, type.contains);
  const place: Place = {
    project_id: shape.projectId,
    type_id: type.id,
    status_id: status.id,
    parent_id: input.parentId ?? null,
    depth,
    state: status.category,
  };
  await requireOpenParent(transaction, null, place);
  return place;
};

/**
 * The next number of the project (design §6.26): its count of numbers given, raised by one under its row, which a make or a move
 * into it holds for no key update from before any item (`requireShape`, `lockProjectForNumbers`). Taken in the write's own
 * transaction, so a refused write gives none back and leaves no gap; never given twice, a deleted item's included.
 */
export const nextItemNumber = async (transaction: ProjectsTx, projectId: string): Promise<number> =>
  (
    await transaction
      .updateTable('projects')
      .set((builder) => ({ last_item_number: builder('last_item_number', '+', 1) }))
      .where('id', '=', projectId)
      .returning('last_item_number')
      .executeTakeFirstOrThrow()
  ).last_item_number;

/** What the move rule reads of an item: whether its type holds others, and whether it holds any now. */
const movingOf = async (
  transaction: ProjectsTx,
  before: ItemRow,
  state: WorkItemState,
): Promise<Parameters<typeof moveTarget>[0]> => {
  if (before.type_id === null) return { state, isContainer: false, hasChildren: false };
  const type = await transaction
    .selectFrom('project_types')
    .select('contains')
    .where('id', '=', before.type_id)
    .executeTakeFirstOrThrow();
  const child = await transaction
    .selectFrom(liveItems())
    .select('id')
    .where('parent_id', '=', before.id)
    .limit(1)
    .executeTakeFirst();
  return { state, isContainer: type.contains, hasChildren: child !== undefined };
};

const moved = async (
  transaction: ProjectsTx,
  before: ItemRow,
  state: WorkItemState,
  destination: Shape | null,
): Promise<Place> => {
  const plan = moveTarget(await movingOf(transaction, before, state), destination);
  if ('refused' in plan) throw invalid('projectId', plan.refused);
  return {
    project_id: plan.projectId,
    type_id: plan.typeId,
    status_id: plan.statusId,
    parent_id: plan.parentId,
    // An item moves between projects only with nothing under it, and lands at the top (design §6.11).
    depth: 1,
    state: plan.state,
  };
};

export const underItself = (): AppError =>
  invalid('parentId', 'An item cannot go under itself, or under an item it holds.');

/** An item in no project has neither a status nor a parent. */
export const requireNothingOfAProject = (
  input: Pick<UpdateWorkItemRequest, 'status' | 'parentId'>,
): void => {
  if (input.status !== undefined)
    throw invalid('status', 'An item in no project has no status: give it a state.');
  if (input.parentId !== undefined && input.parentId !== null)
    throw invalid('parentId', 'Only an item in a project sits inside another.');
};

/**
 * Where a change puts the item. A project other than its own moves it first (design §6.1), and a status or a parent given with
 * the move is then the destination's; a state in a project is its first status of that category. A new parent within the project
 * moves the item's whole branch (D-366, design §6.11): never under the branch itself, and only where the branch's height leaves
 * its deepest item within three levels.
 */
export const placeAfter = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  before: ItemRow,
  input: UpdateWorkItemRequest,
  /** The item and every item under it, locked deepest first, when the change names a parent; else the item alone. */
  branch: readonly BranchItem[],
): Promise<Place> => {
  const state = input.state ?? before.state;
  const projectId = input.projectId === undefined ? before.project_id : input.projectId;
  const moves = projectId !== before.project_id;
  if (projectId === null) {
    requireNothingOfAProject(input);
    return moves ? await moved(transaction, before, state, null) : { ...NO_PROJECT, state };
  }
  const shape = await requireShape(transaction, context, projectId);
  let place: Place;
  if (moves) {
    requireNotArchived(shape);
    await requireProjectRoom(transaction, context, projectId);
    place = await moved(transaction, before, state, shape);
  } else {
    place =
      state === before.state
        ? before
        : { ...before, status_id: firstStatusOf(shape, state).id, state };
  }
  if (input.status !== undefined) {
    const status = statusOf(shape, input.status, 'status');
    place = { ...place, status_id: status.id, state: status.category };
  }
  if (input.parentId !== undefined) {
    if (input.parentId !== null && isInBranch(input.parentId, branch)) throw underItself();
    const depth =
      input.parentId === null
        ? 1
        : await requireParent(
            transaction,
            projectId,
            input.parentId,
            holdsOthers(shape, place.type_id),
            heightOf(before, branch),
          );
    place = { ...place, parent_id: input.parentId, depth };
  }
  await requireOpenParent(transaction, before, place);
  return place;
};
