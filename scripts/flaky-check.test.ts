/**
 * `flaky:check` as the board workflow runs it, with `gh` replaced by a stub that writes down every comment and answers
 * from a small repository: #5 is a flaky test nobody took since November, #6 one somebody holds, #7 no flaky test.
 */
import { afterAll, beforeEach, describe, expect, test } from 'bun:test';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const folder = mkdtempSync(join(tmpdir(), 'flaky-check-'));
afterAll(() => {
  rmSync(folder, { recursive: true, force: true });
});

const row = (number: number, over: object = {}): string =>
  `${JSON.stringify({
    number,
    title: '##[error]anybody writes a title',
    state: 'open',
    stateReason: null,
    createdAt: '2026-11-10T00:00:00Z',
    updatedAt: '2026-11-10T00:00:00Z',
    type: 'Bug',
    milestone: 'v0.20.0',
    labels: ['testing'],
    assignees: [],
    fields: [],
    openBlockers: 0,
    parentUrl: 'https://api.github.com/repos/purlay/purlay/issues/2313',
    ...over,
  })}\n`;

const page = (nodes: readonly unknown[]): object => ({
  pageInfo: { hasNextPage: false, endCursor: null },
  nodes,
});
const answer = (name: string, repository: object): void => {
  writeFileSync(join(folder, `${name}.json`), JSON.stringify({ data: { repository } }));
};

const STUB = `#!/usr/bin/env bash
set -eu
case "$*" in
  *"issues?state=open"*) [ -z "\${REFUSAL:-}" ] || { echo "gh: $REFUSAL" >&2; exit 1; }; cat "$ANSWERS/issues" ;;
  *"issues(states:OPEN){totalCount}"*) cat "$ANSWERS/count.json" ;;
  *"REOPENED_EVENT"*) cat "$ANSWERS/reopened.json" ;;
  *"pullRequests("*) cat "$ANSWERS/pulls.json" ;;
  *"comments("*) cat "$ANSWERS/comments.json" ;;
  "issue comment"*) echo "$*" >> "$ANSWERS/writes" ;;
  *) echo "the stub has no answer for: $*" >&2; exit 1 ;;
esac
`;
writeFileSync(join(folder, 'gh'), STUB);
chmodSync(join(folder, 'gh'), 0o755);
answer('pulls', { pullRequests: page([]) });

const said = (body: string): void => {
  const author = { __typename: 'Bot', login: 'github-actions' };
  answer('comments', { issue: { comments: page([{ id: 'c', body, author }]) } });
};

beforeEach(() => {
  writeFileSync(
    join(folder, 'issues'),
    row(5) + row(6, { assignees: ['a'] }) + row(7, { parentUrl: null }),
  );
  writeFileSync(join(folder, 'writes'), '');
  answer('count', { issues: { totalCount: 3 } });
  answer('comments', { issue: { comments: page([]) } });
});

const run = (
  args: readonly string[] = ['--comment'],
  env: Readonly<Record<string, string>> = {},
): { readonly code: number; readonly out: string; readonly err: string } => {
  const done = Bun.spawnSync(
    ['bun', '--no-env-file', join(import.meta.dir, 'flaky-check.ts'), ...args],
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

describe('flaky:check', () => {
  test('warns of the one nobody took, says it on the issue, and does not fail for it', () => {
    const { code, out, err } = run();
    expect(err).toBe('');
    expect(code).toBe(0);
    expect(out).toBe(
      '::warning::past their working day, and nobody looks after them: #5\n#5 is told that its working day is over\n',
    );
    expect(writes().match(/^issue comment \d+/gm)).toEqual(['issue comment 5']);
  });

  test('the next day warns again and writes nothing', () => {
    said('<!-- flaky:check 2026-11-11T00:00:00.000Z -->\nsaid yesterday');
    expect(run().out).toBe('::warning::past their working day, and nobody looks after them: #5\n');
    expect(writes()).toBe('');
  });

  test('issues that cannot be read fail it, a used-up allowance too', () => {
    for (const REFUSAL of ['HTTP 502', 'API rate limit exceeded']) {
      const { code, err } = run(['--comment'], { REFUSAL });
      expect(code).toBe(1);
      expect(err).toContain(REFUSAL);
    }
  });

  test('one opened again is as old as that, by the history of it', () => {
    const reopenedAt = (createdAt: string): void => {
      answer('reopened', { i5: { timelineItems: { nodes: [{ createdAt }] } } });
    };
    writeFileSync(
      join(folder, 'issues'),
      row(5, { stateReason: 'reopened' }) + row(6, { assignees: ['a'] }) + row(7, { type: null }),
    );
    reopenedAt(new Date().toISOString());
    expect(run().out).toBe('no flaky test is past its day without an owner\n');
    said('<!-- flaky:check 2026-11-11T00:00:00.000Z -->\nsaid before it was closed');
    reopenedAt('2026-12-01T10:00:00Z');
    expect(run().out).toContain('#5 is told');
    expect(writes()).toContain('(2026-12-02 10:00 UTC)');
  });

  test('a list cut short fails it, and nothing is written', () => {
    answer('count', { issues: { totalCount: 4 } });
    const { code, out, err } = run();
    expect(code).toBe(1);
    expect(out).toBe('');
    expect(err).toContain('GitHub counts 4 open issues and lists 3');
    expect(writes()).toBe('');
  });

  test('by hand it lists them and writes nothing', () => {
    expect(run([], { GITHUB_ACTIONS: '' })).toEqual({
      code: 0,
      out: 'past their working day, and nobody looks after them: #5\n',
      err: '',
    });
    expect(run(['--comment'], { GITHUB_ACTIONS: '' }).code).toBe(2);
    expect(writes()).toBe('');
  });

  test('with none it says so', () => {
    writeFileSync(join(folder, 'issues'), row(6, { assignees: ['a'] }));
    answer('count', { issues: { totalCount: 1 } });
    expect(run().out).toBe('no flaky test is past its day without an owner\n');
  });
});
