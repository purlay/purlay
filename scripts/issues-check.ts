/**
 * Open issues that lack a type, a priority, an effort, a version, or one to three labels of the set, and
 * those whose version cannot be kept: they wait on an issue of a later one, or their parent is in an earlier one.
 *
 *   bun run issues:check               list them; fails when there is one
 *   bun run issues:check <number>      only that issue
 *   bun run issues:check --dry-run     list them, and say which would be given a default
 *   bun run issues:check --comment     give the defaults, and keep the note on each issue up to date
 *
 * `--comment` is the board workflow's: the note is one because one account writes it. With it the note
 * is the outcome, so what is missing does not fail the run.
 */
import {
  addComment,
  fetchIssue,
  fetchIssues,
  fetchMilestones,
  fetchOpenIssueCount,
  giveDefaults,
  orLater,
  rewriteComment,
  workflowComments,
} from './board-github';
import { misplannedIn, missingFrom, type BoardIssue } from './board-rules';
import { defaultRepairs, keepNote, type DefaultPorts } from './issues-check-run';
import { applyRepairs, mostRepairs, say } from './repairs';

const [asked, ...rest] = process.argv.slice(2);
const comment = asked === '--comment';
const dryRun = asked === '--dry-run';
const number = asked === undefined || comment || dryRun ? undefined : asked;
if (rest.length > 0 || (number !== undefined && !/^[1-9]\d*$/.test(number))) {
  console.error('usage: bun run issues:check [<issue number> | --dry-run | --comment]');
  process.exit(2);
}
if (comment && process.env['GITHUB_ACTIONS'] !== 'true') {
  console.error('--comment is for the board workflow: a note of yours is one it would not keep up');
  process.exit(2);
}

orLater(() => {
  // Counted first: an issue closed in between is one too few, which a later run settles; a list cut short is too.
  const count = comment || dryRun ? fetchOpenIssueCount() : 0;
  // All of them for one too: whether its version can be kept is seen beside the others'.
  const all = new Map(fetchIssues().map((issue) => [issue.number, issue]));
  if (all.size < count) {
    throw new Error(
      `${String(count)} issues are open and ${String(all.size)} could be read: nothing is written`,
    );
  }
  const open = [...all.values()]
    .filter((issue) => number === undefined || issue.number === Number(number))
    .sort((a, b) => a.number - b.number);
  if (number !== undefined && open.length === 0) {
    console.error(`there is no issue #${number} that is open`);
    process.exitCode = 1;
    return;
  }

  const needs = (issue: BoardIssue): string[] => [
    ...missingFrom(issue),
    ...misplannedIn(issue, all),
  ];

  let lacking = 0;
  for (const issue of open) {
    const missing = needs(issue);
    if (missing.length === 0) continue;
    lacking += 1;
    // The number and not the title: anybody can write a title, and a runner reads commands in its log.
    console.log(`#${String(issue.number)} needs ${missing.join('; ')}`);
  }
  console.log(`${String(lacking)} of ${String(open.length)} open issues lack something`);

  if (!comment && !dryRun) {
    if (lacking > 0) process.exitCode = 1;
    return;
  }
  const ports: DefaultPorts = {
    comments: workflowComments(),
    add: addComment,
    rewrite: rewriteComment,
    fresh: fetchIssue,
    give: giveDefaults,
    needs,
  };
  const versions = fetchMilestones()
    .filter(({ closed }) => !closed)
    .map(({ title }) => title);
  const repairs = defaultRepairs(open, { all, versions, now: new Date() }, ports);
  // The others first, so that too many defaults keep no other issue's note waiting.
  const given = new Set(repairs.map(({ issue }) => issue));
  if (comment)
    for (const issue of open) if (!given.has(issue.number)) keepNote(issue, needs(issue), ports);
  applyRepairs(repairs, { dryRun, most: mostRepairs(process.env['MOST_REPAIRS']), say });
});
