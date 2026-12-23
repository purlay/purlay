/**
 * `bun run board:authors` — gives an issue nobody holds to the author of the open pull request that closes it, so work
 * started on the web is not invisible (D-474). `--dry-run` says what it would do.
 */
import { authorRepairs } from './board-authors-run';
import {
  assign,
  fetchClosingPulls,
  fetchUnassigned,
  isFree,
  mayHold,
  orLater,
} from './board-github';
import { OWN } from './repository';
import { applyRepairs, mostRepairs, say } from './repairs';

orLater(() => {
  const { repairs, cannot } = authorRepairs(fetchClosingPulls(), OWN, {
    unassignedFrom: fetchUnassigned,
    mayHold,
    isFree,
    assign,
  });
  for (const line of cannot) console.log(line);
  applyRepairs(repairs, {
    dryRun: process.argv.includes('--dry-run'),
    most: mostRepairs(process.env['MOST_REPAIRS']),
    say,
    // Each one made leaves the list, so many old pull requests are done in a few runs and stop no new one.
    leaveRest: true,
  });
});
