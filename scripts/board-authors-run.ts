/**
 * Which issue goes to the author of the pull request that closes it (D-474), over ports. `board-authors.ts` wires the
 * real ones. Every open pull request is looked at each time, so a run that gave way to a newer one loses nothing (#2368).
 */
import type { Repair } from './repairs';

export interface ClosingPull {
  readonly number: number;
  /** Null for an account that is gone. */
  readonly author: string | null;
  readonly isBot: boolean;
  readonly fromFork: boolean;
  readonly createdAt: string;
  readonly closes: readonly {
    readonly number: number;
    readonly repository: string;
    readonly open: boolean;
    readonly held: boolean;
  }[];
}

export interface Unassigned {
  readonly login: string;
  readonly at: string;
}

interface AuthorPorts {
  /** Who was taken off the issue, and when. Asked only of an issue nobody holds. */
  readonly unassignedFrom: (issue: number) => readonly Unassigned[];
  readonly assign: (issue: number, login: string) => void;
}

export const authorRepairs = (
  pulls: readonly ClosingPull[],
  own: string,
  ports: AuthorPorts,
): Repair[] => {
  const taker = new Map<number, { readonly login: string; readonly pull: ClosingPull }>();
  for (const pull of [...pulls].sort((a, b) => a.number - b.number)) {
    if (pull.author === null || pull.isBot || pull.fromFork) continue;
    for (const { number, repository, open, held } of pull.closes) {
      if (repository === own && open && !held && !taker.has(number))
        taker.set(number, { login: pull.author, pull });
    }
  }
  return [...taker]
    .filter(
      ([issue, { login, pull }]) =>
        !ports
          .unassignedFrom(issue)
          .some(
            (taken) => taken.login === login && Date.parse(taken.at) > Date.parse(pull.createdAt),
          ),
    )
    .map(([issue, { login, pull }]) => ({
      what: `#${String(issue)} goes to the author of #${String(pull.number)}, which closes it`,
      run: (): void => {
        ports.assign(issue, login);
      },
    }));
};
