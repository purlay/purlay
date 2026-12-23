/**
 * The latency gate against the noise a CI runner really makes: 80 runs of three trials, as the `schema` job
 * recorded them on identical code (`budget-latency-noise.ts`), compared in pairs, and the same pairs with a
 * slowdown injected into every trial of the second.
 */
import { describe, expect, test } from 'bun:test';
import {
  RECORDED_LINK_WRITES,
  RECORDED_LOADED_FLOORS,
  RECORDED_RUNS,
} from './budget-latency-noise';
import { summarizeTrials } from './budget-latency';
import {
  judge,
  jumped,
  LOADED_FLOOR_SPREAD_MS,
  REGRESSION_FACTOR,
  type Latency,
} from './budget-latency-verdict';

/** Pairs compared: enough that 1% is a hundred pairs, not one. */
const PAIRS = 20_000;

/** A fixed seed: the same pairs every run, so a pass or a failure is not luck. */
const seeded = (seed: number): (() => number) => {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
};

const runs: readonly (readonly Latency[])[] = RECORDED_RUNS.map((run) =>
  run.ack.map((ack, trial) => ({
    ackP95Ms: ack,
    fanOutP95Ms: run.fanOut[trial] ?? Number.NaN,
    messages: 60,
  })),
);

/** How many of `PAIRS` comparisons of one recorded run with another, the second slowed as `slow`, are regressions. */
const regressions = (slow: (value: number) => number): number => {
  const next = seeded(20261105);
  const pick = (): readonly Latency[] => runs[Math.floor(next() * runs.length)] ?? [];
  let regressed = 0;
  for (let pair = 0; pair < PAIRS; pair += 1) {
    const before = summarizeTrials(pick());
    const now = summarizeTrials(
      pick().map((trial) => ({
        ...trial,
        ackP95Ms: slow(trial.ackP95Ms),
        fanOutP95Ms: slow(trial.fanOutP95Ms),
      })),
    );
    if (judge(now, before).regressed) regressed += 1;
  }
  return regressed;
};

describe('the latency gate, against the noise CI recorded', () => {
  test('the recorded runs are what they were taken for: noisy, with trials from 10 to 70 ms', () => {
    expect(runs).toHaveLength(80);
    const acks = runs.flatMap((run) => run.map((trial) => trial.ackP95Ms));
    expect(Math.max(...acks)).toBeGreaterThan(60);
    expect(Math.min(...acks)).toBeLessThan(11);
  });

  test('identical code passes in at least 99% of comparisons, with the stalls the runners made', () => {
    expect(regressions((value) => value) / PAIRS).toBeLessThan(0.01);
  });

  test('a slowdown of 20 ms in every trial fails in at least 99% of comparisons', () => {
    expect(regressions((value) => value + 20) / PAIRS).toBeGreaterThan(0.99);
  });

  test('a tripling in every trial fails in at least 99% of comparisons', () => {
    expect(regressions((value) => value * 3) / PAIRS).toBeGreaterThan(0.99);
  });
});

describe('the rule for projects’ list with chat busy, against the noise CI’s runners made', () => {
  const chatTrials = (ms: number): readonly Latency[] =>
    Array.from({ length: 3 }, () => ({ ackP95Ms: ms, fanOutP95Ms: ms, messages: 60 }));
  const summary = (floor: number): ReturnType<typeof summarizeTrials> => ({
    ...summarizeTrials(chatTrials(30)),
    loaded: { 'projects/list': { p95Ms: floor, trials: [floor, floor, floor] } },
  });
  /** Every ordered pair of different measurements: the second, slowed as `slow`, judged against the first. */
  const pairs = (
    slow: (value: number) => number,
  ): { readonly regressed: number; readonly total: number } => {
    let regressed = 0;
    let total = 0;
    for (const [i, before] of RECORDED_LOADED_FLOORS.entries()) {
      for (const [j, now] of RECORDED_LOADED_FLOORS.entries()) {
        if (i === j) continue;
        total += 1;
        if (judge(summary(slow(now)), summary(before)).regressed) regressed += 1;
      }
    }
    return { regressed, total };
  };

  test('the measurements are what they were taken for: a floor that moved from 15 to 36 ms between runners', () => {
    expect(RECORDED_LOADED_FLOORS).toHaveLength(36);
    expect(Math.min(...RECORDED_LOADED_FLOORS)).toBeLessThan(16);
    expect(Math.max(...RECORDED_LOADED_FLOORS)).toBeGreaterThan(35);
  });

  test('identical code fails a single look in under 1% of pairs, which D-227’s second look then has to repeat', () => {
    const { regressed, total } = pairs((value) => value);
    expect(total).toBe(1260);
    expect(regressed / total).toBeLessThan(0.01);
  });

  test('a slowdown of 40 ms in every trial fails in at least 99% of pairs', () => {
    const { regressed, total } = pairs((value) => value + 40);
    expect(regressed / total).toBeGreaterThan(0.99);
  });

  test('a tripling in every trial fails in at least 90% of pairs', () => {
    const { regressed, total } = pairs((value) => value * 3);
    expect(regressed / total).toBeGreaterThan(0.9);
  });
});

describe('the three looks at a link’s write, against the noise CI’s runners made (D-477)', () => {
  type Trials = readonly [number, number, number];
  const levelOf = (trials: Trials): number => Math.cbrt(trials[0] * trials[1] * trials[2]);
  /**
   * How much wider than around their own mean the trials are scattered. Three trials hide what a whole phase did, and drawn as
   * recorded the first look calls identical code slower in 0.5% of jobs; the real jobs did in 4.7%, 19 of 403.
   */
  const SCATTER = 2;

  /**
   * The share of jobs the first look, the second and the third call regressed, the candidate `factor` times as slow. A job
   * is one runner's level and four phases on it (main, candidate, candidate, main), each with a recorded phase's scatter.
   */
  const caught = (
    factor: number,
  ): { readonly first: number; readonly twice: number; readonly past: number } => {
    const next = seeded(20261223);
    const pick = (): Trials =>
      RECORDED_LINK_WRITES[Math.floor(next() * RECORDED_LINK_WRITES.length)] ?? [1, 1, 1];
    const over = (now: number, main: number): boolean =>
      jumped(now, main, REGRESSION_FACTOR, LOADED_FLOOR_SPREAD_MS);
    const counts = { first: 0, twice: 0, past: 0 };
    for (let job = 0; job < PAIRS; job += 1) {
      const level = levelOf(pick());
      const phase = (): number => {
        const trials = pick();
        const mean = levelOf(trials);
        return Math.min(...trials.map((trial) => level * (trial / mean) ** SCATTER));
      };
      const [main, first, second, again] = [phase(), phase() * factor, phase() * factor, phase()];
      if (!over(first, main)) continue;
      counts.first += 1;
      if (!over(second, main)) continue;
      counts.twice += 1;
      if (over(second, again)) counts.past += 1;
    }
    return {
      first: counts.first / PAIRS,
      twice: counts.twice / PAIRS,
      past: counts.past / PAIRS,
    };
  };

  test('the measurements are what they were taken for: single trials from 43 to 227 ms', () => {
    expect(RECORDED_LINK_WRITES).toHaveLength(100);
    expect(Math.min(...RECORDED_LINK_WRITES.flat())).toBe(43.5);
    expect(Math.max(...RECORDED_LINK_WRITES.flat())).toBe(226.8);
  });

  test('identical code regresses on the first look as often as it did in CI, and main measured again clears most of what repeats', () => {
    const { first, twice, past } = caught(1);
    expect(first).toBeGreaterThan(0.04);
    expect(first).toBeLessThan(0.055);
    expect(past).toBeLessThan(twice / 5);
  });

  test('a doubling still fails in at least 70% of jobs, and a tripling in at least 98%', () => {
    expect(caught(2).past).toBeGreaterThan(0.7);
    expect(caught(3).past).toBeGreaterThan(0.98);
  });

  test('half as much again is the limit itself: caught in about a fifth of jobs, a third before main was measured again', () => {
    const { twice, past } = caught(1.5);
    expect(twice).toBeCloseTo(0.32, 1);
    expect(past).toBeCloseTo(0.2, 1);
  });
});
