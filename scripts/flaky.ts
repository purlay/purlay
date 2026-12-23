/**
 * The deadline of a known flaky test (D-46), as pure rules: which open issues are of one, when their working day is
 * over, and which of them stop a release. Callers pass `now`; `board-github.ts` reads the issues.
 */
import type { BoardIssue } from './board-rules';
import type { NotePorts } from './issues-check-run';
import type { Repair } from './repairs';

/** "A test goes red only when the code is wrong": every known flaky test is a Bug under it. */
const FLAKY_EPIC = 2313;

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const RELEASE_LIMIT_DAYS = 7;

export const isFlakyTest = (issue: BoardIssue): boolean =>
  issue.state === 'OPEN' && issue.type === 'Bug' && issue.parent === FLAKY_EPIC;

const isWeekend = (at: Date): boolean => [0, 6].includes(at.getUTCDay());

const nextMidnight = (at: Date): Date =>
  new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate() + 1));

/**
 * Twenty-four hours after it was opened, by UTC; the hours of a Saturday and a Sunday are not counted. A public holiday's
 * are.
 */
export const dayOver = (openedAt: string): Date => {
  let at = new Date(openedAt);
  // An invalid date is later than nothing, and the test would never be due.
  if (Number.isNaN(at.getTime())) throw new Error(`'${openedAt}' is no time an issue was opened`);
  for (let left = DAY_MS; left > 0;) {
    const midnight = nextMidnight(at);
    if (isWeekend(at)) {
      at = midnight;
      continue;
    }
    const step = Math.min(left, midnight.getTime() - at.getTime());
    at = new Date(at.getTime() + step);
    left -= step;
  }
  return at;
};

/** Somebody holds it, or a pull request that closes it is open. */
const isLookedAfter = (issue: BoardIssue): boolean =>
  issue.assignees.length > 0 || issue.closingPullRequests.length > 0;

/** A flaky test whose working day is over while nobody looks after it. */
export const isPastItsDay = (issue: BoardIssue, now: Date): boolean =>
  isFlakyTest(issue) && !isLookedAfter(issue) && now > dayOver(issue.openedAt);

/** The flaky tests a release does not go out with: known for more than seven days, whoever holds them. */
export const holdingTheRelease = (issues: readonly BoardIssue[], now: Date): BoardIssue[] =>
  issues
    .filter(
      (issue) =>
        isFlakyTest(issue) &&
        now.getTime() - Date.parse(issue.openedAt) > RELEASE_LIMIT_DAYS * DAY_MS,
    )
    .sort((a, b) => a.number - b.number);

interface OpenIssuePorts {
  /** How many issues GitHub itself says are open. */
  readonly count: () => number;
  readonly issues: () => readonly BoardIssue[];
}

/** What shows that the list is not all there is, or that it leaves out what tells a flaky test. */
const lackOf = (count: number, issues: readonly BoardIssue[]): string | null => {
  if (issues.length !== count)
    return `GitHub counts ${String(count)} open issues and lists ${String(issues.length)}`;
  const told =
    issues.some(({ type }) => type !== null) && issues.some(({ parent }) => parent !== null);
  return issues.length === 0 || told ? null : 'no open issue has a type or none a parent';
};

/**
 * Every open issue, or an error: a flaky test missing from the list would look like none. Read once more when something
 * is amiss, because an issue may be opened or closed between the count and the list.
 */
export const everyOpenIssue = ({ count, issues }: OpenIssuePorts): readonly BoardIssue[] => {
  const read = (): { readonly list: readonly BoardIssue[]; readonly lack: string | null } => {
    const counted = count();
    const list = issues();
    return { list, lack: lackOf(counted, list) };
  };
  const first = read();
  const { list, lack } = first.lack === null ? first : read();
  if (lack !== null) throw new Error(`the open issues could not be read whole: ${lack}`);
  return list;
};

/**
 * What tells the note from our other comments, and from the note of an earlier opening. It starts the comment, so a quote
 * of it does not match.
 */
const markOf = (issue: BoardIssue): string =>
  `<!-- flaky:check ${dayOver(issue.openedAt).toISOString()} -->`;

const noteFor = (issue: BoardIssue): string =>
  [
    markOf(issue),
    `This flaky test is past its working day (${dayOver(issue.openedAt).toISOString().slice(0, 16).replace('T', ' ')} UTC) and nobody looks after it.`,
    '',
    `Take it with \`bun run claim ${String(issue.number)}\` and remove the cause: no longer time limit, no retry. If the test is not worth that, a pull request deletes it and says what is no longer tested.`,
    '',
    `A release is refused while it is open and older than ${String(RELEASE_LIMIT_DAYS)} days (D-46).`,
  ].join('\n');

/**
 * The note on each of them that has none since it was last opened, each a repair (`repairs.ts`). A second would tell
 * nobody anything new.
 */
export const deadlineRepairs = (
  overdue: readonly BoardIssue[],
  ports: Pick<NotePorts, 'comments' | 'add'>,
): Repair[] =>
  overdue
    .filter(
      (issue) => !ports.comments(issue.number).some(({ body }) => body.startsWith(markOf(issue))),
    )
    .map((issue) => ({
      what: `#${String(issue.number)} is told that its working day is over`,
      run: (): boolean => {
        ports.add(issue.number, noteFor(issue));
        return true;
      },
    }));
