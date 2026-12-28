/**
 * `bun run mutate [id ...] [--changed=<ref>] [--shard=<index>/<count>] [--timeout=<seconds>]`: applies the mutations in
 * `scripts/mutations/` (see `scripts/mutate.ts`).
 *
 * - ids: only those entries.
 * - `--changed=<ref>`: the entries this tree adds or changes since the merge-base with `<ref>`; none is a pass.
 *   In a clone without its history `<ref>` is the commit itself, or `HEAD^`.
 *   What every pull request that touches the list runs (`ci.yml`'s `mutations-changed`).
 * - `--shard=2/6`: the second of six divisions of the list by area file (the weekly run, `mutations.yml`).
 *   With `--changed`, divides only the changed entries evenly; every entry runs in exactly one shard.
 * - `--timeout=60`: the longest one entry's run may take, in seconds (180 when left out); a run stopped there is
 *   `timed-out` and fails the command (D-428).
 */
import { join } from 'node:path';
import { acceptable, report, runMutations } from './mutate';
import { MUTATIONS, MUTATIONS_BY_AREA } from './mutations';
import { changedIds, comparedWith, mutationsAt, parseShard, shardOf } from './mutation-selection';

const flag = (name: string): string | undefined =>
  process.argv.find((argument) => argument.startsWith(`--${name}=`))?.slice(name.length + 3);
const wanted = process.argv.slice(2).filter((argument) => !argument.startsWith('--'));
const changedSince = flag('changed');
const shard = flag('shard');
const timeout = flag('timeout');

/** The limit for one entry's run, in milliseconds; `undefined` keeps the runner's own. */
const timeoutMs = (): number | undefined => {
  if (timeout === undefined) return undefined;
  const seconds = Number(timeout);
  if (!Number.isInteger(seconds) || seconds < 1) {
    console.error(`--timeout wants a whole number of seconds above 0, not \`${timeout}\``);
    process.exit(2);
  }
  return seconds * 1000;
};
const limit = timeoutMs();

const select = async (): Promise<readonly (typeof MUTATIONS)[number][]> => {
  if (changedSince !== undefined) {
    const ids = changedIds(await mutationsAt(comparedWith(changedSince)), MUTATIONS);
    console.log(
      `added or changed since ${changedSince}: ${ids.length === 0 ? 'none' : ids.join(', ')}`,
    );
    const changed = MUTATIONS.filter((m) => ids.includes(m.id));
    if (shard === undefined) return changed;
    const { index, count } = parseShard(shard);
    return changed.filter((_mutation, at) => at % count === index - 1);
  }
  if (shard !== undefined) {
    const { index, count } = parseShard(shard);
    return shardOf(MUTATIONS_BY_AREA, index, count);
  }
  return wanted.length === 0 ? MUTATIONS : MUTATIONS.filter((m) => wanted.includes(m.id));
};

const chosen = await select();
if (chosen.length === 0 && changedSince !== undefined) process.exit(0);
if (chosen.length === 0) {
  console.error(`no mutation matches ${wanted.join(', ')}`);
  process.exit(2);
}
const verdicts = runMutations({
  root: join(import.meta.dir, '..'),
  mutations: chosen,
  ...(limit === undefined ? {} : { timeoutMs: limit }),
  onStart: (id): void => {
    console.log(`testing ${id}`);
  },
});
console.log(report(verdicts));
// A changed entry must demonstrate a failing test; legacy declared equivalents remain valid in the full list.
const passed =
  changedSince === undefined
    ? acceptable(verdicts)
    : verdicts.every((verdict) => verdict.outcome === 'caught');
process.exit(passed ? 0 : 1);
