/** The last look of the browser budget: main and the change measured in turn against servers that stay up (D-497, D-505). */
import { describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SERVED_CONFIG } from './budget-browser-servers';
import {
  benchOf,
  forget,
  grepOf,
  runTest,
  takeTrials,
  type Asked,
  type Bench,
} from './budget-browser-trials';
import type { Side, Trial } from './budget-in-turn';

describe('the trials', () => {
  /** What the tests write on each side, trial by trial, and what the bench was told, in order. */
  const taken = async (
    written: Readonly<Record<Side, readonly Trial[]>>,
    asked: Partial<Asked> = {},
    bench: Partial<Bench> = {},
  ): Promise<{
    readonly verdict: Awaited<ReturnType<typeof takeTrials>>;
    readonly told: readonly string[];
    readonly recorded: unknown;
  }> => {
    const folder = mkdtempSync(join(tmpdir(), 'purlay-budget-trials-'));
    const trialsFile = join(folder, 'trials.json');
    const left = { main: [...written.main], change: [...written.change] };
    const told: string[] = [];
    try {
      const verdict = await takeTrials(
        {
          titles: new Map([['a', 'one']]),
          run: { project: 'dark', shard: 1 },
          sources: { main: 'main-source', change: '.' },
          folders: { main: folder, change: folder },
          files: [],
          read: (side) => Promise.resolve(left[side].shift() ?? {}),
          unused: false,
          trialsFile,
          ...asked,
        },
        {
          start: () => {
            told.push('start');
            return Promise.resolve({
              stop: () => {
                told.push('stop');
                return Promise.resolve();
              },
            });
          },
          runTest: ({ side, title }) => {
            told.push(`${side} ${title}`);
            return Promise.resolve(0);
          },
          ...bench,
        },
      );
      return {
        verdict,
        told,
        recorded: existsSync(trialsFile)
          ? (JSON.parse(readFileSync(trialsFile, 'utf8')) as unknown)
          : undefined,
      };
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  };

  test('start the servers once, take one test at a time on both sides, and stop the servers', async () => {
    const { verdict, told, recorded } = await taken(
      { main: [{ a: 100, b: 100 }, { c: 100 }], change: [{ a: 100, b: 101 }, { c: 100 }] },
      {
        titles: new Map([
          ['a', 'one'],
          ['c', 'two'],
          ['b', 'one'],
        ]),
      },
    );
    expect(verdict.code).toBe(0);
    // Two numbers of one test are one run of it.
    expect(told).toEqual(['start', 'main one', 'change one', 'main two', 'change two', 'stop']);
    expect(recorded).toEqual({
      a: { main: [100], change: [100] },
      b: { main: [100], change: [101] },
      c: { main: [100], change: [100] },
    });
  });

  test('throw away the first of each side on a machine no browser has run on', async () => {
    const { verdict, told, recorded } = await taken(
      { main: [{ a: 300 }, { a: 100 }], change: [{ a: 100 }, { a: 100 }] },
      { unused: true },
    );
    expect(verdict.code).toBe(0);
    expect(told).toHaveLength(6);
    expect(recorded).toEqual({ a: { main: [100], change: [100] } });
  });

  test('refuse the change when a test fails, on either side, take none after it, and stop the servers', async () => {
    for (const bad of ['main', 'change'] as const) {
      const told: string[] = [];
      const { verdict, told: servers } = await taken(
        { main: [{ a: 100 }], change: [{ a: 100 }] },
        {
          titles: new Map([
            ['a', 'one'],
            ['b', 'two'],
          ]),
        },
        {
          runTest: ({ side }) => {
            told.push(side);
            return Promise.resolve(side === bad ? 3 : 0);
          },
        },
      );
      expect(verdict).toEqual({
        code: 1,
        lines: [`measuring ${bad} again failed (exit 3)`],
      });
      expect(told).toEqual(bad === 'main' ? ['main'] : ['main', 'change']);
      expect(servers).toEqual(['start', 'stop']);
    }
  });

  test('refuse the change when a server does not start, and say why', async () => {
    const { verdict } = await taken(
      { main: [], change: [] },
      {},
      { start: () => Promise.reject(new Error('the server of main did not start')) },
    );
    expect(verdict).toEqual({ code: 1, lines: ['the server of main did not start'] });
  });
});

describe('a slow runner, as recorded', () => {
  /** The trials on the runner of this file, the change `slower` in `only`, ended by the time after so many passes. */
  const onRunner = async (
    file: string,
    passes: number,
    slower = 1,
    only = '',
  ): Promise<{
    readonly verdict: Awaited<ReturnType<typeof takeTrials>>;
    readonly asked: readonly string[];
  }> => {
    const recorded = JSON.parse(readFileSync(join(import.meta.dir, file), 'utf8')) as {
      readonly titles: Readonly<Record<string, string>>;
      readonly kept: Trial;
      readonly first: Trial;
      readonly rounds: Readonly<Record<string, Readonly<Record<Side, readonly Trial[]>>>>;
    };
    const asked: string[] = [];
    const time = new AbortController();
    const made = (side: Side, trial: Trial): Trial =>
      Object.fromEntries(
        Object.entries(trial).map(([name, value]) => [
          name,
          side === 'change' && name === only ? value * slower : value,
        ]),
      );
    const rounds = new Map<string, number>();
    let last: { readonly side: Side; readonly title: string } | undefined;
    let taken = 0;
    const folder = mkdtempSync(join(tmpdir(), 'purlay-budget-slow-'));
    try {
      const verdict = await takeTrials(
        {
          titles: new Map(Object.entries(recorded.titles)),
          run: { project: 'dark', shard: 3 },
          sources: { main: 'main-source', change: '.' },
          folders: { main: folder, change: folder },
          files: [],
          read: (side) => {
            const key = `${side} ${last?.title ?? ''}`;
            const round = rounds.get(key) ?? 0;
            rounds.set(key, round + 1);
            return Promise.resolve(
              made(side, recorded.rounds[last?.title ?? '']?.[side][round] ?? {}),
            );
          },
          unused: false,
          trialsFile: join(folder, 'trials.json'),
          first: made('change', recorded.first),
          kept: [recorded.kept],
          timeIsUp: time.signal,
        },
        {
          start: () => Promise.resolve({ stop: () => Promise.resolve() }),
          runTest: ({ side, title }) => {
            last = { side, title };
            taken += 1;
            // The pass the time falls in is ended, as the real one is.
            if (taken > passes) time.abort();
            if (taken > passes) return Promise.resolve(143);
            if (side === 'main') asked.push(title);
            return Promise.resolve(0);
          },
        },
      );
      return { verdict, asked };
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  };

  describe('ten times as slow (#2987)', () => {
    const onIt = async (
      passes: number,
      slower = 1,
    ): Promise<Awaited<ReturnType<typeof takeTrials>>> =>
      (await onRunner('budget-browser-slow-runner.json', passes, slower, 'Timeline scroll'))
        .verdict;
    /** A round of each of its four tests is eight passes; the job was cut after sixteen. */
    const ONE_ROUND = 8;

    test('is said by main’s own code, and the change that did nothing to it passes on the passes there were', async () => {
      const { code, lines } = await onIt(ONE_ROUND);
      expect(lines[0]).toStartWith('a slow runner: main’s own code takes ');
      expect(
        lines.filter((line) => line.includes('NOT JUDGED') || line.includes('REGRESSED')),
      ).toEqual([]);
      expect(code).toBe(0);
    });

    test('refuses a real regression on it, after one round and after two', async () => {
      for (const passes of [ONE_ROUND, ONE_ROUND + 4]) {
        const { code, lines } = await onIt(passes, 1.5);
        expect(code).toBe(1);
        expect(lines[0]).toStartWith('a slow runner: ');
        const refused = lines.filter((line) => /NOT JUDGED|REGRESSED/.test(line));
        expect(refused).toHaveLength(1);
        expect(refused[0]).toStartWith('Timeline scroll: ');
      }
    });

    test('refuses what it had no time for: a time that is up says nothing good of a number', async () => {
      const { code, lines } = await onIt(3);
      expect(code).toBe(1);
      expect(lines).toContain('Timeline scroll: NOT JUDGED: the time was up before a round of it');
    });
  });

  // Job 164153434026 called its sub-group fold slower on two rounds: 595.6 and 631.1 ms against main's 398.7 and 550.1. The
  // change does not touch it, and passed on the next runner.
  describe('four times as slow (#3131)', () => {
    const LATE = 'budget-browser-late-runner.json';
    /** A round of each of its six tests, and a second of the four that the first left in doubt. */
    const PASSES = 12 + 8;

    test('measures again first what the first round left in doubt', async () => {
      const { asked } = await onRunner(LATE, PASSES + 2);
      expect(asked).toEqual([
        'labels',
        'levels',
        'column',
        'timeline',
        'links',
        'calendar',
        'labels',
        'levels',
        'column',
        'timeline',
        // And not the Calendar, which its one round and the change's pass before it clear.
        'levels',
      ]);
    });

    test('calls nothing slower on two rounds: the fold was not judged, and every other number held', async () => {
      const { lines, code, unjudged } = (await onRunner(LATE, PASSES)).verdict;
      expect({ code, unjudged }).toEqual({ code: 1, unjudged: true });
      expect(lines.join('\n')).not.toContain('REGRESSED');
      expect(lines.filter((line) => line.includes('NOT JUDGED'))).toEqual([
        'projects sub-group fold at 4× CPU, to the frame, median: NOT JUDGED: 613.4 ms (595.6, 631.1), main 474.4 ms (398.7, 550.1), 1.29 times main on too few rounds to call it slower (rounds: 2 of 4, the time was up)',
      ]);
    });
  });
});

describe('the real servers and tests', () => {
  test('are of the checkouts named: one that is not there starts nothing and runs nothing', async () => {
    const bench = benchOf();
    const run = { project: 'chromium-dark', shard: 1 };
    const gone = join(tmpdir(), 'purlay-budget-no-such-checkout');
    const refusal = (asked: () => Promise<unknown>): Promise<string> =>
      asked().then(
        () => 'none',
        (error: unknown) => String(error),
      );
    expect(await refusal(() => bench.start({ main: gone, change: gone }, run))).toContain('ENOENT');
    expect(
      await refusal(() => bench.runTest({ side: 'main', source: gone, run, title: 'one' })),
    ).toContain('ENOENT');
  });
});

describe('running the tests behind the numbers', () => {
  test('names each whole: neither a longer title that ends or begins alike nor a sign of its own matches', () => {
    // As Playwright writes what it matches: the project, the file, the groups and the title.
    const matched = (title: string, asked: string): boolean =>
      new RegExp(grepOf(asked)).test(` chromium-dark ${title}`);
    const title = 'performance.e2e.ts cold load at 4× CPU (16 ms), a/b: p95 + max?';
    expect(matched(title, title)).toBe(true);
    expect(matched(`${title} again`, title)).toBe(false);
    expect(matched(`projects-${title}`, title)).toBe(false);
    expect(matched(title.replace('(16 ms)', '16 ms'), title)).toBe(false);
  });

  test('is alone on one worker, in the checkout given, for its project and shard, and answers the exit code', async () => {
    const asked: { command: string[]; cwd: string; env: Record<string, string | undefined> }[] = [];
    const spawn: Parameters<typeof runTest>[2] = (command, { cwd, env }) => {
      asked.push({ command, cwd, env });
      return { exited: Promise.resolve(3) };
    };
    const run = { project: 'chromium-dark', shard: 2 };
    const title = 'a.e2e.ts one';
    const main = { side: 'main', source: 'main-source', run, title } as const;
    expect(await runTest(main, undefined, spawn)).toBe(3);
    const change = {
      ...main,
      side: 'change',
      source: '.',
      run: { ...run, shard: undefined },
    } as const;
    await runTest(change, undefined, spawn);
    expect(asked[0]?.cwd).toBe('main-source/apps/web');
    // Through the change's own command, whichever side is measured: one that would not exit holds the job (D-499).
    const started = asked.map(({ command }) => command[2] ?? '');
    expect(started[0]).toEndWith('/apps/web/scripts/e2e-run.ts');
    expect(existsSync(started[0] ?? '')).toBe(true);
    expect(started[1]).toBe(started[0] ?? '');
    expect(asked[0]?.command).toContain('--workers=1');
    // Against the server that is up: the checkout's own configuration would start another.
    expect(asked[0]?.command).toContain(`--config=${SERVED_CONFIG}`);
    expect(asked[0]?.env['PURLAY_E2E_PORT']).not.toBe(asked[1]?.env['PURLAY_E2E_PORT'] ?? '');
    expect(asked[0]?.command.at(-1)).toBe(grepOf(title));
    expect(asked[0]?.env).toMatchObject({
      PURLAY_E2E_PROJECT: 'chromium-dark',
      PURLAY_E2E_PERFORMANCE: 'only',
      PURLAY_E2E_MEASURING_SHARD: '2',
    });
    expect(asked[1]?.env['PURLAY_E2E_MEASURING_SHARD']).toBeUndefined();
  });

  test('forgets the numbers of the files named and no others, there or not', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'purlay-budget-forget-'));
    try {
      for (const name of ['one-dark.json', 'one-light.json', 'two-dark.json'])
        writeFileSync(join(folder, name), '{}');
      await forget(folder, 'dark', ['one', 'one', 'gone']);
      const left = [...new Bun.Glob('*').scanSync(folder)].sort();
      expect(left).toEqual(['one-light.json', 'two-dark.json']);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
