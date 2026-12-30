/** Which mutations a pull request proves, and how the weekly run divides the list (`mutation-selection.ts`). */
import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Mutation } from './mutate';
import {
  areasNamed,
  changedIds,
  comparedWith,
  mergeBase,
  mutationsAt,
  parseShard,
  shardOf,
} from './mutation-selection';
import { MUTATIONS, MUTATIONS_BY_AREA } from './mutations';

const entry = (id: string, over: Partial<Mutation> = {}): Mutation => ({
  id,
  why: 'a guard is gone',
  file: 'scripts/a.ts',
  find: 'a',
  replace: 'b',
  tests: ['scripts/a.test.ts'],
  ...over,
});

describe('the ids a pull request adds or changes', () => {
  const base = [entry('a'), entry('b'), entry('c')];

  test('is empty when nothing differs', () => {
    expect(changedIds(base, [...base])).toEqual([]);
  });

  test('names an added entry', () => {
    expect(changedIds(base, [entry('a'), entry('ab'), entry('b'), entry('c')])).toEqual(['ab']);
  });

  test.each([
    ['find', { find: 'x' }],
    ['replace', { replace: 'x' }],
    ['tests', { tests: ['scripts/b.test.ts'] }],
    ['file', { file: 'scripts/b.ts' }],
    ['why', { why: 'another reason' }],
    ['equivalent', { equivalent: 'cannot change behaviour' }],
  ] as const)('names an entry whose %s changed', (_field, over) => {
    expect(changedIds(base, [entry('a'), entry('b', over), entry('c')])).toEqual(['b']);
  });

  test('names nothing for a removed entry: there is nothing left to apply', () => {
    expect(changedIds(base, [entry('a'), entry('c')])).toEqual([]);
  });

  test('names an entry that moved to another place in the list only when its text changed', () => {
    expect(changedIds(base, [entry('c'), entry('a'), entry('b')])).toEqual([]);
  });

  test('names every added entry, in the order the list has them, and a removal beside them changes nothing', () => {
    expect(changedIds(base, [entry('a'), entry('b2'), entry('c', { find: 'y' })])).toEqual([
      'b2',
      'c',
    ]);
  });

  test('is all of the list when the base has none', () => {
    expect(changedIds([], base)).toEqual(['a', 'b', 'c']);
  });
});

describe('reading the list at a commit', () => {
  test('HEAD has the list this tree has, and nothing is changed against itself', async () => {
    const atHead = await mutationsAt('HEAD');
    expect(atHead.length).toBeGreaterThan(0);
    expect(changedIds(atHead, atHead)).toEqual([]);
    expect(mergeBase('HEAD')).toMatch(/^[0-9a-f]{40}$/);
  });

  test('refuses a ref that does not exist rather than reading nothing', async () => {
    const failure = await mutationsAt('no-such-ref-anywhere').then(
      () => undefined,
      (error: unknown) => error,
    );
    expect(String(failure)).toContain('cannot read the list');
  });
});

describe('the commit a change is compared with', () => {
  const root = mkdtempSync(join(tmpdir(), 'purlay-compared-with-'));
  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });
  const git = (directory: string, ...args: string[]): string => {
    const done = Bun.spawnSync(['git', '-C', directory, ...args], {
      env: {
        PATH: process.env['PATH'] ?? '',
        GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_AUTHOR_NAME: 'Fixture',
        GIT_AUTHOR_EMAIL: 'fixture@example.test',
        GIT_COMMITTER_NAME: 'Fixture',
        GIT_COMMITTER_EMAIL: 'fixture@example.test',
      },
      stderr: 'pipe',
    });
    if (done.exitCode !== 0) throw new Error(done.stderr.toString());
    return done.stdout.toString().trim();
  };
  const commit = (message: string): string => {
    git(origin, 'commit', '--quiet', '--allow-empty', '-m', message);
    return git(origin, 'rev-parse', 'HEAD');
  };
  const origin = join(root, 'origin');
  git(root, 'init', '--quiet', '-b', 'main', origin);
  git(origin, 'config', 'uploadpack.allowAnySHA1InWant', 'true');
  const [first, second, third] = [commit('first'), commit('second'), commit('third')];

  /** What `actions/checkout` makes: one commit of the origin, and nothing before it. */
  const cloneOf = (wanted: string): string => {
    const clone = mkdtempSync(join(root, 'clone-'));
    git(clone, 'init', '--quiet');
    git(clone, 'remote', 'add', 'origin', `file://${origin}`);
    git(clone, 'fetch', '--quiet', '--depth=1', 'origin', wanted);
    git(clone, 'checkout', '--quiet', 'FETCH_HEAD');
    return clone;
  };

  test('is the merge-base where the clone has its history', () => {
    git(origin, 'checkout', '--quiet', '-b', 'change', second);
    commit('a change');
    expect(comparedWith('main', origin)).toBe(second);
    git(origin, 'checkout', '--quiet', 'main');
  });

  test('is the commit named, or the one HEAD was built on, fetched into a clone that has none', () => {
    const clone = cloneOf(third);
    expect(comparedWith('HEAD^', clone)).toBe(second);
    expect(comparedWith(first, clone)).toBe(first);
    expect(git(clone, 'cat-file', '-t', first)).toBe('commit');
    // Neither fetch brought the history.
    expect(git(clone, 'rev-parse', '--is-shallow-repository')).toBe('true');
  });

  test.each([
    ['a branch', 'origin/main', 'compares with a commit or `HEAD^`'],
    ['nothing', '', 'compares with a commit or `HEAD^`'],
    ['HEAD itself', third, 'is HEAD itself'],
    ['what a push that makes its branch says came before', '0'.repeat(40), 'cannot fetch'],
  ])('is refused when it is %s', (_what, ref, why) => {
    const clone = cloneOf(third);
    expect(() => comparedWith(ref, clone)).toThrow(why);
  });

  test('is refused when HEAD is the first commit there is', () => {
    const clone = cloneOf(first);
    expect(() => comparedWith('HEAD^', clone)).toThrow('compares with a commit or `HEAD^`');
  });

  test('is refused when no fetch reaches the origin', () => {
    const clone = cloneOf(third);
    const away = `${origin}-away`;
    renameSync(origin, away);
    try {
      expect(() => comparedWith(second, clone)).toThrow(`cannot fetch ${second}`);
    } finally {
      renameSync(away, origin);
    }
  });
});

describe('the shards of the weekly run', () => {
  const areas = {
    big: [entry('b1'), entry('b2'), entry('b3'), entry('b4')],
    middle: [entry('m1'), entry('m2')],
    small: [entry('s1')],
    tiny: [entry('t1')],
  };

  test('hold every entry exactly once, whatever the count', () => {
    for (const count of [1, 2, 3, 5, 9]) {
      const ids = Array.from({ length: count }, (_, at) =>
        shardOf(areas, at + 1, count).map((m) => m.id),
      ).flat();
      expect(ids.sort()).toEqual(
        Object.values(areas)
          .flat()
          .map((m) => m.id)
          .sort(),
      );
    }
  });

  test('keep an area whole and balance the shards by entries', () => {
    expect(shardOf(areas, 1, 2).map((m) => m.id)).toEqual(['b1', 'b2', 'b3', 'b4']);
    expect(shardOf(areas, 2, 2).map((m) => m.id)).toEqual(['m1', 'm2', 's1', 't1']);
  });

  test('leave a shard empty when there are more shards than areas', () => {
    expect(shardOf(areas, 5, 5)).toEqual([]);
  });

  test('divide the real list with none lost or repeated', () => {
    const count = 12;
    const ids = Array.from({ length: count }, (_, at) =>
      shardOf(MUTATIONS_BY_AREA, at + 1, count).map((m) => m.id),
    ).flat();
    expect(ids.sort()).toEqual(MUTATIONS.map((m) => m.id).sort());
  });

  test('divide only the areas that are named, and one the list does not have is refused', () => {
    expect(Object.keys(areasNamed(areas, 'small, big'))).toEqual(['small', 'big']);
    expect(shardOf(areasNamed(areas, 'small,big'), 2, 2).map((m) => m.id)).toEqual(['s1']);
    expect(() => areasNamed(areas, 'small,gone')).toThrow('there is no area `gone`');
  });

  test('are named `index/count`, and nothing else is a shard', () => {
    expect(parseShard('2/6')).toEqual({ index: 2, count: 6 });
    for (const text of ['', '0/6', '7/6', '2', '2/', 'a/b', '1/0', '-1/3']) {
      expect(() => parseShard(text), text).toThrow('--shard wants');
    }
  });
});
