/** The board's daily run says when it is broken itself: one issue after two broken runs in a row (D-474). */
import { describe, expect, test } from 'bun:test';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { alarmFor, type Job } from './board-alarm-run';

const job = (conclusion: string | null, steps = 5): Job => ({ conclusion, steps });
const SKIPPED = job('skipped', 0);
/** The alarm's own job is still running while it looks. */
const ITSELF = job(null, 1);
const WELL = [job('success'), job('success'), SKIPPED, ITSELF];
const BROKEN = [job('success'), job('failure'), ITSELF];
const GAVE_WAY = [job('cancelled', 0), job('success'), ITSELF];
const OUT_OF_TIME = [job('cancelled', 3), job('success'), ITSELF];

describe('alarmFor', () => {
  test('one broken run is no alarm: the next one does what it left', () => {
    expect(alarmFor({ now: BROKEN, before: WELL, open: undefined })).toBe('none');
    expect(alarmFor({ now: BROKEN, before: [], open: undefined })).toBe('none');
  });
  test('a second in a row opens the issue, also when a job only ran out of time', () => {
    expect(alarmFor({ now: BROKEN, before: BROKEN, open: undefined })).toBe('open');
    expect(alarmFor({ now: OUT_OF_TIME, before: OUT_OF_TIME, open: undefined })).toBe('open');
    expect(alarmFor({ now: BROKEN, before: [job('timed_out')], open: undefined })).toBe('open');
  });
  test('while it is open a further broken run brings the same issue up to date', () => {
    expect(alarmFor({ now: BROKEN, before: BROKEN, open: 12 })).toBe('update');
    expect(alarmFor({ now: BROKEN, before: WELL, open: 12 })).toBe('update');
  });
  test('a run that worked closes it, and opens none', () => {
    expect(alarmFor({ now: WELL, before: BROKEN, open: 12 })).toBe('close');
    expect(alarmFor({ now: WELL, before: BROKEN, open: undefined })).toBe('none');
  });
  test('a job that gave way to a newer run is not broken, and no proof that it works', () => {
    expect(alarmFor({ now: GAVE_WAY, before: BROKEN, open: undefined })).toBe('none');
    expect(alarmFor({ now: GAVE_WAY, before: BROKEN, open: 12 })).toBe('none');
    expect(alarmFor({ now: BROKEN, before: GAVE_WAY, open: undefined })).toBe('none');
  });
});

test('an allowance that is used up ends the alarm well, and any other refusal does not', () => {
  const folder = mkdtempSync(join(tmpdir(), 'board-alarm-'));
  try {
    writeFileSync(join(folder, 'gh'), '#!/bin/sh\necho "gh: $REFUSAL" >&2\nexit 1\n');
    chmodSync(join(folder, 'gh'), 0o755);
    const look = (REFUSAL: string): number =>
      Bun.spawnSync(['bun', '--no-env-file', join(import.meta.dir, 'board-alarm.ts')], {
        stdout: 'ignore',
        stderr: 'ignore',
        env: {
          PATH: `${folder}:${process.env['PATH'] ?? ''}`,
          GITHUB_ACTIONS: 'true',
          GITHUB_RUN_ID: '1',
          REFUSAL,
        },
      }).exitCode;
    expect(look('API rate limit already exceeded')).toBe(0);
    expect(look('Resource not accessible by integration')).not.toBe(0);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
