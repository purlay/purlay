/** The browser budgets' gate: what the browser tests measured, judged against main's last (D-49). */
import { describe, expect, spyOn, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  clockOf,
  HISTORY_LENGTH,
  historyOf,
  judge,
  main,
  measured,
  type Measured,
} from './budget-browser';
import { machineOf } from './budget-browser-machine';
import { MEASURES as SHARDED_MEASURES } from './budget-browser-measures';
import type { Bench } from './budget-browser-trials';
import { judgeTrials } from './budget-in-turn';
import { handOver } from './pipeline-answer';

const folderWith = (files: Record<string, unknown>): string => {
  const folder = mkdtempSync(join(tmpdir(), 'purlay-budget-browser-'));
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(join(folder, name), JSON.stringify(content));
  }
  return folder;
};

const wide = (project: string): Record<string, unknown> => ({
  [`cold-load-${project}.json`]: { elapsed: 400 },
  [`keystroke-to-paint-${project}.json`]: { toDocument: { p50: 6 }, toNextFrame: { p50: 18 } },
  [`channel-switch-${project}.json`]: { p50: 140, all: [] },
});

describe('what the browser tests measured', () => {
  test('is read by name from each file the project wrote', async () => {
    expect(await measured(folderWith(wide('chromium-dark')), 'chromium-dark')).toEqual({
      'cold load, median of five': 400,
      'keystroke to the document, median': 6,
      'keystroke to the next frame, median': 18,
      'channel switch, median': 140,
    });
  });

  test("leaves out what the project did not measure, and another project's numbers", async () => {
    const folder = folderWith({
      ...wide('chromium-dark'),
      'cold-load-chromium-dark-narrow.json': { elapsed: 500 },
    });
    expect(await measured(folder, 'chromium-dark-narrow')).toEqual({
      'cold load, median of five': 500,
    });
  });

  test("reads the projects' 5 000-item figures: the middle of each run at 4× CPU, the first openings and the sideways scroll at 1×", async () => {
    const folder = folderWith({
      'projects-list-cpu4-chromium-light.json': {
        scroll: { frames: { p50: 16.7, mean: 16.7 } },
        branch: { toFrame: { p50: 55 } },
        status: { toFrame: { p50: 48 } },
        sort: { toFrame: { p50: 70 } },
        grouping: { toFrame: { p50: 90 } },
        fold: { toFrame: { p50: 40 } },
        groupedScroll: { frames: { p50: 16.7, mean: 16.9 } },
        panel: { toFrame: { p50: 60 } },
        rowStep: { toFrame: { p50: 14 } },
        cellStep: { toFrame: { p50: 18 } },
        editorOpen: { toFrame: { p50: 40 } },
        cellSaved: { toDocument: { p50: 8 } },
        menuOpen: { toFrame: { p50: 36 } },
        choicePainted: { toDocument: { p50: 7 } },
        conflictOpen: { toFrame: { p50: 38 } },
      },
      'projects-list-cpu1-chromium-light.json': {
        panel: { firstToFrame: 148 },
        sideways: { frames: { p50: 16.7, mean: 16.8 } },
        resize: { frames: { p50: 16.6, mean: 16.9 } },
      },
      'projects-board-cpu4-chromium-light.json': {
        columnScroll: { frames: { p50: 16.7, mean: 16.7 } },
        drag: { frames: { p50: 16.7, mean: 16.7 } },
        viewSwitch: { cachedToFrame: { p50: 50 } },
      },
      'projects-board-cpu1-chromium-light.json': { viewSwitch: { firstToFrame: 44 } },
    });
    expect(await measured(folder, 'chromium-light')).toEqual({
      'projects List scroll at 4× CPU, frame mean': 16.7,
      'projects List scroll at 4× CPU, frame median': 16.7,
      'projects List scroll grouped at 4× CPU, frame mean': 16.9,
      'projects List scroll grouped at 4× CPU, frame median': 16.7,
      'projects branch at 4× CPU, to the frame, median': 55,
      'projects status change at 4× CPU, to the frame, median': 48,
      'projects sort of three keys at 4× CPU, to the frame, median': 70,
      'projects grouping change at 4× CPU, to the frame, median': 90,
      'projects group fold at 4× CPU, to the frame, median': 40,
      'projects panel at 4× CPU, to the frame, median': 60,
      'projects row step at 4× CPU, to the frame, median': 14,
      'projects cell step at 4× CPU, to the frame, median': 18,
      'projects cell editor at 4× CPU, to the frame, median': 40,
      'projects cell saved at 4× CPU, to the document, median': 8,
      'projects cell menu at 4× CPU, to the frame, median': 36,
      'projects cell choice at 4× CPU, to the document, median': 7,
      'projects cell conflict dialog at 4× CPU, to the frame, median': 38,
      'projects List sideways scroll at 1× CPU, frame mean': 16.8,
      'projects List sideways scroll at 1× CPU, frame median': 16.7,
      'projects List column resize at 1× CPU, frame mean': 16.9,
      'projects List column resize at 1× CPU, frame median': 16.6,
      'projects first panel at 1× CPU': 148,
      'projects Board column scroll at 4× CPU, frame mean': 16.7,
      'projects Board column scroll at 4× CPU, frame median': 16.7,
      'projects card drag at 4× CPU, frame mean': 16.7,
      'projects card drag at 4× CPU, frame median': 16.7,
      'projects cached view switch at 4× CPU, median': 50,
      'projects first Board at 1× CPU': 44,
    });
  });

  test('refuses a file that is not the measurement it is named for', async () => {
    const folder = folderWith({ 'cold-load-chromium-dark.json': { took: 400 } });
    let refused: unknown;
    try {
      await measured(folder, 'chromium-dark');
    } catch (error) {
      refused = error;
    }
    expect(String(refused)).toContain('cold-load-chromium-dark.json');
  });

  test.each([0, -1])(
    'refuses %d ms, of main as well: it would be kept, and spoil the machine every later run is judged by',
    async (elapsed) => {
      const folder = folderWith({ 'cold-load-chromium-dark.json': { elapsed } });
      for (const olderBuild of [false, true]) {
        const refused = await measured(folder, 'chromium-dark', undefined, olderBuild).then(
          () => null,
          (error: unknown) => error,
        );
        expect(String(refused)).toContain(
          `cold-load-chromium-dark.json has ${String(elapsed)} for elapsed`,
        );
      }
    },
  );
});

describe('the judgement', () => {
  test('without a baseline reports every number and passes', () => {
    const verdict = judge({ 'channel switch, median': 140 }, null);
    expect(verdict.regressed).toBe(false);
    expect(verdict.lines).toEqual(['channel switch, median: 140.0 ms']);
  });

  test('fails a jump past the factor and the floor, and says which', () => {
    const run = { 'channel switch, median': 140, 'cold load, median of five': 400 };
    const verdict = judge({ 'channel switch, median': 220, 'cold load, median of five': 410 }, [
      run,
      run,
      run,
    ]);
    expect(verdict.regressed).toBe(true);
    expect(verdict.lines).toEqual([
      'cold load, median of five: 410.0 ms, was 400.0 ms',
      'channel switch, median: 220.0 ms, was 140.0 ms — REGRESSED',
    ]);
  });

  test('is judged against the slowest of the runs, so a lucky run is not the line and a slow one is not a regression', () => {
    // Identical code measured 58, 72 and 124 ms on the same kind of runner (D-49, amended).
    const history = [107, 95, 124, 99, 58].map((value) => ({ 'channel switch, median': value }));
    const slow = judge({ 'channel switch, median': 150 }, history);
    expect(slow.regressed).toBe(false);
    expect(slow.lines).toEqual(['channel switch, median: 150.0 ms, was 124.0 ms']);
    expect(judge({ 'channel switch, median': 190 }, history).regressed).toBe(true);
  });

  test('is wider while there are fewer than three runs to see the spread of', () => {
    const one = [{ 'channel switch, median': 76 }];
    expect(judge({ 'channel switch, median': 124 }, one).regressed).toBe(false);
    expect(judge({ 'channel switch, median': 160 }, one).regressed).toBe(true);
    const three = [76, 76, 76].map((value) => ({ 'channel switch, median': value }));
    expect(judge({ 'channel switch, median': 124 }, three).regressed).toBe(true);
  });

  test('fails a number main measured and this run did not', () => {
    const verdict = judge({ 'cold load, median of five': 400 }, [
      { 'cold load, median of five': 400, 'channel switch, median': 140 },
    ]);
    expect(verdict.regressed).toBe(true);
    expect(verdict.lines).toContain('channel switch, median: not measured, was 140.0 ms — MISSING');
  });
});

/** A machine's speed is what all the numbers of a run share, so it is taken out of each before it is judged (D-473). */
describe('the judgement, with the machine taken out', () => {
  const LIST = 'projects List scroll at 4× CPU, frame mean';
  const BRANCH = 'projects branch at 4× CPU, to the frame, median';
  const BOARD = 'projects Board column scroll at 4× CPU, frame mean';
  const DRAG = 'projects card drag at 4× CPU, frame mean';
  const world = {
    [LIST]: 40,
    [BRANCH]: 120,
    'projects status change at 4× CPU, to the frame, median': 40,
    'projects panel at 4× CPU, to the frame, median': 140,
    'projects cached view switch at 4× CPU, median': 170,
    [BOARD]: 16.7,
    [DRAG]: 16.7,
  };
  /** The world on a machine this many times slower; a frame that keeps up with the display takes the display's time. */
  const on = (slower: number, change: Record<string, number> = {}): Record<string, number> =>
    Object.fromEntries(
      Object.entries(world).map(([name, value]) => [
        name,
        value * (value === 16.7 ? 1 : slower) * (change[name] ?? 1),
      ]),
    );
  const ORDINARY = [0.8, 1, 1.3, 0.9, 1].map((slower) => on(slower));
  const past = (now: Record<string, number>, history = ORDINARY): readonly string[] =>
    judge(now, history).pastLimit;

  test('holds the same code on a machine slower or faster than main’s', () => {
    for (const slower of [0.7, 1, 1.4]) expect(past(on(slower)), String(slower)).toEqual([]);
  });

  test('catches a number twice as slow on any of them, a fast one that hid it under main’s slowest run too', () => {
    // 120 × 2 × 0.7 = 168 ms, within 1.5 times the 156 ms main measured on its slowest machine.
    for (const slower of [0.7, 1, 1.4]) {
      expect(past(on(slower, { [BRANCH]: 2 })), String(slower)).toContain(BRANCH);
      expect(past(on(slower, { [LIST]: 2 })), String(slower)).toContain(LIST);
    }
  });

  test('says what was measured, what it is without the machine, and how slow the machine was', () => {
    const { lines } = judge(on(0.7, { [BRANCH]: 2 }), ORDINARY);
    expect(lines[0]).toBe('this machine: 0.70 times as slow as main’s, by 4 numbers (D-473)');
    expect(lines).toContain(
      `${BRANCH}: 168.0 ms, was 156.0 ms; with the machine taken out 236.4 ms, was 121.9 ms — REGRESSED`,
    );
  });

  test('does not take a frame that keeps up with the display for one a fast machine made', () => {
    // 16.7 ms is the display's own time: divided by a machine's speed it would be a slowdown nobody made.
    expect(past(on(0.4))).toEqual([]);
  });

  test('does not take the wait for the next frame for the machine’s: a fast one made 39.7 ms a slowdown (#2601)', () => {
    // The leg that put #2584 out of the queue (job 161302600741) and main's five runs it was held to, oldest first.
    const PICKED_UP = 'projects card picked up from a full column at 4× CPU, to the frame, median';
    const recorded: Readonly<Record<string, readonly [leg: number, ...main: number[]]>> = {
      'projects labels editor at 4× CPU, to the frame, median': [
        48.3, 74.7, 72.8, 87.4, 62.2, 67.2,
      ],
      'projects grouping by label at 4× CPU, to the frame, median': [
        177.6, 286.8, 293.8, 314.9, 234.1, 272.3,
      ],
      [PICKED_UP]: [39.7, 45.4, 51.4, 40.7, 43.8, 39.9],
      'projects card put back with Escape on a full column at 4× CPU, to the frame painted, median':
        [112.9, 180.1, 211.3, 175.6, 180.6, 172],
      'projects Calendar drawn at 4× CPU, to the frame, median': [
        150.5, 255.9, 243.2, 243.3, 229.6, 218.8,
      ],
      'projects Calendar month changed at 4× CPU, to the frame, median': [
        56.2, 98, 85.6, 93.9, 78.3, 83.2,
      ],
    };
    const run = (at: number): Record<string, number> =>
      Object.fromEntries(Object.entries(recorded).map(([name, runs]) => [name, runs[at] ?? 0]));
    const kept = [1, 2, 3, 4, 5].map(run);
    expect(past(run(0), kept)).toEqual([]);
    // Slower by 1.3 to 1.7 times, as D-497's real slowdown was, it is suspected on that machine too.
    for (const slower of [1.3, 1.5, 1.7]) {
      expect(past({ ...run(0), [PICKED_UP]: 39.7 * slower }, kept), String(slower)).toEqual([
        PICKED_UP,
      ]);
    }
  });

  test('knows every number that is timed to a frame for one', () => {
    const named = SHARDED_MEASURES.filter(
      ({ name, at }) =>
        /to the (next )?frame/.test(name) || at.some((part) => /Frame$|^toPainted$/.test(part)),
    );
    expect(named).not.toBeEmpty();
    for (const measure of named) expect(clockOf(measure), measure.name).toBe('to a frame');
    const scrolled = SHARDED_MEASURES.filter(({ name }) => name.endsWith('frame mean'));
    for (const measure of scrolled) expect(clockOf(measure), measure.name).toBe('frames');
  });

  test('takes a change that slows everything for a change, not for a slow machine', () => {
    const every = Object.fromEntries(Object.keys(world).map((name) => [name, 2]));
    for (const slower of [0.8, 1, 1.3]) {
      expect(past(on(slower, every)).length, String(slower)).toBeGreaterThan(1);
    }
    expect(judge(on(0.8, every), ORDINARY).lines).toContain(
      `${BRANCH}: 192.0 ms, was 156.0 ms; every number is slower than a machine makes them — REGRESSED`,
    );
  });

  test('takes two numbers past the slowest main ever measured for a change, whatever the machine seems to be', () => {
    // Twice as slow on a fast machine reads as one machine 1.4 times as slow, which is ordinary; the frames tell. With that
    // machine taken out neither of them is past the line by itself.
    const every = Object.fromEntries(Object.keys(world).map((name) => [name, 2]));
    const frames = { ...every, [BOARD]: 1.65, [DRAG]: 1.65 };
    expect(past(on(0.7, frames))).toEqual([BOARD, DRAG]);
    expect(past(on(0.7, { ...frames, [DRAG]: 1 }))).toEqual([]);
  });

  test('catches a keystroke twice as slow, which is under the 20 ms a machine’s own swing asks for', () => {
    const key = 'keystroke to the document, median';
    const run = { [key]: 9, 'cold load, median of five': 160, 'channel switch, median': 100 };
    expect(judge({ ...run, [key]: 18 }, [run, run, run]).pastLimit).toEqual([key]);
    // Half as slow again is under 5 ms: not one anybody feels, nor one a run can be told from noise by.
    expect(judge({ ...run, [key]: 13.5 }, [run, run, run]).pastLimit).toEqual([]);
  });

  test('tells the machine by the other numbers, so a slowdown takes none of itself away', () => {
    const back = 'channel switch back after 2000 messages were read, median';
    const run = { 'cold load, median of five': 400, 'channel switch, median': 140, [back]: 100 };
    // The others say 1.2; with its own 1.6 among them they would say 1.4, and hide it.
    const now = { 'cold load, median of five': 560, 'channel switch, median': 140, [back]: 160 };
    expect(judge(now, [run, run, run]).pastLimit).toEqual([back]);
  });

  test('is by the numbers alone when there are too few to tell the machine from a change', () => {
    const run = { 'cold load, median of five': 400, 'channel switch, median': 140 };
    const slower = { 'cold load, median of five': 560, 'channel switch, median': 205 };
    expect(judge(slower, [run, run, run]).pastLimit).toEqual([]);
    expect(judge(slower, [run, run, run]).lines[0]).toStartWith('cold load');
  });

  test('is wider while there are fewer than three runs to see the spread of', () => {
    const slowed = on(1, { [BRANCH]: 1.9 });
    expect(past(slowed, [on(1), on(1)])).toEqual([]);
    expect(past(slowed, [on(1), on(1), on(1)])).toEqual([BRANCH]);
  });
});

describe('the kept file', () => {
  test('is a history, and what it was before — one run, flat — is a history of one', () => {
    expect(historyOf({ history: [{ a: 1 }, { a: 2 }] })).toEqual([{ a: 1 }, { a: 2 }]);
    expect(historyOf({ 'channel switch, median': 76 })).toEqual([{ 'channel switch, median': 76 }]);
    expect(historyOf(null)).toEqual([]);
    expect(historyOf('nonsense')).toEqual([]);
  });
});

describe('the command', () => {
  test('refuses to run without a project', async () => {
    expect((await main([])).code).toBe(1);
  });

  test('refuses a run that measured nothing, rather than passing it', async () => {
    const result = await main(['--project', 'chromium-dark', '--from', folderWith({})]);
    expect(result.code).toBe(1);
    expect(result.lines.join('\n')).toContain('nothing was measured');
  });

  test('keeps the first run as the baseline, then holds the next to it', async () => {
    const keep = join(mkdtempSync(join(tmpdir(), 'purlay-budget-keep-')), 'browser.json');
    const first = await main([
      '--project',
      'chromium-dark',
      '--from',
      folderWith(wide('chromium-dark')),
      '--keep',
      keep,
    ]);
    expect(first.code).toBe(0);
    expect(first.lines[0]).toBe('no baseline yet: this run is recorded, nothing compared');

    const slower = { ...wide('chromium-dark'), 'channel-switch-chromium-dark.json': { p50: 300 } };
    const second = await main([
      '--project',
      'chromium-dark',
      '--from',
      folderWith(slower),
      '--keep',
      keep,
    ]);
    expect(second.code).toBe(1);
    // A regression is not adopted: the history is still the run that passed.
    const kept = JSON.parse(await Bun.file(keep).text()) as { history: Record<string, number>[] };
    expect(kept.history).toHaveLength(1);
    expect(kept.history[0]).toMatchObject({ 'channel switch, median': 140 });
  });

  test('keeps the last few runs that passed, and no more', async () => {
    const keep = join(mkdtempSync(join(tmpdir(), 'purlay-budget-keep-')), 'browser.json');
    for (let run = 0; run < HISTORY_LENGTH + 3; run += 1) {
      const files = {
        ...wide('chromium-dark'),
        'channel-switch-chromium-dark.json': { p50: 140 + run },
      };
      const result = await main([
        '--project',
        'chromium-dark',
        '--from',
        folderWith(files),
        '--keep',
        keep,
      ]);
      expect(result.code).toBe(0);
    }
    const kept = JSON.parse(await Bun.file(keep).text()) as { history: Record<string, number>[] };
    expect(kept.history).toHaveLength(HISTORY_LENGTH);
    expect(kept.history.at(-1)).toMatchObject({
      'channel switch, median': 140 + HISTORY_LENGTH + 2,
    });
  });
});

describe('the queue’s numbers taken into main’s history (D-472)', () => {
  const runOf = (channelSwitch: number): Record<string, number> => ({
    'cold load, median of five': 400,
    'keystroke to the document, median': 6,
    'keystroke to the next frame, median': 18,
    'channel switch, median': channelSwitch,
  });
  const keptWith = async (values: readonly number[]): Promise<string> => {
    const keep = join(mkdtempSync(join(tmpdir(), 'purlay-budget-keep-')), 'browser.json');
    await Bun.write(keep, JSON.stringify({ history: values.map(runOf) }));
    return keep;
  };
  const promoted = (channelSwitch: number, keep: string): ReturnType<typeof main> =>
    main([
      '--project',
      'chromium-dark',
      '--from',
      folderWith({
        ...wide('chromium-dark'),
        'channel-switch-chromium-dark.json': { p50: channelSwitch },
      }),
      '--keep',
      keep,
      '--promote',
    ]);
  const switchesIn = async (keep: string): Promise<(number | undefined)[]> =>
    (JSON.parse(await Bun.file(keep).text()) as { history: Record<string, number>[] }).history.map(
      (run) => run['channel switch, median'],
    );

  test('are added as main’s own would be, after whatever main has kept since the queue read it', async () => {
    const keep = await keptWith([140, 150, 145]);
    const result = await promoted(160, keep);
    expect(result).toMatchObject({ code: 0, outputs: { kept: 'true' } });
    expect(await switchesIn(keep)).toEqual([140, 150, 145, 160]);
  });

  test('from a machine too slow for the history are left out of it, and fail nothing: the queue judged them', async () => {
    const keep = await keptWith([140, 150, 145]);
    const result = await promoted(300, keep);
    // The commit is not the last that passed either: a later change just as slow would be cleared by it (D-443).
    expect(result).toMatchObject({ code: 0, outputs: { kept: 'false' } });
    expect(result.lines.at(-1)).toBe(
      'not kept: past the limit of the history, which stays what ordinary runners measured (D-443)',
    );
    expect(await switchesIn(keep)).toEqual([140, 150, 145]);
  });

  test('with one of them missing are a failure: the history has a number the queue did not take', async () => {
    const keep = await keptWith([140]);
    const result = await main([
      '--project',
      'chromium-dark',
      '--from',
      folderWith({ 'channel-switch-chromium-dark.json': { p50: 140 } }),
      '--keep',
      keep,
      '--promote',
    ]);
    expect(result.code).toBe(1);
    expect(await switchesIn(keep)).toEqual([140]);
  });

  test('that are not there are a failure, never a history that quietly stopped', async () => {
    const keep = await keptWith([140, 150, 145]);
    const result = await main([
      '--project',
      'chromium-dark',
      '--from',
      folderWith({}),
      '--keep',
      keep,
      '--promote',
    ]);
    expect(result.code).toBe(1);
    expect(await switchesIn(keep)).toEqual([140, 150, 145]);
  });
});

/**
 * The measuring legs that failed from 2026-12-16 to 12-23, as they were recorded, and the two that passed on the commit that
 * was slower: each number of the first look and of main's kept runs at that hour, in the order of `names` (D-497). Of #2478
 * only the slowest of main's runs is known, so its history is that, three times.
 */
describe('the week’s failures, through the first look as it is now (D-497)', () => {
  type Values = readonly (number | null)[];
  const week = JSON.parse(
    readFileSync(join(import.meta.dir, 'budget-browser-week.json'), 'utf8'),
  ) as {
    readonly names: readonly string[];
    readonly legs: readonly {
      readonly leg: string;
      readonly commit: string;
      readonly real: boolean;
      readonly look: Values;
      readonly history: readonly Values[];
    }[];
  };
  const MONTH = 'projects Calendar month changed at 4× CPU, to the frame, median';
  const runOf = (values: Values): Measured =>
    Object.fromEntries(
      week.names.flatMap((name, at) => {
        const value = values[at] ?? null;
        return value === null ? [] : [[name, value]];
      }),
    );
  const legs = week.legs.map((one) => ({
    ...one,
    look: runOf(one.look),
    history: one.history.map(runOf),
  }));

  test('are nine legs, four of them of the commit that was slower', () => {
    expect(legs).toHaveLength(9);
    expect(legs.filter(({ real }) => real).map(({ commit }) => commit)).toEqual(
      Array.from({ length: 4 }, () => 'dfb6b95ca'),
    );
  });

  test.each(legs.filter(({ real }) => real))(
    'suspects the slowdown there was: $leg',
    ({ look, history }) => {
      expect(judge(look, history).pastLimit).toContain(MONTH);
      // What the trials would compare: the number and main's, with the machines the other numbers tell taken out of both.
      const numbers = SHARDED_MEASURES.filter(({ name }) => week.names.includes(name)).map(
        (measure) => ({ name: measure.name, clock: clockOf(measure) }),
      );
      const alone = (run: Measured): number =>
        machineOf(run, history, numbers)?.without(MONTH, 'to a frame', run[MONTH] ?? 0) ?? 0;
      // As if each of four rounds had measured what the leg did: on fewer nothing is called slower (D-564).
      const trials = { main: history.map(alone), change: Array(4).fill(alone(look)) };
      expect(judgeTrials(new Map([[MONTH, trials]])).regressed).toBe(true);
    },
  );

  test('found it by the machine alone in the two that passed: as measured, main had been slower', () => {
    const passed = legs.filter(({ real, leg }) => real && leg.includes('07:09'));
    expect(passed).toHaveLength(2);
    for (const { look, history } of passed) expect(judge(look, history).pastLimit).toEqual([MONTH]);
    const slowest = passed.map(({ look, history }) => [
      look[MONTH],
      Math.max(...history.map((run) => run[MONTH] ?? 0)),
    ]);
    expect(slowest).toEqual([
      [146, 113.8],
      [106.2, 117.5],
    ]);
  });

  // The runner's five are suspected too, for a first look cannot tell: main measured in turn beside them has to.
  test.each(legs.filter(({ real }) => !real))(
    'suspects the List’s scroll and not the Calendar where it was the runner: $leg',
    ({ look, history }) => {
      const { pastLimit } = judge(look, history);
      expect(pastLimit).toContain('projects List scroll at 4× CPU, frame mean');
      expect(pastLimit).not.toContain(MONTH);
    },
  );
});

/** A bench whose servers are no servers; what a test does with it is its own. */
const benchWith = (runTest: Bench['runTest']): Bench => ({
  start: () => Promise.resolve({ stop: () => Promise.resolve() }),
  runTest,
});

describe('numbers that jumped, judged against main measured in turn on this runner (D-497, D-505)', () => {
  const SWITCH = 'channel switch, median';
  const FOLDER = 'apps/web/test-results/performance';
  const TITLE = 'performance.e2e.ts interaction latency switching channels (cached)';
  const keptWith = async (value: number): Promise<string> => {
    const keep = join(mkdtempSync(join(tmpdir(), 'purlay-budget-keep-')), 'browser.json');
    const run = {
      'cold load, median of five': 400,
      'keystroke to the document, median': 6,
      'keystroke to the next frame, median': 18,
      [SWITCH]: value,
    };
    await Bun.write(keep, JSON.stringify({ history: [run, run, run] }));
    return keep;
  };
  const measuredWith = (p50: number): string => {
    const folder = folderWith({
      ...wide('chromium-dark'),
      'channel-switch-chromium-dark.json': { p50 },
    });
    writeFileSync(join(folder, 'channel-switch-chromium-dark.test.txt'), TITLE);
    return folder;
  };
  interface Asked {
    readonly source: string;
    readonly title: string;
  }
  /** The verdict on 300 ms, main keeping 140: every trial's number by its side, in turn, and what was run for it. */
  const verdict = async (
    trials: {
      readonly main: readonly (number | null)[];
      readonly change: readonly (number | null)[];
    },
    exit = 0,
    more: readonly string[] = [],
  ): Promise<{
    readonly result: Awaited<ReturnType<typeof main>>;
    readonly asked: readonly Asked[];
    readonly kept: boolean;
    readonly recorded: unknown;
  }> => {
    const [folder, keep] = [measuredWith(300), await keptWith(140)];
    const mainSource = mkdtempSync(join(tmpdir(), 'purlay-budget-main-'));
    mkdirSync(join(mainSource, FOLDER), { recursive: true });
    const trialsFile = join(mainSource, 'trials.json');
    const before = await Bun.file(keep).text();
    const asked: Asked[] = [];
    const left = { main: [...trials.main], change: [...trials.change] };
    try {
      const result = await main(
        [
          '--project',
          'chromium-dark',
          '--from',
          folder,
          '--keep',
          keep,
          '--main-source',
          mainSource,
          ...more,
        ],
        benchWith(({ side, source, run, title }) => {
          expect(run).toEqual({ project: 'chromium-dark', shard: undefined });
          asked.push({ source: source === mainSource ? 'main' : source, title });
          const into = side === 'main' ? join(mainSource, FOLDER) : folder;
          const p50 = left[side].shift();
          if (typeof p50 === 'number')
            writeFileSync(join(into, 'channel-switch-chromium-dark.json'), JSON.stringify({ p50 }));
          return Promise.resolve(exit);
        }),
        trialsFile,
      );
      const recorded = Bun.file(trialsFile);
      return {
        result,
        asked,
        kept: (await Bun.file(keep).text()) !== before,
        recorded: (await recorded.exists()) ? await recorded.json() : undefined,
      };
    } finally {
      rmSync(mainSource, { recursive: true, force: true });
    }
  };

  test('pass when main is as slow here, by the middle of both, with only the test that wrote the number run', async () => {
    // #2478: one trial of unchanged code at 195.1 ms against one of main's at 128.6 was a failure.
    const { result, asked, kept, recorded } = await verdict({
      main: [128.6, 150, 160, 150],
      change: [195.1, 150, 155, 150],
    });
    expect(result.code).toBe(0);
    expect(result.lines.slice(-2)).toEqual([
      'the middle of the trials, main and the change measured in turn on this runner:',
      `${SWITCH}: 152.5 ms (195.1, 150.0, 155.0, 150.0), main 150.0 ms (128.6, 150.0, 160.0, 150.0)`,
    ]);
    expect(asked.map(({ source }) => source)).toEqual([
      'main',
      '.',
      'main',
      '.',
      'main',
      '.',
      'main',
      '.',
    ]);
    for (const { title } of asked) expect(title).toBe(TITLE);
    expect(recorded).toEqual({
      [SWITCH]: { main: [128.6, 150, 160, 150], change: [195.1, 150, 155, 150] },
    });
    // A slow runner's numbers are not adopted: the history stays what ordinary runners measured.
    expect(kept).toBe(false);
  });

  test('fail when the change is slower than main here too, and keep nothing', async () => {
    const { result, kept } = await verdict({
      main: [150, 160, 155, 150],
      change: [300, 290, 310, 295],
    });
    expect(result.code).toBe(1);
    expect(result.lines.at(-1)).toBe(
      `${SWITCH}: 297.5 ms (300.0, 290.0, 310.0, 295.0), main 152.5 ms (150.0, 160.0, 155.0, 150.0) — REGRESSED: 1.95 times main`,
    );
    expect(kept).toBe(false);
  });

  test('are judged on the passes there are once --until has come, and refused where there are none', async () => {
    const { result, asked } = await verdict({ main: [290], change: [300] }, 0, ['--until', '1']);
    expect(asked).toEqual([]);
    expect(result.code).toBe(1);
    expect(result.outputs).toBeUndefined();
    expect(result.lines.slice(-2)).toEqual([
      `${SWITCH}: NOT JUDGED: the time was up before a round of it`,
      'not judged, and no later run would before main has it: run this again, for another runner (D-564)',
    ]);
    const later = String(Math.ceil(Date.now() / 1000) + 3600);
    const inTime = await verdict({ main: [290], change: [300] }, 0, ['--until', later]);
    expect(inTime.result.code).toBe(0);
    // Main keeps 140 and takes 290 here: the runner, by main's own code.
    expect(inTime.result.lines).toContain(
      'a slow runner: main’s own code takes 2.07 times its kept runs here, the change 2.14 times (the middle of 1 numbers)',
    );
    for (const bad of [['--until'], ['--until', ''], ['--until', 'soon']])
      expect(
        await verdict({ main: [], change: [] }, 0, bad).then(
          () => 'none',
          (error: unknown) => String(error),
        ),
      ).toContain('--until');
  });

  test('pass unjudged where a later run judges, and say so to the pipeline: only for want of time (D-564)', async () => {
    const late = ['--judged-later', '--until', '1'];
    const { result, kept } = await verdict({ main: [], change: [] }, 0, late);
    expect(result).toMatchObject({ code: 0, outputs: { unjudged: 'true' } });
    expect(result.lines.at(-2)).toContain('NOT JUDGED');
    expect(kept).toBe(false);
    const slower = { main: [150, 160, 155, 150], change: [300, 290, 310, 295] };
    const judged = await verdict(slower, 0, ['--judged-later']);
    expect(judged.result.code).toBe(1);
    expect(judged.result.outputs).toBeUndefined();
    const failed = await verdict({ main: [150], change: [150] }, 3, ['--judged-later']);
    expect(failed.result.code).toBe(1);
  });

  test('fail for a number that is slower, whatever else was not judged and a later run would judge (D-564)', async () => {
    const COLD = 'cold load, median of five';
    const folder = measuredWith(300);
    writeFileSync(join(folder, 'cold-load-chromium-dark.json'), JSON.stringify({ elapsed: 700 }));
    writeFileSync(join(folder, 'cold-load-chromium-dark.test.txt'), 'the cold load');
    const mainSource = mkdtempSync(join(tmpdir(), 'purlay-budget-main-'));
    mkdirSync(join(mainSource, FOLDER), { recursive: true });
    const time = new AbortController();
    const clock = spyOn(AbortSignal, 'timeout').mockReturnValue(time.signal);
    // Four rounds of the cold load and three of the switch, whose fourth the time falls in.
    const PASSES = (4 + 3) * 2;
    let passes = 0;
    try {
      const args = ['--project', 'chromium-dark', '--from', folder, '--keep', await keptWith(140)];
      const later = String(Math.ceil(Date.now() / 1000) + 3600);
      const result = await main(
        [...args, '--main-source', mainSource, '--judged-later', '--until', later],
        benchWith(({ side, title }) => {
          passes += 1;
          if (passes > PASSES) {
            time.abort();
            return Promise.resolve(143);
          }
          const into = side === 'main' ? join(mainSource, FOLDER) : folder;
          const took = side === 'main' ? 200 : 300;
          const [file, content] =
            title === TITLE ? ['channel-switch', { p50: took }] : ['cold-load', { elapsed: took }];
          writeFileSync(join(into, `${file}-chromium-dark.json`), JSON.stringify(content));
          return Promise.resolve(0);
        }),
        join(mainSource, 'trials.json'),
      );
      const said = result.lines.slice(-2);
      expect(said[0]).toStartWith(`${COLD}: 300.0 ms`);
      expect(said[0]).toContain('REGRESSED: 1.50 times main');
      expect(said[1]).toStartWith(`${SWITCH}: NOT JUDGED: `);
      expect(result.code).toBe(1);
      expect(result.outputs).toBeUndefined();
    } finally {
      clock.mockRestore();
      rmSync(mainSource, { recursive: true, force: true });
      rmSync(folder, { recursive: true, force: true });
    }
  });

  test('fail when a side did not measure the number: nothing it wrote before is read as a trial', async () => {
    const change = await verdict({ main: [150], change: [null] });
    expect(change.result.code).toBe(1);
    expect(change.result.lines.at(-1)).toContain('not measured in every trial — REGRESSED');
    const main_ = await verdict({ main: [null], change: [150] });
    expect(main_.result.code).toBe(1);
    expect(main_.result.lines.at(-1)).toContain('main did not measure it here — REGRESSED');
  });

  test('fail when a trial fails, and still say what jumped', async () => {
    const { result, asked } = await verdict({ main: [150], change: [150] }, 3);
    expect(result.code).toBe(1);
    expect(asked).toHaveLength(1);
    expect(result.lines).toContain(`${SWITCH}: 300.0 ms, was 140.0 ms — REGRESSED`);
    expect(result.lines.at(-1)).toBe('measuring main again failed (exit 3)');
  });

  test('are a failure when nothing says which test wrote them', async () => {
    const folder = folderWith({
      ...wide('chromium-dark'),
      'channel-switch-chromium-dark.json': { p50: 300 },
    });
    const refused = await main(
      [
        '--project',
        'chromium-dark',
        '--from',
        folder,
        '--keep',
        await keptWith(140),
        '--main-source',
        folder,
      ],
      benchWith(() => Promise.resolve(0)),
    ).then(
      () => null,
      (error: unknown) => error,
    );
    expect(String(refused)).toContain('channel-switch-chromium-dark.test.txt does not say');
  });

  /** The first look alone, with these arguments: nothing may be measured. */
  const looked = async (folder: string, keep: string, ...more: string[]): ReturnType<typeof main> =>
    await main(
      ['--project', 'chromium-dark', '--from', folder, '--keep', keep, ...more],
      benchWith(() => {
        throw new Error('measured');
      }),
    );

  test('ask for main with --needs-main, pass, and keep nothing', async () => {
    const keep = await keptWith(140);
    const before = await Bun.file(keep).text();
    const result = await looked(measuredWith(300), keep, '--needs-main');
    expect(result).toMatchObject({ code: 0, outputs: { main: 'true' } });
    expect(await Bun.file(keep).text()).toBe(before);
  });

  test('are a failure when nobody will measure main', async () => {
    expect((await looked(measuredWith(300), await keptWith(140))).code).toBe(1);
  });

  test('that held are kept, and ask for nothing', async () => {
    const keep = await keptWith(140);
    const result = await looked(measuredWith(150), keep, '--needs-main');
    expect(result.code).toBe(0);
    expect(result.outputs).toBeUndefined();
    const { history } = (await Bun.file(keep).json()) as { history: Record<string, number>[] };
    expect(history).toHaveLength(4);
    expect(history.at(-1)).toMatchObject({ [SWITCH]: 150 });
  });

  test('do not hide one that stopped: main on this runner cannot explain it', async () => {
    const folder = measuredWith(300);
    rmSync(join(folder, 'cold-load-chromium-dark.json'));
    for (const more of [['--needs-main'], ['--main-source', folder]]) {
      const result = await looked(folder, await keptWith(140), ...more);
      expect(result.code).toBe(1);
      expect(result.outputs).toBeUndefined();
      expect(result.lines).toContain(
        'cold load, median of five: not measured, was 400.0 ms — MISSING',
      );
    }
  });

  test('are suspected from a fifth above main’s: this look only asks', async () => {
    const asks = async (p50: number): Promise<unknown> =>
      (await looked(measuredWith(p50), await keptWith(140), '--needs-main')).outputs;
    expect(await asks(165)).toBeUndefined();
    expect(await asks(175)).toEqual({
      main: 'true',
    });
  });

  test('hand the ask for main to the pipeline, or fail rather than pass a regression nobody will judge', () => {
    const written: string[] = [];
    const write = (path: string, line: string): void => {
      written.push(`${path}: ${line}`);
    };
    expect(handOver({ main: 'true' }, 0, '/out', write)).toEqual({ code: 0, lines: [] });
    expect(written).toEqual(['/out: main=true\n']);
    for (const path of [undefined, '']) {
      const lost = handOver({ main: 'true' }, 0, path, write);
      expect(lost.code).toBe(1);
      expect(lost.lines.join('\n')).toContain('GITHUB_OUTPUT is unset');
    }
    // Nothing to hand over: the command's own code, and nothing written.
    expect(handOver(undefined, 1, undefined, write)).toEqual({ code: 1, lines: [] });
    expect(written).toHaveLength(1);
  });
});

describe('a change to the server alone (D-505)', () => {
  const COLD = 'cold load, median of five';
  const FOLDER = 'apps/web/test-results/performance';
  /** Judges the first shard with these cold loads, taken in turn; nothing was measured before, and what is run is told. */
  const judged = async (
    loads: { readonly main: readonly number[]; readonly change: readonly number[] },
    ...more: string[]
  ): Promise<{
    readonly said: Awaited<ReturnType<typeof main>>;
    readonly run: readonly string[];
  }> => {
    const [source, folder] = [mkdtempSync(join(tmpdir(), 'purlay-budget-main-')), folderWith({})];
    mkdirSync(join(source, FOLDER), { recursive: true });
    const left = { main: [...loads.main], change: [...loads.change] };
    const run: string[] = [];
    try {
      const said = await main(
        ['--project', 'chromium-dark', '--from', folder, '--server-only', ...more].concat(
          more.includes('--needs-main') ? [] : ['--main-source', source],
        ),
        benchWith(({ side, title }) => {
          run.push(`${side}: ${title}`);
          const elapsed = left[side].shift();
          const into = side === 'main' ? join(source, FOLDER) : folder;
          writeFileSync(join(into, 'cold-load-chromium-dark.json'), JSON.stringify({ elapsed }));
          return Promise.resolve(0);
        }),
        join(source, 'trials.json'),
      );
      return { said, run };
    } finally {
      rmSync(source, { recursive: true, force: true });
      rmSync(folder, { recursive: true, force: true });
    }
  };

  test('asks for main at once, where there is a number that waits for the server, and passes where there is none', async () => {
    const asks = await judged({ main: [], change: [] }, '--shard', '1', '--needs-main');
    expect(asks.said).toMatchObject({ code: 0, outputs: { main: 'true' } });
    for (const shard of ['2', '3']) {
      const none = await judged({ main: [], change: [] }, '--shard', shard, '--needs-main');
      expect(none.said.code, shard).toBe(0);
      expect(none.said.outputs, shard).toBeUndefined();
      expect(none.said.lines.join('\n')).toContain('which this leg does not measure (D-505)');
      expect(none.run).toEqual([]);
    }
  });

  test('is judged by that number alone against main, whose first use of the browser is not a trial', async () => {
    // The first of each side is thrown away: main's pays for a browser no test of this leg has started yet.
    const held = await judged({ main: [180, 100], change: [115, 102] }, '--shard', '1');
    expect(held.said.code).toBe(0);
    expect(held.said.lines.at(-1)).toBe(`${COLD}: 102.0 ms (102.0), main 100.0 ms (100.0)`);
    expect(held.run).toHaveLength(4);
    expect(new Set(held.run).size).toBe(2);
    const slower = await judged(
      { main: [180, 100, 101, 99, 100], change: [160, 150, 151, 149, 152] },
      '--shard',
      '1',
    );
    expect(slower.said.code).toBe(1);
    expect(slower.said.lines.at(-1)).toEndWith('— REGRESSED: 1.50 times main');
  });

  test('is a failure with nobody to compare it with', async () => {
    const said = await main(['--project', 'chromium-dark', '--shard', '1', '--server-only']);
    expect(said.code).toBe(1);
  });

  test('runs a test that is there, by the whole of its title', () => {
    const named = SHARDED_MEASURES.flatMap(({ waitsForServer }) => waitsForServer ?? []);
    expect(named.length).toBeGreaterThan(0);
    const source = readFileSync('apps/web/e2e/performance.e2e.ts', 'utf8');
    for (const title of named) {
      const [, group = '', name = ''] = /^performance\.e2e\.ts (cold load) (.+)$/.exec(title) ?? [];
      const at = source.indexOf(`test.describe('${group}'`);
      expect(at, title).toBeGreaterThan(-1);
      expect(source.indexOf(`test('${name}'`), title).toBeGreaterThan(at);
    }
  });
});

test('malformed JSON and missing nested measurements are refused', async () => {
  const folder = folderWith({ 'keystroke-to-paint-chromium-dark.json': { toDocument: null } });
  const missing = await measured(folder, 'chromium-dark').then(
    () => null,
    (error: unknown) => error,
  );
  expect(missing).toBeInstanceOf(Error);
  writeFileSync(join(folder, 'keystroke-to-paint-chromium-dark.json'), '{broken');
  const malformed = await measured(folder, 'chromium-dark').then(
    () => null,
    (error: unknown) => error,
  );
  expect(malformed).toBeInstanceOf(SyntaxError);
});

test("main's files, from a build before a statistic was added to them, lack it without refusal; a wrong value still is", async () => {
  // Main's List file has the scroll but not the grouped scroll this change adds to the same file (D-445).
  const folder = folderWith({
    'projects-list-cpu4-chromium-light.json': { scroll: { frames: { mean: 74 } } },
  });
  const onRunner = await measured(folder, 'chromium-light', undefined, true);
  expect(onRunner['projects List scroll at 4× CPU, frame mean']).toBe(74);
  expect(onRunner['projects List scroll grouped at 4× CPU, frame mean']).toBeUndefined();
  const refused = await measured(folder, 'chromium-light').then(
    () => null,
    (error: unknown) => error,
  );
  expect(refused).toBeInstanceOf(Error);
  writeFileSync(
    join(folder, 'projects-list-cpu4-chromium-light.json'),
    JSON.stringify({ scroll: { frames: { mean: 'slow' } } }),
  );
  const wrong = await measured(folder, 'chromium-light', undefined, true).then(
    () => null,
    (error: unknown) => error,
  );
  expect(wrong).toBeInstanceOf(Error);
});

describe('scroll and zoom smoothness is judged by the mean frame time, not the median (#1770)', () => {
  const scroll = 'projects Timeline scroll at 4× CPU';
  const kept = (mean: number, median: number): Record<string, number> => ({
    [`${scroll}, frame mean`]: mean,
    [`${scroll}, frame median`]: median,
  });

  test('a median that steps from 33.3 to 50 ms while the mean is flat is not a regression', () => {
    const verdict = judge(kept(33.8, 50), [kept(33.5, 33.3), kept(33.5, 33.3), kept(33.5, 33.3)]);
    expect(verdict.regressed).toBe(false);
    expect(verdict.lines).toContain(`${scroll}, frame mean: 33.8 ms, was 33.5 ms`);
  });

  test('a 1.5× slower mean still regresses, with the median flat', () => {
    const verdict = judge(kept(33.5 * 1.6, 33.3), [
      kept(33.5, 33.3),
      kept(33.5, 33.3),
      kept(33.5, 33.3),
    ]);
    expect(verdict.regressed).toBe(true);
    expect(verdict.lines.join('\n')).toContain('REGRESSED');
  });

  test('the median is printed for context and never judged', () => {
    const verdict = judge(kept(33.5, 500), [kept(33.5, 16.7)]);
    expect(verdict.regressed).toBe(false);
    expect(verdict.lines).toContain(
      `${scroll}, frame median: 500.0 ms, was 16.7 ms (context, not judged)`,
    );
  });

  test('the first run after the change, with a history that has no mean, is recorded and says so', () => {
    const verdict = judge(kept(33.5, 33.3), [{ [`${scroll}, frame median`]: 33.3 }]);
    expect(verdict.regressed).toBe(false);
    expect(verdict.lines).toContain(
      `${scroll}, frame mean: 33.5 ms — NEW, recorded for the next runs, nothing compared`,
    );
  });
});

describe('the Calendar chip drag is judged by the mean too (#1770)', () => {
  const drag = 'projects Calendar chip drag at 4× CPU';

  test('reads the mean and the median of its frames, and records the mean as NEW against an older history', async () => {
    const folder = folderWith({
      'projects-calendar-cpu4-chromium-light.json': {
        viewSwitch: { cachedToFrame: { p50: 40 } },
        monthSwitch: { p50: 30 },
        drag: { frames: { p50: 33.3, mean: 35.2 } },
      },
    });
    const now = await measured(folder, 'chromium-light');
    expect(now).toMatchObject({ [`${drag}, frame mean`]: 35.2, [`${drag}, frame median`]: 33.3 });
    const verdict = judge(now, [{ [`${drag}, frame median`]: 33.3 }]);
    expect(verdict.regressed).toBe(false);
    expect(verdict.lines).toContain(
      `${drag}, frame mean: 35.2 ms — NEW, recorded for the next runs, nothing compared`,
    );
  });
});

describe('the measurements in shards (#1713)', () => {
  const projectsFiles = {
    'projects-list-cpu4-chromium-light.json': {
      scroll: { frames: { p50: 16.7, mean: 16.7 } },
      groupedScroll: { frames: { p50: 16.7, mean: 16.9 } },
      branch: { toFrame: { p50: 55 } },
      status: { toFrame: { p50: 48 } },
      sort: { toFrame: { p50: 70 } },
      grouping: { toFrame: { p50: 90 } },
      fold: { toFrame: { p50: 40 } },
      panel: { toFrame: { p50: 60 } },
      rowStep: { toFrame: { p50: 14 } },
      cellStep: { toFrame: { p50: 18 } },
      editorOpen: { toFrame: { p50: 40 } },
      cellSaved: { toDocument: { p50: 8 } },
      menuOpen: { toFrame: { p50: 36 } },
      choicePainted: { toDocument: { p50: 7 } },
      conflictOpen: { toFrame: { p50: 38 } },
    },
    'projects-board-cpu1-chromium-light.json': { viewSwitch: { firstToFrame: 44 } },
  };
  // The third shard's files (`projects-performance-plan.e2e.ts`): `projects-board-column-` begins as the Board's does.
  const planFiles = {
    // Its numbers of one level are there to be read beside, and are not judged.
    'projects-list-two-levels-cpu4-chromium-light.json': {
      scroll: { frames: { mean: 18, p50: 16.7 } },
      grouping: { one: { toFrame: { p50: 88 } }, two: { toFrame: { p50: 90 } } },
      fold: {
        one: { toFrame: { p50: 60 } },
        two: { toFrame: { p50: 61 } },
        subGroup: { toFrame: { p50: 62 } },
      },
    },
    'projects-board-column-cpu4-chromium-light.json': {
      pickup: { toFrame: { p50: 30 } },
      cancel: { toPainted: { p50: 60 } },
      move: { frames: { mean: 30, p50: 16.7 } },
    },
    'projects-timeline-cpu4-chromium-light.json': {
      scroll: { frames: { mean: 20, p50: 16.7 } },
      zoom: { frames: { mean: 22, p50: 16.7 } },
    },
  };
  const chatFiles = wide('chromium-light');

  test('a shard reads only the files it owns: the projects’ List and Board are the second, their Timeline, Calendar, full Board column and List of two levels the third, the rest the first', async () => {
    const folder = folderWith({ ...chatFiles, ...projectsFiles, ...planFiles });
    expect(Object.keys(await measured(folder, 'chromium-light', 1))).toEqual([
      'cold load, median of five',
      'keystroke to the document, median',
      'keystroke to the next frame, median',
      'channel switch, median',
    ]);
    expect(Object.keys(await measured(folder, 'chromium-light', 2))).toEqual([
      'projects List scroll at 4× CPU, frame mean',
      'projects List scroll at 4× CPU, frame median',
      'projects List scroll grouped at 4× CPU, frame mean',
      'projects List scroll grouped at 4× CPU, frame median',
      'projects branch at 4× CPU, to the frame, median',
      'projects status change at 4× CPU, to the frame, median',
      'projects row step at 4× CPU, to the frame, median',
      'projects cell step at 4× CPU, to the frame, median',
      'projects cell editor at 4× CPU, to the frame, median',
      'projects cell saved at 4× CPU, to the document, median',
      'projects cell menu at 4× CPU, to the frame, median',
      'projects cell choice at 4× CPU, to the document, median',
      'projects cell conflict dialog at 4× CPU, to the frame, median',
      'projects sort of three keys at 4× CPU, to the frame, median',
      'projects grouping change at 4× CPU, to the frame, median',
      'projects group fold at 4× CPU, to the frame, median',
      'projects panel at 4× CPU, to the frame, median',
      'projects first Board at 1× CPU',
    ]);
    expect(Object.keys(await measured(folder, 'chromium-light', 3))).toEqual([
      'projects List scroll of two levels at 4× CPU, frame mean',
      'projects List scroll of two levels at 4× CPU, frame median',
      'projects grouping of two levels at 4× CPU, to the frame, median',
      'projects sub-group fold at 4× CPU, to the frame, median',
      'projects card picked up from a full column at 4× CPU, to the frame, median',
      'projects card put back with Escape on a full column at 4× CPU, to the frame painted, median',
      'projects card carried over a full column at 4× CPU, frame mean',
      'projects card carried over a full column at 4× CPU, frame median',
      'projects Timeline scroll at 4× CPU, frame mean',
      'projects Timeline scroll at 4× CPU, frame median',
      'projects Timeline zoom at 4× CPU, frame mean',
      'projects Timeline zoom at 4× CPU, frame median',
    ]);
    expect(Object.keys(await measured(folder, 'chromium-light'))).toHaveLength(34);
  });

  test('every measure belongs to exactly one shard, by the file it is read from', () => {
    const shardOfFile = (file: string): number =>
      SHARDED_MEASURES.find((measure) => measure.file === file)?.shard ?? 0;
    expect(shardOfFile('cold-load')).toBe(1);
    for (const file of ['projects-list-cpu4', 'projects-board-cpu4', 'projects-board-cpu1'])
      expect(shardOfFile(file), file).toBe(2);
    for (const file of [
      'projects-board-column-cpu4',
      'projects-timeline-cpu4',
      'projects-timeline-links-cpu4',
      'projects-calendar-cpu4',
      'projects-list-labels-cpu4',
      'projects-list-two-levels-cpu4',
    ])
      expect(shardOfFile(file), file).toBe(3);
    for (const measure of SHARDED_MEASURES)
      expect([1, 2, 3], measure.name).toContain(measure.shard);
  });

  test('a shard does not call the other shard’s numbers missing, and still calls its own', () => {
    const history = [
      { 'cold load, median of five': 400, 'projects List scroll at 4× CPU, frame mean': 16.7 },
    ];
    const first = judge({ 'cold load, median of five': 400 }, history, 1);
    expect(first.regressed).toBe(false);
    expect(first.lines.join('\n')).not.toContain('projects');
    const second = judge({ 'cold load, median of five': 400 }, history, 2);
    expect(second.regressed).toBe(true);
    expect(second.lines.join('\n')).toContain('List scroll at 4× CPU, frame mean: not measured');
    expect(second.lines.join('\n')).not.toContain('cold load');
  });

  test('refuses a shard that does not exist, rather than judging nothing', async () => {
    const result = await main(['--project', 'chromium-light', '--shard', '4']);
    expect(result.code).toBe(1);
    expect(result.lines.join('\n')).toContain('--shard takes 1 or 2 or 3');
  });
});

describe('the weekly run, against the commit the last weekly run measured (#3154, D-564)', () => {
  const SWITCH = 'channel switch, median';
  const COLD = 'cold load, median of five';
  const FOLDER = 'apps/web/test-results/performance';
  const FILES: Readonly<Record<string, (value: number) => readonly [string, unknown]>> = {
    [SWITCH]: (p50) => ['channel-switch', { p50 }],
    [COLD]: (elapsed) => ['cold-load', { elapsed }],
  };
  const write = (folder: string, name: string, value: number): void => {
    const [file, content] = FILES[name]?.(value) ?? ['', {}];
    writeFileSync(join(folder, `${file}-chromium-dark.json`), JSON.stringify(content));
    writeFileSync(join(folder, `${file}-chromium-dark.test.txt`), name);
  };

  /**
   * The verdict on a head that reads as main’s history does, so nothing jumped: `older` is what the week-old commit writes,
   * and a number it has not is one it did not measure.
   */
  const weekly = async (
    head: Readonly<Record<string, number>>,
    older: Readonly<Record<string, number>>,
    {
      more = ['--week'],
      bench,
      failsOnOlder,
    }: { more?: readonly string[]; bench?: Partial<Bench>; failsOnOlder?: string } = {},
  ): Promise<Awaited<ReturnType<typeof main>>> => {
    const folder = folderWith({});
    const mainSource = mkdtempSync(join(tmpdir(), 'purlay-budget-week-'));
    mkdirSync(join(mainSource, FOLDER), { recursive: true });
    for (const [name, value] of Object.entries(head)) write(folder, name, value);
    const keep = join(mainSource, 'kept.json');
    await Bun.write(keep, JSON.stringify({ history: [head, head, head] }));
    try {
      return await main(
        [
          '--project',
          'chromium-dark',
          '--from',
          folder,
          '--keep',
          keep,
          '--main-source',
          mainSource,
          ...more,
        ],
        {
          ...benchWith(({ side, title }) => {
            const value = (side === 'main' ? older : head)[title];
            const into = side === 'main' ? join(mainSource, FOLDER) : folder;
            if (value !== undefined) write(into, title, value);
            return Promise.resolve(side === 'main' && title === failsOnOlder ? 1 : 0);
          }),
          ...bench,
        },
        join(mainSource, 'trials.json'),
      );
    } finally {
      rmSync(mainSource, { recursive: true, force: true });
    }
  };

  test('asks for the older commit though nothing jumped: a slowdown of the week is in main’s history by now', async () => {
    const folder = folderWith({ 'cold-load-chromium-dark.json': { elapsed: 400 } });
    const said = await main([
      '--project',
      'chromium-dark',
      '--from',
      folder,
      '--week',
      '--needs-main',
    ]);
    expect(said.code).toBe(0);
    expect(said.outputs).toEqual({ main: 'true' });
  });

  test('is red for a number slower than a week ago that the history took, and names it', async () => {
    const said = await weekly({ [SWITCH]: 140 }, { [SWITCH]: 100 });
    expect(said.code).toBe(1);
    expect(said.lines.at(-1)).toContain(`${SWITCH}: 140.0 ms`);
    expect(said.lines.at(-1)).toEndWith('REGRESSED: 1.40 times main');
    // Any other run looks no further than the history, which holds it.
    expect((await weekly({ [SWITCH]: 140 }, { [SWITCH]: 100 }, { more: [] })).code).toBe(0);
  });

  test('passes where the week changed nothing', async () => {
    const said = await weekly({ [SWITCH]: 100 }, { [SWITCH]: 100 });
    expect(said.code).toBe(0);
    expect(said.lines.join('\n')).not.toContain('::warning');
  });

  test('warns of a number the older commit does not measure, and judges the others', async () => {
    const said = await weekly({ [COLD]: 400, [SWITCH]: 100 }, { [COLD]: 400 });
    expect(said.code).toBe(0);
    expect(said.lines).toContain(`${SWITCH}: NOT COMPARED: the older commit did not measure it`);
    expect(said.lines.at(-1)).toStartWith('::warning title=Not compared with the week before::');
    expect(said.lines.at(-1)).toContain(SWITCH);
    expect(said.lines.at(-1)).not.toContain(COLD);
  });

  test('takes a test that fails on the older commit for numbers it cannot measure, not for a slowdown', async () => {
    const both = { [COLD]: 400, [SWITCH]: 100 };
    const said = await weekly(both, both, { failsOnOlder: SWITCH });
    expect(said.code).toBe(0);
    expect(said.lines).toContain('measuring main again failed (exit 1)');
    expect(said.lines).toContain(`${SWITCH}: NOT COMPARED: the older commit did not measure it`);
  });

  test('is red where nothing at all could be compared, and says it is no slowdown', async () => {
    const none = await weekly({ [SWITCH]: 100 }, {});
    expect(none.code).toBe(1);
    expect(none.lines.at(-1)).toBe(
      'nothing was compared with the week before: this is not a slowdown, and not a pass either (D-564)',
    );
    const down = await weekly(
      { [SWITCH]: 100 },
      {},
      {
        bench: {
          start: () => Promise.reject(new Error('the server of main did not start: it exited')),
        },
      },
    );
    expect(down.code).toBe(1);
    expect(down.lines.slice(-2)).toEqual([
      'the server of main did not start: it exited',
      none.lines.at(-1) ?? '',
    ]);
  });

  test('is a failure with nobody to compare it with, though nothing jumped', async () => {
    const folder = folderWith({ 'cold-load-chromium-dark.json': { elapsed: 400 } });
    const said = await main(['--project', 'chromium-dark', '--from', folder, '--week']);
    expect(said.code).toBe(1);
  });
});
