/**
 * What to work on next, and who is already working on what: derived, not kept.
 *
 * An issue is in review when an open pull request closes it, in progress when it
 * has an assignee, in the backlog while an issue it is blocked by is open, and
 * ready otherwise. `bun run claim <number>` takes one. The rules are
 * `board-rules.ts`; the GitHub calls are `board-github.ts`.
 *
 *   bun run queue            print the queue
 *   bun run queue --apply    also write Status back to the project board
 *
 * In a workflow `--apply` does not print it: anybody can write a title, and a
 * runner reads commands in its log.
 */
import { fetchIssues, orLater, writeStages } from './board-github';
import { render, stagesFor } from './queue-render';

const apply = process.argv.includes('--apply');
orLater(() => {
  const issues = fetchIssues();
  if (!apply || process.env['GITHUB_ACTIONS'] !== 'true') console.log(render(issues, new Date()));
  console.log(
    apply
      ? `board updated: ${String(writeStages(stagesFor(issues)))} items`
      : '(--apply also writes Status back to the board)',
  );
});
