/**
 * `queue --apply` as the board workflow runs it, with `gh` replaced by a stub that writes down which token each
 * call was given and answers from a small board: what it writes, with which token, and what reaches the log.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const folder = mkdtempSync(join(tmpdir(), 'queue-apply-'));
afterAll(() => {
  rmSync(folder, { recursive: true, force: true });
});

const page = (nodes: readonly unknown[]): object => ({
  pageInfo: { hasNextPage: false, endCursor: null },
  nodes,
});
const APPLE = { nameWithOwner: 'purlay/purlay-apple' };

/** An issue as the REST list says it, one a line. */
const row = (number: number, assignees: readonly string[], openBlockers: number): object => ({
  number,
  title: '##[add-mask]a title anybody can write',
  state: 'open',
  updatedAt: '2026-12-23T00:00:00Z',
  type: 'Task',
  milestone: 'v0.20.0',
  labels: [],
  assignees,
  fields: [],
  openBlockers,
});
const rows = [row(5, [], 0), row(6, ['a'], 0), row(7, [], 1)];

const blocker = { number: 9, state: 'OPEN', repository: { nameWithOwner: 'purlay/purlay' } };

const answers = {
  pulls: { repository: { pullRequests: page([]) } },
  blockers: { repository: { i7: { blockedBy: { nodes: [blocker] } } } },
  issue: { repository: { issue: { id: 'I_5' } } },
  project: {
    organization: {
      projectV2: {
        id: 'P',
        fields: {
          nodes: [
            {
              id: 'S',
              name: 'Status',
              options: [
                { id: 'ready', name: 'Ready' },
                { id: 'backlog', name: 'Backlog' },
              ],
            },
          ],
        },
      },
    },
  },
  items: {
    organization: {
      projectV2: {
        items: page([
          {
            id: 'theirs',
            content: { number: 5, state: 'OPEN', repository: APPLE },
            fieldValueByName: { name: 'Backlog' },
          },
          {
            id: 'right already',
            content: { number: 6, state: 'OPEN', repository: { nameWithOwner: 'purlay/purlay' } },
            fieldValueByName: { name: 'In progress' },
          },
          {
            id: 'blocked since',
            content: { number: 7, state: 'OPEN', repository: { nameWithOwner: 'purlay/purlay' } },
            fieldValueByName: { name: 'Ready' },
          },
          { id: 'a draft', content: {}, fieldValueByName: null },
        ]),
      },
    },
  },
  add: { addProjectV2ItemById: { item: { id: 'ours' } } },
  set: { updateProjectV2ItemFieldValue: { projectV2Item: { id: 'ours' } } },
};

const STUB = `#!/usr/bin/env bash
set -eu
if [ -n "\${REFUSAL:-}" ]; then echo "gh: $REFUSAL" >&2; exit 1; fi
case "$*" in
  *addProjectV2ItemById*) name=add ;;
  *updateProjectV2ItemFieldValue*) name=set ;;
  *"pullRequests("*) name=pulls ;;
  *"issues?state=open"*) name=issues ;;
  *"i7:issue(number:7)"*) name=blockers ;;
  *"items("*) name=items ;;
  *"fields("*) name=project ;;
  *"issue(number:5){id}"*) name=issue ;;
  *) echo "the stub has no answer for: $*" >&2; exit 1 ;;
esac
echo "$name $GH_TOKEN" >> "$ANSWERS/calls"
if [ "$name" = "\${REFUSED_AT:-}" ]; then
  echo '{"data":null,"errors":[{"type":"RATE_LIMIT","message":"no more for now"}]}'
  echo 'gh: no more for now' >&2
  exit 1
fi
[ "$name" != set ] || echo "$*" >> "$ANSWERS/written"
cat "$ANSWERS/$name.json"
`;

for (const [name, data] of Object.entries(answers))
  writeFileSync(join(folder, `${name}.json`), JSON.stringify({ data }));
writeFileSync(
  join(folder, 'issues.json'),
  rows.map((each) => `${JSON.stringify(each)}\n`).join(''),
);
writeFileSync(join(folder, 'gh'), STUB);
chmodSync(join(folder, 'gh'), 0o755);

const apply = (env: Readonly<Record<string, string>> = {}): Bun.SyncSubprocess<'pipe', 'pipe'> =>
  Bun.spawnSync(['bun', '--no-env-file', join(import.meta.dir, 'queue.ts'), '--apply'], {
    stdout: 'pipe',
    stderr: 'pipe',
    env: {
      PATH: `${folder}:${process.env['PATH'] ?? ''}`,
      ANSWERS: folder,
      GITHUB_ACTIONS: 'true',
      GH_TOKEN: 'workflow',
      BOARD_TOKEN: 'secret',
      ...env,
    },
  });
const run = apply();
const read = (name: string): string => readFileSync(join(folder, name), 'utf8');

describe('queue --apply in the workflow', () => {
  test("adds this repository's issue beside another's card of the same number, and writes to no other", () => {
    expect(run.stderr.toString()).toBe('');
    expect(run.exitCode).toBe(0);
    expect(read('written')).toContain('itemId:"ours"');
    expect(read('written')).not.toContain('theirs');
  });

  test('the secret is used on the board’s calls, and the workflow’s own token on every other', () => {
    expect(read('calls').trim().split('\n')).toEqual([
      'issues workflow',
      'blockers workflow',
      'pulls workflow',
      'project secret',
      'items secret',
      'set secret',
      'issue workflow',
      'add secret',
      'set secret',
    ]);
  });

  test('a card that shows its stage already is not written', () => {
    expect(read('written')).toContain('itemId:"blocked since"');
    expect(read('written')).not.toContain('right already');
  });

  test('an allowance that is used up ends the run well and says so, but not for a person', () => {
    const REFUSAL = 'API rate limit already exceeded for user ID 1.';
    const early = apply({ REFUSAL });
    expect(early.exitCode).toBe(0);
    expect(early.stdout.toString()).toStartWith('::warning::');
    const byHand = apply({ REFUSAL, GITHUB_ACTIONS: '' });
    expect(byHand.exitCode).not.toBe(0);
    expect(byHand.stderr.toString()).toContain('rate limit');
  });

  test('a refusal half way leaves what is written, and the next run writes only the rest', () => {
    // GitHub's own count of what is left was wrong on 2026-12-23, so only the refusal itself is believed.
    const items = join(folder, 'items.json');
    const before = readFileSync(items, 'utf8');
    writeFileSync(join(folder, 'written'), '');
    const first = apply({ REFUSED_AT: 'add' });
    expect(first.exitCode).toBe(0);
    expect(first.stdout.toString()).toStartWith('::warning::');
    expect(read('written')).toContain('itemId:"blocked since"');
    expect(read('written')).not.toContain('itemId:"ours"');

    writeFileSync(items, before.replace('"name":"Ready"', '"name":"Backlog"'));
    writeFileSync(join(folder, 'written'), '');
    expect(apply().stdout.toString()).toBe('board updated: 1 items\n');
    expect(read('written')).toContain('itemId:"ours"');
    expect(read('written')).not.toContain('itemId:"blocked since"');
    writeFileSync(items, before);
  });

  test('any other refusal fails the run', () => {
    const refused = apply({ REFUSAL: 'Resource not accessible by integration' });
    expect(refused.exitCode).not.toBe(0);
    expect(refused.stderr.toString()).toContain('not accessible');
  });

  test('no title reaches the log: a runner reads commands in it', () => {
    expect(run.stdout.toString()).toBe('board updated: 2 items\n');
  });
});
