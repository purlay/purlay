/**
 * The mutation runner, run on a repository of its own: a function with a test that
 * checks one of its two guards. A runner that reports "caught" for everything is
 * the failure to rule out, so the fixture has a mutation that must survive and one
 * that must be caught, and the runner must tell them apart (`CONTRIBUTING.md` §6.4).
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { acceptable, endsAtFirstFall, mutate, report, runMutations, type Mutation } from './mutate';

const roots: string[] = [];

/** `clamp` has two guards; its test exercises the upper one only. */
const aRepository = (): string => {
  const root = mkdtempSync(join(tmpdir(), 'purlay-mutate-fixture-'));
  roots.push(root);
  mkdirSync(join(root, 'src'));
  writeFileSync(
    join(root, 'src', 'clamp.ts'),
    'export const clamp = (n: number): number => {\n  if (n > 10) return 10;\n  if (n < 0) return 0;\n  return n;\n};\n',
  );
  writeFileSync(
    join(root, 'src', 'clamp.test.ts'),
    "import { expect, test } from 'bun:test';\nimport { clamp } from './clamp';\ntest('clamps high', () => {\n  expect(clamp(99)).toBe(10);\n  expect(clamp(5)).toBe(5);\n});\n",
  );
  return root;
};

afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

const killed: Mutation = {
  id: 'upper-guard-removed',
  why: 'a value above the maximum passes through',
  file: 'src/clamp.ts',
  find: 'if (n > 10) return 10;',
  replace: '',
  tests: ['src/clamp.test.ts'],
};
const survivor: Mutation = {
  id: 'lower-guard-removed',
  why: 'a negative value passes through — and nothing tests it',
  file: 'src/clamp.ts',
  find: 'if (n < 0) return 0;',
  replace: '',
  tests: ['src/clamp.test.ts'],
};

describe('the copy the runner mutates', () => {
  test('leaves out a person’s own tooling, which can be gigabytes, and keeps the files git ignores', async () => {
    const root = aRepository();
    mkdirSync(join(root, '.claude', 'worktrees', 'agent-x'), { recursive: true });
    writeFileSync(
      join(root, '.claude', 'worktrees', 'agent-x', 'copy.txt'),
      'a copy of everything',
    );
    writeFileSync(join(root, '.env.test'), 'A=1\n');
    writeFileSync(
      join(root, 'src', 'layout.test.ts'),
      "import { expect, test } from 'bun:test';\nimport { existsSync } from 'node:fs';\ntest('the copy', () => {\n  expect(existsSync('.claude')).toBe(false);\n  expect(existsSync('.env.test')).toBe(true);\n});\n",
    );
    // An entry whose tests fail before any mutation is not tried, so a copy with the wrong files is red.
    const verdicts = await runMutations({
      root,
      mutations: [{ ...killed, tests: ['src/clamp.test.ts', 'src/layout.test.ts'] }],
    });
    expect(verdicts.map((v) => v.outcome)).toEqual(['caught']);
  });
});

describe('the mutation runner', () => {
  test('bounds a flooding mutant without losing whether ordinary tests pass', async () => {
    const root = aRepository();
    writeFileSync(
      join(root, 'probe.ts'),
      "import { clamp } from './src/clamp';\nif (clamp(99) !== 10) for (let i = 0; i < 32; i++) console.log('x'.repeat(8192));\n",
    );
    const started: string[] = [];
    const verdicts = await runMutations({
      root,
      mutations: [killed, survivor],
      command: [process.execPath, '--no-env-file', 'probe.ts'],
      outputMaxBytes: 1024,
      onStart: (id): void => {
        started.push(id);
      },
    });
    expect(verdicts.map((verdict) => verdict.outcome)).toEqual(['caught', 'survived']);
    expect(started).toEqual([killed.id, survivor.id]);
  });

  test('a mutant that floods without end is stopped long before its time is up', async () => {
    const root = aRepository();
    writeFileSync(
      join(root, 'probe.ts'),
      "import { clamp } from './src/clamp';\nif (clamp(99) !== 10) setInterval(() => console.log('x'.repeat(8192)), 1);\n",
    );
    const verdicts = await runMutations({
      root,
      mutations: [killed],
      command: [process.execPath, '--no-env-file', 'probe.ts'],
      outputMaxBytes: 1024,
    });
    expect(verdicts.map((verdict) => verdict.outcome)).toEqual(['caught']);
  });

  test('a flooding baseline leaves its mutations untried', async () => {
    const root = aRepository();
    writeFileSync(
      join(root, 'probe.ts'),
      "for (let i = 0; i < 32; i++) console.log('x'.repeat(8192));\n",
    );
    const started: string[] = [];
    const verdicts = await runMutations({
      root,
      mutations: [killed],
      command: [process.execPath, '--no-env-file', 'probe.ts'],
      outputMaxBytes: 1024,
      onStart: (id): void => {
        started.push(id);
      },
    });
    expect(verdicts.map((verdict) => verdict.outcome)).toEqual(['untried']);
    expect(started).toEqual([]);
  });

  test('a run stopped for the memory it takes is said to be so, and the entries after it are tried (#1662)', async () => {
    const root = aRepository();
    // Only the mutated clamp fills the memory, and then stays; stopped by nothing, it would be there for a minute.
    writeFileSync(
      join(root, 'probe.ts'),
      "import { clamp } from './src/clamp';\nif (clamp(99) !== 10) { globalThis.held = Buffer.alloc(600 * 1024 * 1024, 1); setTimeout(() => {}, 60_000); }\n",
    );
    const verdicts = await runMutations({
      root,
      mutations: [killed, survivor],
      command: [process.execPath, '--no-env-file', 'probe.ts'],
      memoryMaxBytes: 512 * 1024 * 1024,
    });
    expect(verdicts.map((v) => v.outcome)).toEqual(['out-of-memory', 'survived']);
    expect(verdicts[0]?.detail).toContain('stopped at 0.5 GB of memory');
    expect(acceptable(verdicts.slice(0, 1))).toBe(false);
    expect(report(verdicts)).toContain('1 out of memory');
  });

  test('a run the machine itself kills for memory is that too, not caught', async () => {
    const root = aRepository();
    writeFileSync(
      join(root, 'probe.ts'),
      "import { clamp } from './src/clamp';\nif (clamp(99) !== 10) process.kill(process.pid, 'SIGKILL');\n",
    );
    const verdicts = await runMutations({
      root,
      mutations: [killed],
      command: [process.execPath, '--no-env-file', 'probe.ts'],
    });
    expect(verdicts.map((v) => v.outcome)).toEqual(['out-of-memory']);
  });

  test('a run stopped at its time limit is timed out, not caught: no test was seen failing', async () => {
    const root = aRepository();
    // Only the mutated clamp keeps the process alive, far past the limit; the unmutated one exits at once.
    writeFileSync(
      join(root, 'probe.ts'),
      "import { clamp } from './src/clamp';\nif (clamp(99) !== 10) setTimeout(() => {}, 60_000);\n",
    );
    const verdicts = await runMutations({
      root,
      mutations: [killed, survivor],
      command: [process.execPath, '--no-env-file', 'probe.ts'],
      // Room for the survivor's process to start and exit on a loaded runner; the hanging one waits a minute.
      timeoutMs: 3_000,
    });
    expect(verdicts.map((v) => [v.id, v.outcome])).toEqual([
      ['upper-guard-removed', 'timed-out'],
      ['lower-guard-removed', 'survived'],
    ]);
    expect(verdicts[0]?.detail).toContain('the 3 s limit');
    expect(acceptable(verdicts.slice(0, 1))).toBe(false);
    expect(report(verdicts)).toContain('timed-out  upper-guard-removed — ');
    expect(report(verdicts)).toContain(
      '2 mutations: 0 caught, 1 survived, 1 timed out, 0 stale, 0 equivalent',
    );
  });

  test('a baseline stopped at its own limit leaves its mutations untried, and says it was the time', async () => {
    const root = aRepository();
    writeFileSync(join(root, 'probe.ts'), 'setTimeout(() => {}, 60_000);\n');
    const [verdict] = await runMutations({
      root,
      mutations: [killed],
      command: [process.execPath, '--no-env-file', 'probe.ts'],
      timeoutMs: 60_000,
      baselineTimeoutMs: 3_000,
    });
    expect(verdict).toEqual({
      id: killed.id,
      outcome: 'untried',
      detail: 'src/clamp.test.ts ran past the 3 s limit before any mutation',
    });
  });

  test('reports a mutation the tests notice as caught, and one they do not as survived', async () => {
    const root = aRepository();
    const verdicts = await runMutations({ root, mutations: [killed, survivor] });
    expect(verdicts.map((v) => [v.id, v.outcome])).toEqual([
      ['upper-guard-removed', 'caught'],
      ['lower-guard-removed', 'survived'],
    ]);
    expect(acceptable(verdicts)).toBe(false);
    expect(report(verdicts)).toContain(
      '2 mutations: 1 caught, 1 survived, 0 timed out, 0 stale, 0 equivalent',
    );
  });

  /** Adds a test file beside `clamp` whose tests say in `ran` that they ran: one the mutation fails, one it does not. */
  const telling = (
    root: string,
    name: string,
  ): { readonly said: () => string[]; readonly tests: readonly string[] } => {
    const ran = join(root, 'ran.txt');
    writeFileSync(ran, '');
    writeFileSync(
      join(root, 'src', name),
      `import { afterAll, expect, test } from 'bun:test';
import { appendFileSync } from 'node:fs';
import { clamp } from './clamp';
const say = (word: string): void => { appendFileSync(${JSON.stringify(ran)}, word + '\\n'); };
afterAll(() => { say('cleaned'); });
test('first', () => { say('first'); expect(clamp(99)).toBe(10); });
test('second', () => { say('second'); });
`,
    );
    return {
      said: () => readFileSync(ran, 'utf8').trim().split('\n'),
      tests: [`src/${name}`],
    };
  };
  const UNMUTATED = ['first', 'second', 'cleaned'];

  test('a mutation’s run stops at its first failed test, which is all that caught means', async () => {
    const root = aRepository();
    const { said, tests } = telling(root, 'telling.test.ts');
    const verdicts = await runMutations({ root, mutations: [{ ...killed, tests }] });
    expect(verdicts.map((v) => v.outcome)).toEqual(['caught']);
    expect(said()).toEqual([...UNMUTATED, 'first']);
  });

  test('one with a test that holds a database runs to its end: only its afterAll drops what it made', async () => {
    const root = aRepository();
    const { said, tests } = telling(root, 'telling.integration.test.ts');
    const verdicts = await runMutations({ root, mutations: [{ ...killed, tests }] });
    expect(verdicts.map((v) => v.outcome)).toEqual(['caught']);
    expect(said()).toEqual([...UNMUTATED, ...UNMUTATED]);
  });

  test('one such file among others, or a directory that may hold one, is enough for that', () => {
    expect(endsAtFirstFall(['a/one.test.ts', 'a/two.test.tsx'])).toBe(true);
    expect(endsAtFirstFall(['a/one.test.ts', 'a/two.integration.test.ts'])).toBe(false);
    expect(endsAtFirstFall(['a/two.solo.integration.test.ts'])).toBe(false);
    expect(endsAtFirstFall(['packages/db/src'])).toBe(false);
  });

  test('never touches the repository it was pointed at', async () => {
    const root = aRepository();
    const before = readFileSync(join(root, 'src', 'clamp.ts'), 'utf8');
    await runMutations({ root, mutations: [killed, survivor] });
    expect(readFileSync(join(root, 'src', 'clamp.ts'), 'utf8')).toBe(before);
  });

  test('a mutation that no longer applies is stale, not caught', async () => {
    const root = aRepository();
    const gone: Mutation = { ...killed, id: 'moved', find: 'if (n > 11) return 10;' };
    const verdicts = await runMutations({ root, mutations: [gone] });
    expect(verdicts[0]?.outcome).toBe('stale');
    expect(acceptable(verdicts)).toBe(false);
  });

  test('a mutation that matches twice is stale too, because which one it meant is unknown', () => {
    expect(mutate('a a', { ...killed, find: 'a', replace: 'b' })).toBeUndefined();
    expect(mutate('a c', { ...killed, find: 'a', replace: 'b' })).toBe('b c');
  });

  test('an equivalent mutation is reported as such, and does not fail the run', async () => {
    const root = aRepository();
    const harmless: Mutation = {
      ...survivor,
      id: 'return-n-as-is',
      find: 'return n;',
      replace: 'return n + 0;',
      equivalent: 'adding zero changes nothing',
    };
    const verdicts = await runMutations({ root, mutations: [killed, harmless] });
    expect(verdicts.map((v) => v.outcome)).toEqual(['caught', 'equivalent']);
    expect(acceptable(verdicts)).toBe(true);
  });

  test('a test file that fails unmutated leaves its own entries untried, by name, and the other files’ go on', async () => {
    const root = aRepository();
    writeFileSync(
      join(root, 'src', 'red.test.ts'),
      "import { test, expect } from 'bun:test';\ntest('red already', () => { expect(1).toBe(2); });\n",
    );
    const alone: Mutation = { ...killed, id: 'held-by-the-red-file', tests: ['src/red.test.ts'] };
    const beside: Mutation = {
      ...killed,
      id: 'held-by-both',
      tests: ['src/clamp.test.ts', 'src/red.test.ts'],
    };
    const heard: string[] = [];
    const fell: string[] = [];
    const verdicts = await runMutations({
      root,
      mutations: [alone, beside, killed, survivor],
      onVerdict: (verdict): void => {
        heard.push(verdict.id);
      },
      onFall: (path, why, output): void => {
        fell.push(path, why);
        expect(output).toContain('red already');
      },
    });
    expect(verdicts.map((v) => [v.id, v.outcome])).toEqual([
      ['held-by-the-red-file', 'untried'],
      ['held-by-both', 'untried'],
      ['upper-guard-removed', 'caught'],
      ['lower-guard-removed', 'survived'],
    ]);
    expect(heard).toEqual(verdicts.map((v) => v.id));
    expect(fell).toEqual(['src/red.test.ts', 'src/red.test.ts fails before any mutation']);
    expect(acceptable(verdicts.slice(0, 1))).toBe(false);
    expect(report(verdicts)).toContain(
      'untried    held-by-the-red-file — src/red.test.ts fails before any mutation',
    );
    expect(report(verdicts)).toContain('4 mutations: 1 caught, 1 survived');
    expect(report(verdicts)).toContain('2 untried');
  });
});
