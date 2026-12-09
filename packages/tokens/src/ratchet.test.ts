/**
 * The scale's lists are seen to refuse growth against their base, and to let a shrink through (D-387).
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { grown, type Lists } from './ratchet';

const allowList = (uses: object, constants: readonly string[] = []): string =>
  JSON.stringify({ note: 'x', constants, uses });
const debt = (tokens: object): string => JSON.stringify({ note: 'x', tokens });

const lists = (
  base: { readonly allow?: string; readonly debt?: string },
  head: { readonly allow: string; readonly debt: string },
): Lists => ({
  allowList: { path: 'apps/web/scale-allowlist.json', base: base.allow, head: head.allow },
  debt: { path: 'packages/tokens/scale-debt.json', base: base.debt, head: head.debt },
});

const before = {
  allow: allowList({ 'a.tsx': { 'off-scale spacing 10px': 2 } }, ['a.tsx GAP']),
  debt: debt({ 'space-2-5': '10px' }),
};

describe('the scale ratchet', () => {
  test('passes lists that held, and lists that shrank', () => {
    expect(grown(lists(before, { allow: before.allow, debt: before.debt }))).toEqual([]);
    expect(
      grown(
        lists(before, {
          allow: allowList({ 'a.tsx': { 'off-scale spacing 10px': 1 } }),
          debt: debt({}),
        }),
      ),
    ).toEqual([]);
  });

  test('refuses a higher count, a new key, a new constant, a new debt and a moved one', () => {
    const head = {
      allow: allowList({ 'a.tsx': { 'off-scale spacing 10px': 3 }, 'b.tsx': { 'nudge 1px': 1 } }, [
        'a.tsx GAP',
        'b.tsx ROW_HEIGHT',
      ]),
      debt: debt({ 'space-2-5': '11px', 'space-1-5': '6px' }),
    };
    expect(grown(lists(before, head))).toEqual([
      'apps/web/scale-allowlist.json: a.tsx  off-scale spacing 10px: 2 → 3',
      'apps/web/scale-allowlist.json: b.tsx  nudge 1px: 0 → 1',
      'apps/web/scale-allowlist.json: a new constant, b.tsx ROW_HEIGHT',
      'packages/tokens/scale-debt.json: space-2-5 moved from 10px to 11px, still off the scale',
      'packages/tokens/scale-debt.json: a new debt, space-1-5 (6px)',
    ]);
  });

  test('lets the change that introduces the lists through: its base has none', () => {
    expect(grown(lists({}, { allow: before.allow, debt: before.debt }))).toEqual([]);
  });
});

describe('bun run scale:ratchet, run for real in a repository it may change', () => {
  const cli = new URL('./ratchet-cli.ts', import.meta.url).pathname;
  const made: string[] = [];
  afterAll(() => {
    for (const directory of made) rmSync(directory, { recursive: true, force: true });
  });
  const git = (cwd: string, ...args: readonly string[]): string => {
    const done = Bun.spawnSync(
      ['git', '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args],
      { cwd, stdout: 'pipe', stderr: 'pipe' },
    );
    if (done.exitCode !== 0) throw new Error(done.stderr.toString());
    return done.stdout.toString().trim();
  };
  const write = (root: string, allow: string, owed: string): void => {
    mkdirSync(join(root, 'lists'), { recursive: true });
    writeFileSync(join(root, 'lists/allow.json'), allow);
    writeFileSync(join(root, 'lists/debt.json'), owed);
  };
  /** A repository whose first commit holds the lists `before` has, or none. */
  const repository = (withLists: boolean): string => {
    const root = mkdtempSync(join(tmpdir(), 'scale-ratchet-'));
    made.push(root);
    git(root, 'init', '-q', '-b', 'main');
    writeFileSync(join(root, 'README'), 'x');
    if (withLists) write(root, before.allow, before.debt);
    git(root, 'add', '-A');
    git(root, 'commit', '-q', '-m', 'base');
    return root;
  };
  const run = (cwd: string, ...args: readonly string[]): { status: number; out: string } => {
    const done = Bun.spawnSync(
      ['bun', '--no-env-file', cli, 'lists/allow.json', 'lists/debt.json', ...args],
      {
        cwd,
        stdout: 'pipe',
        stderr: 'pipe',
      },
    );
    return { status: done.exitCode, out: done.stdout.toString() + done.stderr.toString() };
  };

  test('passes lists that held against the base', () => {
    const root = repository(true);
    expect(run(root, 'main')).toEqual({
      status: 0,
      out: 'scale: the lists held or shrank against main\n',
    });
  });

  test('refuses a list that grew, naming the entry', () => {
    const root = repository(true);
    write(root, before.allow, debt({ 'space-2-5': '10px', 'space-1-5': '6px' }));
    const { status, out } = run(root, 'main');
    expect(status).toBe(1);
    expect(out).toContain('lists/debt.json: a new debt, space-1-5 (6px)');
  });

  test('lets the change that introduces the lists through', () => {
    const root = repository(false);
    write(root, before.allow, before.debt);
    expect(run(root, 'main').out).toBe(
      'scale: main has no list yet; this change introduces them\n',
    );
  });

  test('fetches a remote base the checkout has not got, as CI’s shallow one has not', () => {
    const upstream = repository(true);
    const root = mkdtempSync(join(tmpdir(), 'scale-ratchet-'));
    made.push(root);
    git(root, 'init', '-q', '-b', 'topic');
    git(root, 'remote', 'add', 'origin', upstream);
    write(root, before.allow, before.debt);
    expect(run(root, 'origin/main')).toEqual({
      status: 0,
      out: 'scale: the lists held or shrank against origin/main\n',
    });
  });

  test('fails on a base that is no commit, and without one says how it is run', () => {
    const root = repository(true);
    expect(run(root, 'no-such-branch').status).toBe(1);
    expect(run(root, 'origin/no-such-branch').out).toContain(
      'fetching origin/no-such-branch failed',
    );
    expect(run(root)).toEqual({ status: 2, out: 'usage: bun run scale:ratchet <base commit>\n' });
  });
});
