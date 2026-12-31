/** `coverage:changed`: the changed files are judged by the one floor, on the tests they reach, and on no database nobody named. */
import { afterAll, describe, expect, test } from 'bun:test';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { named, needsDatabase, sourcesOf, verdicts } from './coverage-changed-run';

describe('what is judged', () => {
  test('source files of an area: no test, no declaration, nothing tests share, nothing outside the areas', () => {
    expect(
      sourcesOf([
        'apps/api/src/app.ts',
        'apps/web/src/page.tsx',
        'apps/web/src/page.test.tsx',
        'apps/web/src/env.d.ts',
        'apps/api/src/testing/world.ts',
        'packages/db/src/client.ts',
        'scripts/rule.mjs',
        'scripts/rule.d.mts',
        'scripts/run.sh',
        'eslint.config.ts',
        '',
      ]),
    ).toEqual([
      'apps/api/src/app.ts',
      'apps/web/src/page.tsx',
      'packages/db/src/client.ts',
      'scripts/rule.mjs',
    ]);
  });

  test('a file is over the floor, under it, or loaded by no test that ran', () => {
    const half = { linesFound: 10, linesHit: 5, functionsFound: 1, functionsHit: 1 };
    const measured = new Map([
      ['a.ts', { ...half, linesHit: 10 }],
      ['b.ts', half],
    ]);
    expect(verdicts(['a.ts', 'b.ts', 'c.ts'], measured, { lines: 0.96, functions: 0.95 })).toEqual([
      { path: 'a.ts', said: 'over', detail: '' },
      { path: 'b.ts', said: 'under', detail: '50.00% of lines (5/10), floor 96.00%' },
      { path: 'c.ts', said: 'not loaded', detail: 'no test that ran loads it' },
    ]);
  });
});

test('a test file is named by a part of its path, as for `bun test`', () => {
  const onDisk = ['scripts/a.test.ts', 'scripts/b.test.ts'];
  expect(named(['./scripts/a'], onDisk)).toEqual(['scripts/a.test.ts']);
  expect(named([], onDisk)).toEqual([]);
  expect(needsDatabase('scripts/a.test.ts')).toBe(false);
  expect(needsDatabase('scripts/a.integration.test.ts')).toBe(true);
});

describe('in a repository', () => {
  const root = mkdtempSync(join(tmpdir(), 'coverage-changed-'));
  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });
  const write = (path: string, text: string): void => {
    writeFileSync(join(root, path), text);
  };
  const git = (...args: string[]): void => {
    const ran = Bun.spawnSync(
      ['git', '-c', 'user.name=t', '-c', 'user.email=t@example.test', ...args],
      { cwd: root, stderr: 'pipe' },
    );
    if (ran.exitCode !== 0) throw new Error(ran.stderr.toString());
  };
  const testOf = (name: string, call: string): string =>
    `import { expect, test } from 'bun:test';\nimport { ${name} } from './${name}';\ntest('${name}', () => { expect(${call}).toBe(1); });\n`;
  const twoWays = (name: string): string =>
    `export const ${name} = (yes: boolean): number => {\n  if (yes) return 1;\n  const other = 2;\n  return other;\n};\n`;

  mkdirSync(join(root, 'scripts'));
  for (const file of [
    'coverage-changed',
    'coverage-changed-run',
    'coverage-floor',
    'database-reachable',
    'test-area',
  ])
    cpSync(join(import.meta.dir, `${file}.ts`), join(root, `scripts/${file}.ts`));
  write('bunfig.toml', '[test]\ncoverageThreshold = { lines = 0.96, functions = 0.95 }\n');
  write('.gitignore', 'coverage/\n');
  // The address a developer keeps for the tests: nothing here may use it.
  write('.env.test', 'DATABASE_URL=postgres://owner@localhost:5432/theirs\n');
  write('scripts/whole.ts', 'export const whole = (): number => 0;\n');
  write('scripts/whole.test.ts', testOf('whole', 'whole()'));
  write('scripts/stored.ts', 'export const stored = (): number => 0;\n');
  write('scripts/stored.integration.test.ts', testOf('stored', 'stored()'));
  write(
    'scripts/untouched.test.ts',
    "import { test } from 'bun:test';\ntest('untouched', () => { throw new Error('it ran'); });\n",
  );
  git('init', '-q');
  git('add', '-A');
  git('commit', '-qm', 'base');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');

  const run = (
    args: readonly string[] = [],
    env: Readonly<Record<string, string>> = {},
  ): { code: number; out: string } => {
    const ran = Bun.spawnSync(['bun', '--no-env-file', 'scripts/coverage-changed.ts', ...args], {
      cwd: root,
      stdout: 'pipe',
      stderr: 'pipe',
      env: { PATH: process.env['PATH'] ?? '', HOME: root, ...env },
    });
    return { code: ran.exitCode ?? -1, out: `${ran.stdout.toString()}${ran.stderr.toString()}` };
  };

  test('with no source file changed nothing runs', () => {
    expect(run()).toEqual({
      code: 0,
      out: 'coverage:changed — no source file that the floor is held to is changed\n',
    });
  });

  test('a changed file, committed or not, is judged on the tests it reaches and on no other', () => {
    write('scripts/whole.ts', 'export const whole = (): number => 1;\n');
    git('commit', '-qam', 'change');
    write('scripts/half.ts', twoWays('half'));
    write('scripts/half.test.ts', testOf('half', 'half(true)'));
    const { code, out } = run();
    expect(out).toMatch(/ over {8}scripts\/whole\.ts\n/);
    expect(out).toMatch(
      / under {7}scripts\/half\.ts: \d+\.\d+% of lines \(\d\/\d\), floor 96\.00%/,
    );
    expect(out).toContain('CI has the last word');
    expect(out).not.toContain('it ran');
    expect(code).toBe(1);
  });

  test('only the named tests run, and what they do not load is said not to be', () => {
    const { code, out } = run(['whole.test']);
    expect(out).toMatch(/ over {8}scripts\/whole\.ts\n/);
    expect(out).toContain('not loaded  scripts/half.ts: no test that ran loads it');
    expect(code).toBe(0);
    expect(run(['no-such-test'])).toEqual({
      code: 2,
      out: 'coverage:changed — no test file has no-such-test in its path\n',
    });
  });

  test('a test that fails is no measurement', () => {
    const { code, out } = run(['whole.test', 'untouched']);
    expect(out).toContain('the figures are not to be trusted');
    expect(code).toBe(1);
  });

  test('a test that needs a database stops the run, and the address in .env.test is not read', () => {
    write('scripts/stored.ts', 'export const stored = (): number => 1;\n');
    for (const args of [[], ['stored.integration']]) {
      const { code, out } = run(args);
      expect(out).toBe(
        'coverage:changed — a test that is to run needs a database, and DATABASE_URL is not set. Nothing is run. Set DATABASE_URL to a database for tests, or name the test files that need none.\n',
      );
      expect(code).toBe(2);
    }
    expect(run([], { DATABASE_URL: 'postgres://nobody@127.0.0.1:1/none' }).out).toContain(
      'nothing answers at 127.0.0.1:1. Nothing is run.',
    );
    expect(run(['whole.test']).code).toBe(0);
  });
});
