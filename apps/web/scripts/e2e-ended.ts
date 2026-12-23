/**
 * How far a run of the browser tests got, written beside it for `e2e-run.ts`, which started it (#2504). A reporter, because only
 * Playwright's own process knows. It prints nothing, so Playwright still adds the reporter that does.
 */
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import type { FullConfig, FullResult, Reporter, Suite, TestCase } from '@playwright/test/reporter';

/** Where the run is written; without it the run was started some other way, and nobody waits for it. */
export const ENDED_FILE = 'PURLAY_E2E_ENDED_FILE';

/**
 * `tested`: every test has ended, and what stands around them is being closed. `ended`: the run has its result.
 * `reported`: every reporter has written it, and the process has only to exit.
 */
export interface Ended {
  readonly stage: 'tested' | 'ended' | 'reported';
  readonly pid: number;
  readonly status: FullResult['status'] | null;
  /** Tests that were to run and never did: a file that failed to load, a serial test after a failure, an interruption. */
  readonly notRun: number;
}

const DIAGNOSIS_SIGNAL = 'SIGUSR2';

export default class EndedReporter implements Reporter {
  readonly #file = process.env[ENDED_FILE];
  readonly #ended = new Set<string>();
  #tests: readonly TestCase[] = [];
  #status: FullResult['status'] | null = null;
  #stage: Ended['stage'] = 'tested';

  onBegin(_config: FullConfig, suite: Suite): void {
    this.#tests = suite.allTests();
    if (this.#file === undefined) return;
    // Node's own report names the handles that keep a process open. The environment may hold secrets and stays out of it.
    const { report } = process;
    // Node does not make the folder, and without it writes nothing.
    report.directory = `${this.#file}.reports`;
    mkdirSync(report.directory, { recursive: true });
    report.signal = DIAGNOSIS_SIGNAL;
    report.excludeEnv = true;
    report.reportOnSignal = true;
  }

  onTestEnd(test: TestCase): void {
    this.#ended.add(test.id);
    if (this.#ended.size === this.#tests.length) this.#write('tested');
  }

  onEnd({ status }: FullResult): void {
    this.#status = status;
    this.#write('ended');
  }

  onExit(): Promise<void> {
    this.#write('reported');
    return Promise.resolve();
  }

  /** A reporter that fails after the result was written is told of here too, and Playwright then exits with 1. */
  onError(): void {
    if (this.#status !== 'passed') return;
    this.#status = 'failed';
    this.#write(this.#stage);
  }

  printsToStdio(): boolean {
    return false;
  }

  #write(stage: Ended['stage']): void {
    this.#stage = stage;
    if (this.#file === undefined) return;
    const ended: Ended = {
      stage,
      pid: process.pid,
      status: this.#status,
      notRun: this.#tests.filter(({ id }) => !this.#ended.has(id)).length,
    };
    // Whole or not at all: `e2e-run.ts` may be reading.
    writeFileSync(`${this.#file}.next`, JSON.stringify(ended));
    renameSync(`${this.#file}.next`, this.#file);
  }
}
