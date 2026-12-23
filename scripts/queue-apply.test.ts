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

const issue = {
  number: 5,
  title: '##[add-mask]a title anybody can write',
  state: 'OPEN',
  updatedAt: '2026-12-23T00:00:00Z',
  issueType: { name: 'Task' },
  milestone: { title: 'v0.20.0' },
  labels: { nodes: [] },
  assignees: { nodes: [] },
  blockedBy: { nodes: [] },
  issueFieldValues: { nodes: [] },
};

const answers = {
  pulls: { repository: { pullRequests: page([]) } },
  issues: { repository: { issues: page([issue]) } },
  issue: { repository: { issue: { id: 'I_5' } } },
  project: {
    organization: {
      projectV2: {
        id: 'P',
        fields: { nodes: [{ id: 'S', name: 'Status', options: [{ id: 'ready', name: 'Ready' }] }] },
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
case "$*" in
  *addProjectV2ItemById*) name=add ;;
  *updateProjectV2ItemFieldValue*) name=set ;;
  *"pullRequests("*) name=pulls ;;
  *"issues("*) name=issues ;;
  *"items("*) name=items ;;
  *"fields("*) name=project ;;
  *"issue(number:5){id}"*) name=issue ;;
  *) echo "the stub has no answer for: $*" >&2; exit 1 ;;
esac
echo "$name $GH_TOKEN" >> "$ANSWERS/calls"
[ "$name" != set ] || echo "$*" >> "$ANSWERS/written"
cat "$ANSWERS/$name.json"
`;

for (const [name, data] of Object.entries(answers))
  writeFileSync(join(folder, `${name}.json`), JSON.stringify({ data }));
writeFileSync(join(folder, 'gh'), STUB);
chmodSync(join(folder, 'gh'), 0o755);

const run = Bun.spawnSync(['bun', '--no-env-file', join(import.meta.dir, 'queue.ts'), '--apply'], {
  stdout: 'pipe',
  stderr: 'pipe',
  env: {
    PATH: `${folder}:${process.env['PATH'] ?? ''}`,
    ANSWERS: folder,
    GITHUB_ACTIONS: 'true',
    GH_TOKEN: 'workflow',
    BOARD_TOKEN: 'secret',
  },
});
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
      'pulls workflow',
      'issues workflow',
      'project secret',
      'items secret',
      'issue workflow',
      'add secret',
      'set secret',
    ]);
  });

  test('no title reaches the log: a runner reads commands in it', () => {
    expect(run.stdout.toString()).toBe('board updated: 1 items\n');
  });
});
