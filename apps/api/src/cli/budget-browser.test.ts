/** The browser budgets' gate: what the browser tests measured, judged against main's last (D-49). */
import { describe, expect, test } from 'bun:test';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  againstMain,
  HISTORY_LENGTH,
  historyOf,
  judge,
  main,
  MEASURES as SHARDED_MEASURES,
  measureAlone,
  measured,
} from './budget-browser';
import { handOver } from './pipeline-answer';

const folderWith = (files: Record<string, unknown>): string => {
  const folder = mkdtempSync(join(tmpdir(), 'purlay-budget-browser-'));
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(join(folder, name), JSON.stringify(content));
  }
  return folder;
};

/** What a run on a machine like main's says first. */
const MACHINE = 'this machine: 1.00 times as slow as main’s, by 4 numbers (D-473)';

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
      `${BRANCH}: 168.0 ms, was 156.0 ms; with the machine taken out 240.0 ms, was 120.0 ms — REGRESSED`,
    );
  });

  test('does not take a frame that keeps up with the display for one a fast machine made', () => {
    // 16.7 ms is the display's own time: divided by a machine's speed it would be a slowdown nobody made.
    expect(past(on(0.4))).toEqual([]);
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
    // Twice as slow on a fast machine reads as one machine 1.4 times as slow, which is ordinary; the frames tell.
    const every = Object.fromEntries(Object.keys(world).map((name) => [name, 2]));
    expect(past(on(0.7, every))).toEqual([BOARD, DRAG]);
    expect(past(on(0.7, { ...every, [DRAG]: 1 }))).toEqual([]);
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
    // The others say 1.2; with its own 1.9 among them they would say 1.4, and hide it.
    const now = { 'cold load, median of five': 560, 'channel switch, median': 140, [back]: 190 };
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

describe('a regression, measured again alone (D-227)', () => {
  const keptWith = async (channelSwitch: number): Promise<string> => {
    const keep = join(mkdtempSync(join(tmpdir(), 'purlay-budget-keep-')), 'browser.json');
    const run = {
      'cold load, median of five': 400,
      'keystroke to the document, median': 6,
      'keystroke to the next frame, median': 18,
      'channel switch, median': channelSwitch,
    };
    await Bun.write(keep, JSON.stringify({ history: [run, run, run] }));
    return keep;
  };
  const slowerBy = (p50: number): Record<string, unknown> => ({
    ...wide('chromium-dark'),
    'channel-switch-chromium-dark.json': { p50 },
  });
  /** What the browser tests write when they are run again: these files, into the folder read. */
  const measuringAgain =
    (folder: string, files: Record<string, unknown> | null, code = 0) =>
    (project: string): Promise<number> => {
      expect(project).toBe('chromium-dark');
      for (const [name, content] of Object.entries(files ?? {})) {
        writeFileSync(join(folder, name), JSON.stringify(content));
      }
      return Promise.resolve(code);
    };
  const historyIn = async (keep: string): Promise<Record<string, number>[]> =>
    (JSON.parse(await Bun.file(keep).text()) as { history: Record<string, number>[] }).history;

  test('passes when the measurement taken again holds, and keeps that one rather than the first', async () => {
    const keep = await keptWith(140);
    const folder = folderWith(slowerBy(300));
    const result = await main(
      ['--project', 'chromium-dark', '--from', folder, '--keep', keep, '--remeasure'],
      measuringAgain(folder, slowerBy(150)),
    );
    expect(result.code).toBe(0);
    expect(result.lines).toEqual([
      MACHINE,
      'cold load, median of five: 400.0 ms, was 400.0 ms',
      'keystroke to the document, median: 6.0 ms, was 6.0 ms',
      'keystroke to the next frame, median: 18.0 ms, was 18.0 ms',
      'channel switch, median: 300.0 ms, was 140.0 ms — REGRESSED',
      'first measurement regressed; measured again alone:',
      MACHINE,
      'cold load, median of five: 400.0 ms, was 400.0 ms',
      'keystroke to the document, median: 6.0 ms, was 6.0 ms',
      'keystroke to the next frame, median: 18.0 ms, was 18.0 ms',
      'channel switch, median: 150.0 ms, was 140.0 ms',
    ]);
    const history = await historyIn(keep);
    expect(history).toHaveLength(4);
    expect(history.at(-1)).toMatchObject({ 'channel switch, median': 150 });
  });

  test('fails a regression that repeats, and keeps nothing', async () => {
    const keep = await keptWith(140);
    const before = await Bun.file(keep).text();
    const folder = folderWith(slowerBy(300));
    const result = await main(
      ['--project', 'chromium-dark', '--from', folder, '--keep', keep, '--remeasure'],
      measuringAgain(folder, slowerBy(290)),
    );
    expect(result.code).toBe(1);
    expect(result.lines.at(-1)).toBe('channel switch, median: 290.0 ms, was 140.0 ms — REGRESSED');
    expect(await Bun.file(keep).text()).toBe(before);
  });

  test('fails when measuring again fails, rather than passing on the measurement it did not take', async () => {
    const keep = await keptWith(140);
    const before = await Bun.file(keep).text();
    const folder = folderWith(slowerBy(300));
    const result = await main(
      ['--project', 'chromium-dark', '--from', folder, '--keep', keep, '--remeasure'],
      measuringAgain(folder, slowerBy(150), 1),
    );
    expect(result.code).toBe(1);
    expect(result.lines.at(-1)).toContain('measuring again failed (exit 1)');
    expect(await Bun.file(keep).text()).toBe(before);
  });

  test('fails when measuring again wrote nothing, and does not read the first measurement twice', async () => {
    const keep = await keptWith(140);
    const folder = folderWith(slowerBy(300));
    const result = await main(
      ['--project', 'chromium-dark', '--from', folder, '--keep', keep, '--remeasure'],
      measuringAgain(folder, null),
    );
    expect(result.code).toBe(1);
    expect(result.lines.at(-1)).toContain('nothing was measured again');
  });

  test('fails a number that measuring again did not take, as the first judgement would', async () => {
    const keep = await keptWith(140);
    const folder = folderWith(slowerBy(300));
    const withoutTheSwitch = Object.fromEntries(
      Object.entries(slowerBy(150)).filter(([name]) => !name.startsWith('channel-switch')),
    );
    const result = await main(
      ['--project', 'chromium-dark', '--from', folder, '--keep', keep, '--remeasure'],
      measuringAgain(folder, withoutTheSwitch),
    );
    expect(result.code).toBe(1);
    expect(result.lines.at(-1)).toBe(
      'channel switch, median: not measured, was 140.0 ms — MISSING',
    );
  });

  test('without --remeasure fails on the first regression, as before, and measures nothing again', async () => {
    const keep = await keptWith(140);
    const folder = folderWith(slowerBy(300));
    let measuredAgain = false;
    const result = await main(
      ['--project', 'chromium-dark', '--from', folder, '--keep', keep],
      () => {
        measuredAgain = true;
        return Promise.resolve(0);
      },
    );
    expect(result.code).toBe(1);
    expect(measuredAgain).toBe(false);
    expect(result.lines.at(-1)).toBe('channel switch, median: 300.0 ms, was 140.0 ms — REGRESSED');
  });

  test('does not measure again a run that passed', async () => {
    const keep = await keptWith(140);
    let measuredAgain = false;
    const result = await main(
      [
        '--project',
        'chromium-dark',
        '--from',
        folderWith(slowerBy(150)),
        '--keep',
        keep,
        '--remeasure',
      ],
      () => {
        measuredAgain = true;
        return Promise.resolve(0);
      },
    );
    expect(result.code).toBe(0);
    expect(measuredAgain).toBe(false);
  });
});

describe('a regression measured twice, judged against main on the same runner (D-443)', () => {
  const channelSwitch = 'channel switch, median';
  const keptWith = async (value: number): Promise<string> => {
    const keep = join(mkdtempSync(join(tmpdir(), 'purlay-budget-keep-')), 'browser.json');
    const run = {
      'cold load, median of five': 400,
      'keystroke to the document, median': 6,
      'keystroke to the next frame, median': 18,
      [channelSwitch]: value,
    };
    await Bun.write(keep, JSON.stringify({ history: [run, run, run] }));
    return keep;
  };
  const slowerBy = (p50: number, coldLoad = 400): Record<string, unknown> => ({
    ...wide('chromium-dark'),
    'cold-load-chromium-dark.json': { elapsed: coldLoad },
    'channel-switch-chromium-dark.json': { p50 },
  });
  const judged = (folder: string, keep: string, ...more: string[]): ReturnType<typeof main> =>
    main(['--project', 'chromium-dark', '--from', folder, '--keep', keep, ...more]);

  // #1933: a slow runner measured the change slower twice, and main's code as slowly.
  test('passes numbers that main measured on the same runner as slowly, and keeps nothing', async () => {
    const keep = await keptWith(140);
    const before = await Bun.file(keep).text();
    const result = await judged(
      folderWith(slowerBy(300)),
      keep,
      '--main',
      folderWith(slowerBy(260, 390)),
    );
    expect(result.code).toBe(0);
    expect(result.lines).toEqual([
      MACHINE,
      'cold load, median of five: 400.0 ms, was 400.0 ms',
      'keystroke to the document, median: 6.0 ms, was 6.0 ms',
      'keystroke to the next frame, median: 18.0 ms, was 18.0 ms',
      'channel switch, median: 300.0 ms, was 140.0 ms — REGRESSED',
      'the numbers regressed; against main measured on this runner:',
      'cold load, median of five: 400.0 ms, main 390.0 ms (held, not judged)',
      'keystroke to the document, median: 6.0 ms, main 6.0 ms (held, not judged)',
      'keystroke to the next frame, median: 18.0 ms, main 18.0 ms (held, not judged)',
      'channel switch, median: 300.0 ms, main 260.0 ms',
    ]);
    // A slow runner's numbers are not adopted: the history stays what normal runners measured.
    expect(await Bun.file(keep).text()).toBe(before);
  });

  test('fails numbers past the limit of main on the same runner too, and keeps nothing', async () => {
    const keep = await keptWith(140);
    const before = await Bun.file(keep).text();
    const result = await judged(
      folderWith(slowerBy(300)),
      keep,
      '--main',
      folderWith(slowerBy(150)),
    );
    expect(result.code).toBe(1);
    expect(result.lines.at(-1)).toBe('channel switch, median: 300.0 ms, main 150.0 ms — REGRESSED');
    expect(await Bun.file(keep).text()).toBe(before);
  });

  test('judges against main by the steady factor and the floor of a jump', () => {
    const verdict = (value: number, mainValue: number): boolean =>
      againstMain({ [channelSwitch]: value }, { [channelSwitch]: mainValue }, [channelSwitch], 1)
        .regressed;
    expect(verdict(150, 100)).toBe(false);
    expect(verdict(151, 100)).toBe(true);
    // Under the floor a jump is noise, however many times main's number it is; one machine needs less of it (D-473).
    expect(verdict(10, 4)).toBe(false);
    expect(verdict(18, 9)).toBe(true);
  });

  test('does not clear a number that main did not measure on the runner', () => {
    const result = againstMain(
      { [channelSwitch]: 300 },
      { 'cold load, median of five': 400 },
      [channelSwitch],
      1,
    );
    expect(result.regressed).toBe(true);
    expect(result.lines.at(-1)).toBe(
      'channel switch, median: 300.0 ms, main did not measure it here — REGRESSED',
    );
  });

  test('does not judge a number that held, however it compares with main', () => {
    const result = againstMain(
      { 'cold load, median of five': 400, [channelSwitch]: 150 },
      { 'cold load, median of five': 100, [channelSwitch]: 140 },
      [channelSwitch],
      1,
    );
    expect(result.regressed).toBe(false);
  });

  test('fails when main measured nothing on the runner, rather than passing on a look it did not take', async () => {
    const keep = await keptWith(140);
    const result = await judged(folderWith(slowerBy(300)), keep, '--main', folderWith({}));
    expect(result.code).toBe(1);
    expect(result.lines.at(-1)).toContain('main was not measured on this runner');
  });

  test('fails a number this run did not measure: main on the runner cannot explain a measurement that stopped', async () => {
    const keep = await keptWith(140);
    const withoutTheSwitch = Object.fromEntries(
      Object.entries(slowerBy(150)).filter(([name]) => !name.startsWith('channel-switch')),
    );
    const result = await judged(
      folderWith(withoutTheSwitch),
      keep,
      '--main',
      folderWith(slowerBy(150)),
    );
    expect(result.code).toBe(1);
    expect(result.lines.at(-1)).toBe(
      'channel switch, median: not measured, was 140.0 ms — MISSING',
    );
  });

  test('--needs-main asks for main when the numbers regressed on both looks, passes, and keeps nothing', async () => {
    const keep = await keptWith(140);
    const before = await Bun.file(keep).text();
    const folder = folderWith(slowerBy(300));
    const result = await main(
      [
        '--project',
        'chromium-dark',
        '--from',
        folder,
        '--keep',
        keep,
        '--remeasure',
        '--needs-main',
      ],
      () => {
        // The second look's numbers, written into the folder read, regress too.
        for (const [name, content] of Object.entries(slowerBy(290)))
          writeFileSync(join(folder, name), JSON.stringify(content));
        return Promise.resolve(0);
      },
    );
    expect(result.lines.at(-2)).toBe('channel switch, median: 290.0 ms, was 140.0 ms — REGRESSED');
    expect(result.code).toBe(0);
    expect(result.outputs).toEqual({ main: 'true' });
    expect(await Bun.file(keep).text()).toBe(before);
  });

  test('--needs-main does not ask for main when the second look held, and keeps that one', async () => {
    const keep = await keptWith(140);
    const folder = folderWith(slowerBy(300));
    const result = await main(
      [
        '--project',
        'chromium-dark',
        '--from',
        folder,
        '--keep',
        keep,
        '--remeasure',
        '--needs-main',
      ],
      () => {
        writeFileSync(
          join(folder, 'channel-switch-chromium-dark.json'),
          JSON.stringify({ p50: 150 }),
        );
        writeFileSync(
          join(folder, 'cold-load-chromium-dark.json'),
          JSON.stringify({ elapsed: 400 }),
        );
        writeFileSync(
          join(folder, 'keystroke-to-paint-chromium-dark.json'),
          JSON.stringify({ toDocument: { p50: 6 }, toNextFrame: { p50: 18 } }),
        );
        return Promise.resolve(0);
      },
    );
    expect(result.code).toBe(0);
    expect(result.outputs).toBeUndefined();
    const history = (
      JSON.parse(await Bun.file(keep).text()) as { history: Record<string, number>[] }
    ).history;
    expect(history).toHaveLength(4);
    expect(history.at(-1)).toMatchObject({ [channelSwitch]: 150 });
  });

  test('--needs-main still fails a number that stopped: there is nothing for main to clear', async () => {
    const keep = await keptWith(140);
    const withoutTheSwitch = Object.fromEntries(
      Object.entries(slowerBy(150)).filter(([name]) => !name.startsWith('channel-switch')),
    );
    const result = await judged(folderWith(withoutTheSwitch), keep, '--needs-main');
    expect(result.code).toBe(1);
    expect(result.outputs).toBeUndefined();
  });

  test('hands the ask for main to the pipeline, and fails rather than pass a regression nobody will judge', () => {
    const written: string[] = [];
    const write = (file: string, text: string): void => {
      written.push(`${file}: ${text}`);
    };
    expect(handOver({ main: 'true' }, 0, '/out', write)).toEqual({ code: 0, lines: [] });
    expect(written).toEqual(['/out: main=true\n']);
    for (const file of [undefined, '']) {
      const lost = handOver({ main: 'true' }, 0, file, write);
      expect(lost.code).toBe(1);
      expect(lost.lines.join('\n')).toContain('GITHUB_OUTPUT is unset');
    }
    // Nothing to hand over: the command's own code, and nothing written.
    expect(handOver(undefined, 1, undefined, write)).toEqual({ code: 1, lines: [] });
    expect(written).toHaveLength(1);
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

describe('measuring again alone (D-227)', () => {
  test('runs only the measuring tests of that project, on one worker, and answers their exit code', async () => {
    const asked: { command: string[]; env: Record<string, string | undefined> }[] = [];
    const code = await measureAlone('chromium-light', undefined, (command, options) => {
      asked.push({ command, env: options.env });
      return { exited: Promise.resolve(3) };
    });
    expect(code).toBe(3);
    expect(asked).toHaveLength(1);
    expect(asked[0]?.command).toEqual([
      'bun',
      '--no-env-file',
      'run',
      'test:e2e',
      '--',
      '--workers=1',
    ]);
    expect(asked[0]?.env['PURLAY_E2E_PROJECT']).toBe('chromium-light');
    expect(asked[0]?.env['PURLAY_E2E_PERFORMANCE']).toBe('only');
  });

  test('runs only its shard’s files when it is told a shard, so a remeasure costs one shard, not all of them', async () => {
    const asked: Record<string, string | undefined>[] = [];
    await measureAlone('chromium-light', 2, (_command, options) => {
      asked.push(options.env);
      return { exited: Promise.resolve(0) };
    });
    expect(asked[0]?.['PURLAY_E2E_MEASURING_SHARD']).toBe('2');
  });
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

  test('a shard reads only the files it owns: the projects’ List and Board are the second, their Timeline, Calendar and full Board column the third, the rest the first', async () => {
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
      'projects card picked up from a full column at 4× CPU, to the frame, median',
      'projects card put back with Escape on a full column at 4× CPU, to the frame painted, median',
      'projects card carried over a full column at 4× CPU, frame mean',
      'projects card carried over a full column at 4× CPU, frame median',
      'projects Timeline scroll at 4× CPU, frame mean',
      'projects Timeline scroll at 4× CPU, frame median',
      'projects Timeline zoom at 4× CPU, frame mean',
      'projects Timeline zoom at 4× CPU, frame median',
    ]);
    expect(Object.keys(await measured(folder, 'chromium-light'))).toHaveLength(30);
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

  test('measures a regression again for its own shard, and forgets only that shard’s files', async () => {
    const keep = join(mkdtempSync(join(tmpdir(), 'purlay-budget-keep-')), 'browser.json');
    const run = { 'projects List scroll at 4× CPU, frame mean': 16.7 };
    await Bun.write(keep, JSON.stringify({ history: [run, run, run] }));
    const folder = folderWith({
      ...chatFiles,
      'projects-list-cpu4-chromium-light.json': {
        scroll: { frames: { p50: 90, mean: 90 } },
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
    });
    const asked: (1 | 2 | 3 | undefined)[] = [];
    const result = await main(
      [
        '--project',
        'chromium-light',
        '--shard',
        '2',
        '--from',
        folder,
        '--keep',
        keep,
        '--remeasure',
      ],
      (_project, shard) => {
        asked.push(shard);
        writeFileSync(
          join(folder, 'projects-list-cpu4-chromium-light.json'),
          JSON.stringify({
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
          }),
        );
        return Promise.resolve(0);
      },
    );
    expect(result.code).toBe(0);
    expect(asked).toEqual([2]);
    // The first shard's file was not this run's to remove.
    expect(await Bun.file(join(folder, 'cold-load-chromium-light.json')).exists()).toBe(true);
  });

  test('refuses a shard that does not exist, rather than judging nothing', async () => {
    const result = await main(['--project', 'chromium-light', '--shard', '4']);
    expect(result.code).toBe(1);
    expect(result.lines.join('\n')).toContain('--shard takes 1 or 2 or 3');
  });
});
