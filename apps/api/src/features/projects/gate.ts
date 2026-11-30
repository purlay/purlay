/**
 * The gates of a project's items (D-364 design §6.6, D-366 design §6.11): who passes a container's close, and the rule that no
 * parent is done over an open child. A container's close, either way, is the project's lead's or whoever holds
 * `projects.close-any-stage`; an item put under, or reopened under, a done parent is refused.
 */
import { AppError } from '../../platform/errors';
import type { PermissionTable } from '../../platform/module-kit/permissions';
import type { WorkspaceContext } from '../../platform/tenancy';
import type { ItemRow, Place } from './item-row';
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
    .selectFrom('work_items')
    .select('state')
    .where('id', '=', after.parent_id)
    .forKeyShare()
    .executeTakeFirstOrThrow();
  if (parent.state === 'done')
    throw new AppError({
      code: 'CONTAINER_DONE',
      message: 'The stage this item is in is done. Reopen the stage first.',
    });
};

/** The permission to change a project's lead without being it, and to pass any gate, as the manifest declares it. */
export const PROJECTS_CLOSE_ANY_STAGE = 'projects.close-any-stage';

const CLOSE_REFUSAL = 'Only the project’s lead, or an owner or an admin, can close or reopen this.';
export const MAKE_DONE_REFUSAL =
  'Only the project’s lead, or an owner or an admin, can make this done.';
const MOVE_REFUSAL =
  'Only the lead of the project it leaves and of the one it enters, or an owner or an admin, can move this.';

/**
 * Whether the caller passes the project's gates (design §6.7): its lead, or whoever holds the permission to pass any; with no lead,
 * only the latter. Every door to a passed gate asks it: a close or a reopen, a stage made done, and a stage carried into or out
 * of a project, which would otherwise let a member close a stage in a project they lead and carry it back.
 */
export const requireGatekeeper = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  permissions: PermissionTable,
  projectId: string,
  refusal: string,
): Promise<void> => {
  if (permissions.holds(context.role, PROJECTS_CLOSE_ANY_STAGE)) return;
  const project = await transaction
    .selectFrom('projects')
    .select('lead_id')
    .where('id', '=', projectId)
    .executeTakeFirstOrThrow();
  if (project.lead_id !== context.userId) throw forbidden(refusal);
};

/** Whether items of this type hold others: whether an item of it is a container, and so a gate. */
export const isContainerType = async (
  transaction: ProjectsTx,
  typeId: string | null,
): Promise<boolean> => {
  if (typeId === null) return false;
  const type = await transaction
    .selectFrom('project_types')
    .select('contains')
    .where('id', '=', typeId)
    .executeTakeFirstOrThrow();
  return type.contains;
};

/**
 * The gates a container's change passes (design §6.6, §6.7). Carried into or out of a project, it needs the gatekeeper of each
 * project it is in before and after, whatever its state: the lead of only one of them could close it there and carry it back.
 * Closed or reopened, it needs the gatekeeper of the project it ends in, and it closes only with none of its items open. The
 * container's row is locked for update by then (`updateWorkItem`), so an item's write that reads it open has committed and is
 * counted here, or waits for this change and then reads it done (`requireOpenParent`).
 */
export const passContainerGate = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  permissions: PermissionTable,
  before: ItemRow,
  after: Place,
): Promise<void> => {
  if (
    after.project_id !== before.project_id &&
    (await isContainerType(transaction, before.type_id))
  ) {
    for (const projectId of [before.project_id, after.project_id]) {
      if (projectId !== null)
        await requireGatekeeper(transaction, context, permissions, projectId, MOVE_REFUSAL);
    }
  }
  if (after.state === before.state || after.project_id === null) return;
  if (!(await isContainerType(transaction, after.type_id))) return;
  await requireGatekeeper(transaction, context, permissions, after.project_id, CLOSE_REFUSAL);
  if (after.state === 'open') return;
  const held = await transaction
    .selectFrom('work_items')
    .select((builder) => builder.fn.countAll<string>().as('count'))
    .where('parent_id', '=', before.id)
    .where('state', '=', 'open')
    .executeTakeFirstOrThrow();
  const open = Number(held.count);
  if (open > 0)
    throw new AppError({
      code: 'STAGE_HAS_OPEN_ITEMS',
      message: 'Some of its items are still open: finish them, or mark them not needed, first.',
      details: { open },
    });
};
