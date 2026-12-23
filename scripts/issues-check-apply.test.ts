/** `issues:check --comment` as the board workflow runs it, with `gh` replaced by a stub that writes down the comments. */
import { afterAll, expect, test } from 'bun:test';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const folder = mkdtempSync(join(tmpdir(), 'issues-check-apply-'));
afterAll(() => {
  rmSync(folder, { recursive: true, force: true });
});

const row = (number: number, title: string): string =>
  JSON.stringify({
    number,
    title,
    state: 'open',
    updatedAt: '2026-12-23T00:00:00Z',
    type: 'Task',
    milestone: 'v0.20.0',
    labels: ['ci'],
    assignees: [],
    fields: [],
    openBlockers: 0,
  });

const EMPTY = '{"pageInfo":{"hasNextPage":false,"endCursor":null},"nodes":[]}';

const STUB = `#!/usr/bin/env bash
set -eu
case "$*" in
  "issue comment "*) echo "$3" >> "$ANSWERS/commented" ;;
  *"issues?state=open"*) cat "$ANSWERS/issues" ;;
  *"pullRequests("*) echo '{"data":{"repository":{"pullRequests":${EMPTY}}}}' ;;
  *"issues(states:OPEN"*) echo '{"data":{"repository":{"issues":${EMPTY}}}}' ;;
  *"comments("*) echo '{"data":{"repository":{"issue":{"comments":${EMPTY}}}}}' ;;
  *) echo "the stub has no answer for: $*" >&2; exit 1 ;;
esac
`;

writeFileSync(join(folder, 'gh'), STUB);
chmodSync(join(folder, 'gh'), 0o755);

const check = (arg: string, listed: readonly string[]): Bun.SyncSubprocess<'pipe', 'pipe'> => {
  writeFileSync(join(folder, 'issues'), listed.map((line) => `${line}\n`).join(''));
  return Bun.spawnSync(['bun', '--no-env-file', join(import.meta.dir, 'issues-check.ts'), arg], {
    stdout: 'pipe',
    stderr: 'pipe',
    env: {
      PATH: `${folder}:${process.env['PATH'] ?? ''}`,
      ANSWERS: folder,
      GITHUB_ACTIONS: 'true',
      GH_TOKEN: 'workflow',
    },
  });
};

test('a number no open issue has is refused, not counted as an issue that lacks nothing', () => {
  const run = check('99999', [row(7, 'seven')]);
  expect(run.exitCode).toBe(1);
  expect(run.stderr.toString()).toBe('there is no issue #99999 that is open\n');
  expect(run.stdout.toString()).toBe('');
});

test('an issue that two pages of the list hold gets one comment and counts once', () => {
  // The list is by page number: an issue opened between two requests moves the last of a page to the next.
  const run = check('--comment', [
    row(8, 'eight'),
    row(7, 'seven'),
    row(7, 'seven'),
    row(6, 'six'),
  ]);
  expect(run.stderr.toString()).toBe('');
  expect(run.stdout.toString()).toContain('3 of 3 open issues lack something');
  expect(readFileSync(join(folder, 'commented'), 'utf8')).toBe('6\n7\n8\n');
});
