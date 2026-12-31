/**
 * A grouped List's groups (D-445), and the sub-groups each is cut into where the view groups by two things (D-542): their
 * headings, what their work comes to, and their items in the sort's order, before any is folded. What is drawn of them, line by
 * line, is `tree-lines.ts`'s; a change of a few items puts them right from here (`regrouped`).
 */
import {
  DUE_BUCKETS,
  PRIORITY_GROUPS,
  TICKED_GROUP,
  UNTICKED_GROUP,
  fieldOfRef,
  groupItems,
  groupReader,
  inGroups,
  isFieldRef,
  itemOrder,
  type DueBucket,
  type FieldRef,
  type GroupReader,
  type ItemTree,
  type ProjectField,
  type SnapshotItem,
  type SortContext,
  type TreeGrouping,
  type WorkItemPriority,
} from '@purlay/types';
import { hueOfTone, priorityHue, type Hue } from '../parts/pill';
import { isContainer, isOverdue, isWork } from '../project-work';
import type { ProjectWork, WorkView } from './project-views';
import { lookOf } from './row-parts';

/**
 * What a group's heading draws before its words: its status's glyph, a person, a stage's flag, a priority's mark, a label's dot
 * in its tone (the heading's hue); none for a due group, the heading of items in no stage and of items with no label.
 */
type GroupMark =
  | { readonly kind: 'status'; readonly statusId: string }
  /** Nobody's group has no id. */
  | { readonly kind: 'person'; readonly personId: string | null }
  | { readonly kind: 'flag' }
  | { readonly kind: 'priority'; readonly priority: WorkItemPriority }
  | { readonly kind: 'dot' }
  | null;

/**
 * Where a row stands among the rows of its set, and how many they are, for a screen reader (`aria-posinset`, `aria-setsize`): of
 * a grouped List's rows, whose levels a windowed grid cannot count by itself.
 */
export interface SetPlace {
  readonly posInSet?: number;
  readonly setSize?: number;
}

/** A group's heading (D-445): its name, what its work comes to, and whether its items are shown. */
export interface GroupLine extends SetPlace {
  readonly kind: 'group';
  readonly key: string;
  /** What its fold is kept under on this device, within the List's first grouping (`useFolds`). */
  readonly fold: string;
  /** 1 for a group, 2 for a sub-group under one (D-542). */
  readonly level: 1 | 2;
  /** How many sub-groups a group holds; none where the List has one level. */
  readonly subgroups?: number;
  readonly title: string;
  readonly count: number;
  readonly hue: Hue;
  readonly mark: GroupMark;
  /** Whether what it holds is drawn under it: a folded group's is not. */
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

/** Whether a heading is one of a List of two levels: a phone draws those closer together, with no air above. */
export const inTwoLevels = (line: GroupLine): boolean =>
  line.level === 2 || line.subgroups !== undefined;

/** The share of `done` in `total`, a whole percent; none done of none is 0. */
export const shareOf = (done: number, total: number): number =>
  total === 0 ? 0 : Math.round((done / total) * 100);

/**
 * What a heading says of its work, by what it and the group above it group by: nothing at a due group, whose name says when,
 * and no late count under one; no share done at a status or under one, where every item is one or the other.
 */
const summaryOf = (
  items: readonly SnapshotItem[],
  today: string,
  groupings: readonly TreeGrouping[],
): GroupSummary | undefined => {
  if (groupings.at(-1) === 'due') return undefined;
  let overdue = 0;
  let estimateMinutes = 0;
  let done = 0;
  for (const each of items) {
    if (isOverdue(each, today)) overdue += 1;
    estimateMinutes += each.estimateMinutes ?? 0;
    if (each.state === 'done') done += 1;
  }
  return {
    overdue: groupings.includes('due') ? 0 : overdue,
    estimateMinutes,
    doneShare: groupings.includes('status') ? null : shareOf(done, items.length),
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

/** A group as a grouped List draws it: its heading, folded or not, and its items in the sort's order. */
export interface DrawnGroup {
  /** What its items share; `null` for the group of none. */
  readonly id: string | null;
  readonly line: Omit<GroupLine, 'expanded' | keyof SetPlace>;
  readonly items: readonly SnapshotItem[];
  /** The same items cut by the second grouping, each part in the same order; none where the List has one level. */
  readonly subgroups?: readonly DrawnGroup[];
}

/** One of the List's groupings: how its items are read, and what its headings say. */
export interface GroupLevel {
  readonly level: 1 | 2;
  readonly reader: GroupReader;
  /** Its grouping, and before it the one it cuts the groups of. */
  readonly groupings: readonly TreeGrouping[];
  /** The key a group's fold is kept by, under its group's own. */
  readonly foldOf: (id: string | null, under: string | null) => string;
  readonly headingOf: (id: string | null) => Pick<GroupLine, 'title' | 'hue' | 'mark'>;
  /** The workspace's day, which late is judged on. */
  readonly today: string;
}

/** What the groups were made by, kept beside them so a change of a few items is put right by the same rules. */
interface GroupMaking {
  readonly first: GroupLevel;
  /** The second grouping; none where the List has one level. */
  readonly second: GroupLevel | null;
  readonly compare: ReturnType<typeof itemOrder>;
}

/** A List's groups, and what they were made by. */
export interface GroupedWork {
  readonly groups: readonly DrawnGroup[];
  readonly making: GroupMaking;
}

type NamedWork = Pick<ProjectWork, 'project' | 'members' | 'labels' | 'fields'>;

/** What a view's work is grouped by. */
export interface GroupedBy extends Pick<WorkView, 'grouping' | 'subgrouping'> {
  /** The order of a group's items; `null` for none, where they are put in order by what draws them (a Board's columns). */
  readonly sort: WorkView['sort'] | null;
}

/** What a List's groups are made from. */
export interface GroupingAsked {
  readonly work: NamedWork & Pick<ProjectWork, 'items' | 'today'>;
  readonly view: GroupedBy;
  readonly tree: ItemTree;
  /** What the sort reads besides the items (`sort-context.ts`): names, the statuses' order. */
  readonly context: SortContext;
  readonly words: GroupWords;
  readonly me: string;
}

/** What a List groups by, the first level first: none for the plan. A second level that repeats the first says nothing. */
const groupingsOf = ({
  grouping,
  subgrouping = null,
}: Pick<WorkView, 'grouping' | 'subgrouping'>): readonly TreeGrouping[] =>
  grouping === null
    ? []
    : subgrouping === null || subgrouping === grouping
      ? [grouping]
      : [grouping, subgrouping];

/** Every group and, after each, its sub-groups: each heading of the List, in the order they are drawn. */
export const everyGroup = <Group extends { readonly subgroups?: readonly Group[] | undefined }>(
  groups: readonly Group[],
): readonly Group[] => groups.flatMap((group) => [group, ...(group.subgroups ?? [])]);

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

/** The order of a grouping's groups; a key it does not name comes after those it does (`groupReader`). */
const groupOrder = (
  grouping: TreeGrouping,
  { work, tree, context, me }: GroupingAsked,
): readonly string[] => {
  // The people as a person looks for them: themself first, then everyone by name in the screen's language; nobody last.
  const people = (): string[] =>
    work.members
      .map((member) => member.user)
      .toSorted((a, b) =>
        a.id === me ? -1 : b.id === me ? 1 : context.compareTitles(a.displayName, b.displayName),
      )
      .map((person) => person.id);
  if (isFieldRef(grouping)) return fieldGroupOrder(work.fields, grouping, people);
  switch (grouping) {
    case 'status':
      return work.project.statuses.map((status) => status.id);
    case 'assignee':
      return people();
    case 'priority':
      return PRIORITY_GROUPS;
    case 'due':
      return DUE_BUCKETS;
    case 'label':
      return work.labels.map((label) => label.id);
    case 'stage':
      return tree.roots.map((root) => root.id);
  }
};

/** A person's name, where the List knows them. */
const nameOf = ({ members }: Pick<ProjectWork, 'members'>, id: string): string | undefined =>
  members.find((member) => member.user.id === id)?.user.displayName;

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
      title: key === null ? words.nobody : (nameOf(work, key) ?? words.former),
      hue: 'neutral',
      mark: { kind: 'person', personId: key },
    };
  if (field?.kind === 'checkbox')
    return { title: key === TICKED_GROUP ? words.yes : words.no, hue: 'neutral', mark: null };
  const option =
    field?.kind === 'select' ? field.options.find((each) => each.id === key) : undefined;
  return option === undefined
    ? { title: words.empty, hue: 'neutral', mark: null }
    : { title: option.name, hue: hueOfTone(option.tone), mark: { kind: 'dot' } };
};

/** A group heading's title, hue and mark, by its grouping and key (`null`: the group of none). */
const headingOf = (
  work: NamedWork,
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
        title: key === null ? words.nobody : (nameOf(work, key) ?? words.nobody),
        hue: 'neutral',
        mark: { kind: 'person', personId: key },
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
        mark: key === null ? null : { kind: 'flag' },
      };
  }
};

const levelOf = (
  asked: GroupingAsked,
  grouping: TreeGrouping,
  above: TreeGrouping | null,
): GroupLevel => {
  const { work, tree, words } = asked;
  return {
    level: above === null ? 1 : 2,
    reader: groupReader(grouping, {
      order: groupOrder(grouping, asked),
      isStage: (item) => isContainer(work.project, item),
      today: work.today,
      byId: tree.byId,
      labels: work.labels,
      fields: work.fields,
    }),
    groupings: above === null ? [grouping] : [above, grouping],
    // A sub-group's names its grouping: folded under one, the group of none is not folded under another.
    foldOf: (id, under) => (under === null ? '' : `${under}/${grouping}:`) + (id ?? 'none'),
    headingOf: (id) => headingOf(work, grouping, id, tree, words),
    today: work.today,
  };
};

/** A group, or a sub-group `under` a group's fold, round its items. */
export const drawnGroup = (
  { level, groupings, foldOf, headingOf: heading, today }: GroupLevel,
  under: string | null,
  id: string | null,
  items: readonly SnapshotItem[],
  subgroups?: readonly DrawnGroup[],
): DrawnGroup => {
  const fold = foldOf(id, under);
  const summary = summaryOf(items, today, groupings);
  return {
    id,
    line: {
      kind: 'group',
      key: `group:${fold}`,
      fold,
      level,
      count: items.length,
      ...heading(id),
      ...(summary === undefined ? {} : { summary }),
      ...(subgroups === undefined ? {} : { subgroups: subgroups.length }),
    },
    items,
    ...(subgroups === undefined ? {} : { subgroups }),
  };
};

/**
 * The groups of a grouped List, before any is folded (D-445): the items grouped across levels, each group's heading with its
 * title, hue, mark and what its work comes to, and its sub-groups. The items are put in order once, for the first level: the
 * second only deals each group's out in that order, so two levels cost little more than one.
 */
export const groupsOf = (asked: GroupingAsked): GroupedWork => {
  const { work, view, context } = asked;
  const [grouping, subgrouping] = groupingsOf(view);
  if (grouping === undefined) throw new Error('groupsOf: the view groups by nothing');
  const first = levelOf(asked, grouping, null);
  const second = subgrouping === undefined ? null : levelOf(asked, subgrouping, grouping);
  // Grouped across levels, a group holds work only: a stage is never a row, nor counted, under a status or a person (G0 M2).
  // (Grouped by stage, a stage heads its group and is no row there either; its items are found under it through the stages.)
  const items =
    grouping === 'stage' ? work.items : work.items.filter((item) => isWork(work.project, item));
  const compare = view.sort === null ? (): number => 0 : itemOrder(items, view.sort, context);
  const subgroupsIn = (under: string, held: readonly SnapshotItem[]): DrawnGroup[] | undefined =>
    second === null
      ? undefined
      : inGroups(held, second.reader).map((sub) => drawnGroup(second, under, sub.key, sub.items));
  return {
    groups: groupItems(items, first.reader, compare).map(({ key, items: held }) =>
      drawnGroup(first, null, key, held, subgroupsIn(first.foldOf(key, null), held)),
    ),
    making: { first, second, compare },
  };
};
