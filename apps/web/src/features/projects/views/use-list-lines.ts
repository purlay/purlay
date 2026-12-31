/**
 * The List's lines from the project's work and the view: the tree it is drawn from, its groups, what is folded, and the lines
 * themselves, each made again only from what it is made of (D-369). The deriving is `tree-lines.ts`'s; this keeps what the next
 * change starts from.
 */
import { useEffect, useMemo, useRef } from 'react';
import {
  buildTree,
  updateTree,
  type ItemTree,
  type SnapshotItem,
  type SortContext,
  type TreeSort,
} from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import type { Locale, Translate } from '../../../i18n/types';
import {
  containerLabel,
  isContainer,
  noContainerWords,
  stageProgress,
  stageType,
  useExpanded,
  useFolds,
  type StageProgress,
} from '../project-work';
import { rowChangesBetween } from '../project-store';
import { groupingPhrase } from './grouping-choices';
import type { ProjectWork, WorkActions, WorkView } from './project-views';
import { useRevealed } from './revealed';
import { useSortContext } from './sort-context';
import { groupsOf, type DrawnGroup, type GroupWords, type GroupedWork } from './group-lines';
import { regrouped, stepsBetween } from './group-patch';
import {
  groupedLines,
  inListStageOrder,
  linesOf,
  notedLines,
  patchedLines,
  withAddUnder,
  type Drawn,
  type Line,
} from './tree-lines';

/** At most this many items, a project never opened here starts with its top level open. */
const OPEN_AT_FIRST_UP_TO = 300;

/** The List as it is drawn: its tree, its groups, what is open, and its lines in order. */
export interface ListLines {
  readonly tree: ItemTree;
  /** Every stage's progress over the whole project, while a search or a filter narrows the List; else none. */
  readonly filteredProgress: ReadonlyMap<string, StageProgress> | null;
  /** A grouped List's groups before any is folded; none when it is not grouped. */
  readonly groups: readonly DrawnGroup[] | null;
  /** The open branches, and a branch opened or closed, kept on this device. */
  readonly expanded: ReadonlySet<string>;
  readonly toggle: (id: string, open: boolean) => void;
  /** Folds or opens groups, kept on this device (D-445). */
  readonly fold: (keys: readonly string[], folded: boolean) => void;
  /** The lines the work makes, before the add lines that rows' quick adds opened. */
  readonly treeLines: readonly Line[];
  readonly lines: readonly Line[];
  /** Where each item is among `lines`. */
  readonly index: ReadonlyMap<string, number>;
}

/** What a group's heading is titled with, in the screen's language. */
const groupWordsOf = (
  t: Translate,
  locale: Locale,
  project: ProjectWork['project'],
): GroupWords => ({
  nobody: t('projects.items.nobody'),
  noStage: noContainerWords(t, locale, stageType(project)),
  noPriority: t('projects.priority.none'),
  noDue: t('projects.list.due.none'),
  noLabel: t('projects.work.group.noLabel'),
  empty: t('projects.fields.value.none'),
  yes: t('projects.fields.value.yes'),
  no: t('projects.fields.value.no'),
  former: t('projects.picker.former'),
  priority: {
    urgent: t('projects.priority.urgent'),
    high: t('projects.priority.high'),
    medium: t('projects.priority.medium'),
    low: t('projects.priority.low'),
  },
  due: {
    overdue: t('projects.list.due.overdue'),
    today: t('projects.list.due.today'),
    this_week: t('projects.list.due.thisWeek'),
    next_week: t('projects.list.due.nextWeek'),
    later: t('projects.list.due.later'),
    earlier: t('projects.list.due.earlier'),
  },
});

/** The project's items as a tree in the view's order. */
const useItemTree = (
  work: ProjectWork,
  view: Pick<WorkView, 'sort'>,
  sortContext: SortContext,
): ItemTree => {
  // The tree after a change is the last one with the changed items swapped in, where nothing moved (`updateTree`): a status
  // change at 5 000 items sorts nothing again. Kept beside the items it was built from, for the next change to compare with.
  const built = useRef<{
    readonly items: readonly SnapshotItem[];
    readonly sort: TreeSort;
    readonly context: SortContext;
    readonly tree: ItemTree;
  } | null>(null);
  return useMemo(() => {
    const was = built.current;
    const next =
      was?.sort === view.sort && was.context === sortContext
        ? updateTree(
            was,
            work.items,
            view.sort,
            sortContext,
            rowChangesBetween(was.items, work.items),
          )
        : buildTree(work.items, view.sort, sortContext);
    built.current = { items: work.items, sort: view.sort, context: sortContext, tree: next };
    return inListStageOrder(next, view.sort, (item) => isContainer(work.project, item));
  }, [work.items, view.sort, sortContext, work.project]);
};

/** A grouped List's groups before any is folded; none when it is not grouped. */
const useGroups = (
  work: ProjectWork,
  { grouping, subgrouping, sort }: Pick<WorkView, 'grouping' | 'subgrouping' | 'sort'>,
  tree: ItemTree,
  context: SortContext,
  words: GroupWords,
  me: string,
): readonly DrawnGroup[] | null => {
  const { project, items, members, today, labels, fields } = work;
  const made = useRef<{
    readonly items: readonly SnapshotItem[];
    readonly shape: readonly unknown[];
    readonly grouped: GroupedWork;
  } | null>(null);
  // Grouped and sorted again only when the items, the groupings or the sort change, so a fold at 5 000 items draws the lines
  // again from them and sorts nothing (D-445); and a change of a few items puts right the groups they stand in alone (D-542).
  return useMemo(() => {
    if (grouping === null) return null;
    const shape = [
      grouping,
      subgrouping,
      sort,
      project,
      members,
      today,
      labels,
      fields,
      context,
      words,
      me,
    ];
    const was = made.current;
    const steps =
      was?.shape.every((each, at) => each === shape[at]) === true
        ? (rowChangesBetween(was.items, items) ?? stepsBetween(was.items, items))
        : null;
    const grouped =
      (was === null || steps === null ? null : regrouped(was.grouped, steps, project, sort)) ??
      groupsOf({
        work: { project, items, members, today, labels, fields },
        view: { grouping, subgrouping: subgrouping ?? null, sort },
        tree,
        context,
        words,
        me,
      });
    made.current = { items, shape, grouped };
    return grouped.groups;
  }, [
    grouping,
    subgrouping,
    sort,
    project,
    items,
    members,
    today,
    labels,
    fields,
    tree,
    context,
    words,
    me,
  ]);
};

/** The lines the work makes, and where each item is among them. */
const useTreeLines = ({
  work,
  view,
  actions,
  tree,
  expanded,
  sortContext,
  me,
  folded,
  groups,
  groupWords,
}: {
  readonly work: ProjectWork;
  readonly view: WorkView;
  readonly actions: WorkActions;
  readonly tree: ItemTree;
  readonly expanded: ReadonlySet<string>;
  readonly sortContext: SortContext;
  readonly me: string;
  readonly folded: ReadonlySet<string>;
  readonly groups: readonly DrawnGroup[] | null;
  readonly groupWords: GroupWords;
}): Pick<Drawn, 'lines' | 'index'> => {
  const { t } = useI18n();
  // The rows, drawn again only from what they are drawn from: an item opened in the panel leaves them as they were, a change of
  // a few items that moves nothing swaps those rows in (`patchedLines`), and a note puts its line in under its row alone
  // (`notedLines`, D-458) — 5 000 rows are not walked again for one status or one conflict (D-369).
  const drawn = useRef<Drawn | null>(null);
  return useMemo(() => {
    const shape = [
      view.grouping,
      view.subgrouping,
      view.sort,
      work.project,
      work.members,
      work.rights,
      work.today,
      actions.addContainer === undefined,
      sortContext,
      t,
      me,
      folded,
      groups,
    ];
    const was = drawn.current;
    const sameShape =
      was?.expanded === expanded &&
      was.shape.length === shape.length &&
      was.shape.every((each, at) => each === shape[at]);
    if (sameShape && was.tree === tree && was.notes === work.notes) return was;
    const patched = !sameShape
      ? null
      : was.tree === tree
        ? was.lines
        : patchedLines(was, tree, work.items, work, view, rowChangesBetween(was.items, work.items));
    if (patched !== null && was !== null) {
      const noted = notedLines(patched, was.index, was.notes, work.notes);
      drawn.current = { tree, items: work.items, expanded, shape, notes: work.notes, ...noted };
      return drawn.current;
    }
    const next =
      groups === null
        ? linesOf(
            work,
            {
              grouping: view.grouping,
              sort: view.sort,
              addStage: actions.addContainer !== undefined,
            },
            tree,
            expanded,
            sortContext,
            groupWords,
            work.rights.edit,
            me,
            folded,
          )
        : groupedLines(groups, folded, work);
    const index = new Map(
      next.flatMap((line, at) =>
        line.kind === 'item' || line.kind === 'stage' ? [[line.item.id, at] as const] : [],
      ),
    );
    drawn.current = {
      tree,
      items: work.items,
      expanded,
      shape,
      notes: work.notes,
      lines: next,
      index,
    };
    return drawn.current;
  }, [work, view, actions, tree, expanded, sortContext, t, me, folded, groups, groupWords]);
};

/** The List's lines; `addingUnder` are the items a row's quick add opened an add line under, each drawn after its branch. */
export const useListLines = ({
  work,
  view,
  actions,
  me,
  addingUnder,
}: {
  readonly work: ProjectWork;
  readonly view: WorkView;
  readonly actions: WorkActions;
  readonly me: string;
  readonly addingUnder: readonly { readonly parentId: string }[];
}): ListLines => {
  const { t, locale } = useI18n();
  const collator = useMemo(() => new Intl.Collator(locale), [locale]);
  // What the sort reads besides the items: names in the screen's language, the statuses' order (D-432).
  const sortContext = useSortContext(collator, work.project.statuses, work.members, work.fields);
  const tree = useItemTree(work, view, sortContext);
  // A stage's numbers count every item of the project, so a search or a filter never makes a stage read as one with nothing
  // done (G0 minor 3); with nothing filtered the tree holds them all and is counted as it is drawn.
  const filteredProgress = useMemo(
    () =>
      work.allItems === undefined || work.items === work.allItems
        ? null
        : stageProgress(work.project, work.allItems),
    [work.items, work.allItems, work.project],
  );
  const stored = useExpanded(work.project.id, () =>
    work.items.length > OPEN_AT_FIRST_UP_TO
      ? []
      : tree.roots.filter((root) => tree.children.has(root.id)).map((root) => root.id),
  );
  // While a search or a filter narrows the List, what it found is shown inside folded branches too; hiding the finished alone
  // keeps the person's folds.
  const { expanded, toggle } = useRevealed(
    stored,
    tree,
    work.finding === true && work.allItems !== undefined && work.items !== work.allItems,
  );
  // The groups folded on this device, per person, project and grouping (D-445); the plan's are its heading of loose items.
  const { folded, fold } = useFolds(me, work.project.id, view.grouping ?? 'plan');
  // Made once a language.
  const groupWords = useMemo(
    () => groupWordsOf(t, locale, work.project),
    [t, locale, work.project],
  );
  const groups = useGroups(work, view, tree, sortContext, groupWords, me);
  const { lines: treeLines, index: treeIndex } = useTreeLines({
    work,
    view,
    actions,
    tree,
    expanded,
    sortContext,
    me,
    folded,
    groups,
    groupWords,
  });
  const { lines, index } = useMemo(
    () =>
      addingUnder.reduce<Pick<ListLines, 'lines' | 'index'>>(
        (drawnSoFar, under) => withAddUnder(drawnSoFar.lines, drawnSoFar.index, under.parentId),
        { lines: treeLines, index: treeIndex },
      ),
    [treeLines, treeIndex, addingUnder],
  );
  return { tree, filteredProgress, groups, expanded, toggle, fold, treeLines, lines, index };
};

/**
 * A new grouping, of one level or two, said politely with how many groups it makes (spec §11), from the Group menu and a column's menu alike. Said on
 * the next frame: a line said while the grouping is drawn would draw the whole screen twice before it is seen (D-445).
 */
export const useGroupingSaid = (
  { grouping, subgrouping = null }: Pick<WorkView, 'grouping' | 'subgrouping'>,
  { groups, treeLines }: Pick<ListLines, 'groups' | 'treeLines'>,
  work: Pick<ProjectWork, 'project' | 'fields'>,
  say: WorkActions['say'],
): void => {
  const { t } = useI18n();
  // Read when it is said, not counted on every render.
  const grouped = useRef({ groups, lines: treeLines, say, t, work });
  grouped.current = { groups, lines: treeLines, say, t, work };
  const groupedAs = useRef({ grouping, subgrouping });
  useEffect(() => {
    const was = groupedAs.current;
    if (was.grouping === grouping && was.subgrouping === subgrouping) return;
    groupedAs.current = { grouping, subgrouping };
    const frame = requestAnimationFrame(() => {
      const { groups: made, lines: drawn, say: sayNow, t: words, work: of } = grouped.current;
      const count =
        made?.length ??
        drawn.filter((line) => line.kind === 'stage' || line.kind === 'group').length;
      const phrase = groupingPhrase(words, {
        shown: { grouping, subgrouping },
        container: containerLabel(words, of.project),
        fields: of.fields,
      });
      sayNow?.(words('projects.list.grouped', { grouping: phrase, count }));
    });
    return (): void => {
      cancelAnimationFrame(frame);
    };
  }, [grouping, subgrouping]);
};
