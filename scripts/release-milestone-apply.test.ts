/**
 * `release:milestone` as the board workflow runs it, with `gh` replaced by a stub that writes down every write and
 * answers from a small repository: v0.20.0 is out with #3 and #5 open in it, and v0.21.0 is next.
 */
import { afterAll, beforeEach, describe, expect, test } from 'bun:test';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const folder = mkdtempSync(join(tmpdir(), 'release-milestone-'));
afterAll(() => {
  rmSync(folder, { recursive: true, force: true });
});

const milestones = (open: number, state = 'OPEN'): string =>
  JSON.stringify({
    data: {
      repository: {
        milestones: {
          pageInfo: { hasNextPage: false, endCursor: null },
          nodes: [
            { number: 6, title: 'v0.20.0', state, issues: { totalCount: open } },
            { number: 7, title: 'v0.21.0', state: 'OPEN', issues: { totalCount: 9 } },
          ],
        },
      },
    },
  });

const comments = JSON.stringify({
  data: {
    repository: {
      issue: { comments: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] } },
    },
  },
});

/** Both issues moved is what makes the second count of the milestone zero. */
const STUB = `#!/usr/bin/env bash
set -eu
moved=$(grep -c 'milestone=7' "$ANSWERS/writes" || true)
case "$*" in
  *"releases?"*) echo v0.20.0 ;;
  *"milestones(first:"*) if [ "$moved" = 2 ]; then cat "$ANSWERS/none.json"; else cat "$ANSWERS/two.json"; fi ;;
  *"issues?milestone=6"*) cat "$ANSWERS/issues.json" ;;
  *"comments("*) cat "$ANSWERS/comments.json" ;;
  *"-X PATCH"*|"issue comment"*) echo "$*" >> "$ANSWERS/writes" ;;
  *"/issues/3 "*|*"/issues/5 "*) echo '{"state":"open","milestone":6}' ;;
  *) echo "the stub has no answer for: $*" >&2; exit 1 ;;
esac
`;

writeFileSync(join(folder, 'comments.json'), comments);
writeFileSync(join(folder, 'gh'), STUB);
chmodSync(join(folder, 'gh'), 0o755);

const issue = (number: number, open: boolean, title = '##[error]anybody writes a title'): string =>
  `${JSON.stringify({ number, title, open })}\n`;
const LISTED = issue(5, true) + issue(3, true) + issue(2, false, 'Release v0.20.0');

beforeEach(() => {
  writeFileSync(join(folder, 'two.json'), milestones(2));
  writeFileSync(join(folder, 'none.json'), milestones(0));
  writeFileSync(join(folder, 'issues.json'), LISTED);
  writeFileSync(join(folder, 'writes'), '');
});

const run = (
  args: readonly string[] = [],
  env: Readonly<Record<string, string>> = {},
): { readonly code: number; readonly out: string; readonly err: string } => {
  const done = Bun.spawnSync(
    ['bun', '--no-env-file', join(import.meta.dir, 'release-milestone.ts'), ...args],
    {
      stdout: 'pipe',
      stderr: 'pipe',
      env: {
        PATH: `${folder}:${process.env['PATH'] ?? ''}`,
        ANSWERS: folder,
        GITHUB_ACTIONS: 'true',
        ...env,
      },
    },
  );
  return { code: done.exitCode ?? -1, out: done.stdout.toString(), err: done.stderr.toString() };
};
const writes = (): string => readFileSync(join(folder, 'writes'), 'utf8');

describe('release:milestone in the workflow', () => {
  test('says where the open issues go, moves them, and closes the milestone it emptied', () => {
    const { code, out, err } = run();
    expect(err).toBe('');
    expect(code).toBe(0);
    const said = writes();
    const inOrder = [
      'issue comment 2 ',
      '/issues/5 -F milestone=7',
      '/issues/3 -F milestone=7',
      '/milestones/6 -f state=closed',
    ].map((write) => said.indexOf(write));
    expect(inOrder).not.toContain(-1);
    expect(inOrder).toEqual([...inOrder].sort((a, b) => a - b));
    expect(out).toBe(
      '#5: went to v0.21.0\n#3: went to v0.21.0\nv0.20.0: closed, nothing is open in it\n',
    );
  });

  test('what is open in a milestone closed long ago goes too, and nothing is closed again', () => {
    writeFileSync(join(folder, 'two.json'), milestones(2, 'CLOSED'));
    writeFileSync(join(folder, 'none.json'), milestones(0, 'CLOSED'));
    const { code, out } = run();
    expect(code).toBe(0);
    expect(out).toBe('#5: went to v0.21.0\n#3: went to v0.21.0\n');
    expect(writes()).not.toContain('state=closed');
  });

  test('a dry run takes the same steps and writes nothing', () => {
    const { code, out } = run(['--dry-run'], { GITHUB_ACTIONS: '' });
    expect(code).toBe(0);
    expect(out).toBe('#5: would go to v0.21.0\n#3: would go to v0.21.0\n');
    expect(writes()).toBe('');
  });

  test('by hand it writes nothing: its comment would not be found again', () => {
    const { code, err } = run([], { GITHUB_ACTIONS: '' });
    expect(code).toBe(2);
    expect(err).toContain('--dry-run');
    expect(writes()).toBe('');
  });

  test('a list read in part fails the run before anything is written', () => {
    writeFileSync(join(folder, 'issues.json'), issue(5, true) + issue(2, false, 'Release v0.20.0'));
    const { code, err } = run();
    expect(code).not.toBe(0);
    expect(err).toContain('nothing is moved');
    expect(writes()).toBe('');
  });

  test('with no closed issue of the release it warns, and leaves the milestone open', () => {
    writeFileSync(join(folder, 'issues.json'), issue(5, true) + issue(3, true));
    const { code, out } = run();
    expect(code).toBe(0);
    expect(out).toStartWith('::warning::v0.20.0 is out with 2 open issue(s)');
    expect(writes()).toBe('');
  });
});
