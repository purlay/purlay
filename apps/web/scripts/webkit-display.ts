/**
 * Keeps a Mac's display awake while the browser tests run in WebKit, and refuses the run where it sleeps (#2585).
 *
 * With the display asleep, macOS's WindowServer gathered tens of thousands of surfaces during such runs and aborted, twice,
 * taking the whole desktop session with it. Chromium does not do it, and Linux has no such server.
 * It is Playwright's `globalSetup`, so `playwright test` called without `e2e-run.ts` goes through it too. Its UI mode asks once,
 * as it opens.
 */
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';
import type { FullConfig } from '@playwright/test';

const LOOK_EVERY_MS = 10_000;
const ANSWER_WITHIN_MS = 5_000;
/** A busy machine may miss one answer; a run is not ended for that. */
const UNANSWERED_AT_MOST = 1;
/** The main display and whether it sleeps, as `2 0`; 0 is no display at all. */
const ASK_DISPLAY = `ObjC.import('CoreGraphics'); const id = $.CGMainDisplayID(); id + ' ' + Number($.CGDisplayIsAsleep(id));`;
const WHY =
  'WebKit with the display asleep has crashed WindowServer and closed the whole desktop session (#2585)';

/** Whether the display is on, from what `ASK_DISPLAY` answered. What cannot be read is no yes. */
export const isAwake = (answer: string): boolean => /^[1-9]\d* 0$/.test(answer.trim());

interface Display {
  readonly platform: NodeJS.Platform;
  readonly awake: () => Promise<boolean>;
  /** What holds the display on for as long as the process `pid` lives. */
  readonly hold: (pid: number) => readonly [program: string, ...args: string[]];
  readonly lookEvery: number;
  /** Ends the run when the display was put to sleep by hand, which nothing can prevent. */
  readonly stop: (why: string) => void;
}

/** What the display is asked and the run is ended by; a test answers in their place. */
interface Machine {
  readonly run: (
    program: string,
    args: readonly string[],
    options: { readonly timeout: number },
  ) => Promise<{ readonly stdout: string }>;
  readonly signal: (pid: number, signal: NodeJS.Signals) => unknown;
}

export const displayOf = ({ run, signal }: Machine): Display => ({
  platform: process.platform,
  awake: async (): Promise<boolean> => {
    const asked = ['-l', 'JavaScript', '-e', ASK_DISPLAY];
    return isAwake((await run('osascript', asked, { timeout: ANSWER_WITHIN_MS })).stdout);
  },
  // `-w`: it ends with the run, also one that was killed.
  hold: (pid) => ['caffeinate', '-d', '-w', String(pid)],
  lookEvery: LOOK_EVERY_MS,
  stop: (why): void => {
    process.stderr.write(`${why}\n`);
    // Playwright's own way to end early: it closes the browsers and the servers, and the run is no pass.
    signal(process.pid, 'SIGINT');
  },
});
const THIS_MACHINE = displayOf({
  run: promisify(execFile),
  signal: process.kill.bind(process),
});

/** Holds the display on and answers how to let it go; throws where it sleeps already. */
export const keepDisplayAwake = async (display: Display = THIS_MACHINE): Promise<() => void> => {
  if (display.platform !== 'darwin') return () => undefined;
  if (!(await display.awake()))
    throw new Error(`The display sleeps, or is not there. ${WHY}. Wake it and run again.`);

  const [program, ...args] = display.hold(process.pid);
  const holder = spawn(program, args, { stdio: 'ignore' });
  // Rejects when it cannot be started: a run without it is the one to prevent.
  await once(holder, 'spawn');
  holder.unref();

  const over = new AbortController();
  /** Why the run has to end; rejects once the display is let go of. */
  const watch = async (): Promise<string> => {
    for (let unanswered = 0; ;) {
      await sleep(display.lookEvery, undefined, { ref: false, signal: over.signal });
      const answer = await display.awake().catch(String);
      over.signal.throwIfAborted();
      if (answer === false) return 'The display went to sleep during the run';
      unanswered = answer === true ? 0 : unanswered + 1;
      if (unanswered > UNANSWERED_AT_MOST)
        return `Whether the display is on could not be read (${String(answer)})`;
    }
  };
  const letGo = (): void => {
    over.abort();
    holder.kill();
  };
  watch().then(
    (why) => {
      letGo();
      display.stop(`${why}: the run ends here. ${WHY}.`);
    },
    () => undefined,
  );
  return letGo;
};

/** Whether a run of these projects has WebKit in it. */
export const drawsInWebKit = ({
  projects,
}: {
  readonly projects: readonly { readonly name: string }[];
}): boolean => projects.some(({ name }) => name === 'webkit');

/** Playwright gives the configuration alone; a test gives its own display with it. */
export default async (
  config: Pick<FullConfig, 'projects'>,
  display?: Display,
): Promise<(() => void) | undefined> =>
  drawsInWebKit(config) ? await keepDisplayAwake(display) : undefined;
