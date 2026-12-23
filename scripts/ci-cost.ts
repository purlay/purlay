/**
 * What a merged pull request costs in CI: the minutes its jobs held a runner, by event and workflow (D-486).
 *
 *   bun run ci:cost <from> <to>        days (2026-12-15) or moments (2026-12-22T18:30:00Z), in UTC, both included
 *
 * Counted for each pull request merged in the period: every job of the last commit it pushed and of the commit it
 * became on main, which are its own run, the queue's, main's push and what follows the push. Not counted, for no commit
 * leads to them: runs of commits pushed before the last, and queue entries that were thrown out. What the clock or an
 * issue started is left out too, since it happens to stand on a commit and is not that pull request's.
 */
import { run, type Run } from './ci-changes';

/** What a pull request sets off, from its push to main's own runs. */
const COUNTED: ReadonlySet<string> = new Set([
  'pull_request',
  'merge_group',
  'push',
  'workflow_run',
]);

/** GitHub's search finds no more than this many, so a count past it would leave some out in silence. */
const SEARCH_MAX = 1000;

const TRIES = 5;

interface Nodes<T> {
  readonly totalCount: number;
  readonly nodes: readonly T[];
}
interface CheckRun {
  readonly startedAt: string | null;
  readonly completedAt: string | null;
}
interface CheckSuite {
  /** Null for a suite of an application other than Actions, which holds no runner. */
  readonly workflowRun: {
    readonly event: string;
    readonly workflow: { readonly name: string };
  } | null;
  readonly checkRuns: Nodes<CheckRun>;
}
export interface Commit {
  readonly checkSuites: Nodes<CheckSuite>;
}
export interface Merged {
  readonly number: number;
  readonly mergeCommit: Commit | null;
  readonly commits: { readonly nodes: readonly { readonly commit: Commit }[] };
}
interface Page {
  readonly issueCount: number;
  readonly pageInfo: { readonly hasNextPage: boolean; readonly endCursor: string | null };
  readonly nodes: readonly Merged[];
}

const SUITES =
  'checkSuites(first: 40) { totalCount nodes { workflowRun { event workflow { name } } checkRuns(first: 100) { totalCount nodes { startedAt completedAt } } } }';
/** Three a page: GitHub gives up on a query that reads the jobs of many more. */
const QUERY = `query ($search: String!, $after: String) { search(type: ISSUE, query: $search, first: 3, after: $after) {
  issueCount pageInfo { hasNextPage endCursor }
  nodes { ... on PullRequest { number mergeCommit { ${SUITES} } commits(last: 1) { nodes { commit { ${SUITES} } } } } }
} }`;

const whole = <T>(list: Nodes<T>, what: string): readonly T[] => {
  if (list.nodes.length !== list.totalCount) {
    throw new Error(
      `${what}: GitHub gave ${String(list.nodes.length)} of ${String(list.totalCount)}, so the sum would be short`,
    );
  }
  return list.nodes;
};

interface Cost {
  /** Minutes by `event workflow`, of all the pull requests together. */
  readonly minutes: ReadonlyMap<string, number>;
  /** Jobs that have started and not ended: their minutes are missing from the sum. */
  readonly running: number;
}

export const costOf = (pulls: readonly Merged[]): Cost => {
  const minutes = new Map<string, number>();
  let running = 0;
  for (const pull of pulls) {
    const name = `#${String(pull.number)}`;
    const head = pull.commits.nodes[0]?.commit;
    if (head === undefined || pull.mergeCommit === null)
      throw new Error(`${name} has no commit to read`);
    for (const suite of [head, pull.mergeCommit].flatMap((commit) =>
      whole(commit.checkSuites, `the runs of ${name}`),
    )) {
      if (suite.workflowRun === null || !COUNTED.has(suite.workflowRun.event)) continue;
      const key = `${suite.workflowRun.event} ${suite.workflowRun.workflow.name}`;
      for (const job of whole(suite.checkRuns, `the jobs of ${key} of ${name}`)) {
        if (job.startedAt === null) continue;
        if (job.completedAt === null) {
          running += 1;
          continue;
        }
        const took = (Date.parse(job.completedAt) - Date.parse(job.startedAt)) / 60_000;
        minutes.set(key, (minutes.get(key) ?? 0) + Math.max(0, took));
      }
    }
  }
  return { minutes, running };
};

/** Every pull request merged in the period, or an error: a part of them would read as the whole. */
const mergedBetween = async (
  spawn: Run,
  from: string,
  to: string,
  wait: (milliseconds: number) => Promise<void>,
): Promise<readonly Merged[]> => {
  const ask = async (args: readonly string[]): Promise<unknown> => {
    let why = '';
    for (let attempt = 1; attempt <= TRIES; attempt += 1) {
      const done = spawn(['gh', ...args]);
      if (done.exitCode === 0) return JSON.parse(done.stdout) as unknown;
      why = done.stderr.trim();
      if (attempt < TRIES) await wait(attempt * 2_000);
    }
    throw new Error(`GitHub did not answer ${String(TRIES)} times: ${why}`);
  };
  const { nameWithOwner } = (await ask(['repo', 'view', '--json', 'nameWithOwner'])) as {
    readonly nameWithOwner: string;
  };
  const search = `search=repo:${nameWithOwner} is:pr is:merged merged:${from}..${to}`;
  const page = async (after: string | null): Promise<Page> => {
    const cursor = after === null ? [] : ['-f', `after=${after}`];
    const answer = await ask(['api', 'graphql', '-f', `query=${QUERY}`, '-f', search, ...cursor]);
    return (answer as { readonly data: { readonly search: Page } }).data.search;
  };

  const pulls: Merged[] = [];
  let after: string | null = null;
  for (;;) {
    const { issueCount, pageInfo, nodes }: Page = await page(after);
    if (issueCount > SEARCH_MAX) {
      throw new Error(
        `${String(issueCount)} pull requests: GitHub lists ${String(SEARCH_MAX)}, so take a shorter period`,
      );
    }
    pulls.push(...nodes);
    if (!pageInfo.hasNextPage) {
      if (pulls.length !== issueCount) {
        throw new Error(
          `GitHub counts ${String(issueCount)} pull requests and gave ${String(pulls.length)}`,
        );
      }
      return pulls;
    }
    after = pageInfo.endCursor;
  }
};

const report = (from: string, to: string, count: number, cost: Cost): string => {
  if (count === 0) return `no pull request was merged from ${from} to ${to}`;
  const each = (minutes: number): string => (minutes / count).toFixed(1);
  const total = [...cost.minutes.values()].reduce((sum, minutes) => sum + minutes, 0);
  return [
    `${String(count)} pull requests merged from ${from} to ${to}: ${each(total)} runner-minutes each`,
    ...[...cost.minutes]
      .toSorted(([, one], [, other]) => other - one)
      .map(([key, minutes]) => `  ${key.padEnd(32)} ${each(minutes).padStart(6)}`),
    ...(cost.running === 0
      ? []
      : [
          `  ${String(cost.running)} jobs are still running and are not in the sum: take a period that is over`,
        ]),
  ].join('\n');
};

const MOMENT = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2}Z)?$/;

export const main = async (
  args: readonly string[],
  spawn: Run = run,
  wait: (milliseconds: number) => Promise<void> = Bun.sleep,
): Promise<string> => {
  const [from, to] = args;
  if (
    from === undefined ||
    to === undefined ||
    args.length > 2 ||
    !MOMENT.test(from) ||
    !MOMENT.test(to)
  ) {
    throw new Error('usage: bun run ci:cost <from> <to>, each 2026-12-15 or 2026-12-15T18:30:00Z');
  }
  const pulls = await mergedBetween(spawn, from, to, wait);
  return report(from, to, pulls.length, costOf(pulls));
};

if (import.meta.main) console.log(await main(process.argv.slice(2)));
