/**
 * The copy a document-check test plants its defect in (`scripts/check-docs-copy.ts`).
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { aCopy, removeCopies } from './check-docs-copy';

const sources: string[] = [];
afterEach(() => {
  removeCopies();
  for (const source of sources.splice(0)) rmSync(source, { recursive: true, force: true });
});

/** A tree like the one `bun run mutate` copies: no `.git`, installed packages at the top and in a workspace. */
const treeWithoutGit = (): string => {
  const source = mkdtempSync(join(tmpdir(), 'check-docs-copy-source-'));
  sources.push(source);
  mkdirSync(join(source, 'docs/changelog'), { recursive: true });
  mkdirSync(join(source, 'node_modules/left-pad'), { recursive: true });
  mkdirSync(join(source, 'packages/db/node_modules/kysely'), { recursive: true });
  writeFileSync(join(source, 'docs/changelog/changes.md'), '# Changelog\n');
  writeFileSync(join(source, '.env.test'), 'A=1\n');
  writeFileSync(join(source, 'node_modules/left-pad/index.js'), '');
  writeFileSync(join(source, 'packages/db/node_modules/kysely/index.js'), '');
  return source;
};

describe('outside a repository', () => {
  test('copies every file but the installed packages, wherever they are', () => {
    const copy = aCopy(treeWithoutGit());
    expect(readFileSync(join(copy, 'docs/changelog/changes.md'), 'utf8')).toBe('# Changelog\n');
    expect(existsSync(join(copy, '.env.test'))).toBe(true);
    expect(existsSync(join(copy, 'node_modules'))).toBe(false);
    expect(existsSync(join(copy, 'packages/db/node_modules'))).toBe(false);
  });
});

test('a copy is gone once its test removes the copies', () => {
  const copy = aCopy(treeWithoutGit());
  removeCopies();
  expect(existsSync(copy)).toBe(false);
});
