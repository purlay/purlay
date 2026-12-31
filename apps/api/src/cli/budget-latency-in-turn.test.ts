/**
 * The latency budget's third look (D-477, D-491): main and the change measured in turn, what their trials come to, and that
 * nothing is cleared where a number is missing, too few trials were taken, or a trial failed. No API is started here.
 */
import { describe, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gate, type LoadedMeasure } from './budget-latency';
import { inTurn, oneTrial, readTurn, spawnTrial, type TrialOf } from './budget-latency-in-turn';
import {
  anotherRound,
  judgeInTurn,
  THIRD_LOOK_BUDGET_MS,
  THIRD_LOOK_MIN_ROUNDS,
  THIRD_LOOK_ROUNDS,
  type Latency,
  type TurnTrial,
} from './budget-latency-verdict';

const acks = (...values: readonly number[]): readonly TurnTrial[] =>
  values.map((value) => ({ 'chat/ack': value }));
const writes = (...values: readonly number[]): readonly TurnTrial[] =>
  values.map((value) => ({ 'projects/linkWrite': value }));
const passes = (name: string, main: readonly TurnTrial[], change: readonly TurnTrial[]): boolean =>
  judgeInTurn([name], main, change).code === 0;

const thrown = async (work: Promise<unknown>): Promise<string> =>
  await work.then(
    () => 'accepted',
    (error: unknown) => (error instanceof Error ? error.message : String(error)),
  );

describe('the third look’s verdict', () => {
  test('noise on one side alone passes: a slow spell in two trials of six moves no middle', () => {
    const main = acks(26, 27, 30, 31, 29, 28);
    expect(passes('chat/ack', main, acks(27, 269, 28, 76, 29, 30))).toBe(true);
    // The same spell on main's side draws no limit a slowdown could hide under.
    expect(passes('chat/ack', acks(88, 31, 119, 26, 27, 30), acks(29, 28, 30, 27, 31, 26))).toBe(
      true,
    );
  });

  test('a steady slowdown fails, past one and a half times the middle of main’s', () => {
    const main = acks(30, 30, 30, 30, 30, 30);
    const verdict = judgeInTurn(['chat/ack'], main, acks(47, 53, 67, 69, 76, 46));
    expect(verdict.code).toBe(1);
    expect(verdict.lines).toContain(
      'chat/ack p95: 60.0 ms, was 30.0 ms, limit 45.0 ms (6 trials a side) — REGRESSED',
    );
    expect(passes('chat/ack', main, acks(45, 45, 45, 45, 45, 45))).toBe(true);
  });

  test('a module’s hot path is allowed its own spread of the floor, and chat the narrower one', () => {
    const low = (value: number): readonly number[] => [value, value, value, value];
    expect(passes('projects/linkWrite', writes(...low(20)), writes(...low(40)))).toBe(true);
    expect(passes('projects/linkWrite', writes(...low(20)), writes(...low(41)))).toBe(false);
    expect(passes('chat/ack', acks(...low(20)), acks(...low(31)))).toBe(false);
  });

  test('both sides past the budget and alike pass: it is said and fails nothing, for the gate blocks on a regression (D-49)', () => {
    for (const [name, budget] of [
      ['chat/ack', 120],
      ['chat/fanOut', 200],
    ] as const) {
      const of = (value: number): readonly TurnTrial[] =>
        Array.from({ length: 6 }, () => ({ [name]: value }));
      const past = judgeInTurn([name], of(budget + 30), of(budget + 30));
      expect(past.code).toBe(0);
      expect(past.lines[1]).toEndWith('(6 trials a side) — over the budget');
      expect(judgeInTurn([name], of(budget - 1), of(budget - 1)).lines[1]).toEndWith(
        '(6 trials a side)',
      );
    }
  });

  test('a missing number, too few trials or unequal sides are a failure and not a pass', () => {
    const six = acks(30, 30, 30, 30, 30, 30);
    const four = six.slice(0, THIRD_LOOK_MIN_ROUNDS);
    expect(passes('chat/ack', four, four)).toBe(true);
    const short = six.slice(0, THIRD_LOOK_MIN_ROUNDS - 1);
    for (const [main, change] of [
      [short, short],
      [[], []],
      [six, four],
      [four, six],
      [six, [...six.slice(1), {}]],
      [[...six.slice(1), {}], six],
      // The same trial gone from both sides leaves five and five: still not a measurement of six rounds.
      [
        [...six.slice(1), {}],
        [...six.slice(1), {}],
      ],
      [six, [...six.slice(1), { 'chat/ack': Number.NaN }]],
      [[...six.slice(1), { 'chat/ack': 0 }], six],
    ] as const) {
      const verdict = judgeInTurn(['chat/ack'], main, change);
      expect(verdict.code).toBe(1);
      expect(verdict.lines[1]).toBe('chat/ack: not measured on both sides in 4 trials or more');
    }
    expect(judgeInTurn([], six, six).code).toBe(1);
  });

  test('every number asked about must pass, and no other is judged', () => {
    const both = (ack: number, write: number): readonly TurnTrial[] =>
      Array.from({ length: 4 }, () => ({ 'chat/ack': ack, 'projects/linkWrite': write }));
    const names = ['chat/ack', 'projects/linkWrite'];
    expect(judgeInTurn(names, both(30, 60), both(30, 60)).code).toBe(0);
    expect(judgeInTurn(names, both(30, 60), both(30, 150)).code).toBe(1);
    expect(judgeInTurn(['chat/ack'], both(30, 60), both(30, 150)).code).toBe(0);
  });
});

describe('the rounds the third look begins', () => {
  test('six, and no more', () => {
    expect(anotherRound(0, 0)).toBe(true);
    expect(anotherRound(THIRD_LOOK_ROUNDS - 1, 1000)).toBe(true);
    expect(anotherRound(THIRD_LOOK_ROUNDS, 1000)).toBe(false);
  });

  test('none that would end past its six minutes, going by those before it', () => {
    const half = THIRD_LOOK_BUDGET_MS / 2;
    expect(anotherRound(1, half)).toBe(true);
    expect(anotherRound(1, half + 1)).toBe(false);
    expect(anotherRound(4, (THIRD_LOOK_BUDGET_MS * 4) / 5)).toBe(true);
    expect(anotherRound(4, (THIRD_LOOK_BUDGET_MS * 4) / 5 + 1)).toBe(false);
  });
});

const recordAsking = async (names: unknown): Promise<string> => {
  const folder = await mkdtemp(join(tmpdir(), 'latency-turns-'));
  const file = join(folder, 'latency-current.json');
  await Bun.write(file, JSON.stringify({ regressedTwice: names }));
  return file;
};
const sides = (recordFile: string): Parameters<typeof inTurn>[0] => ({
  recordFile,
  main: { checkout: 'main-source', databaseUrl: 'postgres://main' },
  change: { checkout: '.', databaseUrl: 'postgres://change' },
});
/** Trials that last `lasting` each, on a clock of their own. */
const measuring = (
  ack: (checkout: string) => number,
  lasting = 1000,
): { readonly trialOf: TrialOf; readonly now: () => number; readonly taken: string[] } => {
  let at = 0;
  const taken: string[] = [];
  return {
    taken,
    now: () => at,
    trialOf: (checkout, databaseUrl, modules): Promise<TurnTrial> => {
      at += lasting;
      taken.push(`${checkout} ${databaseUrl} ${modules.join(',')}`);
      return Promise.resolve({ 'chat/ack': ack(checkout), 'chat/fanOut': ack(checkout) });
    },
  };
};

describe('the two sides in turn', () => {
  test('main then the change, six times, each against its own database, and every trial is kept', async () => {
    const record = await recordAsking(['chat/ack', 'chat/fanOut']);
    const { trialOf, now, taken } = measuring(() => 30);
    const result = await inTurn(sides(record), trialOf, now);
    expect(result.code).toBe(0);
    expect(taken).toEqual(
      Array.from({ length: 6 }, () => [
        'main-source postgres://main chat',
        '. postgres://change chat',
      ]).flat(),
    );
    const kept = (await Bun.file(join(record, '..', 'latency-turns.json')).json()) as {
      main: unknown[];
      change: unknown[];
    };
    expect([kept.main.length, kept.change.length]).toEqual([6, 6]);
    expect(result.lines.filter((line) => line.startsWith('round '))).toHaveLength(6);
  });

  test('a slower change fails, whichever modules were asked about, each module tried once a round', async () => {
    const record = await recordAsking(['chat/ack', 'projects/linkWrite', 'projects/list']);
    const { trialOf, now, taken } = measuring((checkout) => (checkout === '.' ? 90 : 30));
    const result = await inTurn(sides(record), trialOf, now);
    expect(result.code).toBe(1);
    expect(taken[0]).toBe('main-source postgres://main chat,projects');
    expect(result.lines).toContain('projects/list: not measured on both sides in 4 trials or more');
  });

  test('a slow runner gets four rounds where six would not fit, and clears nothing with three', async () => {
    const record = await recordAsking(['chat/ack']);
    const four = measuring(() => 30, THIRD_LOOK_BUDGET_MS / 8);
    expect((await inTurn(sides(record), four.trialOf, four.now)).code).toBe(0);
    expect(four.taken).toHaveLength(8);
    const three = measuring(() => 30, THIRD_LOOK_BUDGET_MS / 6);
    expect((await inTurn(sides(record), three.trialOf, three.now)).code).toBe(1);
    expect(three.taken).toHaveLength(6);
  });

  test('a record that names no number, or a trial that fails, passes nothing', async () => {
    const { trialOf, now } = measuring(() => 30);
    for (const names of [undefined, [], 'chat/ack', [1]]) {
      expect(await thrown(inTurn(sides(await recordAsking(names)), trialOf, now))).toContain(
        'names no number',
      );
    }
    const record = await recordAsking(['chat/ack']);
    const failing: TrialOf = () => Promise.reject(new Error('no API'));
    // On the machine's own clock, as the command runs it.
    expect(await thrown(inTurn(sides(record), failing))).toBe('no API');
  });
});

describe('a trial in a checkout', () => {
  /** A checkout whose `budget:latency` is this script, given what the command is given. */
  const checkoutRunning = async (script: string): Promise<string> => {
    const folder = await mkdtemp(join(tmpdir(), 'latency-checkout-'));
    await Bun.write(
      join(folder, 'package.json'),
      JSON.stringify({ scripts: { 'budget:latency': 'bun --no-env-file ./harness.ts' } }),
    );
    await Bun.write(join(folder, 'harness.ts'), script);
    return folder;
  };
  const writing = (record: string): string =>
    `const at = Bun.argv[Bun.argv.indexOf('--record') + 1]; await Bun.write(at, JSON.stringify(${record}));`;

  test('is its own command, given the modules and its database, and answers what it wrote', async () => {
    const folder = await checkoutRunning(
      writing(
        `{ turn: { 'chat/ack': Bun.argv[Bun.argv.indexOf('--trial') + 1] === 'chat,projects' && process.env.DATABASE_URL === 'postgres://main' ? 7 : 0 } }`,
      ),
    );
    expect(await spawnTrial(folder, 'postgres://main', ['chat', 'projects'])).toEqual({
      'chat/ack': 7,
    });
    await rm(folder, { recursive: true });
  });

  test('that fails, or that wrote a whole measurement for want of --trial, is refused', async () => {
    const failing = await checkoutRunning('process.exit(1);');
    expect(await thrown(spawnTrial(failing, 'postgres://main', ['chat']))).toContain('failed');
    const older = await checkoutRunning(writing(`{ ackP95Ms: 30, trials: [] }`));
    expect(await thrown(spawnTrial(older, 'postgres://main', ['chat']))).toContain('no --trial');
    for (const read of [null, 'turn', { turn: null }]) {
      expect(() => readTurn(read, 'main')).toThrow('no --trial');
    }
    await rm(failing, { recursive: true });
    await rm(older, { recursive: true });
  });
});

describe('the command’s side of the third look', () => {
  const quiet = (projectsBusy: boolean): Promise<Latency> =>
    Promise.resolve({ ackP95Ms: projectsBusy ? 999 : 31, fanOutP95Ms: 32, messages: 60 });
  const loaded: LoadedMeasure = () =>
    Promise.resolve({ p95: { list: 30, linkWrite: 60 }, busy: {} });

  test('one trial is chat’s quiet send and a module’s path with the others busy, by the numbers’ names', async () => {
    const measure = (_count: number, projectsBusy: boolean): Promise<Latency> =>
      quiet(projectsBusy);
    const timing = { measure, measureLoadedPath: loaded };
    expect(await oneTrial(['chat', 'projects'], timing)).toEqual({
      'chat/ack': 31,
      'chat/fanOut': 32,
      'projects/list': 30,
      'projects/linkWrite': 60,
    });
    expect(await thrown(oneTrial(['notes'], timing))).toBe('no module notes to try');
    const record = join(tmpdir(), `latency-${crypto.randomUUID()}.json`);
    const result = await gate(
      ['--trial', 'projects', '--record', record],
      (_count, projectsBusy) => quiet(projectsBusy),
      loaded,
    );
    expect(result).toEqual({ lines: [], code: 0 });
    expect(await Bun.file(record).json()).toEqual({
      turn: { 'projects/list': 30, 'projects/linkWrite': 60 },
    });
  });

  test('--main-source takes the turns with each side’s own database, and measures nothing itself', async () => {
    const never = (): Promise<never> => Promise.reject(new Error('measured'));
    let asked: unknown;
    const turns: typeof inTurn = (given) => {
      asked = given;
      return Promise.resolve({ lines: ['judged'], code: 1 });
    };
    const environment = { DATABASE_URL: 'postgres://change', MAIN_DATABASE_URL: 'postgres://main' };
    const args = ['--main-source', 'main-source', '--record', 'record.json'];
    expect(await gate(args, never, never, turns, environment)).toEqual({
      lines: ['judged'],
      code: 1,
    });
    expect(asked).toEqual(sides('record.json'));
    for (const missing of [{ DATABASE_URL: 'a' }, { MAIN_DATABASE_URL: 'b' }]) {
      expect(await thrown(gate(args, never, never, turns, missing))).toBe(
        '--main-source needs DATABASE_URL and MAIN_DATABASE_URL',
      );
    }
    for (const bare of [
      ['--main-source', 'main-source'],
      ['--trial', 'chat'],
    ]) {
      expect(await thrown(gate(bare, never, never, turns, environment))).toBe(
        '--main-source and --trial need --record',
      );
    }
  });
});
