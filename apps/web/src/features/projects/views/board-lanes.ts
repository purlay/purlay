/**
 * The Board's columns (views gap V2): its statuses in the project's order, or, grouped by assignee, a column per person who has
 * a card, as the List groups by person — oneself first, then everyone by name in the screen's language, someone no longer in
 * the workspace after them, nobody last. Nobody's column is always there, so a card can be dropped on it to take its assignee
 * away; a person with no card has no column, so a workspace of hundreds does not draw hundreds of empty ones. Grouped by a
 * single-select field of the project (D-457, F7), a column per option in the options' order and tone, Empty last. Grouped by
 * priority (#2209), a column per priority in the List's group order, most pressing first, No priority last; every one always
 * there, so a card can be dropped on any. Grouped by label (D-528), a column per label of the project in its order and tone, No
 * label last; a card stands once, under its first label, as in the List's groups.
 */
import {
  isFieldRef,
  labelsWorn,
  PRIORITY_GROUPS,
  WORK_ITEM_PRIORITIES,
  type ProjectField,
  type ProjectFieldOption,
  type ProjectLabel,
  type ProjectStatus,
  type SnapshotItem,
  type TreeGrouping,
  type WorkItemPriority,
  type WorkspaceMember,
} from '@purlay/types';
import type { CardAccent } from '../parts/card-options';
import { fieldColumnOf } from '../fields/field-text';
import { placeKey } from '../fields/field-values';

/**
 * The Board's columns a view leaves out (D-464): `hidden`, by key, sorted, distinct and at most what a definition keeps;
 * `empty: 'hidden'`, every column with no card after the filter. Each present only where it says something
 * (`view-state.ts`, `lanesOf`).
 */
export interface ViewLanes {
  readonly hidden?: readonly string[];
  readonly empty?: 'hidden';
}

/** Nobody's column: the cards no one is assigned. */
const NOBODY_LANE = 'nobody';
/** A select field's Empty column: the cards that hold none of its options (F7). */
const EMPTY_LANE = 'empty';
/** No label's column: the cards that wear none (D-528). */
const UNLABELLED_LANE = 'unlabelled';

/** A project's single-select field: the only field the Board's columns are made of (F7). */
export type SelectField = Extract<ProjectField, { readonly options: unknown }> & {
  readonly kind: 'select';
};

export const isSelectField = (field: ProjectField): field is SelectField => field.kind === 'select';

/**
 * What the Board's columns are: the statuses, the people, the priorities (#2209), the project's labels (D-528), or a
 * single-select field's options and Empty (F7).
 */
export type BoardGrouping =
  | { readonly kind: 'status' }
  | { readonly kind: 'person' }
  | { readonly kind: 'priority' }
  | {
      readonly kind: 'label';
      /** The project's labels in its order, which an item's `labelRefs` count into. */
      readonly labels: readonly ProjectLabel[];
    }
  | {
      readonly kind: 'field';
      readonly field: SelectField;
      /** Its place among the project's fields, which an item's values are keyed by. */
      readonly place: number;
    };

const BY_STATUS: BoardGrouping = { kind: 'status' };
const BY_PERSON: BoardGrouping = { kind: 'person' };
const BY_PRIORITY: BoardGrouping = { kind: 'priority' };

/** The priorities' columns in their order: the List's groups, most pressing first, then none (#2209). */
const PRIORITY_LANES: readonly WorkItemPriority[] = [...PRIORITY_GROUPS, 'none'];

export type BoardLane =
  | {
      readonly kind: 'status';
      readonly id: string;
      readonly name: string;
      readonly status: ProjectStatus;
    }
  | {
      readonly kind: 'person';
      readonly id: string;
      readonly name: string;
      /** Who a card dropped here is given to; `null` for nobody's column. */
      readonly assigneeId: string | null;
      /** The person's face, where they are a member still. */
      readonly face: { readonly name: string; readonly username: string } | null;
    }
  | {
      readonly kind: 'priority';
      /** The priority a card dropped here takes, and the column's key in the view's hidden columns (D-464). */
      readonly id: WorkItemPriority;
      readonly name: string;
    }
  | {
      readonly kind: 'label';
      readonly id: string;
      readonly name: string;
      /** The label a card dropped here takes first; `null` for No label's column, where a card's labels are taken off. */
      readonly label: ProjectLabel | null;
    }
  | {
      readonly kind: 'option';
      readonly id: string;
      readonly name: string;
      readonly field: SelectField;
      /** The option a card dropped here takes; `null` for the Empty column, where a card's value is cleared. */
      readonly option: ProjectFieldOption | null;
    };

/**
 * The part of a view's grouping a Board reads: by assignee, by priority (#2209), by label (D-528), or by a project's field
 * (`f:`, which `boardGroupingOf` reads against the fields); any other (a List's stage, due date) is none, its columns the
 * statuses.
 */
export const boardGroupingPart = (grouping: TreeGrouping | null): TreeGrouping | null =>
  grouping === 'assignee' ||
  grouping === 'priority' ||
  grouping === 'label' ||
  (grouping !== null && isFieldRef(grouping))
    ? grouping
    : null;

/** What a view's grouping makes a Board's columns of: the statuses too for a field of a kind it makes none of, its kind known. */
const columnsBy = (
  grouping: TreeGrouping | null,
  fields: readonly ProjectField[] | null | undefined,
): TreeGrouping => {
  const part = boardGroupingPart(grouping) ?? 'status';
  const field = fields?.find((each) => fieldColumnOf(each) === part);
  return field === undefined || isSelectField(field) ? part : 'status';
};

/**
 * Whether a Board whose columns are `grouping`'s may be cut across by `subgrouping` (D-542): by anything the List groups by but a
 * day, as a card moved from one to another would have to guess which day it takes, and but what its columns are made of already.
 * Until the project's `fields` are read, a field is taken for one that makes columns.
 */
export const boardSubgrouping = (
  grouping: TreeGrouping | null,
  subgrouping: TreeGrouping,
  fields?: readonly ProjectField[] | null,
): boolean => subgrouping !== 'due' && subgrouping !== columnsBy(grouping, fields);

/**
 * How the Board groups its cards, from the view's one grouping (D-457, F6's `f:` grouping): by a single-select field of the
 * project (F7) while it is one; else by assignee, by priority (#2209) or by label (D-528), or by status for every other grouping a view may hold
 * (a List's stage, or a field of another kind). A field deleted since, or made another kind, leaves the statuses' columns.
 */
export const boardGroupingOf = (
  grouping: TreeGrouping | null,
  fields: readonly ProjectField[],
  labels: readonly ProjectLabel[],
): BoardGrouping => {
  const place =
    grouping === null || !isFieldRef(grouping)
      ? -1
      : fields.findIndex((each) => fieldColumnOf(each) === grouping);
  const field = fields[place];
  if (field !== undefined && isSelectField(field)) return { kind: 'field', field, place };
  if (grouping === 'label') return { kind: 'label', labels };
  return grouping === 'assignee' ? BY_PERSON : grouping === 'priority' ? BY_PRIORITY : BY_STATUS;
};

/**
 * What the columns say of every card in them, which a card's edge colour would only repeat (`offeredAccents`): its status, or
 * its priority (#2209); by person, by label or by a field, neither.
 */
export const columnsSayOf = (grouping: BoardGrouping): CardAccent =>
  grouping.kind === 'status' || grouping.kind === 'priority' ? grouping.kind : 'none';

/** Whether a card may be moved to a column or made in it: every one but a former member's, who takes no new work. */
export const laneTakesCards = (lane: BoardLane): boolean =>
  lane.kind !== 'person' || lane.assigneeId === null || lane.face !== null;

/** The column a card stands in. */
export const laneIdOf = (grouping: BoardGrouping, item: SnapshotItem): string => {
  if (grouping.kind === 'status') return item.statusId;
  if (grouping.kind === 'person') return item.assigneeId ?? NOBODY_LANE;
  if (grouping.kind === 'priority') return item.priority;
  if (grouping.kind === 'label') return labelsWorn(item, grouping.labels)[0]?.id ?? UNLABELLED_LANE;
  const value = item.values?.[placeKey(grouping.place)];
  // An option taken away since leaves the index pointing at none: the card is in Empty, never lost.
  const option = typeof value === 'number' ? grouping.field.options[value] : undefined;
  return option?.id ?? EMPTY_LANE;
};

/**
 * Every key a column of the grouping can have (D-464): the project's statuses; nobody, the members and whoever an item of
 * the project is assigned to, the filter's hidden items too, so a person hidden while a filter leaves them no card stays
 * hidden; every priority; the project's labels and No label; a field's options and Empty. What a hide or a show writes is pruned to these: a key of a status
 * removed since or of another grouping goes.
 */
export const groupingLaneKeys = ({
  grouping,
  statuses,
  members,
  items,
}: {
  readonly grouping: BoardGrouping;
  readonly statuses: readonly ProjectStatus[];
  readonly members: readonly WorkspaceMember[];
  readonly items: readonly SnapshotItem[];
}): ReadonlySet<string> => {
  if (grouping.kind === 'field')
    return new Set([...grouping.field.options.map((option) => option.id), EMPTY_LANE]);
  if (grouping.kind === 'priority') return new Set(WORK_ITEM_PRIORITIES);
  if (grouping.kind === 'label')
    return new Set([...grouping.labels.map((label) => label.id), UNLABELLED_LANE]);
  return grouping.kind === 'person'
    ? new Set([
        NOBODY_LANE,
        ...members.map((member) => member.user.id),
        ...items.flatMap((item) => (item.assigneeId === null ? [] : [item.assigneeId])),
      ])
    : new Set(statuses.map((status) => status.id));
};

/**
 * The columns the Board draws of `lanes` (D-464): without the ones hidden by key, and where empty ones are hidden, without
 * those `count` gives no card (after the filter).
 */
export const shownLanes = (
  lanes: readonly BoardLane[],
  hidden: ReadonlySet<string>,
  emptyHidden: boolean,
  count: (laneId: string) => number,
): readonly BoardLane[] => {
  const shown = lanes.filter(
    (lane) => !hidden.has(lane.id) && (!emptyHidden || count(lane.id) > 0),
  );
  // The same list where none is left out, so what is worked out from the columns drawn is not worked out again.
  return shown.length === lanes.length ? lanes : shown;
};

/** The statuses' columns, in the project's order. */
export const statusLanes = (statuses: readonly ProjectStatus[]): readonly BoardLane[] =>
  statuses.map((status) => ({ kind: 'status', id: status.id, name: status.name, status }));

export const boardLanes = ({
  grouping,
  statuses,
  cards,
  members,
  me,
  compare,
  words,
}: {
  readonly grouping: BoardGrouping;
  readonly statuses: readonly ProjectStatus[];
  /** The cards the Board draws: whose they are decides the people's columns. */
  readonly cards: readonly SnapshotItem[];
  readonly members: readonly WorkspaceMember[];
  readonly me: string;
  readonly compare: (a: string, b: string) => number;
  readonly words: {
    readonly nobody: string;
    readonly former: string;
    readonly empty: string;
    readonly noLabel: string;
    /** Each priority's name, none's "No priority". */
    readonly priority: Readonly<Record<WorkItemPriority, string>>;
  };
}): readonly BoardLane[] => {
  if (grouping.kind === 'status') return statusLanes(statuses);
  if (grouping.kind === 'priority')
    return PRIORITY_LANES.map((priority) => ({
      kind: 'priority',
      id: priority,
      name: words.priority[priority],
    }));
  if (grouping.kind === 'label')
    // In the project's order, one with no card too, so a card can be dropped on it; No label last, where its labels are taken off.
    return [
      ...grouping.labels.map((label): BoardLane => ({
        kind: 'label',
        id: label.id,
        name: label.name,
        label,
      })),
      { kind: 'label', id: UNLABELLED_LANE, name: words.noLabel, label: null },
    ];
  if (grouping.kind === 'field') {
    const { field } = grouping;
    // In the options' order, Empty last, always there so a card can be dropped on it to clear its value.
    return [
      ...field.options.map((option): BoardLane => ({
        kind: 'option',
        id: option.id,
        name: option.name,
        field,
        option,
      })),
      { kind: 'option', id: EMPTY_LANE, name: words.empty, field, option: null },
    ];
  }
  const assigned = new Set(
    cards.flatMap((card) => (card.assigneeId === null ? [] : [card.assigneeId])),
  );
  const users = new Map(members.map((member) => [member.user.id, member.user]));
  const people = [...assigned]
    .flatMap((userId) => {
      const user = users.get(userId);
      return user === undefined ? [] : [user];
    })
    .toSorted((a, b) =>
      a.id === me ? -1 : b.id === me ? 1 : compare(a.displayName, b.displayName),
    );
  const former = [...assigned].filter((userId) => !users.has(userId)).toSorted();
  return [
    ...people.map((user): BoardLane => ({
      kind: 'person',
      id: user.id,
      name: user.displayName,
      assigneeId: user.id,
      face: { name: user.displayName, username: user.username },
    })),
    ...former.map((userId): BoardLane => ({
      kind: 'person',
      id: userId,
      name: words.former,
      assigneeId: userId,
      face: null,
    })),
    { kind: 'person', id: NOBODY_LANE, name: words.nobody, assigneeId: null, face: null },
  ];
};
