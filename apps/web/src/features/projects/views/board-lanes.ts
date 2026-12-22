/**
 * The Board's columns (views gap V2): its statuses in the project's order, or, grouped by assignee, a column per person who has
 * a card, as the List groups by person — oneself first, then everyone by name in the screen's language, someone no longer in
 * the workspace after them, nobody last. Nobody's column is always there, so a card can be dropped on it to take its assignee
 * away; a person with no card has no column, so a workspace of hundreds does not draw hundreds of empty ones.
 */
import type { ProjectStatus, SnapshotItem, TreeGrouping, WorkspaceMember } from '@purlay/types';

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
    };

/** How the Board groups its cards: by assignee, or by status for every other grouping a view may hold (a List's stage). */
export const boardGroupsByPerson = (grouping: TreeGrouping | null): boolean =>
  grouping === 'assignee';

/** Whether a card may be added to or dropped on a column: every one but a former member's, who takes no new work. */
export const laneTakesCards = (lane: BoardLane): boolean =>
  lane.kind === 'status' || lane.assigneeId === null || lane.face !== null;

/** The column a card stands in. */
export const laneIdOf = (byPerson: boolean, item: SnapshotItem): string =>
  byPerson ? (item.assigneeId ?? NOBODY_LANE) : item.statusId;

/**
 * Every key a column of the grouping can have (D-464): the project's statuses; or nobody, the members and whoever an item of
 * the project is assigned to, the filter's hidden items too, so a person hidden while a filter leaves them no card stays
 * hidden. What a hide or a show writes is pruned to these: a key of a status removed since or of the other grouping goes.
 */
export const groupingLaneKeys = ({
  byPerson,
  statuses,
  members,
  items,
}: {
  readonly byPerson: boolean;
  readonly statuses: readonly ProjectStatus[];
  readonly members: readonly WorkspaceMember[];
  readonly items: readonly SnapshotItem[];
}): ReadonlySet<string> =>
  byPerson
    ? new Set([
        NOBODY_LANE,
        ...members.map((member) => member.user.id),
        ...items.flatMap((item) => (item.assigneeId === null ? [] : [item.assigneeId])),
      ])
    : new Set(statuses.map((status) => status.id));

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

export const boardLanes = ({
  byPerson,
  statuses,
  cards,
  members,
  me,
  compare,
  words,
}: {
  readonly byPerson: boolean;
  readonly statuses: readonly ProjectStatus[];
  /** The cards the Board draws: whose they are decides the people's columns. */
  readonly cards: readonly SnapshotItem[];
  readonly members: readonly WorkspaceMember[];
  readonly me: string;
  readonly compare: (a: string, b: string) => number;
  readonly words: { readonly nobody: string; readonly former: string };
}): readonly BoardLane[] => {
  if (!byPerson)
    return statuses.map((status) => ({ kind: 'status', id: status.id, name: status.name, status }));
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
