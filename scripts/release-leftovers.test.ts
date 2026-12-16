/**
 * A release that lands with an entry it did not gather (`scripts/release-leftovers.ts`, D-424).
 *
 * `bun run release` reads the entries waiting on main and deletes those. One merged after it read them is not on the
 * release's branch, so the two never conflict: the release lands, its notes do not list the entry, and the next release
 * calls it new. This is the check that stops that release in CI instead, judged on what the tree was built on.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Git } from './decisions';
import { leftoverProblem, main } from './release-leftovers';

const PACKAGE = (version: string): string =>
  `{\n  "name": "purlay",\n  "version": "${version}",\n  "private": true\n}\n`;

describe('what is a leftover', () => {
  test('an entry still waiting in a change that moves the version: the release did not gather it', () => {
    expect(leftoverProblem(PACKAGE('0.13.0'), PACKAGE('0.13.1'), ['fix-late.md'])).toContain(
      're-run `bun run release`',
    );
    expect(leftoverProblem(PACKAGE('0.13.0'), PACKAGE('0.13.1'), ['fix-late.md'])).toContain(
      'fix-late.md',
    );
  });

  test('nothing waiting, or a change that leaves the version alone, is fine', () => {
    expect(leftoverProblem(PACKAGE('0.13.0'), PACKAGE('0.13.1'), [])).toBeUndefined();
    expect(leftoverProblem(PACKAGE('0.13.1'), PACKAGE('0.13.1'), ['feat-a.md'])).toBeUndefined();
  });
});

const sandboxes: string[] = [];
afterAll(() => {
  for (const sandbox of sandboxes) rmSync(sandbox, { recursive: true, force: true });
});

const BASE = 'a'.repeat(40);

/** A checkout of the change, and a git that answers as the base would. */
const place = (
  version: string,
  waiting: readonly string[],
  answers: Record<string, string | undefined> = {},
): { root: string; git: Git; calls: string[] } => {
  const root = mkdtempSync(join(tmpdir(), 'release-leftovers-'));
  sandboxes.push(root);
  writeFileSync(join(root, 'package.json'), PACKAGE(version));
  if (waiting.length > 0) mkdirSync(join(root, 'docs/changelog/unreleased'), { recursive: true });
  for (const name of waiting)
    writeFileSync(join(root, 'docs/changelog/unreleased', name), '### Fixed\n');
  const calls: string[] = [];
  const known: Record<string, string | undefined> = {
    'cat-file -p HEAD': `tree x\nparent ${BASE}\nparent ${'b'.repeat(40)}\n`,
    // CI's checkout is one commit deep.
    'rev-parse --is-shallow-repository': 'true\n',
    [`fetch --depth=1 --no-tags origin ${BASE}`]: '',
    'show FETCH_HEAD:package.json': PACKAGE('0.13.0'),
    ...answers,
  };
  const git: Git = (args) => {
    const line = args.join(' ');
    calls.push(line);
    return known[line];
  };
  return { root, git, calls };
};

describe('the command', () => {
  test('fails on a release that left an entry behind, read against the first parent', () => {
    const { root, git, calls } = place('0.13.1', ['fix-late.md']);
    expect(main(root, git)).toBe(1);
    expect(calls).toContain(`fetch --depth=1 --no-tags origin ${BASE}`);
  });

  test('passes a release that gathered everything, and a change that is not a release', () => {
    const gathered = place('0.13.1', []);
    expect(main(gathered.root, gathered.git)).toBe(0);
    const change = place('0.13.0', ['feat-a.md']);
    expect(main(change.root, change.git)).toBe(0);
  });

  test('fails when it cannot read the base, rather than pass a release it did not judge', () => {
    const noParent = place('0.13.1', [], { 'cat-file -p HEAD': 'tree x\n' });
    expect(main(noParent.root, noParent.git)).toBe(1);
    const noFetch = place('0.13.1', [], {
      [`fetch --depth=1 --no-tags origin ${BASE}`]: undefined,
    });
    expect(main(noFetch.root, noFetch.git)).toBe(1);
    const unsure = place('0.13.1', [], { 'rev-parse --is-shallow-repository': undefined });
    expect(main(unsure.root, unsure.git)).toBe(1);
    expect(unsure.calls.some((call) => call.startsWith('fetch'))).toBe(false);
  });

  test('fetches the base with no depth in a full clone, which `--depth=1` would make shallow (#1846)', () => {
    const { root, git, calls } = place('0.13.1', [], {
      'rev-parse --is-shallow-repository': 'false\n',
      [`fetch --no-tags origin ${BASE}`]: '',
    });
    expect(main(root, git)).toBe(0);
    expect(calls).toContain(`fetch --no-tags origin ${BASE}`);
    expect(calls.some((call) => call.includes('--depth'))).toBe(false);
  });

  test('is what `bun run release:leftovers` runs', () => {
    const { scripts } = JSON.parse(
      readFileSync(join(import.meta.dir, '../package.json'), 'utf8'),
    ) as { scripts: Record<string, string> };
    expect(scripts['release:leftovers']).toBe('bun run scripts/release-leftovers.ts');
  });
});
