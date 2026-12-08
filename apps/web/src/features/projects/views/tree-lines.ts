/** The List's rows (`tree-view.tsx`): what a tree or its groups draw, in order, derived from the project's work. */
import {
  flattenTree,
  groupItems,
  overdueBelow,
  type ItemTree,
  type SnapshotItem,
  type TreeRow,
} from '@purlay/types';
import type { Hue } from '../parts/pill';
import { isContainer, isOverdue, isWork, type StageProgress } from '../project-work';
import type { BlockedRefusal, ProjectWork, WorkView } from './project-views';
import { lookOf } from './row-parts';

/** A line that holds an item: a stage's heading or an item's row. */
type ItemLine =
  | ({ readonly kind: 'stage' } & TreeRow)
  | ({ readonly kind: 'item'; readonly depth: number; readonly last: boolean } & TreeRow);

export type Line =
  | ItemLine
  /**
   * Where a carried row would land (addendum A4, g1c triage §3): the row itself, faint and inert, its branch folded, in the gap;
   * the List's rows part around it.
   */
  | { readonly kind: 'place'; readonly line: ItemLine }
  | {
      readonly kind: 'group';
      readonly key: string;
      readonly title: string;
      readonly count: number;
      readonly hue: Hue;
      readonly statusId: string | null;
      /** A person's group draws a person; the heading of items in no stage draws nothing beside its words. */
      readonly glyph: 'user' | null;
      /** What a grouped List's heading says of its work (notion-gap #3); none on the heading of items in no stage. */
      readonly summary?: GroupSummary;
    }
  /**
   * An add line: a stage's own (no depth), or the one a row's quick add opens under an item (`withAddUnder`), drawn at the
   * depth its new item will have. `stage` is what the new item goes under, whichever it is.
   */
  | {
      readonly kind: 'add';
      readonly key: string;
      readonly stage: SnapshotItem;
      readonly depth?: number;
    }
  | { readonly kind: 'add-stage'; readonly key: string }
  | {
      readonly kind: 'refusal';
      readonly key: string;
      /** The item refused: a stage whose close was, or an item whose finish waits on open work (G2 design §3.1). */
      readonly stage: SnapshotItem;
      readonly words: string;
      readonly more: string | undefined;
      readonly blocked?: BlockedRefusal | undefined;
    };

/**
 * A group heading's summary, four facts at most beside its count (notion-gap #3): how many of its items are late, their estimate
 * in minutes, and the share done — `null` under a status, where every item is one or the other.
 */
export interface GroupSummary {
  readonly overdue: number;
  readonly estimateMinutes: number;
  readonly doneShare: number | null;
}

const summaryOf = (
  items: readonly SnapshotItem[],
  today: string,
  byStatus: boolean,
): GroupSummary => {
  let overdue = 0;
  let estimateMinutes = 0;
  let done = 0;
  for (const each of items) {
    if (isOverdue(each, today)) overdue += 1;
    estimateMinutes += each.estimateMinutes ?? 0;
    if (each.state === 'done') done += 1;
  }
  return {
    overdue,
    estimateMinutes,
    doneShare: byStatus ? null : items.length === 0 ? 0 : Math.round((done / items.length) * 100),
  };
};

/** A line's key in the window: an item's own id, which its place keeps, so the place becomes its row again on a drop. */
export const keyOfLine = (line: Line): string =>
  line.kind === 'item' || line.kind === 'stage'
    ? line.item.id
    : line.kind === 'place'
      ? line.line.item.id
      : line.key;

/** A carried line and what is drawn under it: from its index to the first line not under it (`to` left out). */
export interface Block {
  readonly from: number;
  readonly to: number;
}

/**
 * The block a row carries (g1c triage §3): the row and its open branch — for a stage, everything under its heading, its refusal
 * and its add line too.
 */
export const blockOf = (lines: readonly Line[], from: number): Block => {
  const head = lines[from];
  if (head?.kind !== 'item' && head?.kind !== 'stage') return { from, to: from };
  // What the block holds so far: an add or refusal line under any of them is the block's too (a quick add line under a sub-item).
  const held = new Set([head.item.id]);
  let to = from + 1;
  for (; to < lines.length; to++) {
    const line = lines[to];
    const under =
      line !== undefined &&
      (((line.kind === 'item' || line.kind === 'stage') && line.level > head.level) ||
        ((line.kind === 'add' || line.kind === 'refusal') && held.has(line.stage.id)));
    if (!under) break;
    if (line.kind === 'item' || line.kind === 'stage') held.add(line.item.id);
  }
  return { from, to };
};

/**
 * The lines with the add line a row's quick add opened under `parentId` (owner, after v0.10.0): after the parent's open branch,
 * at its children's depth, and the index of the rows below it moved down one. The lines as they were when none is open or the
 * parent is not drawn (folded away, filtered out).
 */
export const withAddUnder = (
  lines: readonly Line[],
  index: ReadonlyMap<string, number>,
  parentId: string | null,
): { readonly lines: readonly Line[]; readonly index: ReadonlyMap<string, number> } => {
  if (parentId === null) return { lines, index };
  const at = index.get(parentId);
  const head = at === undefined ? undefined : lines[at];
  if (at === undefined || (head?.kind !== 'item' && head?.kind !== 'stage'))
    return { lines, index };
  const { to } = blockOf(lines, at);
  const line: Line = {
    kind: 'add',
    key: `add-under:${parentId}`,
    stage: head.item,
    depth: head.kind === 'stage' ? 1 : head.depth + 1,
  };
  const moved = new Map<string, number>();
  for (const [id, row] of index) moved.set(id, row >= to ? row + 1 : row);
  return { lines: [...lines.slice(0, to), line, ...lines.slice(to)], index: moved };
};

/** The lines without a carried block: where the gaps are counted, so they never depend on where the place is. */
export const linesWithout = (lines: readonly Line[], block: Block): Line[] => [
  ...lines.slice(0, block.from),
  ...lines.slice(block.to),
];

/**
 * The lines drawn while a row is carried: its block taken out, and its place — the row alone, its branch folded — put in at
 * `gap`, an index of the lines without the block. The window lays them out as any lines, so it is right by construction.
 */
export const carriedLines = (lines: readonly Line[], block: Block, gap: number): Line[] => {
  const head = lines[block.from];
  if (head?.kind !== 'item' && head?.kind !== 'stage') return [...lines];
  const rest = linesWithout(lines, block);
  rest.splice(Math.max(0, Math.min(gap, rest.length)), 0, {
    kind: 'place',
    line: { ...head, expanded: false },
  });
  return rest;
};

/** How many items are under an item, at every level below it. */
const itemsBelow = (tree: ItemTree, id: string): number => {
  let count = 0;
  for (const child of tree.children.get(id) ?? []) count += 1 + itemsBelow(tree, child.id);
  return count;
};

/** The line under an item whose finish was refused over open blockers, while its note stands (G2 design §3.1). */
const pushBlockedRefusal = (lines: Line[], work: ProjectWork, item: SnapshotItem): void => {
  const refused = work.notes.get(item.id);
  if (refused?.blocked === undefined) return;
  lines.push({
    kind: 'refusal',
    key: `refusal:${item.id}`,
    stage: item,
    words: refused.words,
    more: refused.more,
    blocked: refused.blocked,
  });
};

/** The rows the tree or the groups show, in order: a stage's heading, its items, its add line. */
export const linesOf = (
  work: ProjectWork,
  /** How the address shows the items, and whether the List ends with the design's Add stage. */
  view: Pick<WorkView, 'grouping' | 'sort'> & { readonly addStage: boolean },
  tree: ItemTree,
  expanded: ReadonlySet<string>,
  compare: (a: string, b: string) => number,
  words: { readonly nobody: string; readonly noStage: string },
  adding: boolean,
  me: string,
): Line[] => {
  if (view.grouping === null) {
    const rows = flattenTree(tree, expanded, work.today);
    const lines: Line[] = [];
    let stage: SnapshotItem | null = null;
    // Where the project has stages, the items in none sit under a heading of their own, so they are never read as the last
    // stage's (G0c UX-H4): one heading for each run of them, counting the run.
    const staged = tree.roots.some((root) => isContainer(work.project, root));
    let loose: number | null = null;
    const closeStage = (): void => {
      // A closed stage takes nothing new: its add line is drawn only while it is open (G0 M1).
      if (stage !== null && adding && stage.state === 'open' && expanded.has(stage.id)) {
        lines.push({ kind: 'add', key: `add:${stage.id}`, stage });
      }
      stage = null;
    };
    rows.forEach((row, at) => {
      const container = row.level === 1 && isContainer(work.project, row.item);
      if (row.level === 1) closeStage();
      if (row.level === 1 && (container || !staged)) loose = null;
      if (row.level === 1 && !container && staged) {
        if (loose === null) {
          loose = lines.length;
          lines.push({
            kind: 'group',
            key: `group:loose:${row.item.id}`,
            title: words.noStage,
            count: 0,
            hue: 'neutral',
            statusId: null,
            glyph: null,
          });
        }
        // Its work, the sub-tasks under it too, whether its branch is open or folded: what a count says is never what is drawn.
        const heading = lines[loose];
        if (heading?.kind === 'group')
          lines[loose] = { ...heading, count: heading.count + 1 + itemsBelow(tree, row.item.id) };
      }
      if (container) {
        lines.push({ kind: 'stage', ...row });
        stage = row.item;
        const refused = work.notes.get(row.item.id);
        if (refused?.refused === true) {
          lines.push({
            kind: 'refusal',
            key: `refusal:${row.item.id}`,
            stage: row.item,
            words: refused.words,
            more: refused.more,
            blocked: refused.blocked,
          });
        }
        return;
      }
      const depth = stage === null ? row.level : row.level - 1;
      const next = rows[at + 1];
      lines.push({
        kind: 'item',
        depth,
        last: next === undefined || next.level < row.level,
        ...row,
      });
      pushBlockedRefusal(lines, work, row.item);
    });
    closeStage();
    // The design's Add stage, after the last stage, for one who may add one.
    if (view.addStage) lines.push({ kind: 'add-stage', key: 'add-stage' });
    return lines;
  }
  const grouping = view.grouping;
  // The people as a person looks for them: themself first, then everyone by name in the screen's language; nobody last.
  const people = work.members
    .map((member) => member.user)
    .toSorted((a, b) =>
      a.id === me ? -1 : b.id === me ? 1 : compare(a.displayName, b.displayName),
    );
  const order =
    grouping === 'status'
      ? work.project.statuses.map((status) => status.id)
      : grouping === 'assignee'
        ? people.map((person) => person.id)
        : tree.roots.map((root) => root.id);
  // Grouped across levels, a group holds work only: a stage is never a row, nor counted, under a status or a person (G0 M2).
  // (Grouped by stage, a stage heads its group and is no row there either; its items are found under it through the stages.)
  const workItems =
    grouping === 'stage' ? work.items : work.items.filter((item) => isWork(work.project, item));
  const groups = groupItems(workItems, grouping, {
    sort: view.sort,
    compareTitles: compare,
    order,
    isStage: (item) => isContainer(work.project, item),
  });
  const titleOf = (key: string | null): string => {
    if (grouping === 'status')
      return work.project.statuses.find((status) => status.id === key)?.name ?? '';
    if (grouping === 'assignee')
      return key === null
        ? words.nobody
        : (work.members.find((member) => member.user.id === key)?.user.displayName ?? words.nobody);
    return key === null ? words.noStage : (tree.byId.get(key)?.title ?? words.noStage);
  };
  return groups.flatMap((group): Line[] => [
    {
      kind: 'group',
      key: `group:${group.key ?? 'none'}`,
      title: titleOf(group.key),
      count: group.items.length,
      hue: grouping === 'status' && group.key !== null ? lookOf(work, group.key).hue : 'neutral',
      statusId: grouping === 'status' ? group.key : null,
      glyph: grouping === 'status' ? null : 'user',
      summary: summaryOf(group.items, work.today, grouping === 'status'),
    },
    ...group.items.flatMap((item, index): Line[] => {
      const lines: Line[] = [
        {
          kind: 'item',
          item,
          level: 1,
          depth: 1,
          last: index === group.items.length - 1,
          hasChildren: false,
          expanded: false,
          overdueBelow: 0,
        },
      ];
      pushBlockedRefusal(lines, work, item);
      return lines;
    }),
  ]);
};

/** What the List's rows were drawn from, kept so the next draw can tell what changed (`useLines`). */
export interface Drawn {
  readonly tree: ItemTree;
  readonly items: readonly SnapshotItem[];
  readonly expanded: ReadonlySet<string>;
  readonly shape: readonly unknown[];
  readonly lines: Line[];
  readonly index: ReadonlyMap<string, number>;
}

/** Whether a change of an item leaves it where it was in an ungrouped tree under this sort: its parent and its sort key. */
const staysPut = (was: SnapshotItem, now: SnapshotItem, sort: WorkView['sort']): boolean =>
  was.id === now.id &&
  was.parentId === now.parentId &&
  was.number === now.number &&
  (sort !== 'due' || was.dueOn === now.dueOn) &&
  (sort !== 'start' || was.startsOn === now.startsOn) &&
  (sort !== 'title' || was.title === now.title) &&
  (sort !== 'remaining' || was.remainingMinutes === now.remainingMinutes) &&
  (sort !== 'manual' || was.rank === now.rank) &&
  (sort !== 'priority' || (was.rank === now.rank && was.priority === now.priority));

/**
 * The rows after a change of a few items that moved nothing (D-369, a status change at 5 000 items): the last rows with those
 * items swapped into their own rows, and the overdue count of every row above them made again, instead of the whole tree walked
 * anew. `null` when the change can move rows: an item added, removed or moved, a container changed (its add line comes and
 * goes), or a grouped List, where a status or a person is the group.
 */
export const patchedLines = (
  drawn: Drawn,
  tree: ItemTree,
  items: readonly SnapshotItem[],
  work: ProjectWork,
  view: Pick<WorkView, 'grouping' | 'sort'>,
  /** The rows replaced in place since `drawn.items`, where the snapshot told them: then the items are not walked. */
  told?: readonly { readonly was: SnapshotItem; readonly now: SnapshotItem }[],
): Line[] | null => {
  if (view.grouping !== null || items.length !== drawn.items.length) return null;
  const changed: SnapshotItem[] = [];
  // The items whose lateness changed: only above those does a row's overdue count move, so a stage of thousands is not
  // counted again for a status change between two open statuses.
  const late = (item: SnapshotItem): boolean => isOverdue(item, work.today);
  const lateChanged = new Set<string>();
  const weigh = (was: SnapshotItem, item: SnapshotItem): boolean => {
    if (!staysPut(was, item, view.sort) || isContainer(work.project, item)) return false;
    changed.push(item);
    if (late(was) !== late(item)) lateChanged.add(item.id);
    return true;
  };
  if (told !== undefined) {
    for (const { was, now } of told) if (!weigh(was, now)) return null;
  } else {
    for (let at = 0; at < items.length; at++) {
      const item = items[at];
      const was = drawn.items[at];
      if (was === item || item === undefined) continue;
      if (was === undefined || !weigh(was, item)) return null;
    }
  }
  const lines = drawn.lines.slice();
  const above = new Set<string>();
  for (const item of changed) {
    const at = drawn.index.get(item.id);
    const line = at === undefined ? undefined : lines[at];
    if (at !== undefined && line?.kind === 'item') lines[at] = { ...line, item };
    if (!lateChanged.has(item.id)) continue;
    for (let up = item.parentId; up !== null; up = tree.byId.get(up)?.parentId ?? null)
      above.add(up);
  }
  for (const id of above) {
    const at = drawn.index.get(id);
    const line = at === undefined ? undefined : lines[at];
    if (at === undefined || (line?.kind !== 'item' && line?.kind !== 'stage')) continue;
    const count = overdueBelow(tree, id, work.today);
    if (count !== line.overdueBelow) lines[at] = { ...line, overdueBelow: count };
  }
  return lines;
};

/** A stage's numbers from the tree the List draws: every item below it, how many are done, its share done. */
export const stageCount = (tree: ItemTree, stageId: string): StageProgress => {
  let total = 0;
  let done = 0;
  const walk = (id: string): void => {
    for (const child of tree.children.get(id) ?? []) {
      total += 1;
      if (child.state === 'done') done += 1;
      walk(child.id);
    }
  };
  walk(stageId);
  return { total, done, share: total === 0 ? 0 : Math.round((done / total) * 100) };
};

/**
 * The tree with its stages in the plan's order whatever the sort (G0 minor 2): Sort orders the items in each stage and the loose
 * ones at the top, never the stages themselves, which keep the order the project numbered them in, each in a place a stage held.
 */
export const inPlanOrder = (tree: ItemTree, isStage: (item: SnapshotItem) => boolean): ItemTree => {
  const stages = tree.roots.filter(isStage);
  const planned = stages.toSorted((a, b) => a.number - b.number);
  if (planned.every((stage, at) => stage === stages[at])) return tree;
  let next = 0;
  const roots = tree.roots.map((root) => (isStage(root) ? (planned[next++] ?? root) : root));
  return { ...tree, roots };
};
