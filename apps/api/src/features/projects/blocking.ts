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
 * **What a block holds is undone only by its say** (D-378, owner ruling 2026-12-05). A blocker that a done item waits on reopens
 * only by the lead of each such item's project (that would leave it done over an open blocker); an open item that holds open
 * work back leaves its project only by its own project's lead; an item whose branch holds open work back is deleted only by who
 * may remove those links (`passDependants`, `passHeldBack`). The owner and an admin may each.
 *
 * **Locks.** No lock on the blocker rows: a finish and a reopen take turns on the links between them instead, the finish
 * holding the links that block its item for share and the reopen holding the links its item blocks through for no key update,
 * each before it reads the other end's state in a statement of its own (`lock-order.ts`, level 4). Every lead asked is read
 * under the write's hold of its project, taken before the item (`holdProjects`), so a change of lead is before or after it.
 *
 * **Unblocked.** When a single item finishes, or an item holding no others is deleted, the open items it was the last open
 * blocker of are unblocked, and each one's assignee and followers but the actor are told (`work_item_unblocked`), filtered by
 * whether they still reach projects. A project's or a branch's delete tells nobody: the work went, it was not done (§6.21).
 */
import { commentReferences, replaceReferences } from './references';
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
import type {
  ModuleNotice,
  NotificationSink,
  WrittenNotice,
} from '../../platform/ports/notification-sink';
import type { WorkspaceContext } from '../../platform/tenancy';
import { whoReachTheItem } from './followers';
import type { Place } from './item-row';
import { liveItems, notInTrash } from './live-items';
import { leadIn, type HeldProjects } from './lock-order';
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
export interface OpenBlocker {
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
    .innerJoin(liveItems('blocker'), 'blocker.id', 'work_item_links.source_id')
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

/**
 * The say of a block over one or several projects (D-378): whoever holds the permission, or the lead of every one of them;
 * `leadless` when one of them has no lead, or is no project, so that only the permission could pass. The leads are the write's,
 * read under its hold of the projects before it locked the item (`holdProjects`), and not read at all for the permission.
 */
export const sayOver = (
  context: WorkspaceContext,
  permissions: PermissionTable,
  held: HeldProjects,
  projectIds: Iterable<string | null>,
): { readonly allowed: boolean; readonly leadless: boolean } => {
  if (permissions.holds(context.role, PROJECTS_OVERRIDE_BLOCK))
    return { allowed: true, leadless: false };
  const leads = [...new Set(projectIds)].map((projectId) =>
    projectId === null ? null : leadIn(held, projectId),
  );
  return {
    allowed: leads.every((lead) => lead === context.userId),
    leadless: leads.includes(null),
  };
};

/**
 * The projects whose leads a change of an item may ask, read before anything is locked (`holdProjects`): where it is, and when it
 * is done and may reopen, where every item it blocks is, done or not (which of them is done is read once the links are held).
 */
export const projectsOfTheSay = async (
  transaction: ProjectsTx,
  itemId: string,
  seen: { readonly project_id: string | null; readonly state: 'open' | 'done' },
  reopens: boolean,
): Promise<readonly (string | null)[]> => {
  if (seen.state !== 'done' || !reopens) return [seen.project_id];
  const waiting = await transaction
    .selectFrom('work_item_links')
    .innerJoin(liveItems('blocked'), 'blocked.id', 'work_item_links.target_id')
    .select('blocked.project_id')
    .where('work_item_links.source_id', '=', itemId)
    .where('work_item_links.kind', '=', 'blocks')
    .execute();
  return [seen.project_id, ...waiting.map((row) => row.project_id)];
};

/**
 * The projects at either end of the `blocks` links from the items a delete takes (an item's branch, these items, or a project's,
 * as `which` says), read before anything is locked (`holdProjects`), whatever the ends' states: which of them hold open work back
 * is read once the items are locked (`passHeldBack`).
 */
export const projectsHeldBackFrom = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  which:
    | { readonly branchOf: string }
    | { readonly itemIds: readonly string[] }
    | { readonly projectId: string },
): Promise<readonly (string | null)[]> => {
  const ends = await transaction
    .selectFrom('work_item_links')
    .innerJoin(liveItems('blocker'), 'blocker.id', 'work_item_links.source_id')
    .innerJoin(liveItems('blocked'), 'blocked.id', 'work_item_links.target_id')
    .select(['blocker.project_id as from', 'blocked.project_id as to'])
    .where('work_item_links.workspace_id', '=', context.workspaceId)
    .where('work_item_links.kind', '=', 'blocks')
    .where((where) => {
      if ('projectId' in which) return where('blocker.project_id', '=', which.projectId);
      if ('itemIds' in which) return where('work_item_links.source_id', 'in', which.itemIds);
      return where.or([
        where('blocker.id', '=', which.branchOf),
        where('blocker.parent_id', '=', which.branchOf),
        where(
          'blocker.parent_id',
          'in',
          where
            .selectFrom(liveItems('child'))
            .select('child.id')
            .where('child.parent_id', '=', which.branchOf),
        ),
      ]);
    })
    .execute();
  return ends.flatMap((end) => [end.from, end.to]);
};

const REFUSALS: Readonly<Record<BlockingLeadRequiredDetails['act'], string>> = {
  reopen:
    'Something done waits on this: only the lead of its project, or an owner or an admin, can reopen it.',
  move: 'This is linked to other work by a dependency: only the lead of the project it is in, or an owner or an admin, can move it.',
  unlink: 'Only the lead of each project this link joins, or an owner or an admin, can remove it.',
  delete:
    'This holds open work back: only the lead of each project its links join, or an owner or an admin, can delete it.',
};

/** The refusal of a change that would undo what a block holds, saying which and whether a lead could make it. */
export const leadRequired = (
  act: BlockingLeadRequiredDetails['act'],
  leadless: boolean,
): AppError =>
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
  held: HeldProjects,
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
  const { allowed } = sayOver(context, permissions, held, [before.project_id]);
  if (!finishes) {
    if (!allowed) throw new AppError({ code: 'FORBIDDEN', message: MOVE_REFUSAL });
    return null;
  }
  if (override === undefined) throw blockedBy(blockers, allowed);
  if (!allowed) throw new AppError({ code: 'FORBIDDEN', message: OVERRIDE_REFUSAL });
  return { blockerIds: blockers.map((blocker) => blocker.id), reason: override.reason.trim() };
};

/** The refusal of a finish over open blockers: the first of them named, and whether the caller could finish it all the same. */
export const blockedBy = (blockers: readonly OpenBlocker[], mayOverride: boolean): AppError =>
  new AppError({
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
      mayOverride,
    },
  });

/**
 * The other side of the blocker check (D-378, 2026-12-05): a change of an item that others wait on, after its own check. A reopen
 * of an item that a done item waits on is the say of the lead of each such item's project, since it would leave that item done
 * over an open blocker; a move of an item at either end of a `blocks` link out of its project, done or open, is the say of its
 * project's lead, as a blocked item's move is: else a done item moved into a project its mover leads carries the say over the
 * blocker's reopen there, or a done blocker moved in is reopened and its link removed by the lead of both. A change that does
 * both is asked both. Each is the owner's and an admin's too. Any other change passes.
 *
 * A reopen holds the links the item blocks through before it reads the items at their far end, in a statement of its own, so
 * it and the finish of one of those items (which holds the same links for share, `passBlockers`) take turns, and the second
 * reads what the first wrote.
 */
export const passDependants = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  permissions: PermissionTable,
  held: HeldProjects,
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
    const waiting = await doneDependantsOf(transaction, itemId);
    if (waiting.length > 0) {
      const say = sayOver(
        context,
        permissions,
        held,
        waiting.map((row) => row.project_id),
      );
      if (!say.allowed) throw leadRequired('reopen', say.leadless);
    }
  }
  // A reopen sent with a move is a move too (P0.3b audit F1): else the two in one change hand the say to the project it lands in.
  if (after.project_id === before.project_id || !(await isLinkedByBlocks(transaction, itemId)))
    return;
  const say = sayOver(context, permissions, held, [before.project_id]);
  if (!say.allowed) throw leadRequired('move', say.leadless);
};

/** The projects of the done items `itemId` blocks. */
const doneDependantsOf = async (
  transaction: ProjectsTx,
  itemId: string,
): Promise<readonly { readonly project_id: string | null }[]> =>
  await transaction
    .selectFrom('work_item_links')
    .innerJoin(liveItems('blocked'), 'blocked.id', 'work_item_links.target_id')
    .select('blocked.project_id')
    .where('work_item_links.source_id', '=', itemId)
    .where('work_item_links.kind', '=', 'blocks')
    .where('blocked.state', '=', 'done')
    .execute();

/**
 * Whether the item is at either end of a `blocks` link, whatever the states: a move of it hands the say over what the link holds,
 * or may hold once an end reopens, to the project it lands in.
 */
const isLinkedByBlocks = async (transaction: ProjectsTx, itemId: string): Promise<boolean> => {
  // One lookup per end, each by the column its index starts with: an `or` of the two reads the table.
  const asBlocker = await transaction
    .selectFrom('work_item_links')
    .select('work_item_links.id')
    .where('work_item_links.source_id', '=', itemId)
    .where('work_item_links.kind', '=', 'blocks')
    .where((where) => notInTrash(where.ref('work_item_links.target_id')))
    .limit(1)
    .executeTakeFirst();
  if (asBlocker !== undefined) return true;
  const asBlocked = await transaction
    .selectFrom('work_item_links')
    .select('work_item_links.id')
    .where('work_item_links.target_id', '=', itemId)
    .where('work_item_links.kind', '=', 'blocks')
    .where((where) => notInTrash(where.ref('work_item_links.source_id')))
    .limit(1)
    .executeTakeFirst();
  return asBlocked !== undefined;
};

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
  held: HeldProjects,
  ids: readonly string[],
): Promise<void> => {
  if (ids.length === 0 || permissions.holds(context.role, PROJECTS_OVERRIDE_BLOCK)) return;
  const links = await transaction
    .selectFrom('work_item_links')
    .innerJoin(liveItems('blocker'), 'blocker.id', 'work_item_links.source_id')
    .innerJoin(liveItems('blocked'), 'blocked.id', 'work_item_links.target_id')
    .select(['blocker.project_id as from', 'blocked.project_id as to'])
    .where('work_item_links.source_id', 'in', ids)
    .where('work_item_links.target_id', 'not in', ids)
    .where('work_item_links.kind', '=', 'blocks')
    .where('blocker.state', '=', 'open')
    .where('blocked.state', '=', 'open')
    .execute();
  if (links.length === 0) return;
  const say = sayOver(
    context,
    permissions,
    held,
    links.flatMap((link) => [link.from, link.to]),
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
  const now = clock.now();
  const commentId = newId(now);
  // The reason is words a person wrote, so a reference in it is indexed as a comment's is (D-391); `updateWorkItem` held it to
  // the workspace's items before anything was written.
  const references = commentReferences(override.reason);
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
  await replaceReferences(
    transaction,
    { workspaceId: context.workspaceId, itemId, commentId },
    references,
    context.userId,
    now,
  );
  await recordAudit(transaction, clock, {
    workspaceId: context.workspaceId,
    actorUserId: context.userId,
    action: 'work_item.block_overridden',
    targetType: 'work_item',
    targetId: itemId,
    metadata: { blockers: override.blockerIds.join(','), comment: commentId },
  });
};

/** An open item others hold back, as its people are told of it. */
interface Dependant {
  readonly id: string;
  readonly title: string;
  readonly assignee_id: string | null;
}

/** The open items those of `itemIds` block, each once by id, with its title and assignee. */
export const openDependantsOf = async (
  transaction: ProjectsTx,
  itemIds: readonly string[],
): Promise<readonly Dependant[]> =>
  itemIds.length === 0
    ? []
    : await transaction
        .selectFrom('work_item_links')
        .innerJoin(liveItems('blocked'), 'blocked.id', 'work_item_links.target_id')
        .select(['blocked.id', 'blocked.title', 'blocked.assignee_id'])
        .distinct()
        .where('work_item_links.source_id', 'in', itemIds)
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
  dependants: readonly Dependant[],
): Promise<readonly WrittenNotice[]> => {
  const notices = await unblockedNotices(transaction, context, dependants);
  return notices.length === 0 ? [] : await inbox.notifyMany(transaction, context, notices);
};

/** What `tellUnblocked` tells, one notice for each person and item, not yet written. */
export const unblockedNotices = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  dependants: readonly Dependant[],
): Promise<readonly ModuleNotice[]> => {
  if (dependants.length === 0) return [];
  const stillBlocked = new Set(
    (
      await transaction
        .selectFrom('work_item_links')
        .innerJoin(liveItems('blocker'), 'blocker.id', 'work_item_links.source_id')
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
  return unblocked.flatMap((dependant) =>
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
};
