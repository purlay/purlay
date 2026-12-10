/**
 * The Board's columns (views gap V2): its statuses in the project's order, or, grouped by assignee, a column per person who has
 * a card, as the List groups by person — oneself first, then everyone by name in the screen's language, someone no longer in
 * the workspace after them, nobody last. Nobody's column is always there, so a card can be dropped on it to take its assignee
 * away; a person with no card has no column, so a workspace of hundreds does not draw hundreds of empty ones.
 */
import type { ProjectStatus, SnapshotItem, TreeGrouping, WorkspaceMember } from '@purlay/types';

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
