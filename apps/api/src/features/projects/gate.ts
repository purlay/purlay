/**
 * The gates of a project's items (D-364 design §6.6, D-366 design §6.11): who passes a container's close, and the rule that no
 * parent is done over an open child. A container's close, either way, is the project's lead's or whoever holds
 * `projects.close-any-stage`; an item put under, or reopened under, a done parent is refused.
 */
import { AppError } from '../../platform/errors';
import type { PermissionTable } from '../../platform/module-kit/permissions';
import type { WorkspaceContext } from '../../platform/tenancy';
import type { ItemRow, Place } from './item-row';
import { liveItems } from './live-items';
import { leadIn, type HeldProjects } from './lock-order';
import type { ProjectsTx } from './schema';

const forbidden = (message: string): AppError => new AppError({ code: 'FORBIDDEN', message });

/**
 * The gate an item's write passes (design §6.6): put in a container it was not in, or reopened in one, it needs the container
 * open. The container is read under a key-share lock, which conflicts with the lock for update its close takes before it
 * counts its open items (`passContainerGate`): whichever asks second waits for the other's commit and then reads what it wrote,
 * so a close and this write never both pass. Key share and not share (design §6.6 says share): a write that changes no key of
 * the container, as the member-left and erasure sweeps over many items do, must not be waited for here, or a sweep that holds
 * the container and reaches for this item waits on a write that holds this item and reaches for the container.
 *
 * This file's writes take rows in the one order of `lock-order.ts`, so no two of them wait for each other in a circle: the
 * workspace's row (a make, a move: `lockWorkspace`), then the item's own, then its container's. A close takes the workspace's
 * only when it also moves, then the container's, and never an item's; a delete takes a container's items before the container
 * (`deleteWorkItem`). A project's delete, the departure sweep and the erasure hook take them in that order too.
 */
export const requireOpenParent = async (
  transaction: ProjectsTx,
  before: Place | null,
  after: Place,
): Promise<void> => {
  if (after.parent_id === null) return;
  const joins = before?.parent_id !== after.parent_id;
  const reopens = before?.state === 'done' && after.state === 'open';
  if (!joins && !reopens) return;
  const parent = await transaction
    .selectFrom(liveItems())
    .select(['state', 'type_id'])
    .where('id', '=', after.parent_id)
    .forKeyShare()
    .executeTakeFirstOrThrow();
  if (parent.state !== 'done') return;
  throw parentDone(await isContainerType(transaction, parent.type_id));
};

/** The refusal of an open item under a done one: a container, or an item with sub-items. */
export const parentDone = (container: boolean): AppError =>
  new AppError({
    code: 'CONTAINER_DONE',
    message: container
      ? 'The stage this item is in is done. Reopen the stage first.'
      : 'The item this sits under is done. Reopen it first.',
    details: { container },
  });

/** The permission to change a project's lead without being it, and to pass any gate, as the manifest declares it. */
export const PROJECTS_CLOSE_ANY_STAGE = 'projects.close-any-stage';

const CLOSE_REFUSAL = 'Only the project’s lead, or an owner or an admin, can close or reopen this.';
export const MAKE_DONE_REFUSAL =
  'Only the project’s lead, or an owner or an admin, can make this done.';
/** Decision 4: a container shapes the project's plan, so making one is the gatekeeper's, as passing it is. */
export const MAKE_CONTAINER_REFUSAL =
  'Only the project’s lead, or an owner or an admin, can add a stage, an epic or a milestone.';
const MOVE_REFUSAL =
  'Only the lead of the project it leaves and of the one it enters, or an owner or an admin, can move this.';

/**
 * Whether the caller passes the project's gates (design §6.7): its lead, or whoever holds the permission to pass any; with no lead,
 * only the latter. Every door to a passed gate asks it: a close or a reopen, a stage made done, and a stage carried into or out
 * of a project, which would otherwise let a member close a stage in a project they lead and carry it back. `leadId` is the
 * project's lead as the write read it under its hold of the project (`holdProjects`, a make's `requireShape`), so a change of
 * lead at the same moment is before it or after it.
 */
export const requireGatekeeper = (
  context: WorkspaceContext,
  permissions: PermissionTable,
  leadId: string | null,
  refusal: string,
): void => {
  if (permissions.holds(context.role, PROJECTS_CLOSE_ANY_STAGE)) return;
  if (leadId !== context.userId) throw forbidden(refusal);
};

/** A container closed or reopened in a project: its gatekeeper's, whose lead is asked only of who does not hold the permission. */
export const requireCloser = (
  context: WorkspaceContext,
  permissions: PermissionTable,
  held: HeldProjects,
  projectId: string,
  refusal = CLOSE_REFUSAL,
): void => {
  if (permissions.holds(context.role, PROJECTS_CLOSE_ANY_STAGE)) return;
  requireGatekeeper(context, permissions, leadIn(held, projectId), refusal);
};

/** Those of these types whose items hold others: an item of one is a container, and so a gate. */
export const containerTypesAmong = async (
  transaction: ProjectsTx,
  typeIds: readonly (string | null)[],
): Promise<ReadonlySet<string>> => {
  const ids = [...new Set(typeIds)].filter((id): id is string => id !== null);
  if (ids.length === 0) return new Set();
  const types = await transaction
    .selectFrom('project_types')
    .select('id')
    .where('id', 'in', ids)
    .where('contains', '=', true)
    .execute();
  return new Set(types.map(({ id }) => id));
};

/** Whether items of this type hold others (`containerTypesAmong`). */
export const isContainerType = async (
  transaction: ProjectsTx,
  typeId: string | null,
): Promise<boolean> => (await containerTypesAmong(transaction, [typeId])).size > 0;

/**
 * How many items under this one are open, at both levels below it (D-366). Its children are the ones whose writes the gate
 * waits on (a child's write asks for its parent under key share, which this item's lock for update holds off); a child's own
 * children are counted too, so the words say how much is left, and none of them is open under a done child (the same gate).
 */
const openUnder = async (transaction: ProjectsTx, itemId: string): Promise<number> => {
  // Its children first, then the open ones among them and their children: each read by the parent's index.
  const children = await transaction
    .selectFrom(liveItems())
    .select('id')
    .where('parent_id', '=', itemId)
    .execute();
  const held = await transaction
    .selectFrom(liveItems())
    .select((builder) => builder.fn.countAll<string>().as('count'))
    .where('parent_id', 'in', [itemId, ...children.map((child) => child.id)])
    .where('state', '=', 'open')
    .executeTakeFirstOrThrow();
  return Number(held.count);
};

/**
 * The gates an item's change passes (design §6.6, §6.7, §6.11). A container carried into or out of a project needs the
 * gatekeeper of each project it is in before and after, whatever its state: the lead of only one of them could close it there
 * and carry it back. A container closed or reopened needs the gatekeeper of the project it ends in. Any parent, a container or a
 * task with sub-items, finishes only with none of the items under it open, by whoever finishes it: only a container's close is
 * a sign-off (D-366). The item's row is locked for update by then (`updateWorkItem`), so a child's write that reads it open has
 * committed and is counted here, or waits for this change and then reads it done (`requireOpenParent`).
 */
export const passContainerGate = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  permissions: PermissionTable,
  held: HeldProjects,
  before: ItemRow,
  after: Place,
): Promise<void> => {
  if (
    after.project_id !== before.project_id &&
    (await isContainerType(transaction, before.type_id))
  ) {
    for (const projectId of [before.project_id, after.project_id]) {
      if (projectId !== null) requireCloser(context, permissions, held, projectId, MOVE_REFUSAL);
    }
  }
  if (after.state === before.state || after.project_id === null) return;
  const container = await isContainerType(transaction, after.type_id);
  if (container) requireCloser(context, permissions, held, after.project_id);
  if (after.state === 'open') return;
  const open = await openUnder(transaction, before.id);
  if (open === 0) return;
  throw itemsOpenUnder(open, container, await marksNotNeeded(transaction, after.project_id));
};

/** The refusal of a finish over open items under it: how many, of a container or not, and whether they could be marked not needed. */
export const itemsOpenUnder = (open: number, container: boolean, notNeeded: boolean): AppError =>
  new AppError({
    code: 'STAGE_HAS_OPEN_ITEMS',
    message: !container
      ? 'Some of its sub-items are still open: finish them first.'
      : notNeeded
        ? 'Some of its items are still open: finish them, or mark them not needed, first.'
        : 'Some of its items are still open: finish them first.',
    details: { open, container, notNeeded },
  });

/**
 * Whether the project can mark an item not needed: a second done status beside the first (a template's "Not needed", "Won't
 * do"), so a refusal's words never advise a status the project lacks (G0 minor 5).
 */
const marksNotNeeded = async (transaction: ProjectsTx, projectId: string): Promise<boolean> => {
  const done = await transaction
    .selectFrom('project_statuses')
    .select((builder) => builder.fn.countAll<string>().as('count'))
    .where('project_id', '=', projectId)
    .where('category', '=', 'done')
    .executeTakeFirstOrThrow();
  return Number(done.count) > 1;
};
