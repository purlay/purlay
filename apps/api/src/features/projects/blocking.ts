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
  type BlockingLeadRequiredDetails,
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

/** The lead of a project, read where the write reads it; none for no project, or one with no lead. */
const leadOf = async (
  transaction: ProjectsTx,
  projectId: string | null,
): Promise<string | null> => {
  if (projectId === null) return null;
  const project = await transaction
    .selectFrom('projects')
    .select('lead_id')
    .where('id', '=', projectId)
    .executeTakeFirst();
  return project?.lead_id ?? null;
};

/** The links that block the item, held for share by id: a statement of its own, so the read after it sees what a reopen wrote. */
const holdBlockingLinks = async (transaction: ProjectsTx, itemId: string): Promise<void> => {
  await transaction
    .selectFrom('work_item_links')
    .select('id')
    .where('target_id', '=', itemId)
    .where('kind', '=', 'blocks')
    .orderBy('id')
    .forShare()
    .execute();
};

/** Whether the caller may finish an item of this project over its blockers: its lead, or whoever holds the permission. */
const mayOverride = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  permissions: PermissionTable,
  projectId: string | null,
): Promise<boolean> =>
  permissions.holds(context.role, PROJECTS_OVERRIDE_BLOCK) ||
  (await leadOf(transaction, projectId)) === context.userId;

/**
 * The say of a block over several projects at once (D-378): the caller has it with the permission, or by leading every one of
 * them; `leadless` when one of them has no lead, or is no project, so that only the permission could pass.
 */
const sayOver = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  permissions: PermissionTable,
  projectIds: Iterable<string | null>,
): Promise<{ readonly allowed: boolean; readonly leadless: boolean }> => {
  const leads: (string | null)[] = [];
  for (const projectId of new Set(projectIds)) leads.push(await leadOf(transaction, projectId));
  return {
    allowed:
      permissions.holds(context.role, PROJECTS_OVERRIDE_BLOCK) ||
      leads.every((lead) => lead === context.userId),
    leadless: leads.includes(null),
  };
};

const REFUSALS: Readonly<Record<BlockingLeadRequiredDetails['act'], string>> = {
  reopen:
    'Something done waits on this: only the lead of its project, or an owner or an admin, can reopen it.',
  move: 'This holds open work back: only the lead of the project it is in, or an owner or an admin, can move it.',
  delete:
    'This holds open work back: only the lead of each project its links join, or an owner or an admin, can delete it.',
};

/** The refusal of a change that would undo what a block holds, saying which and whether a lead could make it. */
const leadRequired = (act: BlockingLeadRequiredDetails['act'], leadless: boolean): AppError =>
  new AppError({
    code: 'BLOCKING_LEAD_REQUIRED',
    message: REFUSALS[act],
    details: { act, leadless },
  });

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
  // A finish holds the links that block the item before it reads its blockers, so a reopen of one of them takes turns with it
  // (`passDependants`).
  if (finishes) await holdBlockingLinks(transaction, itemId);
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
 * The other side of the blocker check (D-378, 2026-12-05): a change of an item that others wait on, after its own check. A reopen
 * of an item that a done item waits on is the say of the lead of each such item's project, since it would leave that item done
 * over an open blocker; a move of an open item holding an open item back out of its project is the say of its project's lead,
 * as a blocked item's move is. Both are the owner's and an admin's too. Any other change passes.
 *
 * A reopen holds the links the item blocks through before it reads the items at their far end, in a statement of its own, so
 * it and the finish of one of those items (which holds the same links for share, `passBlockers`) take turns, and the second
 * reads what the first wrote.
 */
export const passDependants = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  permissions: PermissionTable,
  before: Place,
  after: Place,
  itemId: string,
): Promise<void> => {
  if (before.state === 'done' && after.state === 'open') {
    await transaction
      .selectFrom('work_item_links')
      .select('id')
      .where('source_id', '=', itemId)
      .where('kind', '=', 'blocks')
      .orderBy('id')
      .forNoKeyUpdate()
      .execute();
    const waiting = await dependantsOf(transaction, itemId, 'done');
    if (waiting.length === 0) return;
    const say = await sayOver(
      transaction,
      context,
      permissions,
      waiting.map((row) => row.project_id),
    );
    if (!say.allowed) throw leadRequired('reopen', say.leadless);
    return;
  }
  if (before.state !== 'open' || after.project_id === before.project_id) return;
  if ((await dependantsOf(transaction, itemId, 'open')).length === 0) return;
  const say = await sayOver(transaction, context, permissions, [before.project_id]);
  if (!say.allowed) throw leadRequired('move', say.leadless);
};

/** The projects of the items `itemId` blocks that are in `state`. */
const dependantsOf = async (
  transaction: ProjectsTx,
  itemId: string,
  state: 'open' | 'done',
): Promise<readonly { readonly project_id: string | null }[]> =>
  await transaction
    .selectFrom('work_item_links')
    .innerJoin('work_items as blocked', 'blocked.id', 'work_item_links.target_id')
    .select('blocked.project_id')
    .where('work_item_links.source_id', '=', itemId)
    .where('work_item_links.kind', '=', 'blocks')
    .where('blocked.state', '=', state)
    .execute();

/**
 * A delete of `ids` (an item's branch, or a project's items), which takes their links with them: a link that holds open work
 * back outside them, an open item of theirs blocking an open item elsewhere, is the say of whoever may remove it (`links.ts`,
 * D-378): the lead of each project it joins, or the owner or an admin. Otherwise the one who made a blocker could delete it,
 * or a project's lead the project, and unblock work that another lead's word holds.
 */
export const passHeldBack = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  permissions: PermissionTable,
  ids: readonly string[],
): Promise<void> => {
  if (ids.length === 0 || permissions.holds(context.role, PROJECTS_OVERRIDE_BLOCK)) return;
  const held = await transaction
    .selectFrom('work_item_links')
    .innerJoin('work_items as blocker', 'blocker.id', 'work_item_links.source_id')
    .innerJoin('work_items as blocked', 'blocked.id', 'work_item_links.target_id')
    .select(['blocker.project_id as from', 'blocked.project_id as to'])
    .where('work_item_links.source_id', 'in', ids)
    .where('work_item_links.target_id', 'not in', ids)
    .where('work_item_links.kind', '=', 'blocks')
    .where('blocker.state', '=', 'open')
    .where('blocked.state', '=', 'open')
    .execute();
  if (held.length === 0) return;
  const say = await sayOver(
    transaction,
    context,
    permissions,
    held.flatMap((link) => [link.from, link.to]),
  );
  if (!say.allowed) throw leadRequired('delete', say.leadless);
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
