/**
 * What GitHub's answers mean for this repository's issues, as pure functions.
 *
 * The board, a "blocked by" link and a pull request can each name an issue of another of the organization's
 * repositories, and issue numbers repeat between them. So a number counts only with its repository.
 */
import type { BoardIssue, Stage } from './board-rules';
import type { Field } from './issue-defaults';

interface Repository {
  readonly nameWithOwner: string;
}

export interface BlockerNode {
  readonly number: number;
  readonly state: 'OPEN' | 'CLOSED';
  readonly repository: Repository;
}

export interface PullNode {
  readonly number: number;
  readonly closingIssuesReferences: {
    readonly nodes: readonly { readonly number: number; readonly repository: Repository }[];
  };
}

export const UNREADABLE_BLOCKER = 'a blocker that cannot be read';

/** One issue of GitHub's REST list, cut down to what the board needs (`ISSUE_ROW` in `board-github.ts`). */
export interface IssueRow {
  readonly number: number;
  readonly title: string;
  readonly state: 'open' | 'closed';
  /** `reopened` for one that is open again. */
  readonly stateReason: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly type: string | null;
  readonly milestone: string | null;
  readonly milestoneState: 'open' | 'closed' | null;
  readonly labels: readonly string[];
  readonly assignees: readonly string[];
  /** The organization's fields that have a value; null is the value of one that is no single choice. */
  readonly fields: readonly { readonly name: string; readonly value: string | null }[];
  /** How many open issues it is blocked by. The list does not say which. */
  readonly openBlockers: number;
  /** The address of the issue it is a part of, which names the repository too. */
  readonly parentUrl: string | null;
}

const parentOf = (url: string | null, own: string): number | null => {
  const [, repository, number] = /\/repos\/([^/]+\/[^/]+)\/issues\/(\d+)$/.exec(url ?? '') ?? [];
  return repository === own ? Number(number) : null;
};

export const issueOf = (
  row: IssueRow,
  waitsOn: readonly string[],
  closing: readonly number[],
  own: string,
  /** When it was last opened again, if it ever was. */
  reopenedAt?: string,
): BoardIssue => {
  const field = (name: string): string | null =>
    row.fields.find((candidate) => candidate.name === name)?.value ?? null;
  return {
    number: row.number,
    title: row.title,
    state: row.state === 'open' ? 'OPEN' : 'CLOSED',
    type: row.type,
    priority: field('Priority'),
    effort: field('Effort'),
    milestone: row.milestone,
    milestoneClosed: row.milestoneState === 'closed',
    labels: row.labels,
    assignees: row.assignees,
    waitsOn: waitsOn.length === 0 && row.openBlockers > 0 ? [UNREADABLE_BLOCKER] : waitsOn,
    parent: parentOf(row.parentUrl, own),
    closingPullRequests: closing,
    createdAt: row.createdAt,
    openedAt: reopenedAt ?? row.createdAt,
    updatedAt: row.updatedAt,
  };
};

/**
 * The open blockers as a person writes them: `#5`, or `purlay/purlay-apple#5` for another repository's. GitHub gives
 * null for one the token may not see: whether that one is open is not known, so the issue waits.
 */
export const waitsOnOf = (blockers: readonly (BlockerNode | null)[], own: string): string[] =>
  blockers.flatMap((blocker) => {
    if (blocker === null) return [UNREADABLE_BLOCKER];
    if (blocker.state !== 'OPEN') return [];
    const { nameWithOwner } = blocker.repository;
    const number = `#${String(blocker.number)}`;
    return [nameWithOwner === own ? number : `${nameWithOwner}${number}`];
  });

/** An event of an issue's history that gave it a field's value or a version, or took one off. */
export interface PlanEvent {
  readonly __typename: string;
  /** The organization's field; null for one that cannot be read, and none on an event of a milestone. */
  readonly issueField?: { readonly name?: string } | null;
}

/**
 * The fields that have or had a value. An event that cannot be read may be of any, so it counts for all it can be: an
 * issue asked about once too often is no harm.
 */
export const everSetIn = (events: readonly (PlanEvent | null)[]): Field[] => [
  ...new Set(
    events.flatMap((event): Field[] => {
      if (event === null) return ['priority', 'effort', 'milestone'];
      const { __typename, issueField } = event;
      if (__typename === 'MilestonedEvent' || __typename === 'DemilestonedEvent')
        return ['milestone'];
      if (issueField === null || issueField === undefined) return ['priority', 'effort'];
      if (issueField.name === 'Priority') return ['priority'];
      return issueField.name === 'Effort' ? ['effort'] : [];
    }),
  ),
];

/** Issue number → the pull requests that would close it. */
export const closersOf = (pulls: readonly PullNode[], own: string): Map<number, number[]> => {
  const closers = new Map<number, number[]>();
  for (const pull of pulls) {
    for (const { number, repository } of pull.closingIssuesReferences.nodes) {
      if (repository.nameWithOwner !== own) continue;
      closers.set(number, [...(closers.get(number) ?? []), pull.number]);
    }
  }
  return closers;
};

/** An issue's card as the board holds it. */
export interface Card {
  readonly item: string;
  readonly repository: string;
  readonly number: number;
  readonly closed: boolean;
  readonly status: string | null;
}

export type CardChange =
  | { readonly kind: 'add'; readonly number: number; readonly want: Stage | null }
  | { readonly kind: 'set'; readonly item: string; readonly want: Stage | 'Done' }
  | { readonly kind: 'clear'; readonly item: string };

/**
 * What to change so that the board shows the stages. An open issue the board does not hold yet is added, a
 * closed one is Done (nothing else closes a card), and one whose stage is null, an epic, shows none.
 */
export const cardChanges = (
  cards: readonly Card[],
  stages: ReadonlyMap<number, Stage | null>,
  own: string,
): CardChange[] => {
  const ours = cards.filter((card) => card.repository === own);
  const held = new Set(ours.map(({ number }) => number));
  const onTheBoard = ours.flatMap(({ item, number, closed, status }): CardChange[] => {
    const want = closed ? 'Done' : stages.get(number);
    if (want === undefined || want === status) return [];
    return [want === null ? { kind: 'clear', item } : { kind: 'set', item, want }];
  });
  const missing = [...stages].flatMap(([number, want]): CardChange[] =>
    held.has(number) ? [] : [{ kind: 'add', number, want }],
  );
  return [...onTheBoard, ...missing];
};
