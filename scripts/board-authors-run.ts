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
  /** Whether GitHub lets this person hold an issue here: one who left the organization cannot. */
  readonly mayHold: (login: string) => boolean;
  /** Whether the issue is open and nobody holds it, read again right before the write. */
  readonly isFree: (issue: number) => boolean;
  readonly assign: (issue: number, login: string) => void;
}

interface Taker {
  readonly login: string;
  readonly pull: ClosingPull;
}

/** The newest pull request first: past the limit, it is the old ones that wait for the next run. */
export const authorRepairs = (
  pulls: readonly ClosingPull[],
  own: string,
  ports: AuthorPorts,
): { readonly repairs: readonly Repair[]; readonly cannot: readonly string[] } => {
  const takers = new Map<number, Taker>();
  for (const pull of [...pulls].sort((a, b) => a.number - b.number)) {
    if (pull.author === null || pull.isBot || pull.fromFork) continue;
    for (const { number, repository, open, held } of pull.closes) {
      if (repository === own && open && !held && !takers.has(number))
        takers.set(number, { login: pull.author, pull });
    }
  }
  const wasTakenOff = (issue: number, { login, pull }: Taker): boolean =>
    ports
      .unassignedFrom(issue)
      .some((taken) => taken.login === login && Date.parse(taken.at) > Date.parse(pull.createdAt));

  const known = new Map<string, boolean>();
  const mayHold = (login: string): boolean => {
    const may = known.get(login) ?? ports.mayHold(login);
    known.set(login, may);
    return may;
  };
  const waiting = [...takers]
    .filter(([issue, taker]) => !wasTakenOff(issue, taker))
    .sort(([, a], [, b]) => b.pull.number - a.pull.number);
  return {
    cannot: waiting
      .filter(([, { login }]) => !mayHold(login))
      .map(
        ([issue, { pull }]) =>
          `#${String(issue)} stays with nobody: GitHub lets the author of #${String(pull.number)} hold no issue here`,
      ),
    repairs: waiting
      .filter(([, { login }]) => mayHold(login))
      .map(([issue, taker]) => ({
        what: `#${String(issue)} goes to the author of #${String(taker.pull.number)}, which closes it`,
        run: (): boolean => {
          if (!ports.isFree(issue) || wasTakenOff(issue, taker)) return false;
          ports.assign(issue, taker.login);
          return true;
        },
      })),
  };
};
