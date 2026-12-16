/**
 * `bun run release:leftovers`: fails a release that lands with an entry it did not gather (D-424).
 *
 * `bun run release` gathers the entries waiting in `docs/changelog/unreleased/` on main and deletes them. An entry merged
 * to main after it read them is not on the release's branch, so git sees no conflict: the release would land, its notes
 * would not list the entry, and the next release would call it new. The old single file forced a new release through
 * its conflict; this is the check that does it now. A change that moves the version is a release, and after a release
 * nothing waits; an entry that still does was merged after the release read main.
 *
 * Judged against the commit this tree was built on (HEAD's first parent, as `decisions:base` reads it), on a pull
 * request and in the merge queue. A base it cannot read fails the check rather than pass a release it did not judge.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { UNRELEASED } from './changelog';
import { builtOn, type Git, spawnGit } from './decisions';
import { readVersion } from './release-prepare';

/** What is wrong, or undefined: the base's and the change's package.json, and the entries waiting in the change. */
export const leftoverProblem = (
  basePackage: string,
  headPackage: string,
  waiting: readonly string[],
): string | undefined => {
  const version = readVersion(headPackage);
  if (readVersion(basePackage) === version || waiting.length === 0) return undefined;
  return `v${version} is a release, and ${waiting.join(', ')} still wait in ${UNRELEASED}/: an entry was merged after the release read main. Close this pull request and re-run \`bun run release\`, which gathers it.`;
};

export const main = (root = '.', git: Git = spawnGit): number => {
  const base = builtOn(git);
  const basePackage =
    base === '' || git(['fetch', '--depth=1', '--no-tags', 'origin', base]) === undefined
      ? undefined
      : git(['show', 'FETCH_HEAD:package.json']);
  if (basePackage === undefined) {
    console.error('the package.json of the commit this tree was built on could not be read');
    return 1;
  }
  const directory = join(root, UNRELEASED);
  const waiting = existsSync(directory) ? readdirSync(directory).toSorted() : [];
  const problem = leftoverProblem(
    basePackage,
    readFileSync(join(root, 'package.json'), 'utf8'),
    waiting,
  );
  if (problem !== undefined) {
    console.error(problem);
    return 1;
  }
  console.log('no entry was left behind by a release');
  return 0;
};

if (import.meta.main) process.exitCode = main();
