/** A run of the browser tests that has its result and does not exit (#2504): real Playwright, kept open in each way there is. */
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  spyOn,
  test,
} from 'bun:test';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { type Patience, runPlaywright, runToItsEnd } from './e2e-run';

const CLIENT = fileURLToPath(new URL('..', import.meta.url));
/** A stage a test does not wait in is never cut short, however busy the machine. */
const NEVER: Patience = { tested: 60_000, ended: 60_000, reported: 60_000 };
const SOON_MS = 100;
const LOOK_MS = 20;
const KILL_WITHIN_MS = 5_000;
/** Six starts of Node and Playwright: more than the runner's five seconds on a busy machine. */
const WITH_PLAYWRIGHT = 30_000;

/** `bun test --parallel` sets it, and Playwright then refuses to load a test file, taking itself for a run under Jest. */
const underJest = process.env['JEST_WORKER_ID'];
beforeAll(() => {
  delete process.env['JEST_WORKER_ID'];
});
afterAll(() => {
  if (underJest !== undefined) process.env['JEST_WORKER_ID'] = underJest;
});

let folder: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'purlay-e2e-test-'));
});
afterEach(() => {
  rmSync(folder, { recursive: true, force: true });
});

const put = (name: string, content: string): string => {
  const file = join(folder, name);
  writeFileSync(file, content);
  return file;
};

/** Playwright with one test and `reporter` after the one that says how far the run got. */
const run = async (
  body: string,
  {
    loading = '',
    reporter = '',
    teardown = '',
    stuck,
    reportWithin,
  }: {
    /** What the second reporter does as it is loaded, before any stage. */
    readonly loading?: string;
    readonly reporter?: string;
    readonly teardown?: string;
    /** The stage the run is to stay in. */
    readonly stuck?: keyof Patience;
    readonly reportWithin?: number;
  } = {},
): Promise<{ readonly code: number; readonly said: string }> => {
  put(
    'one.spec.mjs',
    `import playwright from ${JSON.stringify(join(CLIENT, 'node_modules/@playwright/test/index.js'))};
const { test, expect } = playwright;
${body}`,
  );
  const last = put(
    'last.mjs',
    `${loading}
export default class { printsToStdio() { return true; } ${reporter} }`,
  );
  const after = put('after.mjs', `export default async () => { ${teardown} };`);
  const config = put(
    'playwright.config.mjs',
    `export default ${JSON.stringify({
      testDir: folder,
      outputDir: join(folder, 'results'),
      globalTeardown: after,
      reporter: [[join(CLIENT, 'scripts/e2e-ended.ts')], [last]],
    })};`,
  );
  const said: string[] = [];
  const code = await runPlaywright(['--config', config], {
    cwd: CLIENT,
    patience: stuck === undefined ? NEVER : { ...NEVER, [stuck]: SOON_MS },
    ...(reportWithin === undefined ? {} : { reportWithin }),
    lookEvery: LOOK_MS,
    say: (line) => said.push(line),
    summary: join(folder, 'summary.md'),
  });
  return { code, said: said.join('\n') };
};

const PASSES = `test('holds', () => { expect(1).toBe(1); });`;
const FAILS = `test('does not hold', () => { expect(1).toBe(2); });`;
/**
 * Not `kill(pid, 0)`: a process that was killed keeps its number, and answers it, until whoever adopted it takes its status
 * (`Z`), which on a Linux runner is not at once.
 */
const isRunning = (pid: number): boolean => {
  const state = spawnSync('ps', ['-o', 'stat=', '-p', String(pid)], { encoding: 'utf8' }).stdout;
  return state.trim() !== '' && !state.trim().startsWith('Z');
};
/** Whether it runs still after the moment a kill may take; answers as soon as it does not. */
const stayedRunning = async (pid: number): Promise<boolean> => {
  const until = performance.now() + KILL_WITHIN_MS;
  while (isRunning(pid) && performance.now() < until) await sleep(LOOK_MS);
  return isRunning(pid);
};
/**
 * Open far longer than any test waits, and not for ever: a run that wrongly leaves such a process behind would have it hold the
 * test's output pipe, and whoever reads that pipe to its end (the mutation run, on Linux) would never be done.
 */
const HELD_MS = 30_000;
/** By a handle that has a name. */
const STAYS = `await new Promise((done) => { setTimeout(done, ${String(HELD_MS)}); });`;
const BUSY = `for (const until = Date.now() + ${String(HELD_MS)}; Date.now() < until; );`;

describe('every browser command', () => {
  test('is started here, and none starts Playwright by itself', () => {
    const { scripts } = JSON.parse(readFileSync(join(CLIENT, 'package.json'), 'utf8')) as {
      readonly scripts: Readonly<Record<string, string>>;
    };
    expect(scripts['e2e']).toBe('bun --no-env-file scripts/e2e-run.ts');
    expect(Object.values(scripts).filter((command) => command.includes('playwright test'))).toEqual(
      [],
    );
  });

  test('says how far it got before another reporter can keep it from being said', () => {
    const configuration = readFileSync(join(CLIENT, 'playwright.config.ts'), 'utf8');
    expect(/reporter: \[\s*\[\s*'([^']+)'/.exec(configuration)?.[1]).toBe('./scripts/e2e-ended.ts');
  });
});

describe('a run that exits by itself', () => {
  test(
    'keeps its own exit code, and nothing is said',
    async () => {
      expect(await run(PASSES)).toEqual({ code: 0, said: '' });
      expect(await run(FAILS)).toEqual({ code: 1, said: '' });
    },
    WITH_PLAYWRIGHT,
  );

  // Never a shell here: CodeQL follows the command's arguments into whatever program the same function starts.
  test('that wrote nothing keeps its code too: it was no Playwright, or ended before a test', async () => {
    const ends = (code: string): Promise<number> =>
      runToItsEnd('bun', ['--no-env-file', '-e', code], { patience: NEVER });
    expect(await ends('process.exit(7)')).toBe(7);
    expect(await ends("process.kill(process.pid, 'SIGKILL')")).toBe(1);
  });

  test('is told of an order to stop, and one that the signal ended is no pass', async () => {
    const running = runToItsEnd('sleep', ['30'], { patience: NEVER });
    process.emit('SIGTERM', 'SIGTERM');
    expect(await running).toBe(1);
  });

  test('is not watched in UI mode, which stays open after its runs', async () => {
    const watched = (flag: string): Promise<number> =>
      runToItsEnd('bun', [
        '--no-env-file',
        '-e',
        'process.exit(process.env.PURLAY_E2E_ENDED_FILE === undefined ? 0 : 1)',
        flag,
      ]);
    for (const flag of ['--ui', '--ui-host=0.0.0.0', '--ui-port'])
      expect(await watched(flag)).toBe(0);
    expect(await watched('--update-snapshots')).toBe(1);
  });
});

/** A run without Playwright: it writes `ended` where the reporter would, `pid` being its own unless given, and stays. */
const runThatWrote = async (
  ended: Readonly<Record<string, unknown>>,
  { processList }: { readonly processList?: string } = {},
): Promise<{ readonly code: number; readonly said: string }> => {
  const script = put(
    'wrote.mjs',
    // It listens for the question, as the reporter does; unasked, the signal would end it, and its own code would answer.
    `import { writeFileSync } from 'node:fs';
process.on('SIGUSR2', () => {});
writeFileSync(process.env.PURLAY_E2E_ENDED_FILE, JSON.stringify({ pid: process.pid, ...${JSON.stringify(ended)} }));
setInterval(() => {}, 1_000);`,
  );
  const said: string[] = [];
  const code = await runToItsEnd('bun', ['--no-env-file', script], {
    patience: { tested: 10, ended: 10, reported: 10 },
    reportWithin: 10,
    lookEvery: LOOK_MS,
    ...(processList === undefined ? {} : { processList }),
    say: (line) => said.push(line),
    summary: join(folder, 'summary.md'),
  });
  return { code, said: said.join('\n') };
};

describe('a run that has its result and does not exit', () => {
  test(
    'passes if every test did, says what keeps it open, and leaves nothing running',
    async () => {
      const pidFile = join(folder, 'pid');
      const { code, said } = await run(PASSES, {
        stuck: 'ended',
        loading: `import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const child = spawn('sleep', ['300'], { detached: true, stdio: 'ignore' });
writeFileSync(${JSON.stringify(pidFile)}, String(child.pid));`,
        reporter: `async onEnd() { ${STAYS} }`,
      });
      const left = Number(readFileSync(pidFile, 'utf8'));
      const stayed = await stayedRunning(left);
      // This test fails without leaving it behind.
      if (stayed) process.kill(left, 'SIGKILL');
      expect(stayed).toBe(false);
      expect(code).toBe(0);
      expect(said).toContain('of the stage "ended" (status passed, 0 not run)');
      expect(said).toContain('sleep 300');
      expect(said).toContain('"type":"timer"');
      expect(readFileSync(join(folder, 'summary.md'), 'utf8')).toStartWith('**Warning:**');
    },
    WITH_PLAYWRIGHT,
  );

  test(
    'fails if a test did',
    async () => {
      const { code, said } = await run(FAILS, {
        stuck: 'ended',
        reporter: `async onEnd() { ${STAYS} }`,
      });
      expect(code).toBe(1);
      expect(said).toContain('(status failed, 0 not run)');
    },
    WITH_PLAYWRIGHT,
  );

  test(
    'is ended also when its event loop does not turn, which its own last resort needs',
    async () => {
      const { code, said } = await run(PASSES, {
        stuck: 'reported',
        reporter: `onExit() { ${BUSY} }`,
        reportWithin: SOON_MS,
      });
      expect(code).toBe(0);
      expect(said).toContain('of the stage "reported"');
      expect(said).toContain('its event loop does not turn');
    },
    WITH_PLAYWRIGHT,
  );

  test(
    'fails when its tests ended and what closes them did not: there is no result yet',
    async () => {
      const { code, said } = await run(PASSES, { stuck: 'tested', teardown: STAYS });
      expect(code).toBe(1);
      expect(said).toContain('of the stage "tested" (status null, 0 not run)');
    },
    WITH_PLAYWRIGHT,
  );

  test('fails when a test never ran, whatever status it wrote', async () => {
    const { code, said } = await runThatWrote({ stage: 'reported', status: 'passed', notRun: 1 });
    expect(code).toBe(1);
    expect(said).toContain('1 not run');
  });

  test('says so on stderr when nobody else listens', async () => {
    const written = spyOn(process.stderr, 'write').mockImplementation(() => true);
    try {
      // Never 0 or a made-up number: to a signal they are a whole group of processes, or somebody's.
      const script = put(
        'silent.mjs',
        `import { writeFileSync } from 'node:fs';
process.on('SIGUSR2', () => {});
writeFileSync(process.env.PURLAY_E2E_ENDED_FILE, JSON.stringify({ pid: process.pid, stage: 'reported', status: 'passed', notRun: 0 }));
setInterval(() => {}, 1_000);`,
      );
      expect(
        await runToItsEnd('bun', ['--no-env-file', script], {
          patience: { tested: 10, ended: 10, reported: 10 },
          reportWithin: 10,
          summary: '',
        }),
      ).toBe(0);
      expect(written.mock.calls.join('')).toContain('did not exit');
    } finally {
      written.mockRestore();
    }
  });

  test(
    'fails when a reporter failed after the result was written, as it would had it exited',
    async () => {
      const { code } = await run(PASSES, {
        stuck: 'reported',
        reporter: `onEnd() { throw new Error('the report was not written'); }
          async onExit() { ${STAYS} }`,
      });
      expect(code).toBe(1);
    },
    WITH_PLAYWRIGHT,
  );

  test('answers the code of a run that ended by itself while it was being looked at', async () => {
    const script = put(
      'ends.mjs',
      `import { writeFileSync } from 'node:fs';
process.on('SIGUSR2', () => process.exit(1));
writeFileSync(process.env.PURLAY_E2E_ENDED_FILE, JSON.stringify({ pid: process.pid, stage: 'reported', status: 'passed', notRun: 0 }));
setInterval(() => {}, 1_000);`,
    );
    const said: string[] = [];
    const code = await runToItsEnd('bun', ['--no-env-file', script], {
      patience: { tested: 10, ended: 10, reported: 10 },
      reportWithin: 500,
      lookEvery: LOOK_MS,
      say: (line) => said.push(line),
      summary: '',
    });
    expect(code).toBe(1);
    expect(said.join('\n')).toContain('ended by itself');
  });

  test.each([
    ['false', 'false failed with status 1'],
    ['no-such-program', 'no-such-program did not run'],
  ])('says that it could not read the process list, with `%s`', async (processList, why) => {
    const { code, said } = await runThatWrote(
      { stage: 'reported', status: 'passed', notRun: 0 },
      { processList },
    );
    expect(code).toBe(0);
    expect(said).toContain(why);
    expect(said).toContain('what it started may stay');
    expect(said).not.toContain('Node is gone');
  });

  test('asks nothing of a process that is not its own, whatever number it wrote', async () => {
    const other = spawn('sleep', ['60'], { stdio: 'ignore' });
    const otherPid = other.pid ?? 0;
    try {
      const { said } = await runThatWrote({
        pid: otherPid,
        stage: 'reported',
        status: 'passed',
        notRun: 0,
      });
      // The signal would have ended it.
      await sleep(50);
      expect(isRunning(otherPid) && other.signalCode === null).toBe(true);
      expect(said).toContain('is not among the run');
    } finally {
      other.kill('SIGKILL');
    }
  });
});
