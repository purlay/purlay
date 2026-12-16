/** The real CI command must catch every changed entry, including one declared equivalent. */
import { afterAll, describe, expect, test } from 'bun:test';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Mutation } from './mutate';

const roots: string[] = [];

const git = (root: string, ...args: string[]): void => {
  const result = Bun.spawnSync(['git', '-C', root, ...args], {
    env: {
      PATH: process.env['PATH'] ?? '',
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_CONFIG_NOSYSTEM: '1',
    },
    stdout: 'pipe',
    stderr: 'pipe',
  });
  if (result.exitCode !== 0) throw new Error(result.stderr.toString());
};

const commit = (root: string): void => {
  git(root, 'add', '.');
  git(
    root,
    '-c',
    'user.name=Fixture',
    '-c',
    'user.email=fixture@example.test',
    'commit',
    '--no-gpg-sign',
    '-m',
    'fixture',
  );
};

const catalogue = (root: string, entries: readonly Mutation[]): void => {
  writeFileSync(
    join(root, 'scripts/mutations/index.ts'),
    `import type { Mutation } from '../mutate';\nexport const MUTATIONS: readonly Mutation[] = ${JSON.stringify(entries)};\nexport const MUTATIONS_BY_AREA = { fixture: MUTATIONS };\n`,
  );
};

/**
 * A complete tiny repository, using the actual command, selector and runner, with one changed entry: one its test
 * catches, one declared equivalent that it does not, or one that holds the test run for a minute.
 */
const aRepository = (kind: 'caught' | 'equivalent' | 'hangs'): string => {
  const equivalent = kind === 'equivalent';
  const root = mkdtempSync(join(tmpdir(), 'purlay-mutation-command-'));
  roots.push(root);
  mkdirSync(join(root, 'scripts/mutations'), { recursive: true });
  for (const file of ['run-mutations.ts', 'mutation-selection.ts', 'mutate.ts']) {
    copyFileSync(join(import.meta.dir, file), join(root, 'scripts', file));
  }
  writeFileSync(join(root, 'target.ts'), 'export const value = 1;\n');
  writeFileSync(
    join(root, 'target.test.ts'),
    `import { expect, test } from 'bun:test';\nimport { value } from './target';\ntest('the value', () => { expect(value).${equivalent ? 'toBeGreaterThan(0)' : 'toBe(1)'}; });\n`,
  );
  catalogue(root, []);
  git(root, 'init', '-b', 'fixture');
  commit(root);
  catalogue(root, [
    {
      id: 'fixture-value-changed',
      why: 'the value changed',
      file: 'target.ts',
      find: '= 1;',
      // A top-level wait in the module the test imports: the run is stopped at its limit before any test runs.
      replace:
        kind === 'hangs'
          ? '= 1;\nawait new Promise((resolve) => setTimeout(resolve, 60_000));'
          : '= 2;',
      tests: ['target.test.ts'],
      ...(equivalent ? { equivalent: 'Both values are positive.' } : {}),
    },
  ]);
  commit(root);
  return root;
};

const command = (root: string, ...flags: string[]): { code: number; output: string } => {
  const result = Bun.spawnSync(
    [process.execPath, '--no-env-file', 'scripts/run-mutations.ts', ...flags],
    {
      cwd: root,
      env: { PATH: process.env['PATH'] ?? '' },
      stdout: 'pipe',
      stderr: 'pipe',
      timeout: 20_000,
    },
  );
  return { code: result.exitCode, output: result.stdout.toString() + result.stderr.toString() };
};

afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

describe('the mutation command used by CI', () => {
  test('refuses a changed entry that survives even when it declares equivalence', () => {
    const result = command(aRepository('equivalent'), '--changed=HEAD^');
    expect(result.output).toContain(
      '1 mutations: 0 caught, 0 survived, 0 timed out, 0 stale, 1 equivalent',
    );
    expect(result.code).toBe(1);
  });

  test('retains declared equivalents in a weekly shard of the existing list', () => {
    const result = command(aRepository('equivalent'), '--shard=1/1');
    expect(result.output).toContain('1 equivalent');
    expect(result.code).toBe(0);
  });

  test('passes a changed entry whose named test catches the mutation', () => {
    const result = command(aRepository('caught'), '--changed=HEAD^');
    expect(result.output).toContain(
      '1 mutations: 1 caught, 0 survived, 0 timed out, 0 stale, 0 equivalent',
    );
    expect(result.code).toBe(0);
  });

  test('refuses a changed entry whose run is stopped at its time limit, naming the entry and the limit', () => {
    const result = command(aRepository('hangs'), '--changed=HEAD^', '--timeout=3');
    expect(result.output).toContain('timed-out  fixture-value-changed — stopped at the 3 s limit');
    expect(result.output).toContain(
      '1 mutations: 0 caught, 0 survived, 1 timed out, 0 stale, 0 equivalent',
    );
    expect(result.code).toBe(1);
  }, 20_000);

  test('a weekly shard with an entry stopped at its time limit fails too', () => {
    const result = command(aRepository('hangs'), '--shard=1/1', '--timeout=3');
    expect(result.output).toContain('1 timed out');
    expect(result.code).toBe(1);
  }, 20_000);

  test('refuses a limit that is not a whole number of seconds, before running anything', () => {
    const result = command(aRepository('caught'), '--changed=HEAD^', '--timeout=0');
    expect(result.output).toContain('--timeout wants a whole number of seconds above 0, not `0`');
    expect(result.output).not.toContain('mutations:');
    expect(result.code).toBe(2);
  });

  test('passes a change with no changed entries without running mutations', () => {
    const result = command(aRepository('equivalent'), '--changed=HEAD');
    expect(result.output).toContain('none');
    expect(result.output).not.toContain('mutations:');
    expect(result.code).toBe(0);
  });
});
