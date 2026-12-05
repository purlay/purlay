/**
 * An item cannot finish while something that blocks it is open (plan G2, design §6.12), but by its project's lead's recorded
 * word: a finishing change of a blocked item is `409 BLOCKED_BY_OPEN_ITEM` naming its open blockers, unless it carries
 * `override: { reason }` from the lead of the project it is in or whoever holds `projects.override-block`; then the reason is
 * posted on the item as a comment of kind `override_reason` and the trail records the blockers and the comment. The link stays.
 *
 * **The say is where the item is** (D-378): the project it is in when the change is asked, never one the same change moves it
 * to, and a blocked item leaves its project only by who has that say there. Otherwise the lead of any project could take a
 * blocked item in, in one change or two, and finish it over the lead whose work it waits in.
 *
 * **No lock on the blockers.** A blocker reopened after its dependant was finished is allowed (the work was done when it was
 * done), so a blocker reopening at the same moment is the same history in another order; the gate of §6.11 needs its lock
 * because its invariant is permanent, this one is a check at the moment of finishing.
 *
 * **Unblocked.** When a single item finishes, or an item holding no others is deleted, the open items it was the last open
 * blocker of are unblocked, and each one's assignee and followers but the actor are told (`work_item_unblocked`), filtered by
 * whether they still reach projects. A project's or a branch's delete tells nobody: the work went, it was not done (§6.21).
 */
import {
  BLOCKERS_NAMED_MAX,
  itemKeyOf,
  messageId as newId,
  type UpdateWorkItemRequest,
} from '@purlay/types';
import { recordAudit } from '../../modules/audit/audit';
import type { Clock } from '../../platform/clock';
import { AppError } from '../../platform/errors';
import type { PermissionTable } from '../../platform/module-kit/permissions';
import type { NotificationSink, WrittenNotice } from '../../platform/ports/notification-sink';
import type { WorkspaceContext } from '../../platform/tenancy';
import { whoReachTheItem } from './followers';
import type { Place } from './item-row';
import type { ProjectsTx } from './schema';

/**
 * The permission to finish an item over an open blocker, move it out of its project, or remove a link that holds it back
 * (`links.ts`), without leading that project, as the manifest declares it.
 */
export const PROJECTS_OVERRIDE_BLOCK = 'projects.override-block';

const OVERRIDE_REFUSAL =
  'Only the project’s lead, or an owner or an admin, can finish this while something blocks it.';

const MOVE_REFUSAL =
  'Only the lead of the project it is in, or an owner or an admin, can move this while something blocks it.';

/** An open blocker, as a refusal names it. */
interface OpenBlocker {
  readonly id: string;
  readonly title: string;
  readonly number: number | null;
  readonly project_id: string | null;
  readonly key: string | null;
  readonly archived_at: Date | null;
}

/** The item's open blockers, the first by due day (the undated last), then by id: at most `WORK_ITEM_LINKS_PER_ITEM_MAX`. */
const openBlockersOf = async (
  transaction: ProjectsTx,
  itemId: string,
): Promise<readonly OpenBlocker[]> =>
  await transaction
    .selectFrom('work_item_links')
    .innerJoin('work_items as blocker', 'blocker.id', 'work_item_links.source_id')
    .leftJoin('projects', 'projects.id', 'blocker.project_id')
    .select([
      'blocker.id',
      'blocker.title',
      'blocker.number',
      'blocker.project_id',
      'projects.key',
      'projects.archived_at',
    ])
    .where('work_item_links.target_id', '=', itemId)
    .where('work_item_links.kind', '=', 'blocks')
    .where('blocker.state', '=', 'open')
    .orderBy('blocker.due_on', (order) => order.asc().nullsLast())
    .orderBy('blocker.id')
    .execute();

/** Whether the caller may finish an item of this project over its blockers: its lead, or whoever holds the permission. */
const mayOverride = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  permissions: PermissionTable,
  projectId: string | null,
): Promise<boolean> => {
  if (permissions.holds(context.role, PROJECTS_OVERRIDE_BLOCK)) return true;
  if (projectId === null) return false;
  const project = await transaction
    .selectFrom('projects')
    .select('lead_id')
    .where('id', '=', projectId)
    .executeTakeFirst();
  return project?.lead_id === context.userId;
};

/** A finish over open blockers that the lead's word lets through: what the change records once it has landed. */
export interface Override {
  readonly blockerIds: readonly string[];
  readonly reason: string;
}

/**
 * The blocker check of an item's change, after its gate (§6.11): a change that finishes an open item with an open blocker is
 * refused, or let through by an override the caller may give where the item is (`before`); one that moves such an item out of
 * its project is the same caller's to make, so a move never hands the say to the project it lands in. Any other change, and a
 * finish or a move with nothing open blocking it, passes with nothing to record, whatever `override` says.
 */
export const passBlockers = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  permissions: PermissionTable,
  before: Place,
  after: Place,
  override: UpdateWorkItemRequest['override'],
  itemId: string,
): Promise<Override | null> => {
  if (before.state !== 'open') return null;
  const finishes = after.state === 'done';
  if (!finishes && after.project_id === before.project_id) return null;
  const blockers = await openBlockersOf(transaction, itemId);
  if (blockers.length === 0) return null;
  const allowed = await mayOverride(transaction, context, permissions, before.project_id);
  if (!finishes) {
    if (!allowed) throw new AppError({ code: 'FORBIDDEN', message: MOVE_REFUSAL });
    return null;
  }
  if (override === undefined)
    throw new AppError({
      code: 'BLOCKED_BY_OPEN_ITEM',
      message: 'Something this item waits on is still open: finish it first, or remove the link.',
      details: {
        blockers: blockers.slice(0, BLOCKERS_NAMED_MAX).map((blocker) => ({
          id: blocker.id,
          key:
            blocker.key === null || blocker.number === null
              ? null
              : itemKeyOf(blocker.key, blocker.number),
          title: blocker.title,
          projectId: blocker.project_id,
          archived: blocker.archived_at !== null,
        })),
        count: blockers.length,
        mayOverride: allowed,
      },
    });
  if (!allowed) throw new AppError({ code: 'FORBIDDEN', message: OVERRIDE_REFUSAL });
  return { blockerIds: blockers.map((blocker) => blocker.id), reason: override.reason.trim() };
};

/**
 * What an override leaves, in the change's transaction: the reason, a comment of kind `override_reason` by the caller, neither
 * counted among the item's comments nor edited or deleted on its own (`comments.ts`); and the trail's entry naming the blockers
 * and the comment by id, never the words (D-222).
 */
export const recordOverride = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  itemId: string,
  override: Override,
): Promise<void> => {
  const commentId = newId(clock.now());
  await transaction
    .insertInto('work_item_comments')
    .values({
      id: commentId,
      workspace_id: context.workspaceId,
      item_id: itemId,
      kind: 'override_reason',
      author_id: context.userId,
      body: override.reason,
    })
    .execute();
  await recordAudit(transaction, clock, {
    workspaceId: context.workspaceId,
    actorUserId: context.userId,
    action: 'work_item.block_overridden',
    targetType: 'work_item',
    targetId: itemId,
    metadata: { blockers: override.blockerIds.join(','), comment: commentId },
  });
};

/** The open items `itemId` blocks, each with its title and assignee. */
export const openDependantsOf = async (
  transaction: ProjectsTx,
  itemId: string,
): Promise<
  readonly { readonly id: string; readonly title: string; readonly assignee_id: string | null }[]
> =>
  await transaction
    .selectFrom('work_item_links')
    .innerJoin('work_items as blocked', 'blocked.id', 'work_item_links.target_id')
    .select(['blocked.id', 'blocked.title', 'blocked.assignee_id'])
    .where('work_item_links.source_id', '=', itemId)
    .where('work_item_links.kind', '=', 'blocks')
    .where('blocked.state', '=', 'open')
    .orderBy('blocked.id')
    .execute();

/**
 * Tells the people of each of `dependants` that is no longer blocked, read after the blocker finished or went: its assignee and
 * followers but the actor, each once, filtered by whether they still reach projects. One that is still blocked by another open
 * item is told nothing; two blockers finishing at the same moment may each see the other open and tell nobody (§6.24).
 */
export const tellUnblocked = async (
  transaction: ProjectsTx,
  inbox: NotificationSink,
  context: WorkspaceContext,
  dependants: readonly {
    readonly id: string;
    readonly title: string;
    readonly assignee_id: string | null;
  }[],
): Promise<readonly WrittenNotice[]> => {
  if (dependants.length === 0) return [];
  const stillBlocked = new Set(
    (
      await transaction
        .selectFrom('work_item_links')
        .innerJoin('work_items as blocker', 'blocker.id', 'work_item_links.source_id')
        .select('work_item_links.target_id')
        .where(
          'work_item_links.target_id',
          'in',
          dependants.map((dependant) => dependant.id),
        )
        .where('work_item_links.kind', '=', 'blocks')
        .where('blocker.state', '=', 'open')
        .execute()
    ).map((row) => row.target_id),
  );
  const unblocked = dependants.filter((dependant) => !stillBlocked.has(dependant.id));
  if (unblocked.length === 0) return [];
  // Each one's people, in two statements over all of them: its followers, then who of them and the assignees still reach projects.
  const followers = await transaction
    .selectFrom('work_item_followers')
    .select(['item_id', 'user_id'])
    .where(
      'item_id',
      'in',
      unblocked.map((dependant) => dependant.id),
    )
    .where('user_id', '<>', context.userId)
    .orderBy('item_id')
    .orderBy('user_id')
    .execute();
  const peopleOf = new Map<string, string[]>();
  for (const dependant of unblocked)
    peopleOf.set(
      dependant.id,
      dependant.assignee_id === null || dependant.assignee_id === context.userId
        ? []
        : [dependant.assignee_id],
    );
  for (const row of followers) peopleOf.get(row.item_id)?.push(row.user_id);
  const reached = new Set(
    await whoReachTheItem(transaction, context.workspaceId, [...peopleOf.values()].flat()),
  );
  const notices = unblocked.flatMap((dependant) =>
    [...new Set(peopleOf.get(dependant.id))]
      .filter((recipientId) => reached.has(recipientId))
      .map(
        (recipientId) =>
          ({
            kind: 'work_item_unblocked',
            recipientId,
            subject: { type: 'work_item', id: dependant.id },
            params: { title: dependant.title },
          }) as const,
      ),
  );
  return notices.length === 0 ? [] : await inbox.notifyMany(transaction, context, notices);
};
