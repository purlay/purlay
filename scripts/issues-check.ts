/**
 * Open issues that lack a type, a priority, an effort, a version, or one to three labels of the set.
 *
 *   bun run issues:check               list them; fails when there is one
 *   bun run issues:check <number>      only that issue
 *   bun run issues:check --comment     also keep the note on each issue up to date
 *
 * `--comment` is the board workflow's: the note is one because one account writes it. With it the note
 * is the outcome, so what is missing does not fail the run.
 */
import {
  addComment,
  fetchIssue,
  fetchIssues,
  orLater,
  rewriteComment,
  workflowComments,
} from './board-github';
import { missingFrom } from './board-rules';
import { keepNote } from './issues-check-run';

const args = process.argv.slice(2);
const comment = args.includes('--comment');
const rest = args.filter((arg) => arg !== '--comment');
const [number] = rest;
if (rest.length > (comment ? 0 : 1) || (number !== undefined && !/^[1-9]\d*$/.test(number))) {
  console.error('usage: bun run issues:check [<issue number> | --comment]');
  process.exit(2);
}
if (comment && process.env['GITHUB_ACTIONS'] !== 'true') {
  console.error('--comment is for the board workflow: a note of yours is one it would not keep up');
  process.exit(2);
}

orLater(() => {
  const issues = number === undefined ? fetchIssues() : [fetchIssue(Number(number))];
  const open = issues.filter((issue) => issue.state === 'OPEN').sort((a, b) => a.number - b.number);

  const notes = comment
    ? { comments: workflowComments(), add: addComment, rewrite: rewriteComment }
    : null;

  let lacking = 0;
  for (const issue of open) {
    const missing = missingFrom(issue);
    // The number and not the title: anybody can write a title, and a runner reads commands in its log.
    if (missing.length > 0) console.log(`#${String(issue.number)} needs ${missing.join('; ')}`);
    if (missing.length > 0) lacking += 1;
    if (notes !== null) keepNote(issue, notes);
  }
  console.log(`${String(lacking)} of ${String(open.length)} open issues lack something`);
  if (lacking > 0 && !comment) process.exitCode = 1;
});
