/**
 * Actual ESLint proves that partitioning keeps source coverage and cannot hide a failure.
 *
 * What a group holds is asked of ESLint in this process. The command itself, which starts a process a group, is run on trees
 * of one or two groups: six processes a test, each loading ESLint anew, passed the limit on a slow runner (#2119).
 */
import { afterEach, expect, spyOn, test } from 'bun:test';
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
import { lintGroups, lintMain, lintWorkers, runLint } from './lint-runner';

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
  partFiles?: number,
): Promise<{
  groups: ReturnType<typeof lintGroups>;
  run: (args: readonly string[]) => Promise<number>;
  visited: string[];
}> => {
  const eslint = new ESLint({ cwd: root, errorOnUnmatchedPattern: false, warnIgnored: false });
  const groups = lintGroups(root, WORKSPACES, partFiles);
  const results = new Map<string, ESLint.LintResult[]>();
  for (const group of groups) results.set(group.join(' '), await eslint.lintFiles([...group]));
  const visited: string[] = [];
  const run = (args: readonly string[]): Promise<number> => {
    expect(args.slice(0, QUIET.length)).toEqual(QUIET);
    const found = results.get(args.slice(QUIET.length).join(' '));
    if (found === undefined) throw new Error(`no group is ${args.join(' ')}`);
    visited.push(...found.map((result) => relative(root, result.filePath)));
    return Promise.resolve(found.some((result) => result.errorCount > 0) ? 1 : 0);
  };
  return { groups, run, visited };
};

test('every existing, nested, new-workspace and root source is linted exactly once', async () => {
  const { groups, run, visited } = await eslintIn(fixture());
  expect(await runLint(groups, [], run)).toBe(0);
  expect(visited.sort()).toEqual([...sources, 'eslint.config.mjs'].sort());
  expect(new Set(visited).size).toBe(visited.length);
});

test.each(['apps/api/src/nested/file.js', 'standalone.js'])(
  'an actual violation in %s fails the full command',
  async (source) => {
    const root = fixture();
    writeFileSync(join(root, source), 'debugger;\n');
    const { groups, run } = await eslintIn(root);
    expect(await runLint(groups, [], run)).toBe(1);
  },
);

test('a large directory is linted in parts, and every source in it exactly once', async () => {
  const root = tree({
    ...CONFIG,
    'apps/web/src/features/a/one.js': CLEAN,
    'apps/web/src/features/a/two.js': CLEAN,
    'apps/web/src/features/b/one.js': CLEAN,
    'apps/web/src/loose.js': CLEAN,
    'apps/web/e2e/one.js': CLEAN,
    'apps/web/vite.config.js': CLEAN,
    'apps/web/node_modules/ignored.js': 'debugger;\n',
  });
  const { groups, run, visited } = await eslintIn(root, 2);
  expect(groups.length).toBeGreaterThan(2);
  expect(await runLint(groups, [], run)).toBe(0);
  expect(visited.sort()).toEqual(
    [
      'apps/web/e2e/one.js',
      'apps/web/src/features/a/one.js',
      'apps/web/src/features/a/two.js',
      'apps/web/src/features/b/one.js',
      'apps/web/src/loose.js',
      'apps/web/vite.config.js',
      'eslint.config.mjs',
    ].sort(),
  );
});

test('the largest part is started first', () => {
  const root = tree({
    'apps/a/one.js': CLEAN,
    'apps/b/one.js': CLEAN,
    'apps/b/two.js': CLEAN,
    'one.js': CLEAN,
  });
  expect(lintGroups(root, WORKSPACES)[0]).toEqual(['apps/b']);
});

test('a failing or killed group among several stops no other, and its status is kept', async () => {
  const visited: string[] = [];
  const codes: Record<string, number> = { b: 137, c: 1 };
  const code = await runLint(
    [['a'], ['b'], ['c'], ['d']],
    ['--fix'],
    (args) => {
      expect(args).toContain('--fix');
      const group = args.at(-1) ?? '';
      visited.push(group);
      return Promise.resolve(codes[group] ?? 0);
    },
    2,
  );
  expect(code).toBe(137);
  expect(visited.sort()).toEqual(['a', 'b', 'c', 'd']);
});

test('no more groups run at once than the bound', async () => {
  let running = 0;
  let most = 0;
  await runLint(
    [['a'], ['b'], ['c'], ['d'], ['e']],
    [],
    async () => {
      running += 1;
      most = Math.max(most, running);
      await Promise.resolve();
      running -= 1;
      return 0;
    },
    2,
  );
  expect(most).toBe(2);
});

const GIB = 2 ** 30;

test.each([
  [4, 15.6, 3],
  [10, 32, 7],
  [2, 64, 2],
  [8, 4, 1],
])('%p cores and %p GiB run %p processes', (cores, gib, workers) => {
  expect(lintWorkers([], cores, gib * GIB)).toBe(workers);
});

test('a fixing run writes from one process at a time', () => {
  expect(lintWorkers(['--fix'], 16, 128 * GIB)).toBe(1);
});

const prepareRunner = (root: string): void => {
  mkdirSync(join(root, 'node_modules/.bin'), { recursive: true });
  symlinkSync(eslint, join(root, 'node_modules/.bin/eslint'));
};

test('reporting flags are refused before an existing report can be overwritten', async () => {
  const root = fixture();
  prepareRunner(root);
  const report = join(root, 'report.json');
  writeFileSync(report, 'previous report\n');
  const code = await lintMain(root, WORKSPACES, ['--format', 'json', '--output-file', report]);
  expect(code).toBe(2);
  expect(readFileSync(report, 'utf8')).toBe('previous report\n');
});

test('the command fails on an actual violation, through the process it starts', async () => {
  const root = tree({ ...CONFIG, 'standalone.js': 'debugger;\n' });
  prepareRunner(root);
  expect(await lintMain(root, WORKSPACES, [])).toBe(1);
});

test('the supported fix command applies actual ESLint fixes', async () => {
  // A directory with nothing to lint is a group too, and ESLint started on it must not fail the command.
  const root = tree({
    ...CONFIG,
    'docs/readme.md': '# Not JavaScript\n',
    'standalone.js': 'var value = 1;\n',
  });
  prepareRunner(root);
  const code = await lintMain(root, WORKSPACES, ['--fix']);
  expect(code).toBe(0);
  expect(readFileSync(join(root, 'standalone.js'), 'utf8')).toMatch(/(?:let|const) value = 1;/u);
});

test("each group's messages stay under its own heading, and a killed process fails the command", async () => {
  const root = tree({
    'eslint.config.mjs': [
      'const die = { create: (context) => {',
      "  if (context.filename.endsWith('die.js')) process.kill(process.pid, 'SIGKILL');",
      '  return {};',
      '} };',
      "export default [{ plugins: { t: { rules: { die } } }, rules: { 't/die': 'error', 'no-debugger': 'error' } }];",
    ].join('\n'),
    'apps/a/die.js': CLEAN,
    'apps/b/bad.js': 'debugger;\n',
    'apps/c/bad.js': 'debugger;\n',
  });
  prepareRunner(root);
  const written: string[] = [];
  const keep = (chunk: unknown): boolean => {
    written.push(String(chunk));
    return true;
  };
  const out = spyOn(process.stdout, 'write').mockImplementation(keep);
  const err = spyOn(process.stderr, 'write').mockImplementation(keep);
  const code = await lintMain(root, WORKSPACES, []).finally(() => {
    out.mockRestore();
    err.mockRestore();
  });
  expect(code).toBe(137);
  const blocks = written.join('').split('Linted ');
  for (const name of ['b', 'c']) {
    const block = blocks.find((part) => part.startsWith(`apps/${name} `));
    expect(block).toContain(join(root, `apps/${name}/bad.js`));
  }
  expect(written.join('')).toContain('apps/a was ended by SIGKILL');
});
