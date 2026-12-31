/**
 * The one order in which every writer of projects' tables that holds several rows takes them, so that no two writers wait for
 * each other in a circle (PostgreSQL would end one as a deadlock's victim, and nothing on a request retries it: a 500). Restated
 * for three levels (D-366, design §6.11):
 *
 * 0. the workspace, before anybody a write names and anything it writes (`modules/auth/person-locks.ts` 4): first its gate, which
 *    every write goes through with the others at work there (`atomicallyIn`; with no session `holdWorkspace`: the departure
 *    sweep, the purge of the trash, an item's GitHub issue, an idea shipped); then, for a make, a move, a project's delete,
 *    a parent change and a project's new key, its row for no key update (`lockWorkspace`). An erasure, a member's removal and
 *    the workspace's deletion have the gate alone, so each is before such a write or after it, and never meets it over the
 *    person, an item of theirs or a project they lead;
 * 1. a person's assignment lock and their row (`isAssignable`), for whoever a write gives an item or a project to;
 * 2. projects, by id (a project's delete and change take their own; a make and a move into a project take it to number the
 *    item, design §6.26; the departure sweep and the erasure hook take those the person led);
 * 3. work items, deepest first: those at level 3, then 2, then 1, each level by id (the items of a project's delete, a branch on
 *    its delete or its move, everything assigned to a person who left or was erased, every item of a deleted workspace's purge).
 *    "Those that hold no others before the stages" was this rule for two levels;
 * 4. rows that hang off an item — comments, followers, links, and later time entries and timers — after the items they hang
 *    off, by id. They are never locked on their own but by the statement that writes them, after the item rows above.
 * 5. a project's recorded week (`events.ts`, D-375): a transaction-level advisory lock on the project, taken last of all, after
 *    every row the write holds, by a write that records what it did to the project's health or dates, and by the daily date
 *    check, which holds no row. After it a writer asks only for the key share its line's keys take of the project, the
 *    workspace and the person (an insert's foreign keys): only a delete of the project and an erasure of the person conflict
 *    with it, and the writer already holds the project or its items, and the workspace the erasure waits for; a project's delete
 *    takes its row first and records nothing, so it never waits on a log it would then hold up. Two projects' logs are taken by
 *    id, as the date check takes them.
 *
 * A reference from a description or a comment to another item (`references.ts`, D-391) is taken after the writer's own item,
 * so out of this order, and so it never waits: the items it names are taken for key share with SKIP LOCKED, and one held for update
 * (a delete, a move, or any change of an item: `updateWorkItem` takes its row for update) is answered `409 REFERENCED_ITEM_BUSY`
 * instead of waited on. But another writer may wait for an item so held: so the projects and the items a write itself waits for come
 * before its references, or a delete that holds one of those and asks for an item named here waits in a circle with it. A make takes
 * its project and its parents first, a change of an item the place it goes to, a comment waits for no item after its own. Its rows
 * (level 4) follow, by the statement that writes them.
 *
 * The trash (`trash.ts`, D-508) changes nothing of the order. A delete takes the projects of the say for share and its own for no
 * key update, in one pass by id (the workspace's row before them for an item in no project), so that its trash's room is counted by one
 * delete at a time; then its branch deepest first, and the log. A restore (`trash-restore.ts`) takes the workspace's row, the ideas its items are the work of for
 * share, its project for no key update, its deletion's items deepest first and then the parent it goes back under for key share,
 * the statuses it fills by id, and the log. A purge (`trash-purge.ts`) takes the items of its deletions deepest first; a person's
 * the project for share before them. What must reach a person's or a project's every item takes those in the trash in the same
 * pass (`everyItem`), so it and a purge take turns and never wait in a circle.
 *
 * A make of items (`make-items.ts`), one or several, holds what makes of them one after another would, a level at a time, each level
 * in one statement, and judges none before the last of them: the workspace's row (level 0); the people they name, by id, and with
 * them whoever they are made for who is not at work (`item-maker.ts`, level 1);
 * their project for no key update, which it numbers them under, with its types and statuses for key share (level 2); the items there that they go under, for key share,
 * deepest first and by id (level 3; one that goes under another of the same make asks for nothing: that row is the make's own);
 * the items their descriptions refer to, for key share and never waited for, as above;
 * the labels, the fields and their options, for key share, each by id (level 4); the statuses with a hard limit, by id, last before
 * the rows; then the rows, and the project's log (level 5).
 *
 * A request of many items (`many/`, D-511) holds what the items' own writes would, a level at a time, each level in one statement,
 * and judges nothing before the last of them. A change of many: the workspace's row, locked if an item gets
 * another parent (level 0); the people it names (level 1); every project of the items and of the say, in one strength, the strongest a change of it asks; the items named,
 * the branches of those that move, the parents they go under or reopen under, for update, deepest first; the links of those that
 * finish or reopen; the labels, the fields and their options; the statuses with a hard limit, by id; the logs. A delete of many:
 * the workspace's row if an item is in no project, the projects, every branch in one pass, the logs. A restore of many: the
 * workspace's row, the ideas, the projects, the items of every deletion in one pass, the parents, the statuses, the logs.
 *
 * A project's saved views and the defaults that name them (`saved-views.ts`, D-377) are written under the project's row held for
 * no key update, at level 2, and touch no item: the view's row, then the rows its keys reach (a deleted view clears the defaults
 * that named it). A person's own views and defaults, deleted by the erasure hook and by a departure, are deleted after the
 * projects and the items those take, by the statement that deletes them; no other writer holds a person's own rows.
 *
 * A workspace's own saved views (`workspace-views.ts`, D-547) are written under the workspace's row held for no key update (level 0),
 * then the view's row, and touch nothing else. A person's own are deleted by the erasure hook and by a departure as their project
 * views are.
 *
 * A project's labels (`labels.ts`, D-439) are written under the project's row held for no key update, at level 2, then the
 * label's row; a delete takes the label off every item by the database's key, after it, without locking the items, which a label
 * hangs off as a row of level 4. An item's labels (`item-labels.ts`) are changed with the item, at level 4 after it: the labels
 * named held for key share, so a label's delete waits for the change, or is done before it reads and the change is refused;
 * then the item's rows, taken off before the item's own row moves to another project and put on after it.
 *
 * A project's own fields and their options (`fields.ts`, D-457) are written as its labels are: the project's row held for no key
 * update, at level 2, then the field's row, then an option's; a delete takes the values off every item by the database's keys,
 * after it, without locking the items. An item's values (`item-fields.ts`) are changed with the item: a person a value names is
 * checked at level 1 with the assignee, every person by id, from a lockless read of the named fields' kinds; after the item, the
 * fields and the options named are held for key share (level 4), then the item's value rows, taken off before the item's own row
 * moves to another project and put on after it.
 *
 * A project's item templates (`item-templates.ts`, D-516) are written under the project's row held for no key update, at level 2,
 * then the template's row. The item one is made from, the parts of the project it names and the people in it are read without a
 * lock: a template points at none of them by a key and gives nobody anything, so what goes at the same moment is left out of the
 * next read of it. A use of one (`item-template-use.ts`) takes the workspace's row, everybody the template names (level 1) and the
 * project for no key update, reads the project's parts under it, and then makes its items as any make does, which asks for the
 * same rows again and no others of those levels; the template itself is read without a lock.
 *
 * A project's items that repeat (`item-repeat-changes.ts`, D-521) are changed and deleted as its templates are: the project's row for
 * no key update, at level 2, then the repeat's. Setting one takes the workspace's row first (level 0), under which the limit of the
 * workspace and the item's belonging to no other repeat are read, and holds the item for key share (level 3), since the day written
 * for it names it by a key; reading one from another item holds that item so too. The item it is made under is named by no key. The worker that
 * makes one on its day (`item-repeat-make.ts`) takes the workspace's row, everybody the repeat names and the project for no key update,
 * then the repeat's row, then the item it goes under for key share (level 3), and makes its items as any make does.
 *
 * A person's reminders on items (`item-reminder-changes.ts`, D-522) are set and changed under the person's own reminder lock, a
 * transaction-level advisory lock of its own key that no other writer takes, under which the limits are counted; then the item for key
 * share (level 3), which the reminder names by a key; then the reminder (level 4). Removing one takes the reminder alone. The person's
 * membership row is not held in its place: a write of the item holds it and asks for the workspace's row, a change of the person's role
 * holds that and asks for their membership, and the one who set a reminder, waiting for the item, would close the circle. What
 * ends a membership or an account needs no such row either: it has the workspace's gate alone (level 0), so it comes after the
 * reminder, which it then takes away, or before it, and the reminder is refused.
 *
 * The worker that tells reminders (`item-reminder-tell.ts`, D-522) has the workspace's gate with the others and its row for key share
 * (level 0), then the people by id, their memberships and accounts for key share (level 1), and then their reminders (level 4), which it never
 * waits for (SKIP LOCKED): one somebody else holds is the next pass's. The items are read and not held, for the judgement stands with what was
 * committed as it was made. So it holds no reminder while it waits for a person: a change of a role holds the workspace's row and asks for a membership,
 * a write of an item holds a membership and asks for the workspace's row, and whoever changes a reminder holds the item. The lines in the
 * inbox come last, and the inbox writes them by person and item whatever order they are given in, so two servers' meet in one order.
 *
 * A person's My work placements (`my-work.ts`, D-386) are written under the person's own My work lock first, a
 * transaction-level advisory lock of its own key that no other writer takes, so it never waits on anything a writer of the
 * levels above holds; then the items placed, for share, deepest first and by id (level 3), so a change that gives an item away
 * waits for the placement or the placement sees it given away; then the placements (level 4). A section's spread rewrites the
 * rank of placements whose items it does not hold: safe, as every other writer of those rows (a reassignment, a departure, an
 * erasure, a delete's cascade) takes the item first and then the placement, the spread changes no key so it asks nothing of the
 * items, and the person's lock keeps any other placement write out; so the spread waits on no item and nothing that holds an
 * item waits on it in a circle.
 *
 * A link between two items (`links.ts`, plan G2, design §6.12, §6.29) is written, or removed, under the workspace's row (level 0),
 * which serialises every walk of the wait graph and every count of the links' limits; then the one or two projects of its items
 * by id, held for share (level 2), so neither is archived or deleted under it; then its two items for key share, deepest first and
 * then by id (level 3); the link's row last, by the statement that writes it (level 4). A parent change runs the same walk under
 * the workspace's row it already holds. The blocker check of a finish takes no lock on the blockers (design §6.12), but on the
 * links that block its item, for share, at level 4 after its item; a reopen of a blocker that a done item may wait on takes the
 * links its item blocks through for no key update, the same way, so the two take turns (D-378, 2026-12-05).
 *
 * An item's change or delete that asks a project's lead (a gate, a block's say) holds that project for share at level 2, before
 * its item, in the same pass by id as the project a move numbers its item under (`holdProjects`, audit finding 5); a project's
 * delete holds the projects its items' blocking links reach the same way, its own for no key update.
 *
 * A reorder (design §6.28, `rank.ts`) holds the project's row for no key update while it reads its neighbours, taken at level 2
 * before any item, as a make takes it to number. A renumber at the length bound is a transaction of its own: the project's row,
 * then every sibling by id.
 *
 * A status's hard work-in-progress limit (`wip-limit.ts`, D-396) is counted under the status's row held for no key update,
 * taken by a make, a change of status or state, or a move into another project, after every item, parent, link and sibling
 * the write holds or reads, last before the write itself and before the project's log (level 5). The write already holds every
 * status of its project for key share (`requireShape`), which no key update does not conflict with, and a change of the
 * statuses waits for both; two writes into one status take turns on its row, and neither holds it while it waits for an item.
 *
 * Ideas (`ideas/`, D-450 §13) sit after the workspace's row and before projects. A capture holds its workspace's idea counter
 * (`idea-number.ts`) for update from before it looks for an earlier capture of its id until it commits, so two captures take
 * turns there, and takes nothing else. A vote, a follow, a seen mark and a note hold their idea for key share, then write
 * their own row; a note under a new idea then changes the idea's status, for no key update, which the key share of another
 * note or mark does not conflict with. A score, a decision, a "reconsider now", a merge and an undo hold their ideas for update
 * (`holdIdeasForChange`), two of them in the order of their ids (a merge and its undo), and take nothing else but the rows they
 * write: their votes, follows, seen marks and lines, and the core's inbox. Sonra's return (`return:later`) holds the ideas it
 * returns for update, skipping any a change holds. An edit and a delete hold their idea for update and take nothing else. A
 * convert (`idea-convert.ts`) takes the workspace's row, then its idea for update, then makes its work as a make of items does
 * (`createWorkItems`), and only then writes its links and
 * its line, rows of the idea it already holds. A shipping (`idea-shipped.ts`, projects' own status fact) holds the ideas the
 * finished item reaches for update in the order of their ids, after the change that finished it has committed, and takes no
 * item. An item's GitHub issue (`work-item-github.ts`, D-454) is claimed, and an issue or pull request linked, under the idea
 * the item is the work of held for share, then the item for update (level 3), then the operation's or the link's row (level 4);
 * the finish of a claim takes only the item for update, then those rows; an operation's end is written by its own statement
 * on its row alone. None of them holds a transaction across a call to GitHub.
 *
 * A writer may skip a level, never go back up one. A single item's write (`updateWorkItem`) takes its item and then asks for its
 * project and its parent only under a key-share lock, which none of these locks conflicts with but a delete's own `FOR UPDATE`;
 * a delete and a move take the whole branch, deepest first, before they change anything, so a write of an item two levels down
 * is either before them or after them: a delete that took only two levels and let the cascade reach the third would wait on a
 * grandchild's write while it waited on the delete's hold of its parent.
 */
import type { WorkspaceContext } from '../../platform/tenancy';
import { changedMeanwhile } from './item-row';
import { everyItem } from './live-items';
import type { ProjectsTx } from './schema';

/** Which items a writer is about to change: every condition given narrows the last. */
export interface ItemsToLock {
  readonly workspaceId?: string;
  readonly projectId?: string;
  readonly assigneeId?: string;
  readonly openOnly?: boolean;
  /** An item and its branch: the items under it, and the items under those. */
  readonly withItemsOf?: string;
  /** What these deletions put in the trash (`trash.ts`): given alone, no item in use. */
  readonly deletionIds?: readonly string[];
}

/** An item a writer holds, as it was when locked. */
export interface LockedItem {
  readonly id: string;
  readonly depth: number;
}

/**
 * Locks the items `which` names, in the order above, deepest first and then by id, and answers them: `update` for a writer that
 * deletes them or rewrites their depth, `no key update` for one that changes a column no key reads (an assignee), which leaves
 * an item made under one free to name it meanwhile. PostgreSQL sorts before it locks, so the rows are locked in the order asked.
 */
export const lockItems = async (
  transaction: ProjectsTx,
  strength: 'update' | 'no key update',
  which: ItemsToLock,
): Promise<readonly LockedItem[]> => {
  let items = transaction
    .selectFrom(everyItem())
    .select(['work_items.id', 'work_items.depth'])
    .orderBy('work_items.depth', 'desc')
    .orderBy('work_items.id');
  if (which.workspaceId !== undefined)
    items = items.where('work_items.workspace_id', '=', which.workspaceId);
  if (which.projectId !== undefined)
    items = items.where('work_items.project_id', '=', which.projectId);
  if (which.assigneeId !== undefined)
    items = items.where('work_items.assignee_id', '=', which.assigneeId);
  if (which.openOnly === true) items = items.where('work_items.state', '=', 'open');
  if (which.deletionIds !== undefined)
    items = items.where('work_items.deletion_id', 'in', which.deletionIds);
  const holder = which.withItemsOf;
  if (holder !== undefined) {
    items = items.where((where) =>
      where.or([
        where('work_items.id', '=', holder),
        where('work_items.parent_id', '=', holder),
        where(
          'work_items.parent_id',
          'in',
          where
            .selectFrom(everyItem('child'))
            .select('child.id')
            .where('child.parent_id', '=', holder),
        ),
      ]),
    );
  }
  return await (
    strength === 'update' ? items.forUpdate('work_items') : items.forNoKeyUpdate('work_items')
  ).execute();
};

/** A project a write holds, as it read it under the hold: its lead, and whether it is archived. */
interface HeldProject {
  readonly leadId: string | null;
  readonly archived: boolean;
}

/** The projects a write holds, by id (`holdProjects`). */
export type HeldProjects = ReadonlyMap<string, HeldProject>;

/**
 * Holds the projects a write reads the lead of, or numbers an item under, at level 2 before any item, one statement each by id:
 * `changing`, the one it numbers an item under (`nextItemNumber`) or deletes, for no key update; every other for share. A change
 * of a project's lead locks its row for no key update (`projects.ts`), so a lead read here stays the lead until the write
 * commits, and a demoted lead's say never lands after the demotion (audit finding 5). Which projects a write needs is known
 * only once its item is locked, so the caller reads them before without a lock and treats one it did not hold as a change it
 * missed (`leadIn`). A project not of this workspace holds nothing and is not answered; the write's own read refuses it.
 */
export const holdProjects = async (
  transaction: ProjectsTx,
  context: Pick<WorkspaceContext, 'workspaceId'>,
  ids: Iterable<string | null>,
  changing: string | null = null,
): Promise<HeldProjects> => {
  const sorted = [...new Set([...ids, changing])]
    .filter((id): id is string => id !== null)
    .toSorted();
  const held = new Map<string, HeldProject>();
  for (const id of sorted) {
    const found = transaction
      .selectFrom('projects')
      .select(['lead_id', 'archived_at'])
      .where('id', '=', id)
      .where('workspace_id', '=', context.workspaceId);
    const project = await (
      id === changing ? found.forNoKeyUpdate() : found.forShare()
    ).executeTakeFirst();
    if (project !== undefined)
      held.set(id, { leadId: project.lead_id, archived: project.archived_at !== null });
  }
  return held;
};

/**
 * Holds projects for a write of many items (`many/`), in one statement by id and in one strength for all, the strongest any of its
 * changes needs: a change that orders an item among its siblings asks no key update, one whose leads may be asked share, and any
 * other key share, which keeps the project from being deleted, or its types and statuses from changing, under it.
 */
export const holdManyProjects = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  ids: Iterable<string | null>,
  strength: 'no key update' | 'share' | 'key share',
): Promise<HeldProjects> => {
  const named = [...new Set(ids)].filter((id): id is string => id !== null);
  if (named.length === 0) return new Map();
  const found = transaction
    .selectFrom('projects')
    .select(['id', 'lead_id', 'archived_at'])
    .where('id', 'in', named)
    .where('workspace_id', '=', context.workspaceId)
    .orderBy('id');
  const projects = await (
    strength === 'no key update'
      ? found.forNoKeyUpdate()
      : strength === 'share'
        ? found.forShare()
        : found.forKeyShare()
  ).execute();
  return new Map(
    projects.map((project) => [
      project.id,
      { leadId: project.lead_id, archived: project.archived_at !== null },
    ]),
  );
};

/**
 * The lead of a project the write holds: none for one with no lead. A project it does not hold is one the item moved into, or a
 * link reached, after the write looked and before it locked the item: the write is refused as a change it missed, and read
 * again.
 */
export const leadIn = (held: HeldProjects, projectId: string): string | null => {
  const project = held.get(projectId);
  if (project === undefined) throw changedMeanwhile();
  return project.leadId;
};

/** Locks, for no key update and by id, the projects a person leads: in this workspace, or in every one. */
export const lockProjectsLedBy = async (
  transaction: ProjectsTx,
  userId: string,
  workspaceId?: string,
): Promise<void> => {
  let led = transaction
    .selectFrom('projects')
    .select('id')
    .where('lead_id', '=', userId)
    .orderBy('id');
  if (workspaceId !== undefined) led = led.where('workspace_id', '=', workspaceId);
  await led.forNoKeyUpdate().execute();
};

/**
 * The workspace's row, locked for no key update: the first level of the order above. A make, a move and a project's delete take
 * it before anybody they name, so two makes at a cap count one after the other, and a count and not bytes is what they compare
 * (`WORK_ITEMS_PER_WORKSPACE_MAX`).
 */
export const lockWorkspace = async (
  transaction: ProjectsTx,
  context: Pick<WorkspaceContext, 'workspaceId'>,
): Promise<void> => {
  await transaction
    .selectFrom('workspaces')
    .select('id')
    .where('id', '=', context.workspaceId)
    .forNoKeyUpdate()
    .executeTakeFirst();
};
