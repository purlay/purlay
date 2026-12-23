/**
 * Actual ESLint proves that partitioning keeps source coverage and cannot hide a failure.
 *
 * What a group holds is asked of ESLint in this process. The command itself, which starts a process a group, is run on trees
 * of one or two groups: six processes a test, each loading ESLint anew, passed the limit on a slow runner (#2119).
 */
import { afterEach, expect, test } from 'bun:test';
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  rmSync,
  realpathSync,
  readFileSync,
  symlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { ESLint } from 'eslint';
import { lintGroups, runLint, lintMain } from './lint-runner';

const roots: string[] = [];
const eslint = resolve(import.meta.dirname, '../node_modules/.bin/eslint');
const sources = [
  'apps/api/src/nested/file.js',
  'apps/new-workspace/untracked.js',
  'packages/new-package/file.js',
  'scripts/nested/file.js',
  'standalone.js',
] as const;

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const CLEAN = 'export const value = 1;\n';
const CONFIG = {
  'eslint.config.mjs':
    "export default [{ rules: { 'no-debugger': 'error', 'no-var': 'error' } }];\n",
};

const tree = (files: Readonly<Record<string, string>>): string => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'purlay-lint-')));
  roots.push(root);
  for (const [name, content] of Object.entries(files)) {
    const path = join(root, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  }
  return root;
};

const fixture = (): string =>
  tree({
    ...Object.fromEntries(sources.map((source) => [source, CLEAN])),
    ...CONFIG,
    'node_modules/ignored.js': 'debugger;\n',
    '.git/ignored.js': 'debugger;\n',
    'docs/readme.md': '# Not JavaScript\n',
  });

const WORKSPACES = ['apps/*', 'packages/*'];
/** What `runLint` gives every group, and `eslintIn` is told as options: a group with no source in it is no failure. */
const QUIET = ['--no-error-on-unmatched-pattern', '--no-warn-ignored'];

/** ESLint on every group of a tree, ready to be asked for by `runLint`: the files it linted, and the status it ends with. */
const eslintIn = async (
  root: string,
): Promise<{
  groups: ReturnType<typeof lintGroups>;
  run: (args: readonly string[]) => number;
  visited: string[];
}> => {
  const eslint = new ESLint({ cwd: root, errorOnUnmatchedPattern: false, warnIgnored: false });
  const groups = lintGroups(root, WORKSPACES);
  const results = new Map<string, ESLint.LintResult[]>();
  for (const group of groups) results.set(group.join(' '), await eslint.lintFiles([...group]));
  const visited: string[] = [];
  const run = (args: readonly string[]): number => {
    expect(args.slice(0, QUIET.length)).toEqual(QUIET);
    const found = results.get(args.slice(QUIET.length).join(' '));
    if (found === undefined) throw new Error(`no group is ${args.join(' ')}`);
    visited.push(...found.map((result) => relative(root, result.filePath)));
    return found.some((result) => result.errorCount > 0) ? 1 : 0;
  };
  return { groups, run, visited };
};

test('every existing, nested, new-workspace and root source is linted exactly once', async () => {
  const { groups, run, visited } = await eslintIn(fixture());
  expect(runLint(groups, [], run)).toBe(0);
  expect(visited.sort()).toEqual([...sources, 'eslint.config.mjs'].sort());
  expect(new Set(visited).size).toBe(visited.length);
});

test.each(['apps/api/src/nested/file.js', 'standalone.js'])(
  'an actual violation in %s fails the full command',
  async (source) => {
    const root = fixture();
    writeFileSync(join(root, source), 'debugger;\n');
    const { groups, run } = await eslintIn(root);
    expect(runLint(groups, [], run)).toBe(1);
  },
);

test('a killed child stops later work and preserves its failure status', () => {
  const visited: string[][] = [];
  const code = runLint([['apps/api'], ['apps/web']], ['--fix'], (args) => {
    visited.push([...args]);
    return 134;
  });
  expect(code).toBe(134);
  expect(visited).toHaveLength(1);
  expect(visited[0]).toContain('--fix');
});

const prepareRunner = (root: string): void => {
  mkdirSync(join(root, 'node_modules/.bin'), { recursive: true });
  symlinkSync(eslint, join(root, 'node_modules/.bin/eslint'));
};

test('reporting flags are refused before an existing report can be overwritten', () => {
  const root = fixture();
  prepareRunner(root);
  const report = join(root, 'report.json');
  writeFileSync(report, 'previous report\n');
  const code = lintMain(root, WORKSPACES, ['--format', 'json', '--output-file', report]);
  expect(code).toBe(2);
  expect(readFileSync(report, 'utf8')).toBe('previous report\n');
});

test('the command fails on an actual violation, through the process it starts', () => {
  const root = tree({ ...CONFIG, 'standalone.js': 'debugger;\n' });
  prepareRunner(root);
  expect(lintMain(root, WORKSPACES, [])).toBe(1);
});

test('the supported fix command applies actual ESLint fixes', () => {
  // A directory with nothing to lint is a group too, and ESLint started on it must not fail the command.
  const root = tree({
    ...CONFIG,
    'docs/readme.md': '# Not JavaScript\n',
    'standalone.js': 'var value = 1;\n',
  });
  prepareRunner(root);
  const code = lintMain(root, WORKSPACES, ['--fix']);
  expect(code).toBe(0);
  expect(readFileSync(join(root, 'standalone.js'), 'utf8')).toMatch(/(?:let|const) value = 1;/u);
});
