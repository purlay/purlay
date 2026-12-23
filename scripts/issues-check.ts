/**
 * Open issues that lack a type, a priority, an effort, a version, or one to three labels of the set, and
 * those whose version cannot be kept: they wait on an issue of a later one, or their parent is in an earlier one.
 *
 *   bun run issues:check               list them; fails when there is one
 *   bun run issues:check <number>      only that issue
 *   bun run issues:check --comment     also keep the note on each issue up to date
 *
 * `--comment` is the board workflow's: the note is one because one account writes it. With it the note
 * is the outcome, so what is missing does not fail the run.
 */
import { addComment, fetchIssues, orLater, rewriteComment, workflowComments } from './board-github';
import { misplannedIn, missingFrom } from './board-rules';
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
  // All of them for one too: whether its version can be kept is seen beside the others'.
  const all = new Map(fetchIssues().map((issue) => [issue.number, issue]));
  const open = [...all.values()]
    .filter((issue) => number === undefined || issue.number === Number(number))
    .sort((a, b) => a.number - b.number);
  if (number !== undefined && open.length === 0) {
    console.error(`there is no issue #${number} that is open`);
    process.exitCode = 1;
    return;
  }

  const notes = comment
    ? { comments: workflowComments(), add: addComment, rewrite: rewriteComment }
    : null;

  let lacking = 0;
  for (const issue of open) {
    const missing = [...missingFrom(issue), ...misplannedIn(issue, all)];
    // The number and not the title: anybody can write a title, and a runner reads commands in its log.
    if (missing.length > 0) console.log(`#${String(issue.number)} needs ${missing.join('; ')}`);
    if (missing.length > 0) lacking += 1;
    if (notes !== null) keepNote(issue, missing, notes);
  }
  console.log(`${String(lacking)} of ${String(open.length)} open issues lack something`);
  if (lacking > 0 && !comment) process.exitCode = 1;
});
