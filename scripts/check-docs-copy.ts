/**
 * A copy of the repository for a test of the document check to plant a defect in, and the check run on it
 * (`check-docs.test.ts`, `check-docs-after-release.test.ts`).
 *
 * A copy is the whole tree, some four thousand files, so it is removed as soon as the test that made it ends
 * (`removeCopies` in an `afterEach`): left for one hook at the end, forty-five copies took 79 s to delete on a CI
 * runner and failed the hook's limit in the merge queue (#1831).
 */
import { cpSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

export const SCRIPT = resolve('scripts/check-docs.py');

const copies: string[] = [];

/**
 * Every file of the working tree git would commit: the tracked ones that are still there and the new ones it does
 * not ignore. Not only the documents: a link may point at any file, and a copy missing one would fail the check for
 * a reason no test here is about. A file deleted but not yet committed is not copied, as the check does not see it.
 * Outside a repository (the copy `bun run mutate` runs these tests in has no `.git`) it is every file but the
 * installed packages: that copy holds what git would commit already. `from` is the tree copied, the repository's root
 * when left out.
 */
export const aCopy = (from = '.'): string => {
  const root = mkdtempSync(join(tmpdir(), 'check-docs-'));
  copies.push(root);
  if (!existsSync(join(from, '.git'))) {
    cpSync(from, root, {
      recursive: true,
      filter: (source) => !source.split(/[\\/]/).includes('node_modules'),
    });
    return root;
  }
  const listed = Bun.spawnSync(['git', 'ls-files', '--cached', '--others', '--exclude-standard'], {
    cwd: from,
  });
  // In a repository, a git that fails is a fault of the run: a copy of everything would hide it.
  if (listed.exitCode !== 0) throw new Error(`git ls-files failed: ${listed.stderr.toString()}`);
  const files = listed.stdout.toString().trim().split('\n');
  for (const file of files) {
    if (existsSync(join(from, file))) cpSync(join(from, file), join(root, file));
  }
  return root;
};

/** Removes every copy made so far; an `afterEach`, so no hook ever deletes more than one test's copies. */
export const removeCopies = (): void => {
  for (const copy of copies.splice(0)) rmSync(copy, { recursive: true, force: true });
};

/** The check run on a copy: its exit status and what it printed. */
export const run = (root: string): { status: number; output: string } => {
  const result = Bun.spawnSync(['python3', SCRIPT], { cwd: root });
  return { status: result.exitCode, output: result.stdout.toString() };
};
