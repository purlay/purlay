/**
 * Opens an issue for a workflow, complete: a task in the version under way, with a priority, an effort and
 * its labels (D-474).
 *
 *   bun run scripts/file-issue.ts <title> <body file> <priority> <effort> <label>...
 *
 * It imports nothing but this folder's scripts and Bun, so a workflow needs no install to run it.
 */
import { readFileSync } from 'node:fs';
import {
  completeIssue,
  createIssue,
  currentVersion,
  openMilestones,
  type Gh,
} from './file-issue-run';

const gh: Gh = (...args) => {
  const { exitCode, stdout, stderr } = Bun.spawnSync(['gh', ...args], {
    stdout: 'pipe',
    stderr: 'pipe',
  });
  if (exitCode !== 0) throw new Error(`gh ${args.join(' ')} failed: ${stderr.toString()}`);
  return stdout.toString();
};

const [title, bodyFile, Priority, Effort, ...labels] = process.argv.slice(2);
if (
  title === undefined ||
  bodyFile === undefined ||
  Priority === undefined ||
  Effort === undefined ||
  labels.length === 0
) {
  console.error(
    'usage: bun run scripts/file-issue.ts <title> <body file> <priority> <effort> <label>...',
  );
  process.exit(2);
}

const number = createIssue(gh, {
  title,
  milestone: currentVersion(openMilestones(gh)),
  labels,
  body: readFileSync(bodyFile, 'utf8'),
});
completeIssue(gh, number, { Priority, Effort });
console.log(`opened #${number}`);
