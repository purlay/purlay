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

/** Twenty-four hours after it was opened, by UTC; the hours of a Saturday and a Sunday are not counted. */
export const dayOver = (createdAt: string): Date => {
  let at = new Date(createdAt);
  // An invalid date is later than nothing, and the test would never be due.
  if (Number.isNaN(at.getTime())) throw new Error(`'${createdAt}' is no time an issue was opened`);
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
  isFlakyTest(issue) && !isLookedAfter(issue) && now > dayOver(issue.createdAt);

/** The flaky tests a release does not go out with: known for more than seven days, whoever holds them. */
export const holdingTheRelease = (issues: readonly BoardIssue[], now: Date): BoardIssue[] =>
  issues
    .filter(
      (issue) =>
        isFlakyTest(issue) &&
        now.getTime() - Date.parse(issue.createdAt) > RELEASE_LIMIT_DAYS * DAY_MS,
    )
    .sort((a, b) => a.number - b.number);

/** What tells the note from our other comments. It starts the comment, so a quote of it does not match. */
export const DEADLINE_MARK = '<!-- flaky:check -->';

const noteFor = (issue: BoardIssue): string =>
  [
    DEADLINE_MARK,
    `This flaky test is past its working day (${dayOver(issue.createdAt).toISOString().slice(0, 16).replace('T', ' ')} UTC) and nobody looks after it.`,
    '',
    `Take it with \`bun run claim ${String(issue.number)}\` and remove the cause: no longer time limit, no retry. If the test is not worth that, a pull request deletes it and says what is no longer tested.`,
    '',
    `A release is refused while it is open and older than ${String(RELEASE_LIMIT_DAYS)} days (D-46).`,
  ].join('\n');

/** The note on each of them that has none yet, each a repair (`repairs.ts`). A second would tell nobody anything new. */
export const deadlineRepairs = (
  overdue: readonly BoardIssue[],
  ports: Pick<NotePorts, 'comments' | 'add'>,
): Repair[] =>
  overdue
    .filter(
      ({ number }) => !ports.comments(number).some(({ body }) => body.startsWith(DEADLINE_MARK)),
    )
    .map((issue) => ({
      what: `#${String(issue.number)} is told that its working day is over`,
      run: (): boolean => {
        ports.add(issue.number, noteFor(issue));
        return true;
      },
    }));
