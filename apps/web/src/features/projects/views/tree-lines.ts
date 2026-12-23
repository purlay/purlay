/** The List's rows (`use-list-lines.ts`): what a tree or its groups draw, in order, derived from the project's work. */
import {
  DUE_BUCKETS,
  PRIORITY_GROUPS,
  TICKED_GROUP,
  UNTICKED_GROUP,
  fieldOfRef,
  flattenTree,
  groupItems,
  isFieldRef,
  overdueBelow,
  placedAlike,
  type DueBucket,
  type FieldRef,
  type ProjectField,
  type SortContext,
  type ItemTree,
  type SnapshotItem,
  type TreeSort,
  type TreeGrouping,
  type TreeRow,
  type WorkItemPriority,
} from '@purlay/types';
import { hueOfTone, priorityHue, type Hue } from '../parts/pill';
import { isContainer, isOverdue, isWork, type StageProgress } from '../project-work';
import type { BlockedRefusal, Note, ProjectWork, WorkView } from './project-views';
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
  | GroupLine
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
    }
  /**
   * The note line under an item (D-458): a same-field conflict of a cell's save (spec §7.4), or another person's change to
   * other fields said meanwhile, which the List says here instead of beside the title (#2026).
   */
  | {
      readonly kind: 'note';
      readonly key: string;
      readonly item: SnapshotItem;
      readonly words: string;
      readonly conflict?: Note['conflict'];
    };

/**
 * What a group's pill draws before its words: its status's glyph, a person or a stage's flag, a priority's mark, a label's dot
 * in its tone (the pill's hue); none for a due group, the heading of items in no stage and of items with no label.
 */
type GroupMark =
  | { readonly kind: 'status'; readonly statusId: string }
  | { readonly kind: 'glyph'; readonly glyph: 'user' | 'flag' }
  | { readonly kind: 'priority'; readonly priority: WorkItemPriority }
  | { readonly kind: 'dot' }
  | null;

/** A group's heading (D-445): its pill, what its work comes to, and whether its items are shown. */
export interface GroupLine {
  readonly kind: 'group';
  readonly key: string;
  /** What its fold is kept under on this device, within its grouping (`useFolds`). */
  readonly fold: string;
  readonly title: string;
  readonly count: number;
  readonly hue: Hue;
  readonly mark: GroupMark;
  /** Whether its items are drawn under it: a folded group's are not. */
  readonly expanded: boolean;
  /** What a grouped List's heading says of its work (notion-gap #3); none on a due group's and the plan's loose heading. */
  readonly summary?: GroupSummary;
}

/**
 * A group heading's summary, four facts at most beside its count (notion-gap #3): how many of its items are late, their estimate
 * in minutes, and the share done — `null` under a status, where every item is one or the other.
 */
interface GroupSummary {
  readonly overdue: number;
  readonly estimateMinutes: number;
  readonly doneShare: number | null;
}

/** The share of `done` in `total`, a whole percent; none done of none is 0. */
const shareOf = (done: number, total: number): number =>
  total === 0 ? 0 : Math.round((done / total) * 100);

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
    doneShare: byStatus ? null : shareOf(done, items.length),
  };
};

/**
 * What the List's foot says of the work it shows (D-445): how many items (work, never a stage), the share done, how many
 * people they are given to, how many are late, and their estimate in minutes. Counted from the items the filters leave,
 * folded or not: a fold hides rows, never work.
 */
export interface ListTotals {
  readonly items: number;
  readonly doneShare: number;
  readonly people: number;
  readonly overdue: number;
  readonly estimateMinutes: number;
}

/** The List's totals with what they were counted from, so the next count can start from them. */
export interface CountedTotals {
  readonly project: ProjectWork['project'];
  readonly items: ProjectWork['items'];
  readonly today: string;
  readonly totals: ListTotals;
  readonly done: number;
  /** How many of the work's items each person is given, so one taken off can tell whether they still have any. */
  readonly people: ReadonlyMap<string, number>;
}

/**
 * The List's totals after a change (#1966), as the overdue count is made (`overdueCountOf`, D-369): counted on every change of
 * a 5 000-item List, so from the last count when the items are the same ones in the same places, only the rows that are new
 * objects weighed again; else counted whole.
 */
export const listTotalsOf = (
  was: CountedTotals | null,
  work: Pick<ProjectWork, 'project' | 'items' | 'today'>,
): CountedTotals => {
  const { project, items, today } = work;
  if (was !== null && was.items === items && was.project === project && was.today === today)
    return was;
  const alike =
    was !== null &&
    was.project === project &&
    was.today === today &&
    was.items.length === items.length;
  const tally = alike
    ? {
        items: was.totals.items,
        done: was.done,
        overdue: was.totals.overdue,
        estimateMinutes: was.totals.estimateMinutes,
        people: new Map(was.people),
      }
    : { items: 0, done: 0, overdue: 0, estimateMinutes: 0, people: new Map<string, number>() };
  const weigh = (item: SnapshotItem, sign: 1 | -1): void => {
    if (!isWork(project, item)) return;
    tally.items += sign;
    if (item.state === 'done') tally.done += sign;
    if (isOverdue(item, today)) tally.overdue += sign;
    tally.estimateMinutes += sign * (item.estimateMinutes ?? 0);
    if (item.assigneeId === null) return;
    const given = (tally.people.get(item.assigneeId) ?? 0) + sign;
    if (given === 0) tally.people.delete(item.assigneeId);
    else tally.people.set(item.assigneeId, given);
  };
  if (alike) {
    for (let at = 0; at < items.length; at++) {
      const before = was.items[at];
      const now = items[at];
      if (before === now) continue;
      if (now === undefined || before?.id !== now.id) return listTotalsOf(null, work);
      weigh(before, -1);
      weigh(now, 1);
    }
  } else {
    for (const item of items) weigh(item, 1);
  }
  return {
    project,
    items,
    today,
    done: tally.done,
    people: tally.people,
    totals: {
      items: tally.items,
      doneShare: shareOf(tally.done, tally.items),
      people: tally.people.size,
      overdue: tally.overdue,
      estimateMinutes: tally.estimateMinutes,
    },
  };
};

/** The words a group's heading is titled with, in the screen's language. */
export interface GroupWords {
  readonly nobody: string;
  readonly noStage: string;
  readonly noPriority: string;
  readonly noDue: string;
  readonly noLabel: string;
  /** A field's group of none, and a checkbox's two (D-457, F6). */
  readonly empty: string;
  readonly yes: string;
  readonly no: string;
  /** A person field's group of someone no longer among the people, so never read as Nobody. */
  readonly former: string;
  readonly priority: Readonly<Record<Exclude<WorkItemPriority, 'none'>, string>>;
  readonly due: Readonly<Record<DueBucket, string>>;
}

/** The fold of the plan's heading of items in no stage (one for every run of them). */
export const LOOSE_FOLD = 'loose';

/** No group folded. */
const NO_FOLDS: ReadonlySet<string> = new Set();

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
        ((line.kind === 'add' || line.kind === 'refusal') && held.has(line.stage.id)) ||
        (line.kind === 'note' && held.has(line.item.id)));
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

const NOTE_LINE = 'note:';

/** A note line's key: its item's, so a new note of the same item reuses the line (D-458). */
export const noteLineKey = (itemId: string): string => `${NOTE_LINE}${itemId}`;

/** Whether a line's key is a note line's. */
export const isNoteLineKey = (key: string): boolean => key.startsWith(NOTE_LINE);

/**
 * Of the lines' keys a List has measured, those of note lines whose note is gone (answered, dismissed, cleared by another
 * view): their heights are let go with them, so they do not pile up (D-458). Every other key is left alone.
 */
export const goneNoteKeys = (
  keys: Iterable<string>,
  notes: Pick<ProjectWork, 'notes'>['notes'],
): readonly string[] =>
  [...keys].filter((key) => isNoteLineKey(key) && !notes.has(key.slice(NOTE_LINE.length)));

type Notes = ProjectWork['notes'];

/** A stage's line under its heading, while a refusal of it stands (G0a B2): a close refused, said with why. */
const stageRefusalOf = (note: Note | undefined, stage: SnapshotItem): Line | null =>
  note?.refused === true
    ? {
        kind: 'refusal',
        key: `refusal:${stage.id}`,
        stage,
        words: note.words,
        more: note.more,
        blocked: note.blocked,
      }
    : null;

/**
 * The line under an item, while its note stands: a finish refused over open blockers (G2 design §3.1); else a cell's save
 * another person's write of the same field beat (spec §7.4), or another person's change said meanwhile (D-458). A refusal of
 * any other kind is said beside the title.
 */
const noteLineOf = (note: Note | undefined, item: SnapshotItem): Line | null => {
  if (note === undefined) return null;
  if (note.blocked !== undefined)
    return {
      kind: 'refusal',
      key: `refusal:${item.id}`,
      stage: item,
      words: note.words,
      more: note.more,
      blocked: note.blocked,
    };
  if (note.refused && note.conflict === undefined) return null;
  return {
    kind: 'note',
    key: noteLineKey(item.id),
    item,
    words: note.words,
    conflict: note.conflict,
  };
};

const pushNoteLine = (
  lines: Line[],
  work: Pick<ProjectWork, 'notes'>,
  item: SnapshotItem,
): void => {
  const line = noteLineOf(work.notes.get(item.id), item);
  if (line !== null) lines.push(line);
};

/** The line a row's note puts under it, by the row's kind: a stage's refusal, or an item's note line. */
const lineUnder = (row: Line & { readonly kind: 'item' | 'stage' }, notes: Notes): Line | null =>
  row.kind === 'stage'
    ? stageRefusalOf(notes.get(row.item.id), row.item)
    : noteLineOf(notes.get(row.item.id), row.item);

/**
 * The lines after only the notes changed (D-458): the line under each row whose note came, changed or went put in, swapped or
 * taken out, and the rows below it moved in the index, instead of the whole List drawn again — a conflict said under a row of
 * 5 000 walks no tree. The same lines as drawn anew with `now`; a note of a row not drawn draws nothing, as there.
 */
export const notedLines = (
  lines: readonly Line[],
  index: ReadonlyMap<string, number>,
  was: Notes,
  now: Notes,
): { readonly lines: readonly Line[]; readonly index: ReadonlyMap<string, number> } => {
  // The rows whose note is another, from the last row up, so a row's place is not moved by a line put in above it first.
  const rows = [...new Set([...was.keys(), ...now.keys()])]
    .filter((id) => was.get(id) !== now.get(id))
    .flatMap((id) => {
      const at = index.get(id);
      return at === undefined ? [] : [at];
    })
    .toSorted((a, b) => b - a);
  if (rows.length === 0) return { lines, index };
  const next = [...lines];
  // How many lines each changed row's line adds (1), takes away (-1), or neither (0), by the row's place.
  const moves: { readonly at: number; readonly by: number }[] = [];
  for (const at of rows) {
    const row = next[at];
    if (row?.kind !== 'item' && row?.kind !== 'stage') continue;
    const under = next[at + 1];
    const had =
      (under?.kind === 'note' || under?.kind === 'refusal') &&
      (under.key === noteLineKey(row.item.id) || under.key === `refusal:${row.item.id}`);
    const line = lineUnder(row, now);
    if (line === null) {
      if (had) next.splice(at + 1, 1);
    } else next.splice(at + 1, had ? 1 : 0, line);
    const by = (line === null ? 0 : 1) - (had ? 1 : 0);
    if (by !== 0) moves.push({ at, by });
  }
  if (moves.length === 0) return { lines: next, index };
  const moved = new Map<string, number>();
  for (const [id, at] of index) {
    let by = 0;
    for (const move of moves) if (move.at < at) by += move.by;
    moved.set(id, at + by);
  }
  return { lines: next, index: moved };
};

/** The rows the tree shows, in order: a stage's heading, its items, its add line; the items in no stage under a heading. */
const planLines = (
  work: ProjectWork,
  addStage: boolean,
  tree: ItemTree,
  expanded: ReadonlySet<string>,
  noStage: string,
  adding: boolean,
  folded: ReadonlySet<string>,
): Line[] => {
  const rows = flattenTree(tree, expanded, work.today);
  const lines: Line[] = [];
  let stage: SnapshotItem | null = null;
  // Where the project has stages, the items in none sit under a heading of their own, so they are never read as the last
  // stage's (G0c UX-H4): one heading for each run of them, counting the run. Folded, the run is not drawn (D-445).
  const staged = tree.roots.some((root) => isContainer(work.project, root));
  const looseOpen = !folded.has(LOOSE_FOLD);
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
    const inLoose = staged && !container && (row.level > 1 ? loose !== null : true);
    if (row.level === 1 && !container && staged) {
      if (loose === null) {
        loose = lines.length;
        lines.push({
          kind: 'group',
          key: `group:loose:${row.item.id}`,
          fold: LOOSE_FOLD,
          title: noStage,
          count: 0,
          hue: 'neutral',
          mark: null,
          expanded: looseOpen,
        });
      }
      // Its work, the sub-tasks under it too, whether its branch is open or folded: what a count says is never what is drawn.
      const heading = lines[loose];
      if (heading?.kind === 'group')
        lines[loose] = { ...heading, count: heading.count + 1 + itemsBelow(tree, row.item.id) };
    }
    if (inLoose && !looseOpen) return;
    if (container) {
      lines.push({ kind: 'stage', ...row });
      stage = row.item;
      const refused = stageRefusalOf(work.notes.get(row.item.id), row.item);
      if (refused !== null) lines.push(refused);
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
    pushNoteLine(lines, work, row.item);
  });
  closeStage();
  // The design's Add stage, after the last stage, for one who may add one.
  if (addStage) lines.push({ kind: 'add-stage', key: 'add-stage' });
  return lines;
};

/** A group as a grouped List draws it: its heading, folded or not, and its items in the sort's order. */
export interface DrawnGroup {
  readonly line: Omit<GroupLine, 'expanded'>;
  readonly items: readonly SnapshotItem[];
}

/**
 * The order of a field's groups (D-457, F6): a select's options in the field's order, a person's people as the Assignee groups
 * are (themself first, then by name), a checkbox's ticked before not; the group of none last, as every grouping's.
 */
const fieldGroupOrder = (
  fields: readonly ProjectField[],
  grouping: FieldRef,
  people: () => string[],
): readonly string[] => {
  const field = fieldOfRef(fields, grouping);
  if (field === undefined) return [];
  if (field.kind === 'select') return field.options.map((option) => option.id);
  if (field.kind === 'person') return people();
  return field.kind === 'checkbox' ? [TICKED_GROUP, UNTICKED_GROUP] : [];
};

/** A field's group heading: an option's name in its tone with its dot, a person, Yes or No; Empty or Nobody for none. */
const fieldHeadingOf = (
  work: Pick<ProjectWork, 'fields' | 'members'>,
  grouping: FieldRef,
  key: string | null,
  words: GroupWords,
): Pick<GroupLine, 'title' | 'hue' | 'mark'> => {
  const field = fieldOfRef(work.fields, grouping);
  if (field?.kind === 'person')
    return {
      title:
        key === null
          ? words.nobody
          : (work.members.find((member) => member.user.id === key)?.user.displayName ??
            words.former),
      hue: 'neutral',
      mark: { kind: 'glyph', glyph: 'user' },
    };
  if (field?.kind === 'checkbox')
    return { title: key === TICKED_GROUP ? words.yes : words.no, hue: 'neutral', mark: null };
  const option =
    field?.kind === 'select' ? field.options.find((each) => each.id === key) : undefined;
  return option === undefined
    ? { title: words.empty, hue: 'neutral', mark: null }
    : { title: option.name, hue: hueOfTone(option.tone), mark: { kind: 'dot' } };
};

/**
 * The groups of a grouped List, before any is folded (D-445): the items grouped across levels, each group's heading with its
 * title, hue, mark and what its work comes to. Made again only when the items, the grouping or the sort change, so folding a
 * group of a List of 5 000 sorts nothing again.
 */
export const groupsOf = (
  work: Pick<ProjectWork, 'project' | 'items' | 'members' | 'today' | 'labels' | 'fields'>,
  grouping: TreeGrouping,
  sort: WorkView['sort'],
  tree: ItemTree,
  /** What the sort reads besides the items (`sort-context.ts`): names, the statuses' order. */
  context: SortContext,
  words: GroupWords,
  me: string,
): DrawnGroup[] => {
  // The people as a person looks for them: themself first, then everyone by name in the screen's language; nobody last.
  const people = (): string[] =>
    work.members
      .map((member) => member.user)
      .toSorted((a, b) =>
        a.id === me ? -1 : b.id === me ? 1 : context.compareTitles(a.displayName, b.displayName),
      )
      .map((person) => person.id);
  const order: readonly string[] = isFieldRef(grouping)
    ? fieldGroupOrder(work.fields, grouping, people)
    : grouping === 'status'
      ? work.project.statuses.map((status) => status.id)
      : grouping === 'assignee'
        ? people()
        : grouping === 'priority'
          ? PRIORITY_GROUPS
          : grouping === 'due'
            ? DUE_BUCKETS
            : grouping === 'label'
              ? work.labels.map((label) => label.id)
              : tree.roots.map((root) => root.id);
  // Grouped across levels, a group holds work only: a stage is never a row, nor counted, under a status or a person (G0 M2).
  // (Grouped by stage, a stage heads its group and is no row there either; its items are found under it through the stages.)
  const workItems =
    grouping === 'stage' ? work.items : work.items.filter((item) => isWork(work.project, item));
  const groups = groupItems(workItems, grouping, {
    ...context,
    sort,
    order,
    isStage: (item) => isContainer(work.project, item),
    today: work.today,
    labels: work.labels,
  });
  return groups.map((group) => ({
    line: {
      kind: 'group',
      key: `group:${group.key ?? 'none'}`,
      fold: group.key ?? 'none',
      count: group.items.length,
      ...headingOf(work, grouping, group.key, tree, words),
      // A due group says only its count: its name already says when (spec §6).
      ...(grouping === 'due'
        ? {}
        : { summary: summaryOf(group.items, work.today, grouping === 'status') }),
    },
    items: group.items,
  }));
};

/** A group heading's title, hue and mark, by its grouping and key (`null`: the group of none). */
const headingOf = (
  work: Pick<ProjectWork, 'project' | 'members' | 'labels' | 'fields'>,
  grouping: TreeGrouping,
  key: string | null,
  tree: ItemTree,
  words: GroupWords,
): Pick<GroupLine, 'title' | 'hue' | 'mark'> => {
  if (isFieldRef(grouping)) return fieldHeadingOf(work, grouping, key, words);
  switch (grouping) {
    case 'status':
      return key === null
        ? { title: '', hue: 'neutral', mark: null }
        : {
            title: work.project.statuses.find((status) => status.id === key)?.name ?? '',
            hue: lookOf(work, key).hue,
            mark: { kind: 'status', statusId: key },
          };
    case 'assignee':
      return {
        title:
          key === null
            ? words.nobody
            : (work.members.find((member) => member.user.id === key)?.user.displayName ??
              words.nobody),
        hue: 'neutral',
        mark: { kind: 'glyph', glyph: 'user' },
      };
    case 'priority': {
      const priority = PRIORITY_GROUPS.find((each) => each === key);
      return priority === undefined
        ? { title: words.noPriority, hue: 'neutral', mark: { kind: 'priority', priority: 'none' } }
        : {
            title: words.priority[priority],
            hue: priorityHue(priority),
            mark: { kind: 'priority', priority },
          };
    }
    case 'due': {
      const bucket = DUE_BUCKETS.find((each) => each === key);
      return {
        title: bucket === undefined ? words.noDue : words.due[bucket],
        hue: bucket === 'overdue' ? 'red' : bucket === 'today' ? 'amber' : 'neutral',
        mark: null,
      };
    }
    case 'label': {
      const label = key === null ? undefined : work.labels.find((each) => each.id === key);
      return label === undefined
        ? { title: words.noLabel, hue: 'neutral', mark: null }
        : { title: label.name, hue: hueOfTone(label.tone), mark: { kind: 'dot' } };
    }
    case 'stage':
      return {
        title: key === null ? words.noStage : (tree.byId.get(key)?.title ?? words.noStage),
        hue: 'neutral',
        mark: key === null ? null : { kind: 'glyph', glyph: 'flag' },
      };
  }
};

/** A grouped List's rows: each group's heading, and its items under it unless it is folded (D-445). */
export const groupedLines = (
  groups: readonly DrawnGroup[],
  folded: ReadonlySet<string>,
  work: Pick<ProjectWork, 'notes'>,
): Line[] => {
  const lines: Line[] = [];
  for (const group of groups) {
    const open = !folded.has(group.line.fold);
    lines.push({ ...group.line, expanded: open });
    if (!open) continue;
    group.items.forEach((item, index) => {
      lines.push({
        kind: 'item',
        item,
        level: 1,
        depth: 1,
        last: index === group.items.length - 1,
        hasChildren: false,
        expanded: false,
        overdueBelow: 0,
      });
      pushNoteLine(lines, work, item);
    });
  }
  return lines;
};

/** The rows the tree or the groups show, in order: a stage's heading, its items, its add line. */
export const linesOf = (
  work: ProjectWork,
  /** How the address shows the items, and whether the List ends with the design's Add stage. */
  view: Pick<WorkView, 'grouping' | 'sort'> & { readonly addStage: boolean },
  tree: ItemTree,
  expanded: ReadonlySet<string>,
  /** What the sort reads besides the items (`sort-context.ts`): names, the statuses' order. */
  context: SortContext,
  words: GroupWords,
  adding: boolean,
  me: string,
  /** The groups folded on this device (`useFolds`), the plan's loose heading among them. */
  folded: ReadonlySet<string> = NO_FOLDS,
): Line[] =>
  view.grouping === null
    ? planLines(work, view.addStage, tree, expanded, words.noStage, adding, folded)
    : groupedLines(
        groupsOf(work, view.grouping, view.sort, tree, context, words, me),
        folded,
        work,
      );

/** What the List's rows were drawn from, kept so the next draw can tell what changed (`useLines`). */
export interface Drawn {
  readonly tree: ItemTree;
  readonly items: readonly SnapshotItem[];
  readonly expanded: ReadonlySet<string>;
  readonly shape: readonly unknown[];
  /** The notes its lines under the rows were drawn from (`notedLines`). */
  readonly notes: Notes;
  readonly lines: readonly Line[];
  readonly index: ReadonlyMap<string, number>;
}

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
    if (!placedAlike(was, item, view.sort) || isContainer(work.project, item)) return false;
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

const DRAWN_ORDERS = new WeakMap<ReadonlyMap<string, number>, readonly (readonly string[])[]>();

/**
 * The ids of the items and stages drawn, in their order (`useKeptPlace`'s), kept for as long as the rows' index is: a change
 * that moves nothing (a title saved, a status) keeps the index and every row where it was (D-369, `patchedLines`), so the
 * 5 000 rows are not walked again for one cell, nor the two sets `useKeptPlace` makes of them (D-448).
 */
export const drawnOrderOf = (
  lines: readonly Line[],
  index: ReadonlyMap<string, number>,
): readonly (readonly string[])[] => {
  const kept = DRAWN_ORDERS.get(index);
  if (kept !== undefined) return kept;
  const order = [
    lines.flatMap((line) => (line.kind === 'item' || line.kind === 'stage' ? [line.item.id] : [])),
  ];
  DRAWN_ORDERS.set(index, order);
  return order;
};

/** A stage's numbers from the tree the List draws: every item below it, how many are done, its share done, its estimate. */
export const stageCount = (tree: ItemTree, stageId: string): StageProgress => {
  let total = 0;
  let done = 0;
  let estimateMinutes = 0;
  const walk = (id: string): void => {
    for (const child of tree.children.get(id) ?? []) {
      total += 1;
      estimateMinutes += child.estimateMinutes ?? 0;
      if (child.state === 'done') done += 1;
      walk(child.id);
    }
  };
  walk(stageId);
  return { total, done, share: shareOf(done, total), estimateMinutes };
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

/**
 * The tree with its stages as the List stands them: in the manual order where people put them (design §6.28), under any other
 * sort in the plan's order. The one rule for the List's rows and for a move of items from several stages (#2411).
 */
export const inListStageOrder = (
  tree: ItemTree,
  sort: TreeSort,
  isStage: (item: SnapshotItem) => boolean,
): ItemTree => (sort.length === 0 ? tree : inPlanOrder(tree, isStage));
