/**
 * The document check after a release (D-424).
 *
 * A release deletes every changelog entry waiting in `docs/changelog/unreleased/`, and git keeps no empty directory,
 * so the tree a release pull request builds has no such directory while documents still name it. Planted on
 * the small tree of `testing/docs-tree.ts`, in which one document names the directory as the repository's do.
 */
import { afterEach, expect, test } from 'bun:test';
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { edit, run } from './check-docs-copy';
import { aTree, removeTrees } from './testing/docs-tree';

afterEach(removeTrees);

test('passes when no entry waits and git has dropped the empty directory', () => {
  const root = aTree();
  edit(
    root,
    'docs/OVERVIEW.md',
    (text) => `${text}\nAn entry waits in \`docs/changelog/unreleased/\`.\n`,
  );
  const waiting = join(root, 'docs/changelog/unreleased');
  expect(existsSync(waiting)).toBe(true);
  rmSync(waiting, { recursive: true });
  const { status, output } = run(root);
  expect({ status, output }).toEqual({
    status: 0,
    output: expect.stringContaining('[ok]') as string,
  });
});
