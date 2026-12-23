/**
 * `bun run labels:sync` — makes the labels on GitHub those of `issue-labels.ts` (D-474).
 *
 * One outside the set is deleted when nothing carries it, and only named otherwise. `--dry-run` says what it would do.
 */
import { createLabel, deleteLabel, fetchLabels, isLabelUsed, orLater } from './board-github';
import { ISSUE_LABELS } from './issue-labels';
import { labelRepairs } from './labels-sync-run';
import { applyRepairs, mostRepairs, say } from './repairs';

orLater(() => {
  const { repairs, inUse } = labelRepairs(fetchLabels(), ISSUE_LABELS, {
    isUsed: isLabelUsed,
    create: createLabel,
    remove: deleteLabel,
  });
  applyRepairs(repairs, {
    dryRun: process.argv.includes('--dry-run'),
    most: mostRepairs(process.env['MOST_REPAIRS']),
    say,
  });
  for (const label of inUse)
    say(`label \`${label}\` is not in scripts/issue-labels.ts and is in use: it stays`);
  if (repairs.length === 0 && inUse.length === 0) console.log('the labels are those of the set');
});
