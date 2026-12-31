/**
 * What links hold of an item in the trash, and what gives way (D-508): its link to GitHub, when an item in use wants that work, and
 * the blocking links of what is put back.
 *
 * The links of items put back from the trash (D-508). While they were away the wait graph went on without them, so a link that was
 * sound may close a circle now: A blocked by the item, the item blocked by B, and A made to block B meanwhile.
 */
import type { WorkspaceContext } from '../../platform/tenancy';
import { waitGraphTooLarge } from './links';
import { everyItem, liveItems, notInTrash } from './live-items';
import type { ProjectsTx } from './schema';
import { closingLinks, type ReturningLink, type WaitEdge } from './wait-cycles';

/** One issue or pull request on GitHub, as a workspace links it to one item at most. */
interface GitHubWork {
  readonly workspaceId: string;
  readonly repositoryId: number | string;
  readonly kind: string;
  readonly number: number;
}

/**
 * An item in the trash gives up its link to GitHub work that an item in use is about to be linked to: nobody could take that link
 * off, and "linked to another item" would name one nobody sees. Put back later, it comes back without the link.
 */
export const yieldGitHubWork = async (transaction: ProjectsTx, work: GitHubWork): Promise<void> => {
  await transaction
    .deleteFrom('work_item_github_links')
    .where('workspace_id', '=', work.workspaceId)
    .where('repository_id', '=', String(work.repositoryId))
    .where('kind', '=', work.kind)
    .where('number', '=', work.number)
    .where('work_item_id', 'in', (where) =>
      where
        .selectFrom(everyItem())
        .select('work_items.id')
        .where('work_items.workspace_id', '=', work.workspaceId)
        .where('work_items.deletion_id', 'is not', null),
    )
    .execute();
};

/** The most edges a restore looks at to find its circles, well under a second's: some fifty passes over the most links there are. */
const CIRCLE_LOOKS_MAX = 5_000_000;

/** Ids one statement names, under the 65 535 parameters a statement may have. */
const IDS_A_STATEMENT = 10_000;

/** The rounds, and the items, a walk forward takes before the whole graph is read after all: a long chain takes a round a step. */
const WALK_ROUNDS_MAX = 16;
const WALK_ITEMS_MAX = 500;

/**
 * What waits next on any of `ids`, as `waitGraphOf` has it: what one of them blocks by a link that was not away, and what one of
 * them is under, which is no link and so never a returning one.
 */
const waitersOf = async (
  transaction: ProjectsTx,
  ids: readonly string[],
  returns: (link: WaitEdge) => boolean,
): Promise<readonly WaitEdge[]> => {
  const blocked = await transaction
    .selectFrom('work_item_links')
    .select(['source_id as from', 'target_id as to'])
    .where('kind', '=', 'blocks')
    .where('source_id', 'in', ids)
    .where((link) => notInTrash(link.ref('target_id')))
    .execute();
  const under = await transaction
    .selectFrom(liveItems())
    .select((item) => [
      'work_items.id as from',
      item.ref('work_items.parent_id').$notNull().as('to'),
    ])
    .where('work_items.id', 'in', ids)
    .where('work_items.parent_id', 'is not', null)
    .where((item) => notInTrash(item.ref('work_items.parent_id').$notNull()))
    .execute();
  return [...blocked.filter((link) => !returns(link)), ...under];
};

/**
 * Whether no circle can go through a returning link, known from a short walk: forward from the items the links come into, over
 * what was not away, none of the items they come from is met. A circle would have to reach one of those. `false` says only that
 * the walk does not know: it met one, or is longer than its bounds, and the whole graph is read.
 */
const noCircleNearby = async (
  transaction: ProjectsTx,
  returning: readonly WaitEdge[],
  returns: (edge: WaitEdge) => boolean,
): Promise<boolean> => {
  const sources = new Set(returning.map(({ from }) => from));
  const met = new Set(returning.map(({ to }) => to));
  let edge = [...met];
  for (let round = 0; edge.length > 0; round += 1) {
    if (round === WALK_ROUNDS_MAX || met.size > WALK_ITEMS_MAX) return false;
    if (edge.some((id) => sources.has(id))) return false;
    const steps = await waitersOf(transaction, edge, returns);
    edge = [];
    for (const { to } of steps)
      if (!met.has(to)) {
        met.add(to);
        edge.push(to);
      }
  }
  return true;
};

/** Every step of the workspace's wait graph that a circle can go through: its `blocks` links, and an item they lead to under its own. */
export const waitGraphOf = async (
  transaction: ProjectsTx,
  workspaceId: string,
): Promise<{ readonly links: readonly ReturningLink[]; readonly parents: readonly WaitEdge[] }> => {
  // In one statement, at most `WORK_ITEM_LINKS_PER_WORKSPACE_MAX` rows. A circle has a link in it, so each item it goes through is
  // one a link leads to or is above one, two levels at most.
  const rows = await transaction
    .selectFrom('work_item_links as link')
    .innerJoin(liveItems('blocker'), 'blocker.id', 'link.source_id')
    .innerJoin(liveItems('blocked'), 'blocked.id', 'link.target_id')
    .leftJoin(liveItems('above'), 'above.id', 'blocked.parent_id')
    .select([
      'link.id',
      'link.source_id as from',
      'link.target_id as to',
      'above.id as parent',
      'above.parent_id as top',
    ])
    .where('link.workspace_id', '=', workspaceId)
    .where('link.kind', '=', 'blocks')
    .orderBy('link.id')
    .execute();
  const above = new Map<string, string>();
  for (const { to, parent, top } of rows) {
    if (parent !== null) above.set(to, parent);
    if (parent !== null && top !== null) above.set(parent, top);
  }
  return { links: rows, parents: Array.from(above, ([from, to]) => ({ from, to })) };
};

/**
 * Removes, of the links that block an item of `ids` from outside them, those that close a circle, and answers how many. Every
 * circle through the items put back comes in by such a link (nothing outside waits through a child of theirs), so with these
 * gone there is none. Asked once the items are back, under the workspace's row the restore holds, as every walk is.
 *
 * Where little waits on what comes back, a short walk tells that no circle can be (`noCircleNearby`), and the graph is not read.
 * Otherwise it is read once, whole, and its circles are found in it (`wait-cycles.ts`), so the work grows with the graph and
 * neither with the links that come back nor with how long a chain they lead into. A graph too tangled to judge refuses the
 * restore, as it refuses a new link: no link goes that is not known to close a circle.
 */
export const dropClosingLinks = async (
  transaction: ProjectsTx,
  context: Pick<WorkspaceContext, 'workspaceId'>,
  ids: readonly string[],
): Promise<number> => {
  const together = new Map(ids.map((id) => [id, 'together']));
  return (await dropClosingLinksOf(transaction, context, together)).get('together') ?? 0;
};

/**
 * The same for several deletions put back in one write: `deletionOf` says with which deletion each item comes back, and the answer
 * how many of the links into each went. A link from one deletion into another was away as one from outside was, and may go.
 */
export const dropClosingLinksOf = async (
  transaction: ProjectsTx,
  context: Pick<WorkspaceContext, 'workspaceId'>,
  deletionOf: ReadonlyMap<string, string>,
): Promise<ReadonlyMap<string, number>> => {
  const returns = ({ from, to }: WaitEdge): boolean =>
    deletionOf.has(to) && deletionOf.get(from) !== deletionOf.get(to);
  const into = await transaction
    .selectFrom('work_item_links')
    .select(['source_id as from', 'target_id as to'])
    .where('kind', '=', 'blocks')
    .where('target_id', 'in', [...deletionOf.keys()])
    .execute();
  const returning = into.filter(returns);
  if (returning.length === 0 || (await noCircleNearby(transaction, returning, returns)))
    return new Map();
  const { links, parents } = await waitGraphOf(transaction, context.workspaceId);
  const closing = closingLinks(
    [...links.filter((link) => !returns(link)), ...parents],
    links.filter(returns),
    CIRCLE_LOOKS_MAX,
  );
  if (closing === undefined) throw waitGraphTooLarge();
  for (let at = 0; at < closing.drop.length; at += IDS_A_STATEMENT)
    await transaction
      .deleteFrom('work_item_links')
      .where('id', 'in', closing.drop.slice(at, at + IDS_A_STATEMENT))
      .execute();
  const gone = new Set(closing.drop);
  const dropped = new Map<string, number>();
  for (const { id, to } of links) {
    const deletion = deletionOf.get(to);
    if (gone.has(id) && deletion !== undefined)
      dropped.set(deletion, (dropped.get(deletion) ?? 0) + 1);
  }
  return dropped;
};
