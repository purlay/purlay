/**
 * What blocks what in a project, as every row, card and the Blocked filter draw it (plan G2.6, design §6.29): derived once from
 * the snapshot's items, its links and the items at their far ends, never per row. An open item is blocked by each open item that
 * `blocks` it; the set of blocked items is the contract's `blockedIds`, so the filter's count is always the chips'. A row reads
 * primitives out of it (a count, a name), so its memo holds while nothing it draws changed.
 */
import { itemKeyOf, type LinkedItem, type SnapshotItem, type WorkItemLink } from '@purlay/types';
import type { RowChange } from './project-store';

/** A blocker as a row names it: its key (none in no project), its title, and its project's name where it is another project. */
export interface BlockerName {
  readonly id: string;
  readonly key: string;
  readonly title: string;
  /** The other project's name; `null` for an item of this project, or one in no project. */
  readonly project: string | null;
}

/** An item's open blockers: how many, the first by due date (the undated last), and the first few for the tooltip. */
export interface BlockedEntry {
  readonly count: number;
  readonly first: BlockerName;
  readonly names: readonly BlockerName[];
}

export interface Blocking {
  /** Each open item with an open blocker. */
  readonly blockedBy: ReadonlyMap<string, BlockedEntry>;
  /** Each open item of the project that holds open items back, with how many. */
  readonly blocks: ReadonlyMap<string, number>;
  readonly items: readonly SnapshotItem[];
  readonly links: readonly WorkItemLink[];
  readonly linkedItems: readonly LinkedItem[];
  /** The project's key the names were made with: one read after the snapshot names them anew. */
  readonly projectKey: string;
}

/** The blockers a tooltip names before "and n more". */
const BLOCKERS_NAMED = 3;

interface End {
  readonly name: BlockerName;
  readonly open: boolean;
  readonly dueOn: string | null;
  readonly own: boolean;
}

/** Undated last, then by key, so the first named is the one to chase first. */
const byDue = (a: End, b: End): number =>
  a.dueOn === b.dueOn
    ? a.name.key.localeCompare(b.name.key, undefined, { numeric: true })
    : a.dueOn === null
      ? 1
      : b.dueOn === null
        ? -1
        : a.dueOn < b.dueOn
          ? -1
          : 1;

/** Whether a row change could change what is blocked: a linked item that opened, finished, or changed what names it. */
const touches = (ends: ReadonlySet<string>, change: RowChange): boolean =>
  ends.has(change.now.id) &&
  (change.was.state !== change.now.state ||
    change.was.title !== change.now.title ||
    change.was.dueOn !== change.now.dueOn);

/**
 * The project's blocking, from the last answer where it can be: the same object while the links are the same and the rows a
 * patch changed (`told`) touch no linked item, so a status change elsewhere at 5 000 rows walks nothing; else derived whole, in
 * one pass over the items and one over the links.
 */
export const blockingOf = (
  was: Blocking | null,
  items: readonly SnapshotItem[],
  links: readonly WorkItemLink[],
  linkedItems: readonly LinkedItem[],
  projectKey: string,
  told?: readonly RowChange[],
): Blocking => {
  if (
    was !== null &&
    was.links === links &&
    was.linkedItems === linkedItems &&
    was.projectKey === projectKey
  ) {
    if (was.items === items) return was;
    if (told !== undefined) {
      const ends = new Set(links.flatMap((link) => [link.sourceId, link.targetId]));
      if (!told.some((change) => touches(ends, change))) return { ...was, items };
    }
  }
  const blocking = links.filter((link) => link.kind === 'blocks');
  const wanted = new Set(blocking.flatMap((link) => [link.sourceId, link.targetId]));
  const ends = new Map<string, End>();
  for (const item of items)
    if (wanted.has(item.id))
      ends.set(item.id, {
        name: {
          id: item.id,
          key: itemKeyOf(projectKey, item.number),
          title: item.title,
          project: null,
        },
        open: item.state === 'open',
        dueOn: item.dueOn,
        own: true,
      });
  for (const far of linkedItems)
    if (!ends.has(far.id))
      ends.set(far.id, {
        name: { id: far.id, key: far.key ?? '', title: far.title, project: far.projectName },
        open: far.state === 'open',
        dueOn: far.dueOn,
        own: false,
      });
  const blockers = new Map<string, End[]>();
  const blocks = new Map<string, number>();
  for (const link of blocking) {
    const source = ends.get(link.sourceId);
    const target = ends.get(link.targetId);
    if (source?.open !== true || target?.open !== true) continue;
    if (target.own) blockers.set(link.targetId, [...(blockers.get(link.targetId) ?? []), source]);
    if (source.own) blocks.set(link.sourceId, (blocks.get(link.sourceId) ?? 0) + 1);
  }
  const blockedBy = new Map<string, BlockedEntry>();
  for (const [id, found] of blockers) {
    const sorted = found.toSorted(byDue);
    const first = sorted[0];
    if (first === undefined) continue;
    blockedBy.set(id, {
      count: sorted.length,
      first: first.name,
      names: sorted.slice(0, BLOCKERS_NAMED).map((end) => end.name),
    });
  }
  return { blockedBy, blocks, items, links, linkedItems, projectKey };
};

/** A blocker as a line names it: its key and title, and its project where it is another one. */
export const blockerWords = (blocker: BlockerName): string =>
  [blocker.key, blocker.title, blocker.project === null ? '' : `(${blocker.project})`]
    .filter((part) => part !== '')
    .join(' ');

/** What a row or a card draws of an item's blocking, as primitives, so its memo holds while they are the same. */
export const blockedProps = (
  blocking: {
    readonly blockedBy: ReadonlyMap<string, BlockedEntry>;
    readonly blocks: ReadonlyMap<string, number>;
  },
  itemId: string,
): {
  readonly blockedCount: number;
  readonly firstBlocker: string;
  readonly blocksCount: number;
} => {
  const entry = blocking.blockedBy.get(itemId);
  return {
    blockedCount: entry?.count ?? 0,
    firstBlocker: entry === undefined ? '' : blockerWords(entry.first),
    blocksCount: blocking.blocks.get(itemId) ?? 0,
  };
};

/** No links: what a snapshot without them (No project's, an older server's) is drawn with. */
export const NO_LINKS: readonly WorkItemLink[] = [];
export const NO_LINKED: readonly LinkedItem[] = [];
