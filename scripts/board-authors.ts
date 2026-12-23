/**
 * `bun run board:authors` — gives an issue nobody holds to the author of the open pull request that closes it, so work
 * started on the web is not invisible (D-474). `--dry-run` says what it would do.
 */
import { authorRepairs } from './board-authors-run';
import { assign, fetchClosingPulls, fetchUnassigned, orLater, OWN } from './board-github';
import { applyRepairs, mostRepairs, say } from './repairs';

orLater(() => {
  applyRepairs(
    authorRepairs(fetchClosingPulls(), OWN, { unassignedFrom: fetchUnassigned, assign }),
    {
      dryRun: process.argv.includes('--dry-run'),
      most: mostRepairs(process.env['MOST_REPAIRS']),
      say,
    },
  );
});
