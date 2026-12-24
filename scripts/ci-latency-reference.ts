/**
 * The commit `api-measurements` measures as main, on the runner that measures the change (#1439, D-49), and that a browser
 * measuring leg measures as main when the change's numbers regressed twice (D-443), each with its own kept file.
 * A shared runner's floor moves between hosts by more than the latency limit allows, so a number kept from
 * another runner is never the baseline: a pull request measures the main it was merged into, a queue entry its group's
 * base, and a push to main the last commit whose push passed (kept in the Actions cache), so a regression that reached
 * main is still not adopted (#73), and the weekly scheduled run the commit before main's head: a run whose own push
 * is the last that passed would otherwise measure the head against itself. With none kept, a push measures the commit main
 * was before it, and so does `cohort-measurements` (D-505): what is kept says that the latency passed, not the cohort.
 *
 *   EVENT=push BEFORE=<sha> PASSED_FILE=<file> bun run ci:latency-reference                 which commit to measure
 *   COMMIT=<sha> PASSED_FILE=<file> bun run ci:latency-reference -- --passed              keep it after a passing push
 */
import { run, type Run } from './ci-changes';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const COMMIT = /^[0-9a-f]{40}$/;
/** What GitHub gives as `before` when there was no commit, as on a branch's first push. */
const NO_COMMIT = '0'.repeat(40);

export interface ReferenceInput {
  readonly event: string;
  readonly pullRequestBase?: string | undefined;
  readonly mergeGroupBase?: string | undefined;
  readonly before?: string | undefined;
  /** On a scheduled run, the commit before main's head (`git rev-parse HEAD^`). */
  readonly scheduleParent?: string | undefined;
  /** The kept file's contents: the last commit whose push passed, if one was kept. */
  readonly passed?: string | undefined;
}

const commitOf = (given: string | undefined, what: string): string => {
  const commit = (given ?? '').trim();
  if (commit === NO_COMMIT) throw new Error(`${what} is no commit`);
  if (!COMMIT.test(commit)) throw new Error(`${what} is not a full commit hash: '${commit}'`);
  return commit;
};

export const referenceOf = (input: ReferenceInput): string => {
  switch (input.event) {
    case 'pull_request':
      return commitOf(input.pullRequestBase, 'the pull request’s base');
    case 'merge_group':
      return commitOf(input.mergeGroupBase, 'the queue entry’s base');
    case 'schedule':
      return commitOf(input.scheduleParent, 'the commit before main’s head');
    case 'push':
      return (input.passed ?? '').trim() === ''
        ? commitOf(input.before, 'the commit main was before this push')
        : commitOf(input.passed, 'the last commit main passed');
    default:
      throw new Error(`no commit to measure as main for a ${input.event} run`);
  }
};

/** Keeps the commit whose push passed, for the next push to measure as main. */
const keepPassed = (environment: Readonly<Record<string, string | undefined>>): string => {
  const file = environment['PASSED_FILE'];
  if (file === undefined || file === '')
    throw new Error('PASSED_FILE is unset: nowhere to keep the commit');
  const commit = commitOf(environment['COMMIT'], 'the commit that passed');
  // A job that only promotes the queue's proof (D-472) has restored nothing, so the folder may not be there.
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${commit}\n`);
  return `kept ${commit}`;
};

/**
 * The main a pull request's checkout was merged into: the first of its merge commit's two parents, read from the commit
 * itself, since the clone is one deep. The event names main as it was when the event was made, and with that one the change
 * would answer for what landed in between (D-505). Undefined when HEAD is no merge.
 */
const mergedInto = (spawn: Run): string | undefined => {
  const done = spawn(['git', 'cat-file', '-p', 'HEAD']);
  if (done.exitCode !== 0) return undefined;
  const [header = ''] = done.stdout.split('\n\n');
  const parents = [...header.matchAll(/^parent ([0-9a-f]{40})$/gm)];
  return parents.length === 2 ? parents[0]?.[1] : undefined;
};

/** The commit before the checkout's head: a scheduled run's base (the checkout is two commits deep). */
const parentOfHead = (spawn: Run): string | undefined => {
  const done = spawn(['git', 'rev-parse', 'HEAD^']);
  return done.exitCode === 0 ? done.stdout : undefined;
};

/** The line CI reads: written to `GITHUB_OUTPUT` when there is one, and returned; with `--passed`, the commit kept. */
export const main = (
  environment: Readonly<Record<string, string | undefined>>,
  args: readonly string[] = [],
  spawn: Run = run,
): string => {
  if (args.includes('--passed')) return keepPassed(environment);
  const kept = environment['PASSED_FILE'];
  const event = environment['EVENT'] ?? '';
  const line = `commit=${referenceOf({
    event,
    pullRequestBase:
      (event === 'pull_request' ? mergedInto(spawn) : undefined) ??
      environment['PULL_REQUEST_BASE'],
    mergeGroupBase: environment['MERGE_GROUP_BASE'],
    before: environment['BEFORE'],
    scheduleParent: event === 'schedule' ? parentOfHead(spawn) : undefined,
    passed: kept !== undefined && existsSync(kept) ? readFileSync(kept, 'utf8') : undefined,
  })}`;
  const output = environment['GITHUB_OUTPUT'];
  if (output !== undefined) appendFileSync(output, `${line}\n`);
  return line;
};

if (import.meta.main) console.log(main(process.env, process.argv.slice(2)));
