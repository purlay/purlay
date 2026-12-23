/**
 * `bun run release:milestone` — closes the milestone of a version that is out (D-474).
 *
 * One with an open issue stays open and is named: the release is published either way, and which
 * version the work moves to is a person's decision. `--dry-run` only says what it would close.
 */
import { closeMilestone, fetchOpenMilestones, fetchReleasedTags } from './board-github';
import { finishedBy } from './release-milestone-run';

const dryRun = process.argv.includes('--dry-run');
const { close, unfinished } = finishedBy(fetchReleasedTags(), fetchOpenMilestones());

for (const { number, title } of close) {
  if (!dryRun) closeMilestone(number);
  console.log(`${title}: ${dryRun ? 'would be closed' : 'closed'}, nothing is open in it`);
}
for (const { title, openIssues } of unfinished) {
  // `::warning::` puts it on the run's page; anywhere else it is a line like the others.
  console.log(
    `::warning::${title} is released and its milestone stays open: ${String(openIssues)} open issue(s). Move them to a later version, or close them.`,
  );
}
if (close.length === 0 && unfinished.length === 0)
  console.log('no released version has an open milestone');
