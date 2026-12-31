/**
 * Where the List's keys and handles go among its lines (`tree-lines.ts`): the row beside one, the heading above one, the row
 * that takes the focus once others are gone. Pure: each reads the lines as they are drawn and answers with a place in them; the
 * List (`list-grid.tsx`, `use-list-handle.ts`) moves the focus and folds what is to be folded.
 */
import type { SnapshotItem } from '@purlay/types';
import type { GroupLine } from './group-lines';
import { headingAt } from './sticky-group';
import type { Line } from './tree-lines';

/** A line that holds an item: a stage's heading or an item's row. */
export type RowLine = Line & { readonly kind: 'item' | 'stage' };

const isRowLine = (line: Line | undefined): line is RowLine =>
  line?.kind === 'item' || line?.kind === 'stage';

/** The item drawn next after (`1`) or before (`-1`) the line at `at`, a stage's heading among them; none at an end. */
export const itemBeside = (lines: readonly Line[], at: number, by: 1 | -1): string | null => {
  for (let next = at + by; next >= 0 && next < lines.length; next += by) {
    const line = lines[next];
    if (isRowLine(line)) return line.item.id;
  }
  return null;
};

/** The next row of an item that way, past headings and every other line; none at an end. */
export const itemRowBeside = (
  lines: readonly Line[],
  at: number,
  by: 1 | -1,
): { readonly at: number; readonly itemId: string } | null => {
  let to = at + by;
  while (lines[to] !== undefined && lines[to]?.kind !== 'item') to += by;
  const line = lines[to];
  return line?.kind === 'item' ? { at: to, itemId: line.item.id } : null;
};

/** The branches still closed from `parentId` up: what has to open for an item under it to be drawn. */
export const closedAbove = (
  items: readonly SnapshotItem[],
  parentId: string | null,
  expanded: ReadonlySet<string>,
): string[] => {
  const closed: string[] = [];
  for (let at = parentId; at !== null;) {
    if (!expanded.has(at)) closed.push(at);
    const id: string = at;
    at = items.find((each) => each.id === id)?.parentId ?? null;
  }
  return closed;
};

/**
 * The row that takes the focus once the chosen ones are deleted: the first after them that stays, else the last before them
 * (G0 minor 9), never the page's start. None where none of them is drawn any more (deleted by someone else while the question
 * was open): there is no place here to count from.
 */
export const rowAfterGone = (
  lines: readonly Line[],
  chosen: ReadonlySet<string>,
): RowLine | undefined => {
  const gone = (line: Line): boolean =>
    isRowLine(line) &&
    (chosen.has(line.item.id) || (line.item.parentId !== null && chosen.has(line.item.parentId)));
  const stays = (line: Line): line is RowLine => isRowLine(line) && !gone(line);
  const at = lines.findIndex(gone);
  if (at === -1) return undefined;
  return lines.slice(at + 1).find(stays) ?? lines.slice(0, at).findLast(stays);
};

/** What ← or → does on a line: the line it folds or opens, and where the focus goes (none: the grid takes the key itself). */
export interface TreeStep {
  readonly to: number | null;
  readonly turn?: { readonly line: GroupLine | RowLine; readonly open: boolean };
}

const NO_STEP: TreeStep = { to: null };

/**
 * A group's heading folds on ←, opens on →, and → on an open one goes to what it holds first, a sub-group or an item; ← on a
 * folded sub-group goes up to its group (spec §5, D-445, D-542).
 */
const stepFromGroup = (
  key: string,
  line: GroupLine,
  at: number,
  lines: readonly Line[],
): TreeStep => {
  if (key === 'ArrowRight') {
    if (!line.expanded) return { to: at, turn: { line, open: true } };
    const first = lines[at + 1];
    const holds = first?.kind === 'item' || (first?.kind === 'group' && first.level > line.level);
    return { to: holds ? at + 1 : null };
  }
  if (key !== 'ArrowLeft') return NO_STEP;
  if (line.expanded) return { to: at, turn: { line, open: false } };
  if (line.level === 1) return NO_STEP;
  const group = lines
    .slice(0, at)
    .findLastIndex((each) => each.kind === 'group' && each.level === 1);
  return { to: group === -1 ? null : group };
};

/** A row of the tree: → opens it or goes into it, ← closes it or goes up to its parent. */
const stepFromRow = (
  key: string,
  line: RowLine,
  at: number,
  hasCells: boolean,
  index: ReadonlyMap<string, number>,
): TreeStep => {
  if (key === 'ArrowRight') {
    if (!line.hasChildren) return NO_STEP;
    if (!line.expanded) return { to: at, turn: { line, open: true } };
    // An open item's → enters its cells (the grid's own, D-446, amending D-366); a stage's heading, one cell across, and a
    // phone's row, which has no cells, still go to the first line under it.
    return { to: line.kind === 'item' && hasCells ? null : at + 1 };
  }
  if (key !== 'ArrowLeft') return NO_STEP;
  if (line.expanded) return { to: at, turn: { line, open: false } };
  const { parentId } = line.item;
  return { to: parentId === null ? null : (index.get(parentId) ?? null) };
};

/** What a key does on the line at `at`: the tree pattern's ← and → (`UX.md` §7), on a grouped List its headings' alone. */
export const treeStep = (
  key: string,
  at: number,
  {
    lines,
    headings,
    grouped,
    hasCells,
    index,
  }: {
    readonly lines: readonly Line[];
    /** The heading each line sits under (`headingsOf`). */
    readonly headings: Parameters<typeof headingAt>[0];
    readonly grouped: boolean;
    /** Whether an item's row has cells the keys walk: at a desk. */
    readonly hasCells: boolean;
    /** Where each item is drawn. */
    readonly index: ReadonlyMap<string, number>;
  },
): TreeStep => {
  const line = lines[at];
  if (line?.kind === 'group') return stepFromGroup(key, line, at, lines);
  if (!isRowLine(line)) return NO_STEP;
  // ← on an item at a group's top level, its own branch closed, goes up to the heading it stands under, a sub-group's too.
  const heading = headingAt(headings, at);
  const underGroup = heading !== null && lines[heading]?.kind === 'group';
  if (
    key === 'ArrowLeft' &&
    line.kind === 'item' &&
    line.level === 1 &&
    !line.expanded &&
    underGroup
  )
    return { to: heading };
  return grouped ? NO_STEP : stepFromRow(key, line, at, hasCells, index);
};
