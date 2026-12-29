/**
 * Who follows an item (D-366, design §6.16): its maker, its assignee, whoever comments on it or is mentioned in it, and whoever
 * asks to; up to `FOLLOWERS_PER_ITEM_MAX` — one asked for past it is refused, one the product would add is skipped. A follow is a
 * person's live wish to be told, so it goes with them (member left, erasure) and with the item. Every write here runs under
 * the item's row locked for no key update (`lockItemForFollowers`), which the item's writers take or wait for, so two follows at
 * the bound cannot both be the last, and the rows hang off the item after it in the lock order (`lock-order.ts`, level 4).
 */
import { FOLLOWERS_PER_ITEM_MAX } from '@purlay/types';
import { AppError } from '../../platform/errors';
import { membershipReachesModule, type WorkspaceContext } from '../../platform/tenancy';
import { itemNotFound, requireItemId } from './item-row';
import { liveItems } from './live-items';
import type { ProjectsTx } from './schema';

/** The item of this workspace, its row held for no key update; its title for the notices about it. */
export const lockItemForFollowers = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  itemId: string,
): Promise<{ readonly id: string; readonly title: string }> => {
  requireItemId(itemId);
  const item = await transaction
    .selectFrom(liveItems())
    .select(['id', 'title'])
    .where('id', '=', itemId)
    .where('workspace_id', '=', context.workspaceId)
    .forNoKeyUpdate()
    .executeTakeFirst();
  if (item === undefined) throw itemNotFound();
  return item;
};

const followerCount = async (transaction: ProjectsTx, itemId: string): Promise<number> => {
  const held = await transaction
    .selectFrom('work_item_followers')
    .select((builder) => builder.fn.countAll<string>().as('count'))
    .where('item_id', '=', itemId)
    .executeTakeFirstOrThrow();
  return Number(held.count);
};

/**
 * Adds the people the product makes follow (the maker, the assignee, whoever comments or is mentioned): each one not already
 * following, while the item has room; past it, the rest are skipped and the write goes on. The item's row is the caller's.
 */
export const followAutomatically = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  itemId: string,
  userIds: readonly string[],
): Promise<void> => {
  const wanted = [...new Set(userIds)];
  if (wanted.length === 0) return;
  const already = new Set(
    (
      await transaction
        .selectFrom('work_item_followers')
        .select('user_id')
        .where('item_id', '=', itemId)
        .where('user_id', 'in', wanted)
        .execute()
    ).map((row) => row.user_id),
  );
  const room = FOLLOWERS_PER_ITEM_MAX - (await followerCount(transaction, itemId));
  const added = wanted.filter((id) => !already.has(id)).slice(0, Math.max(0, room));
  if (added.length === 0) return;
  await transaction
    .insertInto('work_item_followers')
    .values(
      added.map((userId) => ({
        workspace_id: context.workspaceId,
        item_id: itemId,
        user_id: userId,
      })),
    )
    .onConflict((conflict) => conflict.columns(['item_id', 'user_id']).doNothing())
    .execute();
};

/** Makes each new item followed by whose it is, if anybody's, and whoever it is given to: nobody follows it yet, so there is room for both. */
export const followAsMade = async (
  transaction: ProjectsTx,
  { workspaceId, ownerId }: { readonly workspaceId: string; readonly ownerId: string | null },
  items: readonly { readonly id: string; readonly assignee_id: string | null }[],
): Promise<void> => {
  const rows = items.flatMap(({ id, assignee_id: assigneeId }) =>
    [...new Set([ownerId, assigneeId])]
      .filter((userId) => userId !== null)
      .map((userId) => ({ workspace_id: workspaceId, item_id: id, user_id: userId })),
  );
  if (rows.length > 0) await transaction.insertInto('work_item_followers').values(rows).execute();
};

/** An item and somebody the product makes follow it. */
interface Following {
  readonly itemId: string;
  readonly userId: string;
}

/**
 * Makes each item's new assignee follow it, one an item, by the rule of `followAutomatically`: one who follows already is left, and
 * an item with no room is skipped. Two statements for all; the items' rows are the caller's.
 */
export const followTheirAssignees = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  assignees: readonly Following[],
): Promise<void> => {
  if (assignees.length === 0) return;
  const counted = await transaction
    .selectFrom('work_item_followers')
    .select((builder) => ['item_id', builder.fn.countAll<string>().as('count')])
    .where(
      'item_id',
      'in',
      assignees.map(({ itemId }) => itemId),
    )
    .groupBy('item_id')
    .execute();
  const count = new Map(counted.map((row) => [row.item_id, Number(row.count)]));
  const added = assignees.filter(({ itemId }) => (count.get(itemId) ?? 0) < FOLLOWERS_PER_ITEM_MAX);
  if (added.length === 0) return;
  await transaction
    .insertInto('work_item_followers')
    .values(
      added.map(({ itemId, userId }) => ({
        workspace_id: context.workspaceId,
        item_id: itemId,
        user_id: userId,
      })),
    )
    .onConflict((conflict) => conflict.columns(['item_id', 'user_id']).doNothing())
    .execute();
};

/** Whether the caller follows the item. */
export const isFollowing = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  itemId: string,
): Promise<boolean> => {
  requireItemId(itemId);
  const item = await transaction
    .selectFrom(liveItems())
    .select('id')
    .where('id', '=', itemId)
    .where('workspace_id', '=', context.workspaceId)
    .executeTakeFirst();
  if (item === undefined) throw itemNotFound();
  const row = await transaction
    .selectFrom('work_item_followers')
    .select('user_id')
    .where('item_id', '=', itemId)
    .where('user_id', '=', context.userId)
    .executeTakeFirst();
  return row !== undefined;
};

/** The caller follows the item; again is the same. Past the bound, one who asks is refused. */
export const followItem = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  itemId: string,
): Promise<void> => {
  await lockItemForFollowers(transaction, context, itemId);
  if (await isFollowing(transaction, context, itemId)) return;
  if ((await followerCount(transaction, itemId)) >= FOLLOWERS_PER_ITEM_MAX) {
    throw new AppError({
      code: 'FOLLOWERS_LIMIT',
      message: `An item has at most ${String(FOLLOWERS_PER_ITEM_MAX)} followers.`,
    });
  }
  await followAutomatically(transaction, context, itemId, [context.userId]);
};

/** The caller stops following the item; again is the same. */
export const unfollowItem = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  itemId: string,
): Promise<void> => {
  await lockItemForFollowers(transaction, context, itemId);
  await transaction
    .deleteFrom('work_item_followers')
    .where('item_id', '=', itemId)
    .where('user_id', '=', context.userId)
    .execute();
};

/** This module's id, as a guest's access names the modules it lets them into. */
const PROJECTS_MODULE = 'projects';

/**
 * Of these people, those who may be told of the item now: members whose access reaches projects (D-300, design §6.21), so a
 * guest whose access no longer names projects is told nothing, as an assignment is never given to one.
 */
export const whoReachTheItem = async (
  transaction: ProjectsTx,
  workspaceId: string,
  userIds: readonly string[],
): Promise<readonly string[]> => {
  const wanted = [...new Set(userIds)];
  if (wanted.length === 0) return [];
  const reached = await transaction
    .selectFrom('workspace_members')
    .innerJoin('users', 'users.id', 'workspace_members.user_id')
    .select('workspace_members.user_id')
    .where('workspace_members.workspace_id', '=', workspaceId)
    .where('workspace_members.user_id', 'in', wanted)
    .where('users.deleted_at', 'is', null)
    .where(membershipReachesModule(PROJECTS_MODULE))
    .execute();
  const ids = new Set(reached.map((row) => row.user_id));
  return wanted.filter((id) => ids.has(id));
};

/** The item's followers but the actor, who may be told of it now. */
export const followersToTell = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  itemId: string,
): Promise<readonly string[]> =>
  (await followersOfMany(transaction, context, [itemId])).get(itemId) ?? [];

/** Each of these items' followers but the actor, who may be told of it now: two statements for all. */
export const followersOfMany = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  itemIds: readonly string[],
): Promise<ReadonlyMap<string, readonly string[]>> => {
  const followers = new Map<string, string[]>();
  if (itemIds.length === 0) return followers;
  const rows = await transaction
    .selectFrom('work_item_followers')
    .select(['item_id', 'user_id'])
    .where('item_id', 'in', itemIds)
    .where('user_id', '<>', context.userId)
    .orderBy('user_id')
    .execute();
  const reached = new Set(
    await whoReachTheItem(
      transaction,
      context.workspaceId,
      rows.map((row) => row.user_id),
    ),
  );
  for (const row of rows)
    if (reached.has(row.user_id))
      followers.set(row.item_id, [...(followers.get(row.item_id) ?? []), row.user_id]);
  return followers;
};
