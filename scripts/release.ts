/**
 * `bun run release -- [patch|minor|major|x.y.z] [--dry-run] [--despite-flaky "<why>"]`: opens the pull request that releases a
 * version (D-185); left out, it is a patch (D-263). What it does, and its tests, are `scripts/release-prepare.ts`; this only starts it.
 */
import { join } from 'node:path';
import { fetchIssues, fetchOpenIssueCount } from './board-github';
import { everyOpenIssue } from './flaky';
import { cli, spawnIn } from './release-prepare';

const root = join(import.meta.dir, '..');
process.exit(
  cli(process.argv.slice(2), {
    root,
    exec: spawnIn(root),
    now: new Date(),
    openIssues: () => everyOpenIssue({ count: fetchOpenIssueCount, issues: fetchIssues }),
    out: console.log,
    err: console.error,
  }),
);
