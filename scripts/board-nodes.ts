/**
 * What GitHub's answers mean for this repository's issues, as pure functions.
 *
 * The board, a "blocked by" link and a pull request can each name an issue of another of the organization's
 * repositories, and issue numbers repeat between them. So a number counts only with its repository.
 */
import type { Stage } from './board-rules';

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

/**
 * The open blockers as a person writes them: `#5`, or `purlay/purlay-apple#5` for another repository's. GitHub gives
 * null for one the token may not see: whether that one is open is not known, so the issue waits.
 */
export const waitsOnOf = (blockers: readonly (BlockerNode | null)[], own: string): string[] =>
  blockers.flatMap((blocker) => {
    if (blocker === null) return ['a blocker that cannot be read'];
    if (blocker.state !== 'OPEN') return [];
    const { nameWithOwner } = blocker.repository;
    const number = `#${String(blocker.number)}`;
    return [nameWithOwner === own ? number : `${nameWithOwner}${number}`];
  });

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
  | { readonly kind: 'add'; readonly number: number; readonly want: Stage }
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
    want === null || held.has(number) ? [] : [{ kind: 'add', number, want }],
  );
  return [...onTheBoard, ...missing];
};
