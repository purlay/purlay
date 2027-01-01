import { describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Run } from './ci-changes';
import { lastWeeklyHead, main, referenceOf } from './ci-latency-reference';

const PULL_BASE = 'a'.repeat(40);
const QUEUE_BASE = 'b'.repeat(40);
const BEFORE = 'c'.repeat(40);
const PASSED = 'd'.repeat(40);

describe('the commit the latency budgets measure as main, on the same runner (#1439)', () => {
  test('a pull request measures its base', () => {
    expect(referenceOf({ event: 'pull_request', pullRequestBase: PULL_BASE })).toBe(PULL_BASE);
  });

  test('a queue entry measures its group’s base', () => {
    expect(referenceOf({ event: 'merge_group', mergeGroupBase: QUEUE_BASE })).toBe(QUEUE_BASE);
  });

  test('a push measures the last commit whose push passed, so a regression that reached main is not adopted', () => {
    expect(referenceOf({ event: 'push', passed: `${PASSED}\n`, before: BEFORE })).toBe(PASSED);
  });

  test('a push with no passed commit kept measures the commit main was before it', () => {
    expect(referenceOf({ event: 'push', before: BEFORE })).toBe(BEFORE);
    expect(referenceOf({ event: 'push', passed: '', before: BEFORE })).toBe(BEFORE);
  });

  test('a scheduled run measures the commit before main’s head, whatever push passed last', () => {
    expect(referenceOf({ event: 'schedule', scheduleParent: `${BEFORE}\n`, passed: PASSED })).toBe(
      BEFORE,
    );
    expect(() => referenceOf({ event: 'schedule' })).toThrow(/not a full commit hash/);
  });

  test('anything but a full commit hash is refused, never measured against nothing', () => {
    expect(() => referenceOf({ event: 'push', passed: 'main', before: BEFORE })).toThrow(
      /not a full commit hash/,
    );
    expect(() => referenceOf({ event: 'push', before: '0'.repeat(40) })).toThrow(/no commit/);
    expect(() => referenceOf({ event: 'pull_request' })).toThrow(/not a full commit hash/);
    expect(() => referenceOf({ event: 'workflow_dispatch', before: BEFORE })).toThrow(
      /workflow_dispatch/,
    );
  });

  test('main reads the kept file and writes the commit for the workflow', () => {
    const folder = mkdtempSync(join(tmpdir(), 'latency-reference-'));
    const kept = join(folder, 'passed');
    const output = join(folder, 'output');
    writeFileSync(kept, `${PASSED}\n`);
    writeFileSync(output, '');
    expect(main({ EVENT: 'push', BEFORE, PASSED_FILE: kept, GITHUB_OUTPUT: output })).toBe(
      `commit=${PASSED}`,
    );
    expect(readFileSync(output, 'utf8')).toBe(`commit=${PASSED}\n`);
    expect(main({ EVENT: 'push', BEFORE, PASSED_FILE: join(folder, 'absent') })).toBe(
      `commit=${BEFORE}`,
    );
  });

  test('a pull request reads the main it was merged into from its checkout, and takes the event’s when that is no merge', () => {
    const head =
      (...parents: string[]): Run =>
      (command) => {
        expect(command).toEqual(['git', 'cat-file', '-p', 'HEAD']);
        const lines = parents.map((parent) => `parent ${parent}\n`).join('');
        return {
          exitCode: 0,
          stdout: `tree ${PASSED}\n${lines}author a\n\nparent ${PASSED}\n`,
          stderr: '',
        };
      };
    const pull = { EVENT: 'pull_request', PULL_REQUEST_BASE: PULL_BASE };
    expect(main(pull, [], head(QUEUE_BASE, BEFORE))).toBe(`commit=${QUEUE_BASE}`);
    // A branch's own commit has one parent, which is the change before it and not main.
    expect(main(pull, [], head(BEFORE))).toBe(`commit=${PULL_BASE}`);
    expect(main(pull, [], () => ({ exitCode: 128, stdout: '', stderr: '' }))).toBe(
      `commit=${PULL_BASE}`,
    );
  });

  test('a scheduled run reads the commit before its checkout’s head, and is refused when git cannot say', () => {
    const git =
      (exitCode: number): Run =>
      () => ({ exitCode, stdout: `${BEFORE}\n`, stderr: '' });
    expect(main({ EVENT: 'schedule' }, [], git(0))).toBe(`commit=${BEFORE}`);
    expect(() => main({ EVENT: 'schedule' }, [], git(128))).toThrow(/not a full commit hash/);
  });

  test('with --week a scheduled run measures the commit the last weekly run before it measured (#3154)', () => {
    const runs = [
      { id: 40, conclusion: null, head_sha: PASSED },
      { id: 30, conclusion: 'cancelled', head_sha: QUEUE_BASE },
      { id: 20, conclusion: 'failure', head_sha: PULL_BASE },
      { id: 10, conclusion: 'success', head_sha: BEFORE },
    ];
    // Not this run, not a later one when it is run again, not one that was stopped; a red one did measure its week.
    expect(lastWeeklyHead(runs, 40)).toBe(PULL_BASE);
    expect(lastWeeklyHead(runs.toReversed(), 40)).toBe(PULL_BASE);
    expect(lastWeeklyHead(runs, 20)).toBe(BEFORE);
    expect(() => lastWeeklyHead(runs, 10)).toThrow(/no weekly run before this one/);

    const asked: (readonly string[])[] = [];
    const github =
      (exitCode: number): Run =>
      (command) => {
        asked.push(command);
        return { exitCode, stdout: JSON.stringify({ workflow_runs: runs }), stderr: 'no' };
      };
    const weekly = { EVENT: 'schedule', REPOSITORY: 'owner/name', RUN_ID: '40' };
    expect(main(weekly, ['--week'], github(0))).toBe(`commit=${PULL_BASE}`);
    expect(asked).toEqual([
      [
        'gh',
        'api',
        'repos/owner/name/actions/workflows/ci.yml/runs?event=schedule&branch=main&per_page=20',
      ],
    ]);
    expect(() => main(weekly, ['--week'], github(1))).toThrow(/gh api/);
    expect(() => main({ ...weekly, RUN_ID: '' }, ['--week'], github(0))).toThrow(/RUN_ID/);
    // Any other run takes what it took.
    expect(main({ EVENT: 'merge_group', MERGE_GROUP_BASE: QUEUE_BASE }, ['--week'])).toBe(
      `commit=${QUEUE_BASE}`,
    );
  });

  test('--passed keeps this commit as the next push’s reference, and refuses anything but a commit', () => {
    const folder = mkdtempSync(join(tmpdir(), 'latency-reference-'));
    const kept = join(folder, 'passed');
    expect(main({ COMMIT: PASSED, PASSED_FILE: kept }, ['--passed'])).toBe(`kept ${PASSED}`);
    expect(readFileSync(kept, 'utf8')).toBe(`${PASSED}\n`);
    expect(main({ EVENT: 'push', BEFORE, PASSED_FILE: kept })).toBe(`commit=${PASSED}`);
    expect(() => main({ COMMIT: 'HEAD', PASSED_FILE: kept }, ['--passed'])).toThrow(
      /not a full commit hash/,
    );
    expect(() => main({ COMMIT: PASSED }, ['--passed'])).toThrow(/PASSED_FILE/);
  });

  test('--passed makes the folder it keeps the commit in: a job that only promotes has none (D-472)', () => {
    const kept = join(mkdtempSync(join(tmpdir(), 'latency-reference-')), '.budget', 'main-passed');
    expect(main({ COMMIT: PASSED, PASSED_FILE: kept }, ['--passed'])).toBe(`kept ${PASSED}`);
    expect(readFileSync(kept, 'utf8')).toBe(`${PASSED}\n`);
  });
});
