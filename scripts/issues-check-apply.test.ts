/** `issues:check --comment` as the board workflow runs it, with `gh` replaced by a stub that writes down the comments. */
import { afterAll, expect, test } from 'bun:test';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const folder = mkdtempSync(join(tmpdir(), 'issues-check-apply-'));
afterAll(() => {
  rmSync(folder, { recursive: true, force: true });
});

const row = (number: number, title: string, over: object = {}): string =>
  JSON.stringify({
    number,
    title,
    state: 'open',
    // Opened just now, so it is asked about and given no default.
    createdAt: new Date().toISOString(),
    updatedAt: '2026-12-23T00:00:00Z',
    type: 'Task',
    milestone: 'v0.20.0',
    labels: ['ci'],
    assignees: [],
    fields: [],
    openBlockers: 0,
    ...over,
  });

const MILESTONES = [
  ['v0.19.0', 'CLOSED'],
  ['v0.20.0', 'OPEN'],
  ['v0.21.0', 'OPEN'],
].map(([title, state], at) => ({ number: at + 1, title, state, issues: { totalCount: 0 } }));

const EMPTY = '{"pageInfo":{"hasNextPage":false,"endCursor":null},"nodes":[]}';

const STUB = `#!/usr/bin/env bash
set -eu
case "$*" in
  "issue comment "*) echo "$3" >> "$ANSWERS/commented" ;;
  *"issues?state=open"*) cat "$ANSWERS/issues" ;;
  *"pullRequests("*) echo '{"data":{"repository":{"pullRequests":${EMPTY}}}}' ;;
  *"milestones("*) echo '{"data":{"repository":{"milestones":{"pageInfo":{"hasNextPage":false,"endCursor":null},"nodes":${JSON.stringify(MILESTONES)}}}}}' ;;
  *"timelineItems("*) cat "$ANSWERS/history" ;;
  *"releases"*) cat "$ANSWERS/released" ;;
  *"totalCount"*) echo '{"data":{"repository":{"issues":{"totalCount":3}}}}' ;;
  *"issues(states:OPEN"*) echo '{"data":{"repository":{"issues":${EMPTY}}}}' ;;
  *"comments("*) echo '{"data":{"repository":{"issue":{"comments":${EMPTY}}}}}' ;;
  *) echo "the stub has no answer for: $*" >&2; exit 1 ;;
esac
`;

writeFileSync(join(folder, 'gh'), STUB);
chmodSync(join(folder, 'gh'), 0o755);

const check = (
  arg: string,
  listed: readonly string[],
  {
    history = [],
    released = [],
    most = '',
  }: { history?: readonly object[]; released?: readonly string[]; most?: string } = {},
): Bun.SyncSubprocess<'pipe', 'pipe'> => {
  writeFileSync(join(folder, 'issues'), listed.map((line) => `${line}\n`).join(''));
  writeFileSync(
    join(folder, 'history'),
    JSON.stringify({
      data: {
        repository: {
          issue: {
            timelineItems: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: history },
          },
        },
      },
    }),
  );
  writeFileSync(join(folder, 'released'), released.map((tag) => `${tag}\n`).join(''));
  return Bun.spawnSync(['bun', '--no-env-file', join(import.meta.dir, 'issues-check.ts'), arg], {
    stdout: 'pipe',
    stderr: 'pipe',
    env: {
      PATH: `${folder}:${process.env['PATH'] ?? ''}`,
      ANSWERS: folder,
      GITHUB_ACTIONS: 'true',
      GH_TOKEN: 'workflow',
      MOST_REPAIRS: most,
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

test('a version is guessed among those still to come: the one after the current, never one that is out', () => {
  const old = { createdAt: '2026-01-01T00:00:00Z', milestone: null };
  const run = check('--dry-run', [row(7, 'seven', old), row(8, 'eight'), row(9, 'nine')]);
  expect(run.stderr.toString()).toBe('');
  expect(run.stdout.toString()).toContain('Version v0.21.0');
  expect(run.exitCode).toBe(0);
});

test('a version whose release is out is not guessed, though its milestone is still open', () => {
  const old = { createdAt: '2026-01-01T00:00:00Z', milestone: null };
  const listed = [row(7, 'seven', old), row(8, 'eight'), row(9, 'nine')];
  const run = check('--dry-run', listed, { released: ['v0.20.0'] });
  expect(run.stderr.toString()).toBe('');
  expect(run.stdout.toString()).toContain('#7 is given defaults: Priority Medium, Effort Medium\n');
});

test('GitHub’s own history says what had a value: a priority and a version somebody cleared stay empty', () => {
  const old = { createdAt: '2026-01-01T00:00:00Z', milestone: null };
  const history = [
    { __typename: 'IssueFieldAddedEvent', issueField: { name: 'Priority' } },
    { __typename: 'IssueFieldRemovedEvent', issueField: { name: 'Priority' } },
    { __typename: 'DemilestonedEvent' },
  ];
  const listed = [row(7, 'seven', old), row(8, 'eight'), row(9, 'nine')];
  const run = check('--dry-run', listed, { history });
  expect(run.stderr.toString()).toBe('');
  expect(run.stdout.toString()).toContain('#7 is given defaults: Effort Medium\n');
});

test('the limit holds the comments too: those past it wait for the next run', () => {
  rmSync(join(folder, 'commented'), { force: true });
  const run = check('--comment', [row(8, 'eight'), row(7, 'seven'), row(6, 'six')], {
    most: '2',
  });
  expect(run.stderr.toString()).toBe('');
  expect(run.exitCode).toBe(0);
  expect(readFileSync(join(folder, 'commented'), 'utf8')).toBe('6\n7\n');
  expect(run.stdout.toString()).toContain('1 more are left to the next run');
});
