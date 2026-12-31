/** What a test may not do with the clock, and what reads like it and may (D-498). The list and its commands: `size-ceilings.test.ts`. */
import { describe, expect, test } from 'bun:test';
import { ESLint, Linter } from 'eslint';
import { join, resolve } from 'node:path';
import tseslint from 'typescript-eslint';
import measuringFiles from '../apps/web/e2e/measuring-files.json' with { type: 'json' };
import { clockWait, LIST, readList, type Sizes } from './size-ceilings.mjs';
import { sizesIn } from './size-ratchet';

// The configuration takes a second to load, more on a busy machine: before the tests, so that it counts against none of them.
const eslint = new ESLint();
await eslint.calculateConfigForFile('eslint.config.mjs');

const FILE = 'apps/api/src/a.test.ts';
const ROOT = resolve('/repository');
const { limits } = readList();

/** What the rule says of a test's source, when the list gives it `ceilings`. */
const said = (source: string, ceilings: Sizes = {}): readonly Linter.LintMessage[] => {
  const rule = clockWait({ limits, exemptFromLines: {}, ceilings: { [FILE]: ceilings } }, ROOT);
  return new Linter({ cwd: ROOT }).verify(
    source,
    [
      {
        files: ['**/*.ts'],
        languageOptions: { parser: tseslint.parser },
        plugins: { purlay: { rules: { 'clock-wait': rule } } },
        rules: { 'purlay/clock-wait': 'error' },
      },
    ],
    { filename: join(ROOT, FILE) },
  );
};
/** The lines of a source that wait or bound a time. */
const lines = (...source: readonly string[]): readonly number[] =>
  said(source.join('\n')).map((message) => message.line);

const PROMISED = "import { setTimeout as pause } from 'node:timers/promises';";

describe('a wait on the clock', () => {
  test.each([
    ['a browser test’s fixed wait, however short', 'await page.waitForTimeout(1);'],
    ['a sleep of 50 ms', 'await Bun.sleep(50);'],
    ['one that holds the thread', 'Bun.sleepSync(80);'],
    ['a timer that resolves a promise', 'await new Promise((done) => setTimeout(done, 100));'],
    [
      'one that does so in a function',
      'await new Promise((done) => { setTimeout(() => { done(1); }, 100); });',
    ],
    ['one by its global object', 'await new Promise((done) => globalThis.setTimeout(done, 100));'],
    [
      'one that resolves a promise made apart',
      'const held = Promise.withResolvers(); setTimeout(() => held.resolve(1), 100);',
    ],
    [
      'the same, taken apart',
      'const { promise, resolve } = Promise.withResolvers(); setTimeout(resolve, 100);',
    ],
    ['a sleep whose length is a constant', 'const HOLD = 2 * 40; await Bun.sleep(HOLD - 10);'],
    ['one that is long in one case', 'await Bun.sleep(slow ? 200 : 5);'],
    ['one whose length another file has', "import { HOLD } from './hold'; await Bun.sleep(HOLD);"],
    ['one whose length may change', 'let length = 5; length = 500; await Bun.sleep(length);'],
  ])('%s is refused', (_what, source) => {
    expect(lines(source)).toEqual([1]);
  });

  test('is the promise of `node:timers/promises`, by any name', () => {
    expect(lines(PROMISED, 'await pause(100);')).toEqual([2]);
    expect(
      lines("import * as timers from 'timers/promises';", 'await timers.setTimeout(100);'),
    ).toEqual([2]);
  });

  test('says what to write instead, and that the list takes no more', () => {
    const [message = ''] = said('await Bun.sleep(100);').map((each) => each.message);
    for (const part of ['Wait for the event itself', 'expect.poll', 'fake clock', LIST, 'D-498'])
      expect(message).toContain(part);
  });

  test.each([
    ['two constants made of each other', 'const a = b; const b = a; await Bun.sleep(a);'],
    ['a constant made of itself', 'const a = a + 1; await Bun.sleep(a);'],
  ])('%s is a length that cannot be read', (_what, source) => {
    expect(lines(source)).toEqual([1]);
  });

  test('is read where one constant is used twice', () => {
    expect(lines('const TURN = 10; await Bun.sleep(TURN + TURN);')).toEqual([]);
  });

  test('is `sleep` imported from `bun`, by any name', () => {
    expect(lines("import { sleep } from 'bun';", 'await sleep(100);')).toEqual([2]);
    expect(lines("import { sleepSync as hold } from 'bun';", 'hold(100);')).toEqual([2]);
    expect(lines("import * as bun from 'bun';", 'await bun.sleep(100);')).toEqual([2]);
    expect(lines("import { sleep } from 'bun';", 'await sleep(5);')).toEqual([]);
    expect(lines("import { sleep } from './turns';", 'await sleep(100);')).toEqual([]);
  });

  test.each([
    ['a turn given to something else', 'await Bun.sleep(5);'],
    ['a timer told no time', 'await new Promise((done) => setTimeout(done));'],
    ['one that is short in every case', 'await Bun.sleep(first ? 20 : 5);'],
    ['a constant under 50 ms', 'const TURN = 100 / 5; await Bun.sleep(TURN);'],
    ['a deadline that rejects', 'new Promise((_, reject) => setTimeout(reject, 5000));'],
    [
      'a deadline that rejects and lets go of what it held',
      'const a = Promise.withResolvers(); setTimeout(() => { b.reject(1); a.resolve(1); }, 5000);',
    ],
    ['a timer that resolves nothing', 'setTimeout(() => { draw(); }, 100);'],
    [
      'a `setTimeout` the test gives itself',
      'const setTimeout = later; new Promise((done) => setTimeout(done, 100));',
    ],
  ])('%s is not one', (_what, source) => {
    expect(lines(source)).toEqual([]);
  });
});

describe('a helper that sleeps for what it is given', () => {
  const HELPER = 'const pause = (ms) => new Promise((done) => setTimeout(done, ms));';
  test('is counted where the file calls it, by the length it is given there', () => {
    expect(lines(HELPER, 'await pause(200);', 'await pause(5);', 'await pause(LONG);')).toEqual([
      2, 4,
    ]);
    expect(
      lines('function pause(ms = 100) { return Bun.sleep(ms); }', 'pause();', 'pause(1);'),
    ).toEqual([2]);
  });
  test('is counted itself when another file or function may call it', () => {
    expect(lines(`export ${HELPER}`)).toEqual([1]);
    expect(lines(HELPER, 'export { pause };')).toEqual([1]);
    expect(lines(HELPER, 'withWait(pause);')).toEqual([1]);
    expect(lines('const tools = { pause: (ms) => Bun.sleep(ms) };')).toEqual([1]);
  });
});

describe('a bound on elapsed time', () => {
  const START = 'const started = performance.now();';
  test.each([
    [
      'a difference of two readings',
      [START, 'expect(performance.now() - started).toBeLessThan(500);'],
    ],
    [
      'one with a name',
      [START, 'const took = Date.now() - started;', 'expect(took).toBeGreaterThan(5);'],
    ],
    [
      'one between two names',
      [START, 'const over = performance.now();', 'expect(over - started).toBeLessThan(9);'],
    ],
    ['one rounded', [START, 'expect(Math.round(Date.now() - started)).toBeLessThanOrEqual(9);']],
    [
      'one whose start is set later',
      ['let at = 0;', 'at = performance.now();', 'expect(performance.now() - at).toBeLessThan(9);'],
    ],
    [
      'one read in the page',
      [
        'const at = await page.evaluate(() => performance.now());',
        'const took = (await page.evaluate(() => performance.now())) - at;',
        'expect(took).toBeLessThan(9);',
      ],
    ],
    [
      'one refused the other way round',
      [START, 'expect(performance.now() - started).not.toBeGreaterThan(9);'],
    ],
    [
      'one asked softly',
      [START, 'expect.soft(performance.now() - started).not.toBeGreaterThan(9);'],
    ],
    [
      'one said to be a number',
      [START, 'expect((performance.now() - started) as number).toBeLessThan(9);'],
    ],
    [
      'one whose readings are said to be numbers',
      [
        'const started = performance.now() as number;',
        'const took = (performance.now() as number) - started!;',
        'expect(took satisfies number).toBeLessThan(9);',
      ],
    ],
  ] as const)('%s is refused', (_what, source) => {
    expect(lines(...source)).toEqual([source.length]);
  });

  test.each([
    ['a number', 'expect(rows.length - 1).toBeLessThan(5);'],
    ['a stored date near now', 'expect(row.expiresAt.getTime() - Date.now()).toBeLessThan(5);'],
    [
      'a time under a fake clock',
      'const at = clock.now(); expect(clock.now() - at).toBeLessThan(5);',
    ],
    ['a name made of itself', 'let n = 0; n = n + 1; expect(n - 1).toBeLessThan(5);'],
    ['nothing at all', 'expect().toBeLessThan(5);'],
  ])('%s is not one', (_what, source) => {
    expect(lines(source)).toEqual([]);
  });

  test('says to look at what happened, not at how long it took', () => {
    const [found] = said(`${START} expect(performance.now() - started).toBeLessThan(5);`);
    expect(found?.message).toContain('which came first');
  });
});

describe('a file the list names', () => {
  const two = 'await Bun.sleep(100);\nawait Bun.sleep(200);';
  test('may wait as often as it did, and one more is refused with every line named', () => {
    expect(said(two, { waits: [2] })).toEqual([]);
    expect(said(two, { waits: [3] })).toEqual([]);
    const over = said(`${two}\nawait page.waitForTimeout(9);`, { waits: [2] });
    expect(over).toHaveLength(1);
    expect(over[0]?.message).toContain('it may have 2 such places and has 3, on lines 1, 2, 3');
  });
  test('may not take a time bound for a wait it gave up', () => {
    const bound = 'const at = Date.now();\nexpect(Date.now() - at).toBeLessThan(5);';
    expect(said(bound, { waits: [2] })).toHaveLength(1);
  });
  test('is counted by the commands as lint counts it: one number for each measure', () => {
    expect(sizesIn(two, FILE, limits)).toEqual({ waits: [2] });
    expect(sizesIn('await Bun.sleep(1);', FILE, limits)).toEqual({});
  });
});

describe('where the rule holds', () => {
  const ruleOn = async (path: string): Promise<unknown> => {
    const config = (await eslint.calculateConfigForFile(path)) as {
      rules: Record<string, unknown>;
    };
    return config.rules['purlay/clock-wait'];
  };
  test.each([
    'apps/web/src/a.test.tsx',
    'apps/web/src/testing/user.ts',
    'apps/api/src/features/projects/testing.ts',
    'apps/api/src/features/chat/degradation.testing.ts',
    'packages/db/src/a.integration.test.ts',
    'scripts/a.test.ts',
    'apps/web/e2e/a.e2e.ts',
    'apps/web/e2e/support.ts',
  ])('%s', async (path) => {
    expect(await ruleOn(path)).toEqual([2]);
  });

  // A line more in this list takes a file out of the rule with nothing counted, so the list is said here again.
  test('leaves out these files and no others', () => {
    expect(measuringFiles).toEqual({
      shards: {
        '1': ['**/performance.e2e.ts', '**/feed-scale.e2e.ts', '**/chat-feed-motion.e2e.ts'],
        '2': ['**/projects-performance.e2e.ts'],
        '3': [
          '**/projects-performance-plan.e2e.ts',
          '**/projects-performance-groups.e2e.ts',
          '**/projects-performance-bands.e2e.ts',
        ],
      },
      helpers: ['**/projects-measuring.ts'],
    });
  });

  test('not on what ships, nor on the files that measure the browser', async () => {
    for (const path of [
      'apps/web/src/a.tsx',
      'scripts/a.ts',
      'apps/web/e2e/performance.e2e.ts',
      'apps/web/e2e/projects-performance-plan.e2e.ts',
      'apps/web/e2e/projects-measuring.ts',
    ])
      expect({ path, rule: await ruleOn(path) }).toEqual({ path, rule: undefined });
  });
});
