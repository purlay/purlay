/**
 * A project's List (design §6.17, §6.25; D-366), as the approved design draws it (2026-11-30): its stages as headings with
 * their progress, due date and lateness, their tasks and sub-tasks beneath them, indented with guides, each parent opened
 * and closed (kept per project on this device) — or grouped across levels by status or assignee; sorted by due, start,
 * creation, title or what is left. Derived in the browser from the snapshot, drawn in windows, so 5 000 items scroll as 50 do.
 *
 * - **The keyboard walks the tree** (`UX.md` §7, the tree pattern): ↑ ↓ move between visible rows, → opens a parent or goes
 *   to its first child, ← closes it or goes to its parent, Enter opens the item in the panel.
 * - **Rows that change place move** (FLIP, `ui/flip.ts`): re-sorted, regrouped, a branch opened or closed, only the rows in
 *   the window, on `transform`; under reduced motion they jump.
 * - **Selection**: a row's checkbox (shown on hover, on focus, and while anything is chosen) chooses it; the bar at the foot
 *   changes the status or the assignee of every chosen item, or deletes them after asking.
 * - **Each stage adds in place**: its last line adds an item to it; Close stage asks the server, whose refusal is said under it.
 *
 * Not drawn, for want of data (M4): the Logged / est. column, the Blocked chip, the timer among the quick actions.
 */
import {
  memo,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  buildTree,
  flattenTree,
  groupItems,
  itemKeyOf,
  overdueBelow,
  type ItemTree,
  type SnapshotItem,
  type TreeRow,
  updateTree,
} from '@purlay/types';
import { useDescribeFailure } from '../../../data/failure';
import { keys } from '../../../data/keys';
import { useI18n } from '../../../i18n/i18n-provider';
import { href } from '../../../router/routes';
import { cn } from '../../../ui/cn';
import { captureBoxes, layoutMotion, playFlip, type Boxes } from '../../../ui/flip';
import { movementClass } from '../../../ui/motion';
import { useReducedMotion } from '../../../ui/reduced-motion';
import { useWorkToast, useWorkCopier } from '../parts/work-toast';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { WindowedRows, type WindowedRowsHandle } from '../../../ui/windowed-rows';
import { useSession } from '../../session/session';
import { useWorkspace } from '../../shell/workspace';
import { daysFrom, shortDay } from '../health-words';
import { useDensity } from '../parts/density';
import { Face } from '../parts/face';
import { DOT_TEXT, PriorityMark, StatusGlyph, hueOfTone, pillLook, type Hue } from '../parts/pill';
import { WorkButton, WorkIconButton } from '../parts/work-button';
import { WorkGlyph } from '../parts/work-glyph';
import {
  WorkMenu,
  WorkMenuChoice,
  WorkMenuItem,
  WorkMenuLabel,
  WorkMenuSeparator,
} from '../parts/work-menu';
import {
  addContainerWords,
  noContainerWords,
  isContainer,
  isOverdue,
  isWork,
  stageProgress,
  stageType,
  useExpanded,
  type StageProgress,
} from '../project-work';
import { useProjectsApi } from '../projects-api';
import { useNewTitle } from '../item-change';
import { FieldError } from '../parts/work-field';
import type { Note, ProjectViewProps, ProjectWork } from './project-views';
import { Assignee, StatusMenu, lookOf, tokenPixels } from './row-parts';
import { WorkConfirmDialog } from '../parts/work-dialog';
import { CloseStageDialog } from './close-stage-dialog';

/** How many changes of a stage's close go at once, and how often a batch may start: the server's ten writes a second. */
const WRITES_PER_BATCH = 10;
const BATCH_EVERY_MS = 1_000;

/** At most this many items, a project never opened here starts with its top level open. */
const OPEN_AT_FIRST_UP_TO = 300;

type Line =
  | {
      readonly kind: 'group';
      readonly key: string;
      readonly title: string;
      readonly count: number;
      readonly hue: Hue;
      readonly statusId: string | null;
      /** A person's group draws a person; the heading of items in no stage draws nothing beside its words. */
      readonly glyph: 'user' | null;
    }
  | ({ readonly kind: 'stage' } & TreeRow)
  | ({ readonly kind: 'item'; readonly depth: number; readonly last: boolean } & TreeRow)
  | { readonly kind: 'add'; readonly key: string; readonly stage: SnapshotItem }
  | { readonly kind: 'add-stage'; readonly key: string }
  | {
      readonly kind: 'refusal';
      readonly key: string;
      readonly stage: SnapshotItem;
      readonly words: string;
      readonly more: string | undefined;
    };

const keyOfLine = (line: Line): string =>
  line.kind === 'item' || line.kind === 'stage' ? line.item.id : line.key;

/** The rows the tree or the groups show, in order: a stage's heading, its items, its add line. */
const linesOf = (
  work: ProjectWork,
  tree: ItemTree,
  expanded: ReadonlySet<string>,
  compare: (a: string, b: string) => number,
  words: { readonly nobody: string; readonly noStage: string },
  adding: boolean,
  me: string,
): Line[] => {
  if (work.grouping === null) {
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
        const heading = lines[loose];
        if (heading?.kind === 'group') lines[loose] = { ...heading, count: heading.count + 1 };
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
    });
    closeStage();
    // The design's Add stage, after the last stage, for one who may add one.
    if (work.addContainer !== undefined) lines.push({ kind: 'add-stage', key: 'add-stage' });
    return lines;
  }
  const grouping = work.grouping;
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
    sort: work.sort,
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
    },
    ...group.items.map((item, index): Line => ({
      kind: 'item',
      item,
      level: 1,
      depth: 1,
      last: index === group.items.length - 1,
      hasChildren: false,
      expanded: false,
      overdueBelow: 0,
    })),
  ]);
};

/** What the List's rows were drawn from, kept so the next draw can tell what changed (`useLines`). */
interface Drawn {
  readonly tree: ItemTree;
  readonly items: readonly SnapshotItem[];
  readonly expanded: ReadonlySet<string>;
  readonly shape: readonly unknown[];
  readonly lines: Line[];
  readonly index: ReadonlyMap<string, number>;
}

/** Whether a change of an item leaves it where it was in an ungrouped tree under this sort: its parent and its sort key. */
const staysPut = (was: SnapshotItem, now: SnapshotItem, sort: ProjectWork['sort']): boolean =>
  was.id === now.id &&
  was.parentId === now.parentId &&
  was.number === now.number &&
  (sort !== 'due' || was.dueOn === now.dueOn) &&
  (sort !== 'start' || was.startsOn === now.startsOn) &&
  (sort !== 'title' || was.title === now.title) &&
  (sort !== 'remaining' || was.remainingMinutes === now.remainingMinutes);

/**
 * The rows after a change of a few items that moved nothing (D-369, a status change at 5 000 items): the last rows with those
 * items swapped into their own rows, and the overdue count of every row above them made again, instead of the whole tree walked
 * anew. `null` when the change can move rows: an item added, removed or moved, a container changed (its add line comes and
 * goes), or a grouped List, where a status or a person is the group.
 */
const patchedLines = (
  drawn: Drawn,
  tree: ItemTree,
  items: readonly SnapshotItem[],
  work: ProjectWork,
): Line[] | null => {
  if (work.grouping !== null || items.length !== drawn.items.length) return null;
  const changed: SnapshotItem[] = [];
  // The items whose lateness changed: only above those does a row's overdue count move, so a stage of thousands is not
  // counted again for a status change between two open statuses.
  const late = (item: SnapshotItem): boolean => isOverdue(item, work.today);
  const lateChanged = new Set<string>();
  for (let at = 0; at < items.length; at++) {
    const item = items[at];
    const was = drawn.items[at];
    if (was === item || item === undefined) continue;
    if (was === undefined || !staysPut(was, item, work.sort) || isContainer(work.project, item))
      return null;
    changed.push(item);
    if (late(was) !== late(item)) lateChanged.add(item.id);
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
const stageCount = (tree: ItemTree, stageId: string): StageProgress => {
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
const inPlanOrder = (tree: ItemTree, isStage: (item: SnapshotItem) => boolean): ItemTree => {
  const stages = tree.roots.filter(isStage);
  const planned = stages.toSorted((a, b) => a.number - b.number);
  if (planned.every((stage, at) => stage === stages[at])) return tree;
  let next = 0;
  const roots = tree.roots.map((root) => (isStage(root) ? (planned[next++] ?? root) : root));
  return { ...tree, roots };
};

/** The columns' widths, as the design narrows them at 1360 and drops Priority at 1180. */
const COL = {
  check: 'w-9 shrink-0',
  status: 'w-list-status shrink-0 max-desk:w-list-status-narrow',
  who: 'w-list-who shrink-0 max-desk:w-list-who-narrow',
  due: 'w-list-due shrink-0 max-desk:w-list-due-narrow max-laptop:w-list-due-laptop',
  prio: 'w-list-prio shrink-0 max-desk:w-list-prio-narrow max-laptop:hidden',
} as const;
const cellClasses = 'flex h-full min-w-0 items-center px-2';
const phoneOff = 'max-phone:hidden';

const TreeView = ({ work, label }: ProjectViewProps): React.JSX.Element => {
  const { t, locale, format } = useI18n();
  const { workspace } = useWorkspace();
  const { user } = useSession();
  const api = useProjectsApi();
  const client = useQueryClient();
  const { show } = useWorkToast();
  const describe = useDescribeFailure();
  const copy = useWorkCopier();
  const reduced = useReducedMotion();
  const density = useDensity();
  const phone = usePhone();
  const collator = useMemo(() => new Intl.Collator(locale), [locale]);
  // The tree after a change is the last one with the changed items swapped in, where nothing moved (`updateTree`): a status
  // change at 5 000 items sorts nothing again. Kept beside the items it was built from, for the next change to compare with.
  const built = useRef<{
    readonly items: readonly SnapshotItem[];
    readonly sort: typeof work.sort;
    readonly compare: Intl.Collator['compare'];
    readonly tree: ItemTree;
  } | null>(null);
  const tree = useMemo(() => {
    const was = built.current;
    const next =
      was !== null && was.sort === work.sort && was.compare === collator.compare
        ? updateTree(was, work.items, work.sort, collator.compare)
        : buildTree(work.items, work.sort, collator.compare);
    built.current = { items: work.items, sort: work.sort, compare: collator.compare, tree: next };
    return inPlanOrder(next, (item) => isContainer(work.project, item));
  }, [work.items, work.sort, collator, work.project]);
  // A stage's numbers count every item of the project, so a search or a filter never makes a stage read as one with nothing
  // done (G0 minor 3); with nothing filtered the tree holds them all and is counted as it is drawn.
  const filteredProgress = useMemo(
    () =>
      work.allItems === undefined || work.items === work.allItems
        ? null
        : stageProgress(work.project, work.allItems),
    [work.items, work.allItems, work.project],
  );
  const { expanded, toggle } = useExpanded(work.project.id, () =>
    work.items.length > OPEN_AT_FIRST_UP_TO
      ? []
      : tree.roots.filter((root) => tree.children.has(root.id)).map((root) => root.id),
  );
  // The rows, drawn again only from what they are drawn from: an item opened in the panel or a note beside another row leaves
  // them as they were, and a change of a few items that moves nothing swaps those rows in (`patchedLines`) — 5 000 rows are not
  // walked again for one status (D-369).
  const drawn = useRef<Drawn | null>(null);
  const { lines, index: lineIndex } = useMemo(() => {
    const shape = [
      work.grouping,
      work.sort,
      work.project,
      work.members,
      work.rights,
      work.today,
      work.notes,
      work.addContainer === undefined,
      collator,
      t,
      user.id,
    ];
    const was = drawn.current;
    const sameShape =
      was !== null &&
      was.expanded === expanded &&
      was.shape.length === shape.length &&
      was.shape.every((each, at) => each === shape[at]);
    if (sameShape && was.tree === tree) return was;
    const patched = sameShape ? patchedLines(was, tree, work.items, work) : null;
    const next =
      patched ??
      linesOf(
        work,
        tree,
        expanded,
        collator.compare,
        {
          nobody: t('projects.items.nobody'),
          noStage: noContainerWords(t, locale, stageType(work.project)),
        },
        work.rights.edit,
        user.id,
      );
    const index =
      patched !== null && was !== null
        ? was.index
        : new Map(
            next.flatMap((line, at) =>
              line.kind === 'item' || line.kind === 'stage' ? [[line.item.id, at] as const] : [],
            ),
          );
    drawn.current = { tree, items: work.items, expanded, shape, lines: next, index };
    return drawn.current;
  }, [work, tree, expanded, collator, t, locale, user.id]);
  // The heights are the tokens', read once: the window's arithmetic needs them in pixels (design §3, sizes row/stage/refusal).
  const sizes = useMemo(
    () => ({
      row: tokenPixels('--size-row-comfortable'),
      compact: tokenPixels('--size-row-compact'),
      // Two lines of title at most, then its date and face (G0c UX-H2): a longer title is cut, never drawn over the next row.
      phoneRow: tokenPixels('--size-row-phone'),
      // Every heading has 24 above it, the first too: the design's `.tgroup:first-of-type` never matches, the head row being
      // an earlier div of the same list (QC m3e minor 1).
      stage: tokenPixels('--size-stage-head'),
      // On a phone a heading's progress and date wrap under its pill (G0c UX-H2): a windowed List gives it that line.
      stagePhone: tokenPixels('--size-stage-head-phone'),
      group:
        tokenPixels('--size-stage-head') -
        tokenPixels('--size-control') +
        tokenPixels('--size-group-pill'),
      groupPhone:
        tokenPixels('--size-stage-head') -
        tokenPixels('--size-control') +
        tokenPixels('--size-group-pill') -
        tokenPixels('--space-1'),
      refusal: tokenPixels('--size-refusal'),
      // One more line of the refusal's 18: its second sentence wraps once at a phone's width.
      phoneRefusalMore: tokenPixels('--space-4-5'),
    }),
    [],
  );
  const rowHeight = phone ? sizes.phoneRow : density === 'compact' ? sizes.compact : sizes.row;
  // The stage whose add line is being typed in, and how tall the reason under it is (G0a B2).
  const [addingTo, setAddingTo] = useState<string | null>(null);
  const [addReason, setAddReason] = useState(0);
  const heightOf = useCallback(
    (line: Line): number => {
      if (line.kind === 'stage') return phone ? sizes.stagePhone : sizes.stage;
      if (line.kind === 'group') return phone ? sizes.groupPhone : sizes.group;
      // A refusal is two lines; on a phone its second wraps once more.
      if (line.kind === 'refusal')
        return phone ? sizes.refusal + sizes.phoneRefusalMore : sizes.refusal;
      if (line.kind === 'add' || line.kind === 'add-stage')
        return (
          (density === 'compact' ? sizes.compact : sizes.row) +
          (line.kind === 'add' && line.stage.id === addingTo ? addReason : 0)
        );
      return rowHeight;
    },
    [rowHeight, density, phone, sizes, addingTo, addReason],
  );

  // Selection: the chosen items, by id, kept only while they are still shown.
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  // Read through the tree's map of the shown items, so a change of one item does not set apart five thousand ids again.
  const selected = useMemo(
    () => new Set([...chosen].filter((id) => tree.byId.has(id))),
    [chosen, tree],
  );
  const choose = (id: string): void => {
    setChosen((was) => {
      const next = new Set(was);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // The rows' inner boxes, by item, for FLIP: measured before a change that moves them, played after it is drawn.
  const inner = useRef(new Map<string, HTMLElement>());
  const pending = useRef<Boxes | null>(null);
  const measure = (): void => {
    pending.current = captureBoxes(inner.current.values());
  };
  useLayoutEffect(() => {
    const first = pending.current;
    if (first === null) return;
    pending.current = null;
    const still = new Map([...first].filter(([element]) => element.isConnected));
    playFlip(still, layoutMotion(reduced));
  });
  const shownAs = `${work.grouping ?? ''}:${work.sort}`;
  const lastShownAs = useRef(shownAs);
  if (lastShownAs.current !== shownAs) {
    lastShownAs.current = shownAs;
    if (pending.current === null) measure();
  }

  const handle = useRef<WindowedRowsHandle>(null);
  const indexOf = useRef<ReadonlyMap<string, number>>(lineIndex);
  indexOf.current = lineIndex;
  work.focusItem.current = (itemId): void => {
    const at = indexOf.current.get(itemId);
    if (at !== undefined) handle.current?.focusRow(at);
  };
  if (work.revealItem !== undefined) {
    // An item moved elsewhere is shown where it went: every branch above it opens (G0c CO-P7).
    work.revealItem.current = (itemId): void => {
      const all = work.allItems ?? work.items;
      let parentId = all.find((each) => each.id === itemId)?.parentId ?? null;
      const closed: string[] = [];
      while (parentId !== null) {
        if (!expanded.has(parentId)) closed.push(parentId);
        const id: string = parentId;
        parentId = all.find((each) => each.id === id)?.parentId ?? null;
      }
      if (closed.length === 0) return;
      measure();
      for (const id of closed) toggle(id, true);
    };
  }

  const open = (line: Line & { kind: 'item' | 'stage' }, to: boolean): void => {
    if (!line.hasChildren || line.expanded === to) return;
    measure();
    toggle(line.item.id, to);
  };
  const linkOf = (item: SnapshotItem): string =>
    new URL(
      `${href('project', { slug: workspace.slug, projectId: work.project.id })}?item=${encodeURIComponent(item.id)}`,
      window.location.origin,
    ).href;
  const doneStatus = work.project.statuses.find((status) => status.category === 'done');
  // A stage reopened starts again at the first open status, as a new item does.
  const reopenStatus = work.project.statuses.find((status) => status.category === 'open');
  const [closing, setClosing] = useState<{
    readonly stage: SnapshotItem;
    readonly open: number;
  } | null>(null);
  // A project's second way of being done (its "Not needed"), the last of its done statuses after the first: what the rest of
  // a stage can be marked with before it closes (G0c). The same rule the refusal's words follow (`refusalOf`).
  const doneStatuses = work.project.statuses.filter((status) => status.category === 'done');
  const restStatus = doneStatuses.length > 1 ? doneStatuses.at(-1) : undefined;
  /**
   * A stage closed or reopened (G0 M1): shown at once, said with its Undo once the server takes it — the gate is the lead's or
   * an admin's, so a refusal is said under the heading instead, and nothing claims it changed.
   */
  const setStage = (stage: SnapshotItem, to: 'done' | 'open'): void => {
    const status = to === 'done' ? doneStatus : reopenStatus;
    const back = to === 'done' ? reopenStatus : doneStatus;
    if (status === undefined) return;
    work.change(stage, { statusId: status.id, state: to }, { status: status.id }, (end) => {
      if (end !== 'accepted') return;
      show({
        glyph: to === 'done' ? 'check' : 'refresh',
        message: t(to === 'done' ? 'projects.list.stageClosed' : 'projects.list.stageReopened', {
          stage: stage.title,
        }),
        ...(back === undefined
          ? {}
          : {
              actionLabel: t('projects.board.undo'),
              onAction: (): void => {
                const now = (latest.current.work.allItems ?? latest.current.work.items).find(
                  (each) => each.id === stage.id,
                );
                latest.current.work.change(
                  now ?? { ...stage, statusId: status.id, state: to },
                  { statusId: back.id, state: back.category },
                  { status: back.id },
                );
              },
            }),
      });
    });
  };
  const reopen = (stage: SnapshotItem): void => {
    setStage(stage, 'open');
  };
  /** The stage after this one in the plan's order that is still open: where its open items can go. */
  const nextStageOf = (stage: SnapshotItem): SnapshotItem | undefined => {
    const stages = tree.roots.filter((root) => isContainer(work.project, root));
    return stages.slice(stages.indexOf(stage) + 1).find((each) => each.state === 'open');
  };
  /** A change, as a promise of whether the server took it. */
  const changed = (
    item: SnapshotItem,
    shown: Parameters<ProjectWork['change']>[1],
    request: Parameters<ProjectWork['change']>[2],
  ): Promise<boolean> =>
    new Promise((resolve) => {
      work.change(item, shown, request, (end) => {
        resolve(end === 'accepted');
      });
    });
  /** Every open item under the stage, at any depth, in the project as it is now (a filter hides none of them). */
  const openUnderStage = (stage: SnapshotItem): SnapshotItem[] => {
    const all = work.allItems ?? work.items;
    const under = new Set([stage.id]);
    const found: SnapshotItem[] = [];
    // Parents come before their children in no order the snapshot promises: walked until nothing more is found.
    for (let grew = true; grew;) {
      grew = false;
      for (const item of all) {
        if (item.parentId === null || under.has(item.id) || !under.has(item.parentId)) continue;
        under.add(item.id);
        grew = true;
        if (item.state === 'open') found.push(item);
      }
    }
    return found;
  };
  /**
   * Changes sent ten at a time, a batch a second at most: the server takes ten writes a second from a person after a burst
   * (`WRITE_BUDGET`), and a stage of fifty open items sent at once was refused past the burst, half marked. Whether every one
   * was taken; the first batch with a refusal stops it.
   */
  const pacedChanges = async (
    items: readonly SnapshotItem[],
    send: (item: SnapshotItem) => Promise<boolean>,
  ): Promise<boolean> => {
    for (let at = 0; at < items.length; at += WRITES_PER_BATCH) {
      // The next batch's turn, counted from this one's start.
      const turn = new Promise((resolve) => window.setTimeout(resolve, BATCH_EVERY_MS));
      const taken = await Promise.all(items.slice(at, at + WRITES_PER_BATCH).map(send));
      if (taken.includes(false)) return false;
      if (at + WRITES_PER_BATCH < items.length) await turn;
    }
    return true;
  };
  /**
   * The rest marked with the project's second done status, deepest first (a task cannot be done while a sub-task under it is
   * open), each level once the one below it is taken; then the stage closes. A refusal stops it, said beside its row.
   */
  const markRestAndClose = async (stage: SnapshotItem): Promise<void> => {
    if (restStatus === undefined) return;
    const open = openUnderStage(stage);
    const depths = [...new Set(open.map((item) => item.depth))].toSorted((a, b) => b - a);
    for (const depth of depths) {
      const taken = await pacedChanges(
        open.filter((item) => item.depth === depth),
        (item) =>
          changed(item, { statusId: restStatus.id, state: 'done' }, { status: restStatus.id }),
      );
      if (!taken) return;
    }
    setStage(stage, 'done');
  };
  /** Its open items one level under it moved to the next stage, with what is under them; then the stage closes. */
  const moveRestAndClose = async (stage: SnapshotItem, next: SnapshotItem): Promise<void> => {
    const open = openUnderStage(stage).filter((item) => item.parentId === stage.id);
    const taken = await pacedChanges(open, (item) =>
      changed(item, { parentId: next.id }, { parentId: next.id }),
    );
    if (!taken) return;
    setStage(stage, 'done');
  };
  /** The stage opened down to every open item in it, the first of them in view. */
  const showOpen = (stage: SnapshotItem): void => {
    const open = openUnderStage(stage);
    measure();
    for (const id of new Set([stage.id, ...open.map((item) => item.parentId ?? stage.id)]))
      toggle(id, true);
    const first = open[0];
    if (first !== undefined) {
      window.requestAnimationFrame(() => {
        work.focusItem.current?.(first.id);
      });
    }
  };
  const container = stageType(work.project);
  const addStageLabel = container === undefined ? '' : addContainerWords(t, locale, container);
  // An epic's or a milestone's heading says Close epic, not Close stage (G0c PM-10); null for the shipped stage's own words.
  const containerNoun =
    container === undefined || container.glyph === 'stage'
      ? null
      : locale.startsWith('en')
        ? container.name.toLocaleLowerCase('en')
        : container.name;

  // The rows' shared context: its functions read the latest closures through a ref, so the context only changes with the data
  // every row draws alike — the project's shape, the people, the day, the rights. What one row shows of its own (its note, its
  // move back, its children) is given to that row, so a change of one item draws that row again and not the window's every row.
  const latest = useRef({ choose, open, measure, copy, linkOf, t, work });
  latest.current = { choose, open, measure, copy, linkOf, t, work };
  const stageLatest = useRef({ open, reopen, measure, toggle });
  stageLatest.current = { open, reopen, measure, toggle };
  const stageActions = useMemo(
    (): StageActions => ({
      toggle: (line, to): void => {
        stageLatest.current.open(line, to);
      },
      reopen: (stage): void => {
        stageLatest.current.reopen(stage);
      },
      close: (stage, open): void => {
        setClosing({ stage, open });
      },
      add: (line): void => {
        // An empty stage has nothing to open, but its add line is drawn only while it is open.
        if (!line.expanded) {
          stageLatest.current.measure();
          stageLatest.current.toggle(line.item.id, true);
        }
        setAddingTo(line.item.id);
      },
    }),
    [],
  );
  const rowWork = useMemo(
    (): ProjectWork => ({
      ...latest.current.work,
      change: (item, shown, request): void => {
        latest.current.work.change(item, shown, request);
      },
      open: (itemId): void => {
        latest.current.work.open(itemId);
      },
      movedBack: (itemId): void => {
        latest.current.work.movedBack(itemId);
      },
    }),
    // What a row reads of the work, and nothing else, draws the rows again.
    [work.project, work.members, work.today, work.rights],
  );
  const rowContext = useMemo(
    (): RowContext => ({
      work: rowWork,
      reduced,
      me: user.id,
      inner: inner,
      choose: (id): void => {
        latest.current.choose(id);
      },
      open: (line, to): void => {
        latest.current.open(line, to);
      },
      measure: (): void => {
        latest.current.measure();
      },
      copyLink: (item): void => {
        latest.current.copy(
          latest.current.linkOf(item),
          latest.current.t('projects.head.linkCopied'),
        );
      },
      keyOf: (item) => itemKeyOf(rowWork.project.key, item.number),
      askDelete: (id): void => {
        setChosen(new Set([id]));
        setDeleting(true);
      },
    }),
    [rowWork, reduced, user.id],
  );

  const [deleting, setDeleting] = useState(false);
  const refresh = async (): Promise<void> => {
    await client.invalidateQueries({ queryKey: keys.workItems(workspace.id) });
  };

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div
        aria-hidden="true"
        className="flex h-9 shrink-0 items-center border-b-hairline border-table-border text-fine-loose font-medium whitespace-nowrap text-ink-secondary max-phone:hidden"
      >
        <div className={COL.check} />
        <div className="min-w-0 flex-1 pl-9">{t('projects.list.column.item')}</div>
        <div className={cn(COL.status, 'px-2')}>{t('projects.list.column.status')}</div>
        <div className={cn(COL.who, 'px-2')}>
          <span className="max-desk:hidden">{t('projects.list.column.assignee')}</span>
        </div>
        <div className={cn(COL.due, 'px-2')}>{t('projects.list.column.due')}</div>
        <div className={cn(COL.prio, 'px-2')}>{t('projects.list.column.priority')}</div>
      </div>
      <div className="min-h-0 flex-1">
        <WindowedRows
          role={work.grouping === null ? 'treegrid' : 'grid'}
          label={label}
          rows={lines}
          rowHeight={rowHeight}
          heightOf={heightOf}
          flowWhenShort={phone}
          handle={handle}
          rowKey={keyOfLine}
          moveFrom={(key, at) => {
            const line = lines[at];
            if ((line?.kind !== 'item' && line?.kind !== 'stage') || work.grouping !== null)
              return null;
            if (key === 'ArrowRight') {
              if (!line.hasChildren) return null;
              if (!line.expanded) {
                open(line, true);
                return at;
              }
              return at + 1;
            }
            if (key === 'ArrowLeft') {
              if (line.expanded) {
                open(line, false);
                return at;
              }
              const parent =
                line.item.parentId === null ? undefined : indexOf.current.get(line.item.parentId);
              return parent ?? null;
            }
            return null;
          }}
          renderRow={(line, attributes) => {
            if (line.kind === 'group') {
              return (
                <div
                  {...attributes}
                  role="row"
                  aria-level={1}
                  className={cn(attributes.className, 'focus-visible:-outline-offset-focus')}
                >
                  <div
                    role="gridcell"
                    className={cn(
                      'flex h-full items-end gap-3 border-b-hairline border-table-divider pt-7 pb-2 pl-2',
                    )}
                  >
                    {line.statusId === null && line.glyph === null ? (
                      // The heading of items in no stage lines its pill up with the stages' pills, which follow a chevron.
                      <span aria-hidden="true" className="w-2-5 shrink-0" />
                    ) : null}
                    <span className={cn(pillLook(line.hue, 'group'), 'gap-1-75')}>
                      {line.statusId !== null ? (
                        <StatusGlyph shape={lookOf(work, line.statusId).shape} />
                      ) : line.glyph === null ? null : (
                        <WorkGlyph name={line.glyph} size="xs" />
                      )}
                      <span className="truncate">{line.title}</span>
                      <span className="tabular-nums">{format.number(line.count)}</span>
                    </span>
                  </div>
                </div>
              );
            }
            if (line.kind === 'refusal') {
              return (
                <div
                  {...attributes}
                  role="row"
                  className={cn(attributes.className, 'focus-visible:-outline-offset-focus')}
                >
                  <div role="gridcell" className="h-full pt-2 pb-1 pl-2">
                    <div
                      role="alert"
                      className="flex items-start gap-2-5 rounded-lg bg-pill-red-bg px-3 py-2-5 text-note text-pill-red-ink"
                    >
                      <WorkGlyph name="lock" className="mt-hair" />
                      <div className="min-w-0 flex-1">
                        <b className="font-semibold">{line.words}</b>
                        {line.more === undefined ? null : (
                          <div className="text-ink-secondary">{line.more}</div>
                        )}
                      </div>
                      <WorkIconButton
                        glyph="close"
                        size="sm"
                        label={t('common.close')}
                        className="text-pill-red-ink hover:bg-refusal-hover hover:text-pill-red-ink"
                        onClick={() => {
                          work.dismissNote(line.stage.id);
                        }}
                      />
                    </div>
                  </div>
                </div>
              );
            }
            if (line.kind === 'add-stage') {
              const addStage = work.addContainer;
              return (
                <div
                  {...attributes}
                  role="row"
                  onKeyDown={(event) => {
                    if (event.target !== event.currentTarget || event.key !== 'Enter') return;
                    event.preventDefault();
                    addStage?.();
                  }}
                  className={cn(attributes.className, 'focus-visible:-outline-offset-focus')}
                >
                  <div role="gridcell" className="h-full">
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={() => {
                        addStage?.();
                      }}
                      className="flex h-full w-full items-center gap-2 border-b-hairline border-table-divider max-phone:min-h-touch pl-2 text-left text-control font-normal text-ink-tertiary transition-colors duration-hover ease-standard hover:bg-table-hover hover:text-accent-text"
                    >
                      <WorkGlyph name="flag" />
                      {addStageLabel}
                    </button>
                  </div>
                </div>
              );
            }
            if (line.kind === 'add') {
              const editing = addingTo === line.stage.id;
              return (
                <div
                  {...attributes}
                  role="row"
                  onKeyDown={(event) => {
                    if (event.target !== event.currentTarget || event.key !== 'Enter') return;
                    event.preventDefault();
                    setAddingTo(line.stage.id);
                  }}
                  className={cn(attributes.className, 'focus-visible:-outline-offset-focus')}
                >
                  <div role="gridcell" className="h-full">
                    {editing ? (
                      <AddItem
                        stage={line.stage}
                        projectId={work.project.id}
                        onSaid={setAddReason}
                        onClose={() => {
                          setAddingTo(null);
                          // Back to the line it was opened from, so the keyboard carries on from where it was.
                          const at = lines.indexOf(line);
                          if (at !== -1) handle.current?.focusRow(at);
                        }}
                      />
                    ) : (
                      <button
                        type="button"
                        tabIndex={-1}
                        onClick={() => {
                          setAddingTo(line.stage.id);
                        }}
                        className="flex h-full w-full items-center gap-2 border-b-hairline border-table-divider max-phone:min-h-touch pl-11 text-left text-control font-normal text-ink-tertiary transition-colors duration-hover ease-standard hover:bg-table-hover hover:text-accent-text"
                      >
                        <WorkGlyph name="plus" />
                        {t('projects.list.addTo', { stage: line.stage.title })}
                      </button>
                    )}
                  </div>
                </div>
              );
            }
            if (line.kind === 'stage') {
              const { item } = line;
              const count = filteredProgress?.get(item.id) ?? stageCount(tree, item.id);
              return (
                <div
                  {...attributes}
                  role="row"
                  aria-level={1}
                  aria-expanded={line.hasChildren ? line.expanded : undefined}
                  data-stage-row=""
                  onKeyDown={(event) => {
                    // Enter on a stage's heading opens the stage in the panel, as on any item's row.
                    if (event.target !== event.currentTarget || event.key !== 'Enter') return;
                    event.preventDefault();
                    work.open(item.id);
                  }}
                  className={cn(attributes.className, 'group focus-visible:-outline-offset-focus')}
                >
                  <StageCell
                    line={line}
                    total={count.total}
                    done={count.done}
                    share={count.share}
                    today={work.today}
                    edit={work.rights.edit}
                    containers={work.rights.containers}
                    canClose={doneStatus !== undefined}
                    canReopen={reopenStatus !== undefined}
                    noun={containerNoun}
                    stop={attributes.tabIndex}
                    actions={stageActions}
                  />
                </div>
              );
            }
            const { item } = line;
            const opened = work.openId === item.id;
            const isChosen = selected.has(item.id);
            const stop = attributes.tabIndex;
            return (
              <div
                {...attributes}
                role="row"
                aria-level={line.level}
                aria-expanded={line.hasChildren ? line.expanded : undefined}
                aria-selected={opened}
                data-item-row=""
                onClick={(event) => {
                  // A choice in the row's menus is drawn elsewhere in the page but bubbles here: not a click on the row.
                  if (!event.currentTarget.contains(event.target as Node)) return;
                  work.open(item.id);
                }}
                onKeyDown={(event) => {
                  if (event.target !== event.currentTarget) return;
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    work.open(item.id);
                  } else if (event.key === ' ' && work.rights.edit) {
                    event.preventDefault();
                    choose(item.id);
                  }
                }}
                className={cn(
                  attributes.className,
                  'group cursor-default focus-visible:-outline-offset-focus',
                )}
              >
                <RowBody
                  line={line}
                  under={tree.children.get(item.id) ?? NO_ITEMS}
                  noted={work.notes.get(item.id)}
                  movingBack={work.movingBack.has(item.id)}
                  opened={opened}
                  isChosen={isChosen}
                  anySelected={selected.size > 0}
                  stop={stop}
                  ctx={rowContext}
                />
              </div>
            );
          }}
        />
      </div>
      {selected.size > 0 && work.rights.edit && (
        <BulkBar
          work={work}
          selected={selected}
          onClear={() => {
            setChosen(new Set());
          }}
          onDelete={() => {
            setDeleting(true);
          }}
        />
      )}
      {closing === null ? null : (
        <CloseStageDialog
          choice={{
            stage: closing.stage.title,
            open: closing.open,
            rest: restStatus?.name ?? null,
            next: nextStageOf(closing.stage)?.title ?? null,
          }}
          onCancel={() => {
            setClosing(null);
          }}
          onClose={() => {
            setClosing(null);
            setStage(closing.stage, 'done');
          }}
          onShow={() => {
            setClosing(null);
            showOpen(closing.stage);
          }}
          onMarkRest={() => {
            setClosing(null);
            void markRestAndClose(closing.stage);
          }}
          onMoveToNext={() => {
            const next = nextStageOf(closing.stage);
            setClosing(null);
            if (next !== undefined) void moveRestAndClose(closing.stage, next);
          }}
        />
      )}
      <WorkConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={t('projects.list.deleteMany', { count: selected.size })}
        // Their sub-items are named only where one of them has any (G0 minor 9).
        description={t(
          [...selected].some((each) => (tree.children.get(each)?.length ?? 0) > 0)
            ? 'projects.list.deleteManyBody'
            : 'projects.list.deleteManyBodyPlain',
        )}
        confirmLabel={t('projects.list.delete')}
        confirmGlyph="trash"
        onConfirm={() => {
          const ids = [...selected];
          // Focus goes to the first row after the deleted ones that stays, else the last before them (G0 minor 9): never to the
          // page's start.
          const gone = (line: Line): boolean =>
            (line.kind === 'item' || line.kind === 'stage') &&
            (selected.has(line.item.id) ||
              (line.item.parentId !== null && selected.has(line.item.parentId)));
          const at = lines.findIndex(gone);
          const stays = (line: Line | undefined): line is Line & { kind: 'item' | 'stage' } =>
            line !== undefined && (line.kind === 'item' || line.kind === 'stage') && !gone(line);
          const next =
            lines.slice(at + 1).find(stays) ?? lines.slice(0, Math.max(at, 0)).findLast(stays);
          void Promise.allSettled(ids.map((id) => api.deleteWorkItem(workspace.id, id))).then(
            async (results) => {
              const failed = results.find((result) => result.status === 'rejected');
              if (failed !== undefined) {
                show({ message: `${t('projects.list.deleteFailed')} ${describe(failed.reason)}` });
              }
              setChosen(new Set());
              await refresh();
              if (next !== undefined) latest.current.work.focusItem.current?.(next.item.id);
            },
          );
        }}
      />
    </div>
  );
};

/** What every row of the List shares, stable across scrolls so a row redraws only when its own item or state changes. */
interface RowContext {
  /** The work as every row reads it alike: its shape, people, day and rights; its changes are the screen's latest. */
  readonly work: ProjectWork;
  readonly reduced: boolean;
  readonly me: string;
  readonly inner: { readonly current: Map<string, HTMLElement> };
  readonly choose: (id: string) => void;
  readonly open: (line: Line & { kind: 'item' | 'stage' }, to: boolean) => void;
  readonly measure: () => void;
  readonly copyLink: (item: SnapshotItem) => void;
  readonly keyOf: (item: SnapshotItem) => string;
  readonly askDelete: (id: string) => void;
}

const NO_ITEMS: readonly SnapshotItem[] = [];

interface RowBodyProps {
  readonly line: Line & { kind: 'item' };
  /** The items directly under it, as the tree holds them: the same list until one of them changes. */
  readonly under: readonly SnapshotItem[];
  readonly noted: Note | undefined;
  readonly movingBack: boolean;
  readonly opened: boolean;
  readonly isChosen: boolean;
  readonly anySelected: boolean;
  readonly stop: 0 | -1;
  readonly ctx: RowContext;
}

/** The same row, whatever new line object a change of another item made for it. */
const sameRow = (a: RowBodyProps, b: RowBodyProps): boolean =>
  a.line.item === b.line.item &&
  a.line.level === b.line.level &&
  a.line.depth === b.line.depth &&
  a.line.last === b.line.last &&
  a.line.hasChildren === b.line.hasChildren &&
  a.line.expanded === b.line.expanded &&
  a.line.overdueBelow === b.line.overdueBelow &&
  a.under === b.under &&
  a.noted === b.noted &&
  a.movingBack === b.movingBack &&
  a.opened === b.opened &&
  a.isChosen === b.isChosen &&
  a.anySelected === b.anySelected &&
  a.stop === b.stop &&
  a.ctx === b.ctx;

/**
 * A row's cells (memoised): drawn again when its own item, line, note, choice or opening changes, or what every row shares,
 * never because the list scrolled or another item changed (D-366 performance gate: a status change at 5 000 items).
 */
const RowBody = memo(function RowBody({
  line,
  under: children,
  noted,
  movingBack,
  opened,
  isChosen,
  anySelected,
  stop,
  ctx,
}: RowBodyProps): React.JSX.Element {
  const { t, locale, format } = useI18n();
  const { work, reduced, inner, choose, open, measure, keyOf } = ctx;
  const { item } = line;
  const due = item.dueOn;
  const overdue = item.state === 'open' && due !== null && due < work.today;
  const done = item.state === 'done';
  const key = keyOf(item);
  const childrenDone = children.filter((child) => child.state === 'done').length;
  return (
    <div
      ref={(element) => {
        if (element === null) inner.current.delete(item.id);
        else inner.current.set(item.id, element);
      }}
      onAnimationEnd={() => {
        if (movingBack) work.movedBack(item.id);
      }}
      className={cn(
        'relative flex h-full items-center border-b-hairline border-table-divider text-row transition-colors duration-hover ease-standard max-phone:items-start max-phone:py-2-5',
        opened
          ? 'bg-table-selected shadow-open-row hover:bg-table-selected-hover'
          : isChosen
            ? 'bg-table-selected hover:bg-table-selected-hover'
            : 'hover:bg-table-hover',
        movingBack && movementClass('move-back', reduced),
      )}
    >
      <div role="gridcell" className={cn(COL.check, 'flex h-full items-center px-2', phoneOff)}>
        {/* The open row is its fill and accent bar alone (design): no checkbox, no quick actions over it. */}
        {!work.rights.edit || (opened && !isChosen && !anySelected) ? null : (
          <button
            type="button"
            role="checkbox"
            tabIndex={-1}
            aria-checked={isChosen}
            aria-label={t('projects.list.select', { title: item.title })}
            onClick={(event) => {
              event.stopPropagation();
              choose(item.id);
            }}
            className={cn(
              // The box is 16; the press it takes is 26, over the row's own padding (polish v5.2: no target under 24).
              'relative inline-grid size-check place-items-center rounded-check border-check text-on-accent transition duration-feedback ease-standard after:absolute after:-inset-1-25 focus-visible:opacity-100',
              isChosen
                ? 'border-accent bg-accent opacity-100 focus-visible:outline-offset-filled'
                : 'border-check-edge bg-table-surface opacity-0 group-hover:opacity-100',
              anySelected && 'opacity-100',
            )}
          >
            {isChosen && <WorkGlyph name="check" size="xs" />}
          </button>
        )}
      </div>
      <div
        role="gridcell"
        className="relative flex h-full min-w-0 flex-1 items-center gap-2 pr-2"
        style={{
          paddingInlineStart: `calc(var(--space-6) * ${String(line.depth - 1)} + var(--space-1))`,
        }}
      >
        {Array.from({ length: line.depth - 1 }, (_, at) => (
          <span
            key={at}
            aria-hidden="true"
            className={cn(
              'absolute top-0 w-hair bg-table-divider',
              line.last && at === line.depth - 2 ? 'bottom-1/2' : 'bottom-0',
            )}
            style={{ left: `calc(var(--space-6) * ${String(at)} + var(--space-3-25))` }}
          />
        ))}
        {line.depth > 1 && (
          <span
            aria-hidden="true"
            className="absolute top-1/2 h-hair w-2-5 bg-table-divider"
            style={{
              left: `calc(var(--space-6) * ${String(line.depth - 2)} + var(--space-3-5))`,
            }}
          />
        )}
        {line.hasChildren ? (
          <button
            type="button"
            tabIndex={-1}
            aria-expanded={line.expanded}
            aria-label={t(line.expanded ? 'projects.work.collapse' : 'projects.work.expand', {
              title: item.title,
            })}
            onClick={(event) => {
              event.stopPropagation();
              open(line, !line.expanded);
            }}
            className="relative inline-grid size-5 shrink-0 place-items-center rounded-check text-ink-tertiary transition-colors duration-hover ease-standard after:absolute after:-inset-1 hover:bg-tint-hover hover:text-ink"
          >
            <WorkGlyph
              name="chevron"
              size="sm"
              turned={!line.expanded}
              className="transition-transform duration-opening ease-standard"
            />
          </button>
        ) : (
          <span aria-hidden="true" className="w-5 shrink-0" />
        )}
        <span className="flex min-w-0 flex-1 flex-col gap-0-5">
          <span className="flex min-w-0 items-center gap-2 max-phone:flex-wrap">
            <WorkGlyph
              name="task"
              size={line.depth === 1 ? 'md' : 'sm'}
              className="text-ink-tertiary"
            />
            {key === '' ? null : (
              <span className="min-w-key shrink-0 text-fine-loose text-ink-tertiary tabular-nums">
                {key}
              </span>
            )}
            <span
              className={cn(
                // On a phone a title wraps; in a windowed List, whose rows are one height, at two lines at most (G0c UX-H2).
                'min-w-0 truncate max-phone:flex-1 max-phone:basis-0 max-phone:whitespace-normal max-phone:[[data-windowed]_&]:line-clamp-2',
                done ? 'text-ink-tertiary' : 'text-ink',
              )}
              title={item.title}
            >
              {item.title}
            </span>
            {children.length > 0 && (
              <span
                title={t('projects.list.subDone')}
                className="inline-flex shrink-0 items-center gap-1 text-fine-loose text-ink-tertiary tabular-nums"
              >
                <WorkGlyph name="sub" size="xs" />
                {`${format.number(childrenDone)}/${format.number(children.length)}`}
              </span>
            )}
            {item.commentCount > 0 && (
              <span
                className={cn(
                  'inline-flex shrink-0 items-center gap-1 text-fine-loose text-ink-tertiary tabular-nums',
                  phoneOff,
                )}
              >
                <WorkGlyph name="comment" size="xs" />
                <span aria-hidden="true">{format.number(item.commentCount)}</span>
                <VisuallyHidden>
                  {t('projects.list.comments', { count: item.commentCount })}
                </VisuallyHidden>
              </span>
            )}
            {noted !== undefined && !noted.refused ? (
              <span
                className="min-w-0 truncate text-fine-loose text-pill-amber-ink"
                title={noted.words}
              >
                {noted.words}
              </span>
            ) : noted?.refused === true ? (
              <span
                className="min-w-0 truncate text-fine-loose text-pill-red-ink"
                title={noted.words}
              >
                {noted.words}
              </span>
            ) : (
              !line.expanded &&
              line.overdueBelow > 0 && (
                // On a phone it is said on the line under the title, beside the date (G0c UX-H2): beside the title it took a
                // line of its own, and a windowed row has room for two.
                <span className={cn(pillLook('red', 'sm'), 'shrink-0', phoneOff)}>
                  {t('projects.work.overdueBelow', { count: line.overdueBelow })}
                </span>
              )
            )}
          </span>
          <span className="hidden items-center gap-2-5 text-fine text-ink-tertiary tabular-nums max-phone:flex">
            {noted === undefined && !line.expanded && line.overdueBelow > 0 ? (
              <span className={cn(pillLook('red', 'sm'), 'shrink-0')}>
                {t('projects.work.overdueBelow', { count: line.overdueBelow })}
              </span>
            ) : null}
            {due === null ? null : (
              <span className={overdue ? 'font-medium text-pill-red-ink' : ''}>
                {overdue
                  ? t('projects.work.dueLate', { date: shortDay(locale, due) })
                  : shortDay(locale, due)}
              </span>
            )}
            <Assignee work={work} item={item} named={false} />
          </span>
        </span>
        {/* A refusal beside the title has the room the quick actions would cover (G0 minor 11). */}
        {opened || noted?.refused === true ? null : (
          <div
            role="group"
            aria-label={t('projects.list.quick')}
            // Only the buttons take a click (G0 minor 8): the space around them is the row's, which opens the item.
            className="pointer-events-none absolute top-1/2 right-2 z-sticky flex -translate-y-1/2 gap-0-5 rounded-lg bg-table-surface p-0-5 opacity-0 shadow-raised-edge transition-opacity duration-hover ease-standard group-hover:opacity-100 group-hover:*:pointer-events-auto group-focus-within:opacity-100 group-focus-within:*:pointer-events-auto max-phone:hidden"
          >
            <WorkIconButton
              glyph="arrow-right"
              size="sm"
              tabIndex={-1}
              label={t('projects.list.open')}
              shortcut="Enter"
              onClick={(event) => {
                event.stopPropagation();
                work.open(item.id);
              }}
            />
            <WorkIconButton
              glyph="link"
              size="sm"
              tabIndex={-1}
              label={t('projects.list.copyLink')}
              onClick={(event) => {
                event.stopPropagation();
                ctx.copyLink(item);
              }}
            />
            <WorkMenu
              align="end"
              label={t('projects.list.more')}
              trigger={
                <WorkIconButton
                  glyph="more"
                  size="sm"
                  tabIndex={-1}
                  label={t('projects.list.more')}
                  onClick={(event) => {
                    event.stopPropagation();
                  }}
                />
              }
            >
              <WorkMenuItem
                glyph="arrow-right"
                shortcut="↵"
                onSelect={() => {
                  work.open(item.id);
                }}
              >
                {t('projects.list.open')}
              </WorkMenuItem>
              {!work.rights.edit ? null : (
                <WorkMenuItem
                  glyph="user"
                  disabled={item.assigneeId === ctx.me}
                  onSelect={() => {
                    work.change(item, { assigneeId: ctx.me }, { assigneeId: ctx.me });
                  }}
                >
                  {t('projects.list.assignMe')}
                </WorkMenuItem>
              )}
              <WorkMenuItem
                glyph="link"
                onSelect={() => {
                  ctx.copyLink(item);
                }}
              >
                {t('projects.list.copyLink')}
              </WorkMenuItem>
              {!work.rights.edit ? null : (
                <>
                  <WorkMenuSeparator />
                  <WorkMenuItem
                    glyph="trash"
                    danger
                    onSelect={() => {
                      ctx.askDelete(item.id);
                    }}
                  >
                    {t('projects.list.delete')}
                  </WorkMenuItem>
                </>
              )}
            </WorkMenu>
          </div>
        )}
      </div>
      <div
        role="gridcell"
        className={cn(COL.status, cellClasses, 'max-phone:w-auto max-phone:pr-0')}
      >
        <StatusMenu
          work={work}
          item={item}
          tabIndex={stop}
          // A status moves a row only where the List is grouped by status: measuring every row for a move that cannot
          // happen forces the page's layout in the change's own task (D-366's budget).
          {...(work.grouping === 'status' ? { onBeforeChange: measure } : {})}
        />
      </div>
      <div role="gridcell" className={cn(COL.who, cellClasses, phoneOff)}>
        <Assignee work={work} item={item} named />
      </div>
      <div
        role="gridcell"
        className={cn(
          COL.due,
          cellClasses,
          'text-control font-normal tabular-nums whitespace-nowrap',
          phoneOff,
        )}
      >
        {due === null ? (
          <span className="text-ink-tertiary">—</span>
        ) : overdue ? (
          <span
            className="font-medium text-pill-red-ink"
            title={t('projects.list.daysOverdue', { count: daysFrom(due, work.today) })}
          >
            {shortDay(locale, due)}
            <VisuallyHidden>{`, ${t('projects.list.daysOverdue', { count: daysFrom(due, work.today) })}`}</VisuallyHidden>
          </span>
        ) : (
          <span className="text-ink-secondary">{shortDay(locale, due)}</span>
        )}
      </div>
      <div role="gridcell" className={cn(COL.prio, cellClasses, phoneOff)}>
        <PriorityMark priority={item.priority} label={t(`projects.priority.${item.priority}`)} />
      </div>
    </div>
  );
}, sameRow);

/** What a stage's heading does, the same functions for every render, so the heading is drawn again only when it changes. */
interface StageActions {
  readonly toggle: (line: Line & { kind: 'stage' }, to: boolean) => void;
  readonly reopen: (stage: SnapshotItem) => void;
  readonly close: (stage: SnapshotItem, open: number) => void;
  readonly add: (line: Line & { kind: 'stage' }) => void;
}

/**
 * A stage's heading (memoised): its chevron, its pill with the count, its progress, due date and lateness, and Close, Reopen and
 * Add on hover. Given its own values and stable functions, so a status change elsewhere does not draw it, its tips and its
 * buttons again (D-369).
 */
const StageCell = memo(function StageCell({
  line,
  total,
  done,
  share,
  today,
  edit,
  containers,
  canClose,
  canReopen,
  noun,
  stop,
  actions,
}: {
  readonly line: Line & { kind: 'stage' };
  readonly total: number;
  readonly done: number;
  readonly share: number;
  readonly today: string;
  readonly edit: boolean;
  readonly containers: boolean;
  readonly canClose: boolean;
  readonly canReopen: boolean;
  /** The container's name for Close and Reopen, lower-cased where the language writes it so; null for a stage's own words. */
  readonly noun: string | null;
  readonly stop: 0 | -1;
  readonly actions: StageActions;
}): React.JSX.Element {
  const { t, locale, format } = useI18n();
  const { item } = line;
  const closed = item.state === 'done';
  const late = !closed && item.dueOn !== null && item.dueOn < today;
  const hue: Hue = closed ? 'green' : late ? 'red' : 'neutral';
  return (
    <div
      role="gridcell"
      className={cn(
        'flex h-full items-center gap-3 border-b-hairline border-table-divider pt-7 pb-2 pl-2 max-phone:flex-wrap max-phone:gap-y-1-5 max-phone:pt-5',
      )}
    >
      <button
        type="button"
        tabIndex={-1}
        aria-expanded={line.expanded}
        onClick={() => {
          actions.toggle(line, !line.expanded);
        }}
        className="inline-flex items-center gap-2 rounded-pill max-phone:relative max-phone:after:absolute max-phone:after:-inset-y-1-5"
      >
        <WorkGlyph
          name="chevron"
          size="sm"
          turned={!line.expanded}
          className="text-ink-tertiary transition-transform duration-opening ease-standard"
        />
        <span className={cn(pillLook(hue, 'group'), 'gap-1-75')}>
          <WorkGlyph name={closed ? 'check' : 'flag'} size="xs" />
          <span className="truncate">{item.title}</span>
          {/* The same count as the progress beside it: every task and sub-task in the stage (G0 minor 4). */}
          <span className="tabular-nums">{format.number(total)}</span>
        </span>
      </button>
      <span className="flex items-center gap-3 text-fine-loose text-ink-tertiary tabular-nums max-phone:basis-full">
        <span
          aria-hidden="true"
          className="relative h-1 w-progress-sm overflow-hidden rounded-bar bg-progress-track"
        >
          <span
            className={cn(
              'absolute inset-y-0 left-0 rounded-bar',
              share === 100 ? 'bg-pill-green-dot' : 'bg-accent',
            )}
            style={{ width: `${String(share)}%` }}
          />
        </span>
        <span>
          {t('projects.list.stageDone', {
            done: format.number(done),
            total: format.number(total),
          })}
        </span>
        {item.dueOn === null ? null : (
          <span>{t('projects.list.stageDue', { date: shortDay(locale, item.dueOn) })}</span>
        )}
        {late && item.dueOn !== null && (
          <span className="font-medium text-pill-red-ink">
            {t('projects.list.stageLate', {
              count: daysFrom(item.dueOn, today),
            })}
          </span>
        )}
      </span>
      {!edit ? null : (
        <span className="ml-auto flex gap-0-5 pr-2 pb-hair opacity-0 transition-opacity duration-hover ease-standard group-hover:opacity-100 group-focus-within:opacity-100 max-phone:hidden">
          {!containers ? null : closed ? (
            !canReopen ? null : (
              <WorkButton
                tier="ghost"
                height="small"
                glyph="refresh"
                tabIndex={stop}
                onClick={() => {
                  actions.reopen(item);
                }}
              >
                {noun === null
                  ? t('projects.list.reopenStage')
                  : t('projects.list.reopenContainer', { type: noun })}
              </WorkButton>
            )
          ) : !canClose ? null : (
            <WorkButton
              tier="ghost"
              height="small"
              glyph="check"
              tabIndex={stop}
              onClick={() => {
                actions.close(item, total - done);
              }}
            >
              {noun === null
                ? t('projects.list.closeStage')
                : t('projects.list.closeContainer', { type: noun })}
            </WorkButton>
          )}
          {/* A closed stage takes nothing new until it is reopened (G0 M1). */}
          {closed ? null : (
            <WorkIconButton
              glyph="plus"
              tabIndex={stop}
              label={t('projects.list.addTip')}
              onClick={() => {
                actions.add(line);
              }}
            />
          )}
        </span>
      )}
    </div>
  );
});

/** Whether the window is a phone's (≤720px), where a row is two lines: its title, then its due date and face. */
const usePhone = (): boolean => {
  const query = '(max-width: 720px)';
  const [phone, setPhone] = useState(
    () => typeof window !== 'undefined' && window.matchMedia(query).matches,
  );
  useEffect(() => {
    const media = window.matchMedia(query);
    const changed = (): void => {
      setPhone(media.matches);
    };
    media.addEventListener('change', changed);
    return (): void => {
      media.removeEventListener('change', changed);
    };
  }, []);
  return phone;
};

/** A stage's add line, typing: a title and Enter adds it under the stage and keeps the line open for the next. */
const AddItem = ({
  stage,
  projectId,
  onClose,
  onSaid,
}: {
  readonly stage: SnapshotItem;
  readonly projectId: string;
  readonly onClose: () => void;
  /** How tall the reason said under the line is, in pixels, 0 for none: the List draws the line that much taller (G0a B2). */
  readonly onSaid: (height: number) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const api = useProjectsApi();
  const client = useQueryClient();
  const { show } = useWorkToast();
  const describe = useDescribeFailure();
  const title = useNewTitle(t);
  const reasonId = useId();
  const [saving, setSaving] = useState(0);
  const said = title.reason !== null;
  const reasonBox = useRef<HTMLDivElement>(null);
  // The reason wraps as the window narrows: its height is read as drawn, and again whenever it changes.
  useLayoutEffect(() => {
    const box = reasonBox.current;
    onSaid(box?.offsetHeight ?? 0);
    if (box === null) return;
    const watch =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(() => {
            onSaid(box.offsetHeight);
          });
    watch?.observe(box);
    return (): void => {
      watch?.disconnect();
      // The line closes with its reason: it is drawn its own height again.
      onSaid(0);
    };
  }, [title.reason, onSaid]);
  return (
    <div className="flex h-full flex-col">
      <form
        className={cn(
          'flex min-h-0 flex-1 items-center gap-2 rounded-md bg-table-surface pl-11',
          said ? 'shadow-title-error-inset' : 'shadow-title-focus-inset',
        )}
        onSubmit={(event) => {
          event.preventDefault();
          const asked = title.take();
          if (asked === null) return;
          setSaving((was) => was + 1);
          api
            .createWorkItem(workspace.id, { title: asked, projectId, parentId: stage.id })
            .then(async () => {
              await client.invalidateQueries({ queryKey: keys.workItems(workspace.id) });
            })
            .catch((failure: unknown) => {
              title.giveBack(asked);
              show({ message: `${t('projects.items.new.failed')} ${describe(failure)}` });
            })
            .finally(() => {
              setSaving((was) => was - 1);
            });
        }}
      >
        <WorkGlyph name="task" className="text-ink-tertiary" />
        <label className="min-w-0 flex-1">
          <VisuallyHidden>{t('projects.items.new.title')}</VisuallyHidden>
          <input
            // The line opens to be typed in: the person asked for it.
            autoFocus
            value={title.title}
            autoComplete="off"
            placeholder={t('projects.list.newTitle')}
            {...(said ? { 'aria-invalid': true, 'aria-describedby': reasonId } : {})}
            onChange={(event) => {
              title.change(event.target.value);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Escape') onClose();
            }}
            className="h-sub-row w-full bg-transparent text-row text-ink outline-none placeholder:text-ink-tertiary"
          />
        </label>
        {saving > 0 && (
          <span className="pr-3 text-fine-loose text-ink-tertiary">
            {t('projects.list.saving')}
          </span>
        )}
      </form>
      {title.reason === null ? null : (
        <div ref={reasonBox} className="flex shrink-0 flex-col pb-2 pl-11">
          <FieldError id={reasonId}>{title.reason}</FieldError>
        </div>
      )}
    </div>
  );
};

/** The bar the chosen items share: how many, their status, their assignee, deleting them, letting them go. */
const BulkBar = ({
  work,
  selected,
  onClear,
  onDelete,
}: {
  readonly work: ProjectWork;
  readonly selected: ReadonlySet<string>;
  readonly onClear: () => void;
  readonly onDelete: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const items = work.items.filter((item) => selected.has(item.id));
  return (
    <div
      role="toolbar"
      aria-label={t('projects.list.bulk')}
      className="absolute bottom-6 left-1/2 z-popover flex -translate-x-1/2 animate-rise-in items-center gap-1 rounded-xl bg-table-surface py-1-5 pr-1-5 pl-3-5 whitespace-nowrap shadow-float-edge max-phone:inset-x-0 max-phone:translate-x-0"
    >
      <span className="mr-2 text-control font-semibold tabular-nums">
        {t('projects.list.selected', { count: selected.size })}
      </span>
      <WorkMenu
        side="top"
        label={t('projects.work.status')}
        trigger={
          <WorkButton tier="ghost" glyph="task">
            {t('projects.list.column.status')}
          </WorkButton>
        }
      >
        <WorkMenuLabel>{t('projects.work.status')}</WorkMenuLabel>
        {work.project.statuses.map((status, at) => (
          <WorkMenuChoice
            key={status.id}
            checked={items.every((item) => item.statusId === status.id)}
            shortcut={String(at + 1)}
            mark={
              <span className={DOT_TEXT[hueOfTone(status.tone)]}>
                <StatusGlyph shape={status.glyph} size="sm" />
              </span>
            }
            onSelect={() => {
              for (const item of items) {
                if (item.statusId !== status.id) {
                  work.change(
                    item,
                    { statusId: status.id, state: status.category },
                    { status: status.id },
                  );
                }
              }
            }}
          >
            {status.name}
          </WorkMenuChoice>
        ))}
      </WorkMenu>
      <WorkMenu
        side="top"
        label={t('projects.list.column.assignee')}
        trigger={
          <WorkButton tier="ghost" glyph="user">
            {t('projects.list.column.assignee')}
          </WorkButton>
        }
      >
        {work.members.map((member) => (
          <WorkMenuChoice
            key={member.user.id}
            checked={items.every((item) => item.assigneeId === member.user.id)}
            mark={<Face name={member.user.displayName} username={member.user.username} size="xs" />}
            onSelect={() => {
              for (const item of items) {
                if (item.assigneeId !== member.user.id) {
                  work.change(item, { assigneeId: member.user.id }, { assigneeId: member.user.id });
                }
              }
            }}
          >
            {member.user.displayName}
          </WorkMenuChoice>
        ))}
      </WorkMenu>
      <WorkButton tier="quiet" glyph="trash" onClick={onDelete} className="max-phone:hidden">
        {t('projects.list.delete')}
      </WorkButton>
      <span aria-hidden="true" className="mx-1 h-5 w-hair bg-table-divider" />
      <WorkIconButton glyph="close" label={t('projects.list.clearSelection')} onClick={onClear} />
      <VisuallyHidden>
        <span role="status">{t('projects.list.selected', { count: selected.size })}</span>
      </VisuallyHidden>
    </div>
  );
};

export default TreeView;
