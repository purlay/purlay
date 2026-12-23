/**
 * `bun run labels:sync` — makes the labels on GitHub those of `issue-labels.ts` (D-474).
 *
 * One outside the set is deleted when it is certain that nothing carries it, and named in a warning otherwise.
 * `--dry-run` says what it would do.
 */
import { createLabel, deleteLabel, fetchLabels, fetchLabelUses, orLater } from './board-github';
import { ISSUE_LABELS } from './issue-labels';
import { labelRepairs } from './labels-sync-run';
import { applyRepairs, mostRepairs, say } from './repairs';

orLater(() => {
  const { repairs, stays } = labelRepairs(fetchLabels(), ISSUE_LABELS, {
    usesOf: fetchLabelUses,
    create: createLabel,
    remove: deleteLabel,
  });
  for (const line of stays) console.log(`::warning::${line}`);
  applyRepairs(repairs, {
    dryRun: process.argv.includes('--dry-run'),
    most: mostRepairs(process.env['MOST_REPAIRS']),
    say,
  });
  if (repairs.length === 0 && stays.length === 0) console.log('the labels are those of the set');
});
