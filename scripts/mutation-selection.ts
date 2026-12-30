/**
 * Which mutations a run applies when it is not "all of them, here" (`CONTRIBUTING.md` §5): the ones a
 * pull request added or changed, which every pull request that touches the list proves, and one shard of
 * the whole list, which the weekly run divides over parallel jobs. Both are pure over the entries, so
 * `mutation-selection.test.ts` can state them without a repository.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { builtOn } from './decisions';
import type { Mutation } from './mutate';

/**
 * The ids of the entries of `head` that `base` does not have, or has with any field different: a changed
 * `find`, `replace` or `tests` is a different mutation, and one nobody has seen caught. An entry only
 * `base` has was removed, and there is nothing to run for it.
 */
export const changedIds = (base: readonly Mutation[], head: readonly Mutation[]): string[] => {
  const before = new Map(base.map((entry) => [entry.id, JSON.stringify(entry)]));
  return head.filter((entry) => before.get(entry.id) !== JSON.stringify(entry)).map((e) => e.id);
};

/** The mutations of the area files `index` to `count` of the list, each area whole, balanced by entries. */
export const shardOf = (
  byArea: Readonly<Record<string, readonly Mutation[]>>,
  index: number,
  count: number,
): Mutation[] => {
  const shards = Array.from({ length: count }, () => ({ weight: 0, areas: [] as string[] }));
  const largestFirst = Object.entries(byArea).sort(
    ([nameA, a], [nameB, b]) => b.length - a.length || (nameA < nameB ? -1 : 1),
  );
  for (const [name, entries] of largestFirst) {
    const lightest = shards.reduce((least, shard) => (shard.weight < least.weight ? shard : least));
    lightest.weight += entries.length;
    lightest.areas.push(name);
  }
  return shards[index - 1]!.areas.sort().flatMap((name) => byArea[name]!);
};

/** The areas `names` lists, comma-separated; one the list does not have is refused, for it would be tried by nobody. */
export const areasNamed = (
  byArea: Readonly<Record<string, readonly Mutation[]>>,
  names: string,
): Record<string, readonly Mutation[]> =>
  Object.fromEntries(
    names.split(',').map((written) => {
      const name = written.trim();
      const entries = byArea[name];
      if (entries === undefined) throw new Error(`there is no area \`${name}\` of mutations`);
      return [name, entries];
    }),
  );

/** `2/6` as `{ index: 2, count: 6 }`; anything else, or an index outside the count, is refused. */
export const parseShard = (text: string): { index: number; count: number } => {
  const match = /^(\d+)\/(\d+)$/.exec(text);
  const index = Number(match?.[1]);
  const count = Number(match?.[2]);
  if (match === null || index < 1 || index > count) {
    throw new Error(`--shard wants \`index/count\` with 1 <= index <= count, not \`${text}\``);
  }
  return { index, count };
};

const git = (args: readonly string[], directory = '.'): string => {
  const done = Bun.spawnSync(['git', ...args], { cwd: directory, stderr: 'pipe' });
  if (done.exitCode !== 0) throw new Error(`git ${args.join(' ')}: ${done.stderr.toString()}`);
  return done.stdout.toString().trim();
};

/** The list as it stands at `ref`, read from a checkout of only `scripts/mutations/` in a directory of its own. */
export const mutationsAt = async (ref: string): Promise<readonly Mutation[]> => {
  const directory = mkdtempSync(join(tmpdir(), 'purlay-mutations-at-'));
  try {
    const archive = Bun.spawnSync(
      ['git', 'archive', ref, 'scripts/mutate.ts', 'scripts/mutations'],
      {
        stderr: 'pipe',
      },
    );
    if (archive.exitCode !== 0) {
      throw new Error(`cannot read the list at ${ref}: ${archive.stderr.toString()}`);
    }
    const unpack = Bun.spawnSync(['tar', '-x', '-C', directory], {
      stdin: archive.stdout,
      stderr: 'pipe',
    });
    if (unpack.exitCode !== 0) {
      throw new Error(`cannot unpack the list at ${ref}: ${unpack.stderr.toString()}`);
    }
    const module = (await import(join(directory, 'scripts/mutations/index.ts'))) as {
      MUTATIONS: readonly Mutation[];
    };
    return module.MUTATIONS;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
};

/** The merge-base of `HEAD` and `base`: what the pull request is measured against, not the base's moving tip. */
export const mergeBase = (base: string, directory?: string): string =>
  git(['merge-base', 'HEAD', base], directory);

const COMMIT = /^[0-9a-f]{40}$/;

/** How long one fetch may stand still, as long as the checkout may (`merge-queue-workflows.test.ts`). */
const FETCH_LIMIT_MS = 180_000;

const FETCH_ATTEMPTS = 2;

/** Fetches one commit without its history. Nothing is piped: a helper git leaves behind would hold the pipe open. */
const fetchOnce = (commit: string, directory: string): boolean =>
  Bun.spawnSync(['git', 'fetch', '--quiet', '--depth=1', '--no-tags', 'origin', commit], {
    cwd: directory,
    stdout: 'ignore',
    stderr: 'inherit',
    timeout: FETCH_LIMIT_MS,
  }).exitCode === 0;

const fetchCommit = (commit: string, directory: string): boolean =>
  Array.from({ length: FETCH_ATTEMPTS }).some(() => fetchOnce(commit, directory));

/**
 * The commit `--changed=<ref>` compares with: the merge-base, in a clone that has the history. CI's is one commit deep and
 * has no merge-base to find, so there the commit itself is named, or `HEAD^` for the one HEAD was built on, and is fetched
 * alone. What cannot be read is refused, and so is HEAD: compared with itself nothing is changed, and the job would pass
 * having proved nothing.
 */
export const comparedWith = (ref: string, directory = '.'): string => {
  const inClone = (args: readonly string[]): string => git(args, directory);
  if (inClone(['rev-parse', '--is-shallow-repository']) !== 'true')
    return mergeBase(ref, directory);
  const commit = ref === 'HEAD^' ? builtOn(inClone) : ref;
  if (!COMMIT.test(commit)) {
    throw new Error(
      `a clone without its history compares with a commit or \`HEAD^\`, not \`${ref}\``,
    );
  }
  if (commit === inClone(['rev-parse', 'HEAD'])) throw new Error(`${ref} is HEAD itself`);
  if (!fetchCommit(commit, directory)) throw new Error(`cannot fetch ${commit}`);
  return commit;
};
