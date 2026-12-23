/** The labels on GitHub are those of `issue-labels.ts` (D-474). */
import { afterAll, describe, expect, test } from 'bun:test';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ISSUE_LABELS } from './issue-labels';
import { labelRepairs, type Label } from './labels-sync-run';

const label = (name: string, uses: number | null = 0): Label => ({ name, uses });

const looked = (
  existing: readonly Label[],
  usesOf: (name: string) => number | null = () => 0,
): { readonly what: string[]; readonly stays: readonly string[]; readonly calls: string[] } => {
  const calls: string[] = [];
  const { repairs, stays } = labelRepairs(existing, ['api', 'web'], {
    usesOf,
    create: (name) => calls.push(`create ${name}`),
    remove: (name) => calls.push(`remove ${name}`),
  });
  for (const { run } of repairs) run();
  return { what: repairs.map(({ what }) => what), stays, calls };
};
const SET = [label('api', 3), label('web', 4)];

describe('labelRepairs', () => {
  test('the set as it should be needs nothing', () => {
    expect(looked(SET)).toEqual({ what: [], stays: [], calls: [] });
  });
  test('a missing label is made', () => {
    expect(looked([label('web', 4)]).calls).toEqual(['create api']);
  });
  test('one outside the set goes only when nothing carries it, and is named otherwise', () => {
    const { calls, stays, what } = looked([...SET, label('wontfix'), label('large-change', 2)]);
    expect(calls).toEqual(['remove wontfix']);
    expect(what).toEqual(['label `wontfix` is deleted: no issue and no pull request carries it']);
    expect(stays).toEqual([
      'label `large-change` is not in scripts/issue-labels.ts and stays: 2 issues and pull requests carry it',
    ]);
  });
  test('one that may be used stays: its count is not known, or its name holds a comma', () => {
    const { calls, stays } = looked([...SET, label('old', null), label('bug, web')]);
    expect(calls).toEqual([]);
    expect(stays).toHaveLength(2);
  });
  test.each([1, null])(
    'one that is counted again right before it goes and has %p stays',
    (uses) => {
      expect(looked([...SET, label('wontfix')], () => uses).calls).toEqual([]);
    },
  );
  test('GitHub tells no capitals apart, so `API` is there and is not made again', () => {
    expect(looked([label('API', 3), label('web', 4)]).calls).toEqual([]);
  });
  test('an empty answer is no repository without labels: nothing is made of it', () => {
    expect(() => looked([])).toThrow('no label could be read');
  });
});

describe('labels:sync as the workflow runs it', () => {
  const folder = mkdtempSync(join(tmpdir(), 'labels-sync-'));
  afterAll(() => {
    rmSync(folder, { recursive: true, force: true });
  });
  writeFileSync(
    join(folder, 'gh'),
    `#!/usr/bin/env bash
set -eu
case "$*" in
  *"labels(first:"*) cat "$ANSWERS/labels" ;;
  *"label(name:"*) cat "$ANSWERS/again" ;;
  *"-X DELETE"*) echo "$4" >> "$ANSWERS/deleted" ;;
  *) echo "the stub has no answer for: $*" >&2; exit 1 ;;
esac
`,
  );
  chmodSync(join(folder, 'gh'), 0o755);

  const node = (name: string, issues: number | null, pulls: number | null): object => ({
    name,
    issues: issues === null ? null : { totalCount: issues },
    pullRequests: pulls === null ? null : { totalCount: pulls },
  });

  test('deletes what no issue and no pull request carries, and warns of every other', () => {
    const nodes = [
      ...ISSUE_LABELS.map((name) => node(name, 1, 1)),
      node('free/old', 0, 0),
      node('on a pull request', 0, 1),
      node('unknown', 0, null),
      node('one, two', 0, 0),
    ];
    const page = { pageInfo: { hasNextPage: false, endCursor: null }, nodes };
    writeFileSync(
      join(folder, 'labels'),
      JSON.stringify({ data: { repository: { labels: page } } }),
    );
    writeFileSync(
      join(folder, 'again'),
      JSON.stringify({ data: { repository: { label: node('free/old', 0, 0) } } }),
    );
    const run = Bun.spawnSync(['bun', '--no-env-file', join(import.meta.dir, 'labels-sync.ts')], {
      stdout: 'pipe',
      stderr: 'pipe',
      env: { PATH: `${folder}:${process.env['PATH'] ?? ''}`, ANSWERS: folder },
    });
    expect(run.stderr.toString()).toBe('');
    expect(existsSync(join(folder, 'deleted'))).toBe(true);
    expect(readFileSync(join(folder, 'deleted'), 'utf8')).toBe(
      'repos/purlay/purlay/labels/free%2Fold\n',
    );
    expect(run.stdout.toString().match(/::warning::label `[^`]+`/g)).toEqual([
      '::warning::label `on a pull request`',
      '::warning::label `unknown`',
      '::warning::label `one, two`',
    ]);
  });
});
