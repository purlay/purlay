/**
 * `bun run release:milestone` — what is still open in a version that is out goes to the next version, and the
 * milestone is closed (D-474). `--dry-run` says what it would do, by the same steps.
 *
 * The writing is the board workflow's: it finds its own comment again by who wrote it. By hand, start that workflow.
 */
import {
  addComment,
  closeMilestone,
  fetchMilestoneIssues,
  fetchMilestoneOf,
  fetchMilestones,
  fetchReleasedTags,
  fetchWorkflowComments,
  orLater,
  rewriteComment,
  setMilestone,
} from './board-github';
import { finishedBy, handOver, type HandoverPorts } from './release-milestone-run';
import { say } from './repairs';

const dryRun = process.argv.includes('--dry-run');
if (!dryRun && process.env['GITHUB_ACTIONS'] !== 'true') {
  console.error('use --dry-run, or start the board workflow: gh workflow run board.yml');
  process.exit(2);
}

/** `text` on the run's page as well as in its log. */
const warn = (text: string): void => {
  console.log(`::warning::${text}`);
};

const nothing = (): void => undefined;
const ports: HandoverPorts = {
  issuesIn: fetchMilestoneIssues,
  milestoneOf: fetchMilestoneOf,
  comments: fetchWorkflowComments,
  move: dryRun ? nothing : setMilestone,
  add: dryRun ? nothing : addComment,
  rewrite: dryRun ? nothing : rewriteComment,
};

orLater(() => {
  const released = fetchReleasedTags();
  const before = fetchMilestones();
  const { unfinished } = finishedBy(released, before);
  const later = before.filter(({ title, closed }) => !closed && !released.includes(title));

  for (const milestone of unfinished) {
    const { to, moved } = handOver(milestone, later, ports);
    if (to === undefined) {
      warn(
        `${milestone.title} is out with ${String(milestone.openIssues)} open issue(s), and has no open milestone of a later version that is no patch, or no closed release issue: move them by hand.`,
      );
    }
    for (const issue of moved)
      say(`#${String(issue)}: ${dryRun ? 'would go' : 'went'} to ${to ?? ''}`);
  }

  // Counted again, so a milestone is closed only when GitHub itself says nothing is open in it.
  const { close } = finishedBy(released, unfinished.length === 0 ? before : fetchMilestones());
  for (const { number, title } of close) {
    if (!dryRun) closeMilestone(number);
    say(`${title}: ${dryRun ? 'would be closed' : 'closed'}, nothing is open in it`);
  }
  if (close.length === 0 && unfinished.length === 0)
    console.log('no released version has an open milestone or an open issue');
});
