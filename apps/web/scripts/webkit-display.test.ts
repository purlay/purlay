/** On a Mac, WebKit's browser tests run only while the display is on, and hold it on (#2585). */
import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import guard, { displayOf, drawsInWebKit, isAwake, keepDisplayAwake } from './webkit-display';

const CLIENT = join(import.meta.dir, '..');
const isRunning = (pid: number): boolean => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};

/** Why the display was not held on; a run that starts after all says so. */
const refusalOf = async (display: Display): Promise<string> => {
  try {
    (await keepDisplayAwake(display))();
  } catch (error) {
    return String(error);
  }
  return 'it was not refused';
};

let letGo: (() => void) | undefined;
afterEach(() => {
  letGo?.();
  letGo = undefined;
});

type Display = NonNullable<Parameters<typeof keepDisplayAwake>[0]>;
interface Trial {
  readonly display: Display;
  /** Why the run was ended. */
  readonly ended: Promise<string>;
  readonly holds: () => number;
  readonly asked: () => number;
}

/** A display that answers in turn, the last answer for ever; what holds it on is a process of the test's. */
const aDisplay = (...answers: readonly (boolean | Error)[]): Trial => {
  const ended = Promise.withResolvers<string>();
  let asked = 0;
  let held = 0;
  return {
    ended: ended.promise,
    holds: (): number => held,
    asked: (): number => asked,
    display: {
      platform: 'darwin',
      awake: async (): Promise<boolean> => {
        const answer = answers[Math.min(asked, answers.length - 1)];
        asked += 1;
        if (answer instanceof Error) throw answer;
        return await Promise.resolve(answer === true);
      },
      hold: (): readonly [string, ...string[]] => {
        held += 1;
        return ['cat', '/dev/null'];
      },
      lookEvery: 1,
      stop: ended.resolve,
    },
  };
};

describe('the display while WebKit runs', () => {
  test.each([
    ['2 0\n', true],
    ['2 1\n', false],
    ['0 0\n', false],
    ['', false],
    ['undefined NaN', false],
  ])('answered %j is awake: %p', (answer, awake) => {
    expect(isAwake(answer)).toBe(awake);
  });

  test('asleep already refuses the run, and nothing is started', async () => {
    const { display, holds } = aDisplay(false);
    expect(await refusalOf(display)).toContain('The display sleeps');
    expect(holds()).toBe(0);
  });

  test('that cannot be asked refuses the run', async () => {
    const { display } = aDisplay(new Error('osascript did not run'));
    expect(await refusalOf(display)).toContain('osascript did not run');
  });

  test('that cannot be held on refuses the run', async () => {
    const { display } = aDisplay(true);
    const nothing = { ...display, hold: () => ['purlay-no-such-program'] as const };
    expect(await refusalOf(nothing)).toContain('purlay-no-such-program');
  });

  test('put to sleep during the run ends it', async () => {
    const { display, ended } = aDisplay(true, true, false);
    letGo = await keepDisplayAwake(display);
    expect(await ended).toContain('went to sleep during the run');
  });

  test('that stops answering ends the run too, and why is said', async () => {
    const { display, ended, asked } = aDisplay(true, new Error('timed out'));
    letGo = await keepDisplayAwake(display);
    expect(await ended).toContain('could not be read (Error: timed out)');
    expect(asked()).toBe(3);
  });

  test('that misses one answer now and then ends nothing', async () => {
    const missed = new Error('timed out');
    const { display, ended, asked } = aDisplay(true, missed, true, missed, true, false);
    letGo = await keepDisplayAwake(display);
    expect(await ended).toContain('went to sleep');
    expect(asked()).toBe(6);
  });

  test('let go of while it is being asked ends nothing', async () => {
    const answer = Promise.withResolvers<boolean>();
    const asking = Promise.withResolvers<undefined>();
    const { display } = aDisplay(true);
    const stops: string[] = [];
    let first = true;
    const release = await keepDisplayAwake({
      ...display,
      awake: async () => {
        if (first) {
          first = false;
          return true;
        }
        asking.resolve(undefined);
        return await answer.promise;
      },
      stop: (why) => stops.push(why),
    });
    await asking.promise;
    release();
    answer.resolve(false);
    await sleep(5);
    expect(stops).toEqual([]);
  });

  test('is let go of when the run is over', async () => {
    const { display } = aDisplay(true);
    const runs: number[] = [];
    letGo = await keepDisplayAwake({
      ...display,
      // Lives until it is ended, as `caffeinate` does.
      hold: (run) => {
        runs.push(run);
        return ['tail', '-f', '/dev/null'];
      },
    });
    expect(runs).toEqual([process.pid]);
    const children = (): readonly number[] =>
      spawnSync('ps', ['-Ao', 'pid=,ppid=,comm='], { encoding: 'utf8' })
        .stdout.split('\n')
        .map((line) => line.trim().split(/\s+/))
        .filter(
          ([, parent, command]) => Number(parent) === process.pid && command?.endsWith('tail'),
        )
        .map(([pid]) => Number(pid));
    const [holder = 0] = children();
    expect(isRunning(holder)).toBe(true);
    letGo();
    while (isRunning(holder)) await sleep(1);
    expect(children()).toEqual([]);
  });

  test('is nobody’s concern away from a Mac', async () => {
    const { display, asked, holds } = aDisplay(false);
    letGo = await keepDisplayAwake({ ...display, platform: 'linux' });
    expect([asked(), holds()]).toEqual([0, 0]);
  });
});

describe('the machine', () => {
  test('is asked by a script that ends in time, and its display is held on for as long as the run lives', async () => {
    const asked: unknown[] = [];
    const display = displayOf({
      run: async (program, _args, { timeout }) => {
        asked.push([program, timeout]);
        return await Promise.resolve({ stdout: '2 1\n' });
      },
      signal: () => true,
    });
    expect(await display.awake()).toBe(false);
    expect(asked).toEqual([['osascript', 5_000]]);
    expect(display.hold(42)).toEqual(['caffeinate', '-d', '-w', '42']);
  });

  test('ends the run as Ctrl+C does, and says why', () => {
    const signals: unknown[] = [];
    const written = spyOn(process.stderr, 'write').mockReturnValue(true);
    try {
      displayOf({
        run: async () => await Promise.resolve({ stdout: '' }),
        signal: (...sent) => signals.push(sent),
      }).stop('it sleeps');
      expect(written).toHaveBeenCalledWith('it sleeps\n');
    } finally {
      written.mockRestore();
    }
    expect(signals).toEqual([[process.pid, 'SIGINT']]);
  });

  test.each([
    ['chromium-dark', 0],
    ['webkit', 1],
  ])('is held on by a run of %s %p time(s)', async (name, times) => {
    const { display, holds } = aDisplay(true);
    letGo = await guard({ projects: [{ name }] } as Parameters<typeof guard>[0], display);
    expect(holds()).toBe(times);
  });
});

describe('Playwright’s configuration', () => {
  const said = (
    env: Readonly<Record<string, string>>,
  ): { setup: string; projects: { name: string }[] } => {
    const { stdout } = spawnSync(
      'bun',
      [
        '--no-env-file',
        '-e',
        "const { default: config } = await import('./playwright.config.ts'); console.log(JSON.stringify({ setup: config.globalSetup, projects: config.projects.map(({ name }) => ({ name })) }));",
      ],
      {
        cwd: CLIENT,
        encoding: 'utf8',
        env: { ...process.env, PURLAY_E2E_PROJECT: '', PURLAY_E2E_ENGINES: '', ...env },
      },
    );
    return JSON.parse(stdout) as ReturnType<typeof said>;
  };

  test.each([
    [{ PURLAY_E2E_PROJECT: 'webkit' }, true],
    [{ PURLAY_E2E_ENGINES: 'webkit' }, true],
    [{ PURLAY_E2E_ENGINES: 'firefox, webkit' }, true],
    [{ PURLAY_E2E_ENGINES: 'firefox' }, false],
    [{}, false],
  ])('goes through the guard, and with %j has WebKit in it: %p', (env, webkit) => {
    const { setup, projects } = said(env);
    expect(setup).toBe('./scripts/webkit-display.ts');
    expect(drawsInWebKit({ projects })).toBe(webkit);
  });
});
