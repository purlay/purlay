/** What the reporter writes at each stage (#2504). Playwright runs it in Node, out of this process's sight: here it is called. */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FullConfig, FullResult, Suite, TestCase } from '@playwright/test/reporter';
import EndedReporter, { ENDED_FILE, type Ended } from './e2e-ended';

const [first, second] = [{ id: 'first' }, { id: 'second' }] as unknown as [TestCase, TestCase];
const SUITE = { allTests: () => [first, second] } as unknown as Suite;
const CONFIG = {} as FullConfig;
const PASSED = { status: 'passed' } as FullResult;

/** `onBegin` asks the process for Node's report on a signal; this one gets back what it had. */
const REPORTING = ['directory', 'signal', 'excludeEnv', 'reportOnSignal'] as const;

let folder: string;
let file: string;
let named: string | undefined;
let reporting: Record<string, unknown>;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'purlay-e2e-ended-'));
  file = join(folder, 'ended.json');
  named = process.env[ENDED_FILE];
  reporting = Object.fromEntries(REPORTING.map((key) => [key, process.report[key]]));
});
afterEach(() => {
  Object.assign(process.report, reporting);
  if (named === undefined) Reflect.deleteProperty(process.env, ENDED_FILE);
  else process.env[ENDED_FILE] = named;
  rmSync(folder, { recursive: true, force: true });
});

const written = (): Ended => JSON.parse(readFileSync(file, 'utf8')) as Ended;

describe('the reporter of how far a run got', () => {
  test('writes when the last test ends, when the run has its result and when every reporter is done', async () => {
    process.env[ENDED_FILE] = file;
    const reporter = new EndedReporter();
    reporter.onBegin(CONFIG, SUITE);
    reporter.onTestEnd(first);
    expect(existsSync(file)).toBe(false);
    reporter.onTestEnd(second);
    expect(written()).toEqual({ stage: 'tested', pid: process.pid, status: null, notRun: 0 });
    reporter.onEnd(PASSED);
    expect(written()).toEqual({ stage: 'ended', pid: process.pid, status: 'passed', notRun: 0 });
    await reporter.onExit();
    expect(written().stage).toBe('reported');
    // It says nothing itself, so Playwright still adds the reporter that does.
    expect(reporter.printsToStdio()).toBe(false);
  });

  test('takes a passed result back when something fails after it', async () => {
    process.env[ENDED_FILE] = file;
    const reporter = new EndedReporter();
    reporter.onBegin(CONFIG, SUITE);
    reporter.onTestEnd(first);
    reporter.onTestEnd(second);
    reporter.onEnd(PASSED);
    reporter.onError();
    expect(written()).toMatchObject({ stage: 'ended', status: 'failed' });
    await reporter.onExit();
    expect(written()).toMatchObject({ stage: 'reported', status: 'failed' });
  });

  test('counts the tests that were to run and never did', () => {
    process.env[ENDED_FILE] = file;
    const reporter = new EndedReporter();
    reporter.onBegin(CONFIG, SUITE);
    reporter.onTestEnd(first);
    reporter.onEnd(PASSED);
    expect(written().notRun).toBe(1);
  });

  test('writes nothing in a run that nobody waits for', async () => {
    Reflect.deleteProperty(process.env, ENDED_FILE);
    const reporter = new EndedReporter();
    reporter.onBegin(CONFIG, SUITE);
    reporter.onTestEnd(first);
    reporter.onTestEnd(second);
    reporter.onEnd(PASSED);
    await reporter.onExit();
    expect(existsSync(file)).toBe(false);
  });
});
