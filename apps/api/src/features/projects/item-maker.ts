/**
 * Who makes items (`make-items.ts`), in one place for every make: a person at a request, or a worker in the place of somebody who
 * is not there, as an item that repeats is made on its day (D-521).
 *
 * - **Who is at work** (`userId`) is who the trail, the project's log, a reference and `updated_by` name, as in every write of an
 *   item (`ItemWriter`): nobody for a worker, for nobody did it.
 * - **Whose the items are** (`ownerId`) is their `created_by`: they follow them, and may delete them. A person at work owns what they
 *   make. Somebody who is not there is asked about by the make itself, once it holds them (`ownerOf`): one who has left, is a guest
 *   now, is suspended or was erased owns nothing any more, and the items are made all the same, nobody's.
 */
import type { PermissionTable } from '../../platform/module-kit/permissions';
import type { NotificationSink, WrittenNotice } from '../../platform/ports/notification-sink';
import type { WorkspaceContext } from '../../platform/tenancy';
import { requireGatekeeper } from './gate';
import type { ItemWriter } from './item-changes';
import { requireWriter, type ItemRow } from './item-row';
import { assignedNotice } from './item-trail';
import { gathered } from './many/notices';
import type { ProjectsDb, ProjectsTx } from './schema';

/** An item that was made for somebody: what a notice says of it, and whom. */
export type GivenItem = Pick<ItemRow, 'id' | 'title'> & { readonly assigneeId: string };

export interface ItemMaker extends ItemWriter {
  readonly ownerId: string | null;
  /** Refuses who may not make an item that holds others in a project of this lead. */
  readonly requireGatekeeper: (leadId: string | null, refusal: string) => void;
  /** Tells whoever the items are given to, each once, in the make's transaction. */
  readonly tell: (
    transaction: ProjectsTx,
    given: readonly GivenItem[],
  ) => Promise<readonly WrittenNotice[]>;
}

/** A person at a request, by the rules of one: a guest makes nothing, and what they give themselves is theirs to know. */
export const personMaking = (
  context: WorkspaceContext,
  permissions: PermissionTable,
  inbox: NotificationSink,
): ItemMaker => {
  requireWriter(context);
  return {
    workspaceId: context.workspaceId,
    userId: context.userId,
    ownerId: context.userId,
    requireGatekeeper: (leadId, refusal): void => {
      requireGatekeeper(context, permissions, leadId, refusal);
    },
    tell: async (transaction, given) =>
      given.length === 0
        ? []
        : await inbox.notifyMany(
            transaction,
            context,
            gathered(given.map((item) => assignedNotice(item, item.assigneeId))),
          ),
  };
};

/**
 * A worker for `ownerId`, who is not there. What it makes was allowed when they asked for it, so no gate is asked again: work of the
 * project does not stop because somebody no longer leads it. The worker calls it inside `inWorkspace` (`module-seams.ts`), which refuses
 * a turn the framework did not hand out and takes the workspace's gate first (`lock-order.ts`); `tell` says the notices in the
 * worker's own words through the seam it is given there.
 */
export const absentMaking = (
  workspaceId: string,
  ownerId: string | null,
  tell: ItemMaker['tell'],
): ItemMaker => ({
  workspaceId,
  userId: null,
  ownerId,
  requireGatekeeper: (): void => undefined,
  tell,
});

/** The owner who is not at work, whom a make holds with everybody else it names (`lock-order.ts`, level 1) and then asks about. */
export const absentOwner = ({ ownerId, userId }: ItemMaker): string | null =>
  ownerId === userId ? null : ownerId;

/**
 * Of these people, the full members whose account is neither suspended nor erased: who may act here in their own name, and see every
 * project.
 */
export const fullMemberAmong = async (
  executor: ProjectsDb,
  workspaceId: string,
  userIds: readonly string[],
): Promise<ReadonlySet<string>> => {
  if (userIds.length === 0) return new Set();
  const members = await executor
    .selectFrom('workspace_members')
    .innerJoin('users', 'users.id', 'workspace_members.user_id')
    .select('workspace_members.user_id')
    .where('workspace_members.workspace_id', '=', workspaceId)
    .where('workspace_members.user_id', 'in', userIds)
    .where('users.id', 'in', userIds)
    .where('workspace_members.access_kind', '=', 'member')
    .where('users.deleted_at', 'is', null)
    .where('users.suspended_at', 'is', null)
    .execute();
  return new Set(members.map((member) => member.user_id));
};

/**
 * Whose the items are: who is at work, or the absent owner while they may still act here, a full member whose account is neither
 * suspended nor erased; else nobody. Asked once the make holds them, so a removal is before this or after the make.
 */
export const ownerOf = async (
  transaction: ProjectsTx,
  maker: ItemMaker,
): Promise<string | null> => {
  const absent = absentOwner(maker);
  if (absent === null) return maker.ownerId;
  return (await fullMemberAmong(transaction, maker.workspaceId, [absent])).has(absent)
    ? absent
    : null;
};
