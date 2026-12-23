/** The board's daily run says when it is broken itself: one issue after two broken runs in a row (D-474). */
import { afterAll, describe, expect, test } from 'bun:test';
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { alarmFor, DAILY_JOBS, type DailyRun, type Job } from './board-alarm-run';

const NOW = new Date('2026-12-23T04:41:00Z');
const hoursAgo = (hours: number): string =>
  new Date(NOW.getTime() - hours * 3_600_000).toISOString();

/** A run whose jobs ended well but for those given; the alarm's own may still be running. */
const run = (over: Readonly<Record<string, Partial<Job>>> = {}, hours = 0): DailyRun => ({
  at: hoursAgo(hours),
  byHand: false,
  jobs: [...DAILY_JOBS, 'alarm'].map((name) => ({
    name,
    conclusion: name === 'alarm' ? null : 'success',
    steps: 5,
    ...over[name],
  })),
});
const FAILED = { complete: { conclusion: 'failure' } };
const OUT_OF_TIME = { stages: { conclusion: 'cancelled', steps: 3 } };
const GAVE_WAY = { stages: { conclusion: 'cancelled', steps: 0 } };

const alarm = (runs: readonly DailyRun[], open?: number): string =>
  alarmFor({ runs, now: NOW, open });

describe('alarmFor', () => {
  test('one broken run is no alarm: the next one does what it left', () => {
    expect(alarm([run(FAILED), run({}, 24)])).toBe('none');
  });
  test('a second in a row opens the issue, also when a job only ran out of time', () => {
    expect(alarm([run(FAILED), run(FAILED, 24), run({}, 48)])).toBe('open');
    expect(alarm([run(OUT_OF_TIME), run(OUT_OF_TIME, 24), run({}, 48)])).toBe('open');
    expect(
      alarm([run(FAILED), run({ stages: { conclusion: 'timed_out' } }, 24), run({}, 48)]),
    ).toBe('open');
  });
  test('while it is open a further broken run brings the same issue up to date', () => {
    expect(alarm([run(FAILED), run(FAILED, 24)], 12)).toBe('update');
    expect(alarm([run(FAILED), run({}, 24)], 12)).toBe('update');
  });
  test('a run that worked closes it, and opens none', () => {
    expect(alarm([run(), run(FAILED, 24)], 12)).toBe('close');
    expect(alarm([run(), run(FAILED, 24)])).toBe('none');
  });
  test('a job that gave way to a newer run is not broken, and no proof that it works', () => {
    expect(alarm([run(GAVE_WAY), run(FAILED, 24)])).toBe('none');
    expect(alarm([run(GAVE_WAY), run(FAILED, 24)], 12)).toBe('none');
    expect(alarm([run(FAILED), run(GAVE_WAY, 24)])).toBe('none');
  });
  test("the alarm's own job is none of the daily run's: its failure is no broken run, and keeps no alarm open", () => {
    const itself = { alarm: { conclusion: 'failure' } };
    expect(alarm([run(FAILED), run(itself, 24)])).toBe('none');
    expect(alarm([run(itself, 1), run(itself, 25)])).toBe('none');
    expect(alarm([run(itself, 1)], 12)).toBe('close');
  });
  test('a run by hand that did all the work counts like the daily one, so what it closed stays closed', () => {
    const byHand = { ...run({}, 2), byHand: true };
    const broken = [run(FAILED, 20), run(FAILED, 44)];
    expect(alarm([byHand, ...broken], 12)).toBe('close');
    expect(alarm([byHand, ...broken])).toBe('none');
    expect(alarm([{ ...run({}, 2), byHand: true }, run({}, 60)])).toBe('none');
  });
  test('one by hand that did not do all of it says nothing: whoever started it sees it', () => {
    const byHand = { ...run(FAILED, 2), byHand: true };
    expect(alarm([byHand, run(FAILED, 20), run({}, 44)])).toBe('none');
    expect(alarm([byHand, run({}, 20)], 12)).toBe('close');
  });
  test('two days without a daily run that works are an alarm: GitHub may start none any more', () => {
    expect(alarm([run({}, 50)])).toBe('none');
    expect(alarm([run({}, 50.1)])).toBe('open');
    expect(alarm([run(FAILED, 1), run({}, 51)])).toBe('open');
    expect(alarm([])).toBe('open');
    expect(alarm([run({}, 51)], 12)).toBe('update');
    expect(alarm([], 12)).toBe('update');
  });
});

describe('the alarm as the workflow runs it', () => {
  const folder = mkdtempSync(join(tmpdir(), 'board-alarm-'));
  afterAll(() => {
    rmSync(folder, { recursive: true, force: true });
  });
  /** The stub's answers: this run is 1, the scheduled ones before it 2 and 3. */
  writeFileSync(
    join(folder, 'gh'),
    `#!/usr/bin/env bash
set -eu
if [ -n "\${REFUSAL:-}" ]; then echo "gh: $REFUSAL" >&2; exit 1; fi
case "$*" in
  *"event=schedule"*) cat "$ANSWERS/runs" ;;
  *"event=workflow_dispatch"*) cat "$ANSWERS/by-hand" ;;
  *"actions/runs/9/jobs"*) echo "$BY_HAND" ;;
  *"actions/runs/1/jobs"*) echo "$THIS" ;;
  *"actions/runs/"*"/jobs"*) echo "$BEFORE" ;;
  *"issue close"*|*"state=closed"*|*"/comments"*|*"issue comment"*) echo "$*" >> "$ANSWERS/closing" ;;
  *) echo "$OPEN" ;;
esac
`,
  );
  chmodSync(join(folder, 'gh'), 0o755);
  const look = (env: Readonly<Record<string, string>>): Bun.SyncSubprocess<'pipe', 'pipe'> =>
    Bun.spawnSync(['bun', '--no-env-file', join(import.meta.dir, 'board-alarm.ts')], {
      stdout: 'pipe',
      stderr: 'pipe',
      env: {
        PATH: `${folder}:${process.env['PATH'] ?? ''}`,
        ANSWERS: folder,
        GITHUB_ACTIONS: 'true',
        GITHUB_RUN_ID: '1',
        ...env,
      },
    });
  const jobs = (conclusion: string): string =>
    DAILY_JOBS.map((name) => JSON.stringify({ name, conclusion, steps: 5 })).join('\n');
  writeFileSync(join(folder, 'by-hand'), '');
  const scheduled = (...hours: number[]): void => {
    writeFileSync(
      join(folder, 'runs'),
      hours
        .map((ago, at) => {
          const made = new Date(Date.now() - ago * 3_600_000).toISOString();
          return `${JSON.stringify({ id: String(at + 2), at: made, byHand: false })}\n`;
        })
        .join(''),
    );
  };

  test('an allowance that is used up ends an event’s run well and a daily one red; another refusal is red', () => {
    const used = 'API rate limit already exceeded';
    expect(look({ REFUSAL: used, GITHUB_EVENT_NAME: 'issues' }).exitCode).toBe(0);
    expect(look({ REFUSAL: used, GITHUB_EVENT_NAME: 'schedule' }).exitCode).not.toBe(0);
    expect(look({ REFUSAL: used, GITHUB_EVENT_NAME: 'workflow_dispatch' }).exitCode).not.toBe(0);
    const other = 'Resource not accessible by integration';
    expect(look({ REFUSAL: other, GITHUB_EVENT_NAME: 'issues' }).exitCode).not.toBe(0);
  });

  test('after a repair and a good run by hand, an event opens no alarm again', () => {
    scheduled(20, 44);
    const at = new Date(Date.now() - 3_600_000).toISOString();
    writeFileSync(join(folder, 'by-hand'), JSON.stringify({ id: '9', at, byHand: true }));
    const event = look({
      GITHUB_EVENT_NAME: 'issues',
      THIS: jobs('failure'),
      BEFORE: jobs('failure'),
      BY_HAND: jobs('success'),
      OPEN: '',
    });
    writeFileSync(join(folder, 'by-hand'), '');
    expect(event.stderr.toString()).toBe('');
    expect(event.stdout.toString()).toBe('nothing to say of the daily run\n');
  });

  test('an event’s run judges the daily ones and not itself', () => {
    scheduled(20, 44);
    const event = look({
      GITHUB_EVENT_NAME: 'issues',
      THIS: jobs('failure'),
      BEFORE: jobs('success'),
      OPEN: '',
    });
    expect(event.stderr.toString()).toBe('');
    expect(event.stdout.toString()).toBe('nothing to say of the daily run\n');
    expect(existsSync(join(folder, 'closing'))).toBe(false);
  });
});
