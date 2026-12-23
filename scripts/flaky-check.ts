/**
 * `bun run flaky:check` — the known flaky tests whose working day is over while nobody looks after them (D-46). The
 * board workflow runs it once a day with `--comment`, which also says it once on each issue.
 *
 * What it finds does not fail it: a job that is red every day is soon read by nobody. That it could not look does.
 */
import {
  addComment,
  fetchIssues,
  fetchOpenIssueCount,
  fetchWorkflowComments,
} from './board-github';
import { deadlineRepairs, everyOpenIssue, isPastItsDay } from './flaky';
import { applyRepairs, mostRepairs, say } from './repairs';

const comment = process.argv.includes('--comment');
if (comment && process.env['GITHUB_ACTIONS'] !== 'true') {
  console.error('--comment is the board workflow’s: gh workflow run board.yml');
  process.exit(2);
}

const now = new Date();
const overdue = everyOpenIssue({ count: fetchOpenIssueCount, issues: fetchIssues }).filter(
  (issue) => isPastItsDay(issue, now),
);
if (overdue.length === 0) console.log('no flaky test is past its day without an owner');
else {
  // Numbers only: anybody can write a title, and a runner reads commands in its log.
  const numbers = overdue.map(({ number }) => `#${String(number)}`).join(', ');
  console.log(
    `${comment ? '::warning::' : ''}past their working day, and nobody looks after them: ${numbers}`,
  );
}
if (comment) {
  const notes = deadlineRepairs(overdue, { comments: fetchWorkflowComments, add: addComment });
  const most = mostRepairs(process.env['MOST_REPAIRS']);
  applyRepairs(notes, { dryRun: false, most, say, leaveRest: true });
}
