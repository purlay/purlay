/** The last look of the browser budget: main and the change measured in turn, judged by the middle of each (D-497). */
import { describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  forget,
  grepOf,
  inTurn,
  judgeTrials,
  runTests,
  type Trial,
  type Trials,
} from './budget-browser-trials';

/** Hands out each side's trials in order, and keeps which side was asked for which numbers. */
const measuring = (
  main: readonly Trial[],
  change: readonly Trial[],
): {
  readonly asked: (readonly [string, readonly string[]])[];
  readonly measure: Parameters<typeof inTurn>[1];
} => {
  const left = { main: [...main], change: [...change] };
  const asked: (readonly [string, readonly string[]])[] = [];
  return {
    asked,
    measure: (side, names): Promise<Trial> => {
      asked.push([side, names]);
      return Promise.resolve(left[side].shift() ?? {});
    },
  };
};
const values = (name: string, ...each: number[]): Trial[] =>
  each.map((value) => ({ [name]: value }));
const trialsOf = (main: readonly (number | null)[], change: readonly (number | null)[]): Trials =>
  new Map([['a', { main, change }]]);

describe('measuring in turn', () => {
  test('alternates main and the change, so what drifts on the machine drifts for both', async () => {
    const { asked, measure } = measuring(values('a', 100, 120, 100), values('a', 100, 160, 100));
    const trials = await inTurn(['a'], measure);
    expect(asked.map(([side]) => side)).toEqual([
      'main',
      'change',
      'main',
      'change',
      'main',
      'change',
    ]);
    expect([...trials]).toEqual([['a', { main: [100, 120, 100], change: [100, 160, 100] }]]);
  });

  test('stops after two when a third could change nothing, whichever way they point', async () => {
    for (const change of [100, 200]) {
      const { asked, measure } = measuring(values('a', 100, 104), values('a', change, change + 4));
      await inTurn(['a'], measure);
      expect(asked, String(change)).toHaveLength(4);
    }
  });

  test('never stops where a third would have given the other verdict', async () => {
    // Every pair of trials on a grid around the limit, with every third: stopping early must agree with going on.
    const grid = [80, 100, 120, 130, 150];
    for (const m1 of grid)
      for (const m2 of grid)
        for (const c1 of grid)
          for (const c2 of grid) {
            const { measure } = measuring(values('a', m1, m2), values('a', c1, c2));
            const early = await inTurn(['a'], measure);
            if (early.get('a')?.main.length !== 2) continue;
            const said = judgeTrials(early).regressed;
            for (const m3 of grid)
              for (const c3 of grid)
                if (judgeTrials(trialsOf([m1, m2, m3], [c1, c2, c3])).regressed !== said)
                  throw new Error(
                    `stopped at ${String([m1, m2])} and ${String([c1, c2])}, before ${String([m3, c3])}`,
                  );
          }
  });

  test('measures a third time only the numbers still open', async () => {
    const { asked, measure } = measuring(
      [{ a: 100, b: 100 }, { a: 100, b: 100 }, { b: 100 }],
      [{ a: 100, b: 100 }, { a: 100, b: 150 }, { b: 100 }],
    );
    const trials = await inTurn(['a', 'b'], measure);
    expect(asked.map(([, names]) => names)).toEqual([
      ['a', 'b'],
      ['a', 'b'],
      ['a', 'b'],
      ['a', 'b'],
      ['b'],
      ['b'],
    ]);
    expect(judgeTrials(trials).regressed).toBe(false);
  });

  test('stops at once for a number a side did not measure: its verdict is given', async () => {
    const { asked, measure } = measuring([{}], values('a', 100));
    const trials = await inTurn(['a'], measure);
    expect(asked).toHaveLength(2);
    expect(judgeTrials(trials).regressed).toBe(true);
  });
});

describe('the verdict', () => {
  test('is by the middle of each side: one bad trial on either fails nothing and hides nothing', () => {
    expect(judgeTrials(trialsOf([100, 100, 100], [100, 100, 300])).regressed).toBe(false);
    expect(judgeTrials(trialsOf([100, 100, 300], [140, 140, 140])).regressed).toBe(true);
  });

  test('catches 30% where half as much again used to pass, and lets a fifth pass', () => {
    expect(judgeTrials(trialsOf([100, 100, 100], [130, 130, 130])).regressed).toBe(true);
    expect(judgeTrials(trialsOf([100, 100, 100], [125, 125, 125])).regressed).toBe(false);
  });

  test('of a small number asks for 5 ms and 10, which one machine’s own swing is under', () => {
    expect(judgeTrials(trialsOf([4, 4, 4], [10, 10, 10])).regressed).toBe(false);
    expect(judgeTrials(trialsOf([9, 9, 9], [14, 14, 14])).regressed).toBe(false);
    expect(judgeTrials(trialsOf([9, 9, 9], [15, 15, 15])).regressed).toBe(true);
  });

  test('of nothing is a failure, and so is a number either side missed in any trial', () => {
    expect(judgeTrials(new Map()).regressed).toBe(true);
    expect(judgeTrials(trialsOf([100, 100], [100, null])).lines).toEqual([
      'a: not measured again in every trial — REGRESSED',
    ]);
    expect(judgeTrials(trialsOf([100, null], [100, 100])).lines).toEqual([
      'a: main did not measure it here — REGRESSED',
    ]);
  });
});

describe('running the tests behind the numbers', () => {
  test('names each whole: neither a longer title that ends or begins alike nor a sign of its own matches', () => {
    // As Playwright writes what it matches: the project, the file, the groups and the title.
    const matched = (title: string, asked: string): boolean =>
      new RegExp(grepOf([asked])).test(` chromium-dark ${title}`);
    const title = 'performance.e2e.ts cold load at 4× CPU (16 ms), a/b: p95 + max?';
    expect(matched(title, title)).toBe(true);
    expect(matched(`${title} again`, title)).toBe(false);
    expect(matched(`projects-${title}`, title)).toBe(false);
    expect(matched(title.replace('(16 ms)', '16 ms'), title)).toBe(false);
    expect(new RegExp(grepOf(['a b', 'c d'])).test(' chromium-dark c d')).toBe(true);
  });

  test('is alone on one worker, in the checkout given, for its project and shard, and answers the exit code', async () => {
    const asked: { command: string[]; cwd: string; env: Record<string, string | undefined> }[] = [];
    const spawn: Parameters<typeof runTests>[3] = (command, { cwd, env }) => {
      asked.push({ command, cwd, env });
      return { exited: Promise.resolve(3) };
    };
    const run = { project: 'chromium-dark', shard: 2 };
    expect(await runTests('main-source', run, ['a.e2e.ts one'], spawn)).toBe(3);
    await runTests('.', { ...run, shard: undefined }, ['a.e2e.ts one'], spawn);
    expect(asked[0]?.cwd).toBe('main-source/apps/web');
    // Through the change's own command, whichever side is measured: one that would not exit holds the job (D-499).
    const started = asked.map(({ command }) => command[2] ?? '');
    expect(started[0]).toEndWith('/apps/web/scripts/e2e-run.ts');
    expect(existsSync(started[0] ?? '')).toBe(true);
    expect(started[1]).toBe(started[0] ?? '');
    expect(asked[0]?.command).toContain('--workers=1');
    expect(asked[0]?.command.at(-1)).toBe(grepOf(['a.e2e.ts one']));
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
