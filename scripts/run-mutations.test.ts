/** The real CI command must catch every changed entry, including one declared equivalent. */
import { afterAll, describe, expect, test } from 'bun:test';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Mutation } from './mutate';

const roots: string[] = [];

const git = (root: string, ...args: string[]): string => {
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
  return result.stdout.toString().trim();
};

const IDENTITY = ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test'];

const commit = (root: string): void => {
  git(root, 'add', '.');
  git(root, ...IDENTITY, 'commit', '--no-gpg-sign', '-m', 'fixture');
};

const catalogue = (root: string, entries: readonly Mutation[]): void => {
  writeFileSync(
    join(root, 'scripts/mutations/index.ts'),
    `import type { Mutation } from '../mutate';\nexport const MUTATIONS: readonly Mutation[] = ${JSON.stringify(entries)};\nexport const MUTATIONS_BY_AREA = { fixture: MUTATIONS };\n`,
  );
};

/**
 * A complete tiny repository, using the actual command, selector and runner, with one changed entry: one its test
 * catches, one declared equivalent that it does not, one that holds the test run for a minute, or one whose test is red
 * already.
 */
const aRepository = (kind: 'caught' | 'equivalent' | 'hangs' | 'red'): string => {
  const equivalent = kind === 'equivalent';
  const root = mkdtempSync(join(tmpdir(), 'purlay-mutation-command-'));
  roots.push(root);
  mkdirSync(join(root, 'scripts/mutations'), { recursive: true });
  for (const file of [
    'run-mutations.ts',
    'mutation-selection.ts',
    'mutate.ts',
    'decisions.ts',
    'ci-changes.ts',
  ]) {
    copyFileSync(join(import.meta.dir, file), join(root, 'scripts', file));
  }
  writeFileSync(join(root, 'target.ts'), 'export const value = 1;\n');
  writeFileSync(
    join(root, 'target.test.ts'),
    `import { expect, test } from 'bun:test';\nimport { value } from './target';\ntest('the value', () => { expect(value).${equivalent ? 'toBeGreaterThan(0)' : kind === 'red' ? 'toBe(3)' : 'toBe(1)'}; });\n`,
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
  return {
    code: result.exitCode ?? -1,
    output: result.stdout.toString() + result.stderr.toString(),
  };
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

  test('a shard whose test is red without a mutation fails, says why and counts nothing as caught', () => {
    const result = command(aRepository('red'), '--shard=1/1');
    expect(result.output).toContain(
      'target.test.ts fails before any mutation: its mutations are not tried',
    );
    expect(result.output).toContain('1 mutations: 0 caught');
    expect(result.output).toContain('1 untried');
    expect(result.code).toBe(1);
  });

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

describe('the mutation command in CI’s clone, one commit deep', () => {
  /** A list that names `ids`, committed. */
  const add = (root: string, ids: readonly string[]): string => {
    catalogue(
      root,
      ids.map((id) => ({
        id,
        why: 'the value changed',
        file: 'target.ts',
        find: '= 1;',
        replace: '= 2;',
        tests: ['target.test.ts'],
      })),
    );
    commit(root);
    return git(root, 'rev-parse', 'HEAD');
  };

  /** `actions/checkout`'s clone of one commit of `root`. */
  const cloneOf = (root: string, wanted: string): string => {
    const clone = mkdtempSync(join(tmpdir(), 'purlay-mutation-clone-'));
    roots.push(clone);
    git(root, 'config', 'uploadpack.allowAnySHA1InWant', 'true');
    git(clone, 'init', '--quiet');
    git(clone, 'remote', 'add', 'origin', `file://${root}`);
    git(clone, 'fetch', '--quiet', '--depth=1', 'origin', wanted);
    git(clone, 'checkout', '--quiet', 'FETCH_HEAD');
    return clone;
  };

  test('a pull request far behind main proves its own entries, and none that main got since', () => {
    const root = aRepository('caught');
    const start = git(root, 'rev-parse', 'HEAD');
    add(root, ['a-main', 'fixture']);
    const main = add(root, ['a-main', 'b-main', 'fixture']);
    git(root, 'checkout', '--quiet', '-b', 'pull', start);
    writeFileSync(join(root, 'other.ts'), 'export {};\n');
    commit(root);
    const pull = git(root, 'rev-parse', 'HEAD');
    // GitHub's merge commit: main first, the pull request second, and its entry beside main's.
    git(root, 'checkout', '--quiet', '-B', 'merge', main);
    add(root, ['a-main', 'b-main', 'c-pull', 'fixture']);
    const merged = git(
      root,
      ...IDENTITY,
      'commit-tree',
      'HEAD^{tree}',
      '-p',
      main,
      '-p',
      pull,
      '-m',
      'merge',
    );
    const result = command(cloneOf(root, merged), '--changed=HEAD^');
    expect(result.output).toContain('added or changed since HEAD^: c-pull\n');
    expect(result.code).toBe(0);
  });

  test('a queue group of several pull requests, or a push of several commits, proves every one’s entries', () => {
    const root = aRepository('caught');
    const base = git(root, 'rev-parse', 'HEAD');
    add(root, ['a-first', 'fixture-value-changed']);
    const head = add(root, ['a-first', 'b-second', 'fixture-value-changed']);
    const result = command(cloneOf(root, head), `--changed=${base}`);
    expect(result.output).toContain(`added or changed since ${base}: a-first, b-second\n`);
    expect(result.code).toBe(0);
  });

  test('fetches the commit once more when the first fetch fails', () => {
    const root = aRepository('caught');
    const base = git(root, 'rev-parse', 'HEAD');
    const clone = cloneOf(root, add(root, ['a-first', 'fixture-value-changed']));
    const bin = mkdtempSync(join(tmpdir(), 'purlay-mutation-git-'));
    roots.push(bin);
    // A git whose first fetch fails.
    writeFileSync(
      join(bin, 'git'),
      `#!/bin/sh\nif [ "$1" = fetch ] && mkdir "${bin}/failed" 2>/dev/null; then exit 1; fi\nexec "${Bun.which('git')!}" "$@"\n`,
      { mode: 0o755 },
    );
    const result = Bun.spawnSync(
      [process.execPath, '--no-env-file', 'scripts/run-mutations.ts', `--changed=${base}`],
      { cwd: clone, env: { PATH: `${bin}:${process.env['PATH'] ?? ''}` }, timeout: 20_000 },
    );
    expect(existsSync(join(bin, 'failed'))).toBe(true);
    expect(result.stdout.toString()).toContain(`added or changed since ${base}: a-first\n`);
    expect(result.exitCode).toBe(0);
  });

  test('fails, rather than find nothing changed, when it has no commit to compare with', () => {
    const root = aRepository('caught');
    const head = git(root, 'rev-parse', 'HEAD');
    const clone = cloneOf(root, head);
    for (const [asked, said] of [
      ['origin/main', 'compares with a commit or `HEAD^`'],
      ['', 'compares with a commit or `HEAD^`'],
      [head, 'is HEAD itself'],
      // What a push that makes its branch says came before it.
      ['0'.repeat(40), 'cannot fetch'],
    ] as const) {
      const result = command(clone, `--changed=${asked}`);
      expect(result.output, asked).toContain(said);
      expect(result.output, asked).not.toContain('added or changed since');
      expect(result.code, asked).not.toBe(0);
    }
    const first = git(root, 'rev-list', '--max-parents=0', 'HEAD');
    const alone = command(cloneOf(root, first), '--changed=HEAD^');
    expect(alone.output).toContain('compares with a commit or `HEAD^`');
    expect(alone.code).not.toBe(0);
  });
});
