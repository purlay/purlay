/**
 * The document check after a release (D-424).
 *
 * A release deletes every changelog entry waiting in `docs/changelog/unreleased/`, and git keeps no empty directory,
 * so the tree a release pull request builds has no such directory while documents still name it. Apart from
 * `check-docs.test.ts`, whose forty-odd copies of the tree a mutation of this one rule need not pay for.
 */
import { afterEach, expect, setDefaultTimeout, test } from 'bun:test';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { aCopy, removeCopies, run } from './check-docs-copy';

// One copy of the tree and one run of the check: a few seconds, several under the load of the full suite.
setDefaultTimeout(60_000);

afterEach(removeCopies);

test('passes when no entry waits and git has dropped the empty directory', () => {
  const root = aCopy();
  rmSync(join(root, 'docs/changelog/unreleased'), { recursive: true, force: true });
  const { status, output } = run(root);
  expect({ status, output }).toEqual({
    status: 0,
    output: expect.stringContaining('[ok]') as string,
  });
});
