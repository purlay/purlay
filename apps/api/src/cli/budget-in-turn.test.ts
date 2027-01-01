/** A time compared with main's on one machine: in turn, no more often than the verdict needs, refused on two things (D-505). */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inTurn, judgeTrials, type Judgement, type Trial, type Trials } from './budget-in-turn';
import { middleOf } from './budget-latency-verdict';

const LINE = 200;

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
const values = (name: string, each: readonly number[]): Trial[] =>
  each.map((value) => ({ [name]: value }));
const trialsOf = (main: readonly (number | null)[], change: readonly (number | null)[]): Trials =>
  new Map([['a', { main, change }]]);
/** What the rule makes of these trials: how many rounds it took of them, and whether it refused. */
const settled = async (
  main: readonly number[],
  change: readonly number[],
  line?: number,
): Promise<{ readonly rounds: number; readonly regressed: boolean }> => {
  const { asked, measure } = measuring(values('a', main), values('a', change));
  const trials = await inTurn([['a']], measure, line);
  return { rounds: asked.length / 2, regressed: judgeTrials(trials, line).regressed };
};

describe('measuring in turn', () => {
  test('alternates main and the change, so what drifts on the machine drifts for both', async () => {
    const { asked, measure } = measuring(
      values('a', [100, 101, 102, 103]),
      values('a', [140, 141, 142, 143]),
    );
    const trials = await inTurn([['a']], measure);
    expect(asked.map(([side]) => side)).toEqual(
      Array.from({ length: 4 }, () => ['main', 'change']).flat(),
    );
    expect([...trials]).toEqual([
      ['a', { main: [100, 101, 102, 103], change: [140, 141, 142, 143] }],
    ]);
  });

  test('ends after one round when the change is near main, and only then', async () => {
    expect(await settled([100], [105])).toEqual({ rounds: 1, regressed: false });
    expect(await settled([100], [60])).toEqual({ rounds: 1, regressed: false });
    expect((await settled([100, 100, 100, 100], [106, 100, 100, 100])).rounds).toBe(3);
  });

  test('refuses nothing before the last round, however far apart the sides are', async () => {
    expect(await settled([100, 100, 100, 100], [900, 900, 900, 900])).toEqual({
      rounds: 4,
      regressed: true,
    });
  });

  test('stops only where no trial still to come could have refused the change', async () => {
    // Every three rounds on a grid around the limits, with every fourth: stopping at three must agree with going on.
    const grid = [80, 100, 120, 130, 150];
    let stopped = 0;
    for (const m1 of grid)
      for (const m2 of grid)
        for (const m3 of grid)
          for (const c1 of grid)
            for (const c2 of grid)
              for (const c3 of grid) {
                const { rounds, regressed } = await settled([m1, m2, m3], [c1, c2, c3]);
                if (rounds !== 3) continue;
                stopped++;
                expect(regressed).toBe(false);
                for (const m4 of [1, ...grid])
                  for (const c4 of [...grid, 10_000])
                    if (judgeTrials(trialsOf([m1, m2, m3, m4], [c1, c2, c3, c4])).regressed)
                      throw new Error(
                        `stopped at ${String([m1, m2, m3])}, ${String([c1, c2, c3])}`,
                      );
              }
    expect(stopped).toBeGreaterThan(1000);
  });

  test('measures again only the numbers still open', async () => {
    const { asked, measure } = measuring(
      [{ a: 100, b: 100 }, { b: 100 }, { b: 100 }],
      [{ a: 100, b: 110 }, { b: 100 }, { b: 100 }],
    );
    const trials = await inTurn([['a', 'b']], measure);
    expect(asked.map(([, names]) => names)).toEqual([
      ['a', 'b'],
      ['a', 'b'],
      ['b'],
      ['b'],
      ['b'],
      ['b'],
    ]);
    expect(judgeTrials(trials).regressed).toBe(false);
  });

  test('stops at once for a number a side did not measure: its verdict is given', async () => {
    const { asked, measure } = measuring([{}], values('a', [100]));
    const trials = await inTurn([['a']], measure);
    expect(asked).toHaveLength(2);
    expect(judgeTrials(trials).regressed).toBe(true);
  });
});

describe('when the time is up first (#2987)', () => {
  /** Rounds of 100 against these, ended by the time before the next, with what the change took before them. */
  const cut = (change: readonly number[], first?: number): ReturnType<typeof judgeTrials> =>
    judgeTrials(
      trialsOf(
        change.map(() => 100),
        change,
      ),
      Infinity,
      first === undefined ? {} : { a: first },
    );

  test('every group had its round before any had a second, and a half round is on neither side', async () => {
    const asked: string[] = [];
    const trials = await inTurn([['a'], ['b', 'c']], (side, names) => {
      asked.push(`${side} ${names.join(' ')}`);
      const value = side === 'main' ? 100 : 120;
      return Promise.resolve(asked.length > 5 ? undefined : { a: value, b: value, c: value });
    });
    expect(asked).toEqual(['main a', 'change a', 'main b c', 'change b c', 'main a', 'change a']);
    const once = { main: [100], change: [120] };
    expect(Object.fromEntries(trials)).toEqual({ a: once, b: once, c: once });
  });

  test('two rounds or three clear a number by the same two factors, and say how many they are', () => {
    expect(cut([110, 112])).toEqual({
      regressed: false,
      unjudged: false,
      uncompared: [],
      lines: [
        'a: 111.0 ms (110.0, 112.0), main 100.0 ms (100.0, 100.0) (rounds: 2 of 4, the time was up)',
      ],
    });
    expect(cut([110, 112, 130])).toMatchObject({ regressed: false, unjudged: false });
  });

  test('two rounds or three call no number slower, however far apart the sides are: it was not judged (#3131)', () => {
    expect(cut([150, 151])).toEqual({
      regressed: false,
      unjudged: true,
      uncompared: [],
      lines: [
        'a: NOT JUDGED: 150.5 ms (150.0, 151.0), main 100.0 ms (100.0, 100.0), 1.50 times main on too few rounds to call it slower (rounds: 2 of 4, the time was up)',
      ],
    });
    expect(cut([900, 900, 900])).toMatchObject({ regressed: false, unjudged: true });
    expect(cut([150, 151, 150, 151])).toMatchObject({ regressed: true, unjudged: false });
  });

  test('a number that is slower is a regression, whatever else was not judged', () => {
    const slower = { main: [100, 100, 100, 100], change: [150, 150, 150, 150] };
    const trials: Trials = new Map([
      ['a', { main: [], change: [] }],
      ['b', slower],
    ]);
    expect(judgeTrials(trials)).toMatchObject({ regressed: true, unjudged: true });
  });

  test('the numbers in doubt are measured first, once each had its round', async () => {
    const asked: string[] = [];
    // Neither is settled by its first round: the time being up, a would be cleared and b would not.
    const change: Trial = { a: 110, b: 150 };
    await inTurn(
      [['a'], ['b']],
      (side, [name = '']) => {
        if (side === 'main') asked.push(name);
        return Promise.resolve(side === 'main' ? { a: 100, b: 100 } : change);
      },
      Infinity,
      { a: 110, b: 150 },
    );
    expect(asked).toEqual(['a', 'b', 'b', 'b', 'b', 'a', 'a']);
  });

  test('one round clears only a change that was near main in it and before it', () => {
    expect(cut([112], 114).unjudged).toBe(false);
    expect(cut([112], 118).unjudged).toBe(true);
    expect(cut([118], 112).unjudged).toBe(true);
    // Nothing before it to go by, as where only the server changed.
    expect(cut([112]).unjudged).toBe(true);
    expect(cut([118], 112).lines[0]).toBe(
      'a: NOT JUDGED: 118.0 ms and 112.0 before it, main 100.0 ms, and the time was up after one round',
    );
  });

  test('a number without a round is not judged, never cleared for want of a measurement', () => {
    expect(cut([], 100)).toEqual({
      regressed: false,
      unjudged: true,
      uncompared: [],
      lines: ['a: NOT JUDGED: the time was up before a round of it'],
    });
  });

  test('a first round as quick as main’s had its verdict already', () => {
    expect(cut([104])).toEqual({
      regressed: false,
      unjudged: false,
      uncompared: [],
      lines: ['a: 104.0 ms (104.0), main 100.0 ms (100.0)'],
    });
  });
});

describe('the verdict', () => {
  const HUNDREDS = [100, 100, 100, 100];

  test('is by the middle of each side: a bad trial on either fails nothing and hides nothing', () => {
    expect(judgeTrials(trialsOf(HUNDREDS, [100, 100, 100, 900])).regressed).toBe(false);
    expect(judgeTrials(trialsOf([100, 100, 100, 900], [130, 130, 130, 130])).regressed).toBe(true);
  });

  test('believes a middle past its line only when the quickest trial is past its own', () => {
    expect(judgeTrials(trialsOf(HUNDREDS, [114, 140, 140, 140])).regressed).toBe(false);
    expect(judgeTrials(trialsOf(HUNDREDS, [116, 140, 140, 140])).regressed).toBe(true);
  });

  test('lets a quarter more pass, and nothing past it', () => {
    expect(judgeTrials(trialsOf(HUNDREDS, [125, 125, 125, 125])).regressed).toBe(false);
    expect(judgeTrials(trialsOf(HUNDREDS, [126, 126, 126, 126])).regressed).toBe(true);
  });

  test('of a small number asks for 5 ms and 10, which one machine’s own swing is under', () => {
    expect(judgeTrials(trialsOf([4, 4, 4, 4], [10, 10, 10, 10])).regressed).toBe(false);
    expect(judgeTrials(trialsOf([9, 9, 9, 9], [14, 14, 14, 14])).regressed).toBe(false);
    expect(judgeTrials(trialsOf([9, 9, 9, 9], [15, 15, 15, 15])).regressed).toBe(true);
  });

  test('says what it measured on both sides, and why it refuses', () => {
    expect(judgeTrials(trialsOf(HUNDREDS, [130, 130, 130, 130])).lines).toEqual([
      'a: 130.0 ms (130.0, 130.0, 130.0, 130.0), main 100.0 ms (100.0, 100.0, 100.0, 100.0) — REGRESSED: 1.30 times main',
    ]);
  });

  test('of nothing is a failure, and so is a number either side missed in any trial', () => {
    expect(judgeTrials(new Map()).regressed).toBe(true);
    expect(judgeTrials(trialsOf([100, 100], [100, null])).lines).toEqual([
      'a: not measured in every trial — REGRESSED',
    ]);
    expect(judgeTrials(trialsOf([100, null], [100, 100])).lines).toEqual([
      'a: main did not measure it here — REGRESSED',
    ]);
  });
});

describe('a line main holds', () => {
  test('is not crossed, however little slower the change is', async () => {
    expect(await settled([195, 196, 197, 198], [200, 201, 202, 203], LINE)).toEqual({
      rounds: 4,
      regressed: true,
    });
    expect((await settled([195], [200])).rounds).toBe(1);
  });

  test('is crossed only when every trial of both sides says so', async () => {
    expect(await settled([195, 201, 201], [200, 201, 201], LINE)).toEqual({
      rounds: 3,
      regressed: false,
    });
    expect(await settled([195, 196, 196], [200, 199, 199], LINE)).toEqual({
      rounds: 3,
      regressed: false,
    });
  });

  test('refuses nothing before the last round either: one that is no longer crossed is measured on', async () => {
    // Near main in its first round, across the line, and then far from it: two rounds say neither.
    expect(await settled([198, 110, 110, 110], [203, 190, 190, 190], LINE)).toEqual({
      rounds: 4,
      regressed: true,
    });
    expect(await settled([198, 110, 198, 198], [203, 190, 198, 198], LINE)).toEqual({
      rounds: 4,
      regressed: false,
    });
    const grid = [110, 150, 190, 198, 203, 240];
    for (const m1 of grid)
      for (const m2 of grid)
        for (const m3 of grid)
          for (const c1 of grid)
            for (const c2 of grid)
              for (const c3 of grid) {
                const main = [m1, m2, m3, m3];
                const change = [c1, c2, c3, c3];
                const { rounds, regressed } = await settled(main, change, LINE);
                if (regressed && rounds < 4)
                  throw new Error(
                    `refused after ${String(rounds)}: ${String(main)}, ${String(change)}`,
                  );
              }
  });

  test('refuses no change on a machine where main is past it too: the change is compared alone', async () => {
    expect(await settled([212], [214], LINE)).toEqual({ rounds: 1, regressed: false });
    expect((await settled([212, 212, 212, 212], [280, 280, 280, 280], LINE)).regressed).toBe(true);
  });
});

/**
 * The 160 cohort jobs GitHub kept on 2026-12-24: the first p95 of every module with independent and company sessions, then
 * of chat alone. The two cells run the same code, so each job holds two pairs of one machine measuring one thing twice.
 */
describe('on the browser trials the rule before refused (D-497)', () => {
  // Each as CI measured it, in three rounds or two: job 159193763713 was of a client byte for byte main's, the other two of a
  // Calendar made slower on purpose.
  const cleared = (main: readonly number[], change: readonly number[]): boolean => {
    const { regressed, unjudged } = judgeTrials(trialsOf(main, change));
    return !regressed && !unjudged;
  };

  test('unchanged code is cleared: its quickest trial is main’s', () => {
    expect(cleared([225.6, 151.8, 150.4], [246.7, 160.9, 205])).toBe(true);
    expect(cleared([184.8, 183.1, 271.4], [305.7, 260.8, 189.2])).toBe(true);
  });

  test('code made slower is not', () => {
    expect(cleared([88.4, 90.3, 91.4], [118.2, 112.3, 114])).toBe(false);
    expect(cleared([83.6, 84.7], [111.3, 124.7])).toBe(false);
  });
});

describe('on the browser trials GitHub kept (#3131)', () => {
  type Sides = readonly [main: readonly number[], change: readonly number[]];
  const { slower, rounds } = JSON.parse(
    readFileSync(join(import.meta.dir, 'budget-in-turn-recorded.json'), 'utf8'),
  ) as { readonly slower: readonly Sides[]; readonly rounds: Record<string, readonly Sides[]> };
  const recorded = Object.values(rounds).flat();
  const cutAfter = (count: number, [main, change]: Sides, times = 1): Judgement =>
    judgeTrials(
      trialsOf(
        main.slice(0, count),
        change.slice(0, count).map((value) => value * times),
      ),
    );
  /** What share of these are as asked. */
  const share = (all: readonly Judgement[], is: (judgement: Judgement) => boolean): number =>
    all.filter(is).length / all.length;

  /**
   * Four rounds of every recorded number: its own, then those of the next of the same number brought to its level. Of each
   * round either side may be main's, as none of these changes was slower.
   */
  const fourRounds = Object.values(rounds).flatMap((legs) =>
    legs.flatMap(([main, change], at) => {
      const level = middleOf([...main, ...change]);
      const more = [...legs.slice(at), ...legs.slice(0, at)].flatMap(([mains, changes]) => {
        const its = middleOf([...mains, ...changes]);
        return mains.map((value, round) => [value / its, (changes[round] ?? NaN) / its] as const);
      });
      if (more.length < 4) return [];
      const four = more.slice(0, 4);
      return ([0, 1] as const).map((side): Sides => [
        four.map((round) => round[side] * level),
        four.map((round) => round[side === 0 ? 1 : 0] * level),
      ]);
    }),
  );

  test('no change is called slower, with the time up after any round', () => {
    for (const count of [1, 2, 3, 4])
      for (const sides of recorded) expect(cutAfter(count, sides).regressed).toBe(false);
  });

  test('a change that four rounds cleared was past both factors on its first two or three', () => {
    const cleared = recorded.filter(([main]) => main.length === 4);
    const tooSoon = cleared.filter((sides) =>
      [2, 3].some((count) => cutAfter(count, sides).unjudged),
    );
    expect(tooSoon.length).toBeGreaterThan(0);
    for (const sides of tooSoon)
      expect(cutAfter(4, sides)).toMatchObject({ regressed: false, unjudged: false });
  });

  test('the client made 80 ms slower is called so on four rounds, and never cleared on fewer', () => {
    expect(slower).toHaveLength(6);
    for (const sides of slower) {
      expect(cutAfter(4, sides)).toMatchObject({ regressed: true, unjudged: false });
      for (const count of [1, 2, 3])
        expect(cutAfter(count, sides)).toMatchObject({ regressed: false, unjudged: true });
    }
  });

  test('with time for four rounds the noise alone is not called slower, and half as slow again is', () => {
    const made = (times: number): readonly Judgement[] =>
      fourRounds.map((sides) => cutAfter(4, sides, times));
    expect(share(made(1), ({ regressed }) => regressed)).toBeLessThan(0.01);
    expect(share(made(1.5), ({ regressed }) => regressed)).toBeGreaterThan(0.9);
  });

  test('with time for two rounds or three, half as slow again is seldom cleared', () => {
    for (const count of [2, 3]) {
      const cut = fourRounds.map((sides) => cutAfter(count, sides, 1.5));
      expect(share(cut, ({ unjudged }) => unjudged)).toBeGreaterThan(0.9);
    }
  });
});

describe('on the recorded cohort jobs', () => {
  const RECORDED = JSON.parse(
    readFileSync(join(import.meta.dir, '../testing/workspace-delivery-recorded.json'), 'utf8'),
  ) as readonly (readonly number[])[];
  const PAIRS = [0, 1].map((session) =>
    RECORDED.map((job) => {
      const [first, second] = [job[session] ?? NaN, job[session + 2] ?? NaN];
      const level = Math.sqrt(first * second);
      return { level, sides: [first / level, second / level] as const };
    }),
  );
  /** Four rounds as this job's machine would have run them, their noise its own and that of the three jobs after it. */
  const cases = PAIRS.flatMap((pairs) =>
    pairs.flatMap(({ level }, at) =>
      [0, 1].map((main) => {
        const noise = [0, 1, 2, 3].map(
          (step) => pairs[(at + step) % pairs.length]?.sides ?? [1, 1],
        );
        return {
          main: noise.map((sides) => level * (sides[main] ?? NaN)),
          change: noise.map((sides) => level * (sides[1 - main] ?? NaN)),
        };
      }),
    ),
  );
  /** What share of the cases are refused with the change made `times` as slow. */
  const refused = async (times: number): Promise<number> => {
    let count = 0;
    for (const { main, change } of cases)
      if (
        (
          await settled(
            main,
            change.map((value) => value * times),
            LINE,
          )
        ).regressed
      )
        count++;
    return count / cases.length;
  };

  test('are what the numbers here say: a runner past the line is not a change past it', () => {
    expect(RECORDED).toHaveLength(160);
    expect(RECORDED.filter((job) => job.some((value) => value >= LINE))).toHaveLength(5);
  });

  test('unchanged code is refused on none of their machines, the slow ones included', async () => {
    expect(await refused(1)).toBe(0);
  });

  test('a change 1.3 times as slow is refused in most cases, one half as slow again in all but a few', async () => {
    expect(await refused(1.3)).toBeGreaterThan(0.7);
    expect(await refused(1.5)).toBeGreaterThan(0.99);
  });
});
