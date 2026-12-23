/** What a merged pull request costs in CI, summed from what GitHub answers (D-486). */
import { describe, expect, test } from 'bun:test';
import type { Run } from './ci-changes';
import { costOf, main, type Commit, type Merged } from './ci-cost';

/** A run of `workflow` on `event` whose jobs took these minutes; null is one still running. */
const run = (
  event: string,
  workflow: string,
  ...jobs: (number | null)[]
): Commit['checkSuites']['nodes'][number] => ({
  workflowRun: { event, workflow: { name: workflow } },
  checkRuns: {
    totalCount: jobs.length,
    nodes: jobs.map((minutes) => ({
      startedAt: '2026-12-15T10:00:00Z',
      completedAt:
        minutes === null
          ? null
          : new Date(Date.parse('2026-12-15T10:00:00Z') + minutes * 60_000).toISOString(),
    })),
  },
});

const commit = (...runs: Commit['checkSuites']['nodes'][number][]): Commit => ({
  checkSuites: { totalCount: runs.length, nodes: runs },
});

const pull = (number: number, head: Commit, merge: Commit | null): Merged => ({
  number,
  mergeCommit: merge,
  commits: { nodes: [{ commit: head }] },
});

const first = pull(
  1,
  commit(run('pull_request', 'ci', 100, 50), run('issues', 'board', 9)),
  commit(run('merge_group', 'ci', 120), run('push', 'ci', 20), run('schedule', 'ci', 400)),
);
const second = pull(
  2,
  commit(run('pull_request', 'ci', 30)),
  commit(run('merge_group', 'ci', 20), run('workflow_run', 'deploy', 1)),
);

/** GitHub with these pages of pull requests, after it has failed `failures` times. */
const github = (
  pages: readonly (readonly Merged[])[],
  options: { readonly failures?: number; readonly issueCount?: number } = {},
): { gh: Run; asked: string[][] } => {
  const asked: string[][] = [];
  let failures = options.failures ?? 0;
  const gh: Run = ([, ...args]) => {
    asked.push([...args]);
    if (failures > 0) {
      failures -= 1;
      return { exitCode: 1, stdout: '', stderr: 'HTTP 502' };
    }
    if (args[0] === 'repo') {
      return { exitCode: 0, stdout: '{"nameWithOwner":"acme/purlay"}', stderr: '' };
    }
    const after = args.find((arg) => arg.startsWith('after='));
    const index = after === undefined ? 0 : Number(after.slice('after='.length));
    const search = {
      issueCount: options.issueCount ?? pages.flat().length,
      pageInfo: { hasNextPage: index + 1 < pages.length, endCursor: String(index + 1) },
      nodes: pages[index],
    };
    return { exitCode: 0, stdout: JSON.stringify({ data: { search } }), stderr: '' };
  };
  return { gh, asked };
};

const waited: number[] = [];
const wait = (milliseconds: number): Promise<void> => {
  waited.push(milliseconds);
  return Promise.resolve();
};
const failureOf = async (work: Promise<unknown>): Promise<string> => {
  try {
    await work;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return 'it did not fail';
};

const PERIOD = ['2026-12-15', '2026-12-22'] as const;

describe('ci:cost', () => {
  test('divides the minutes of every job of the pull requests by how many there were, dearest first', async () => {
    const { gh, asked } = github([[first], [second]]);
    expect((await main(PERIOD, gh, wait)).split('\n')).toEqual([
      '2 pull requests merged from 2026-12-15 to 2026-12-22: 170.5 runner-minutes each',
      '  pull_request ci                    90.0',
      '  merge_group ci                     70.0',
      '  push ci                            10.0',
      '  workflow_run deploy                 0.5',
    ]);
    expect(asked.flat()).toContain(
      'search=repo:acme/purlay is:pr is:merged merged:2026-12-15..2026-12-22',
    );
  });

  test('leaves out what the clock or an issue started, and what holds no runner', () => {
    const other = { ...run('push', 'x', 60), workflowRun: null };
    const { minutes } = costOf([
      pull(1, commit(run('issues', 'board', 9)), commit(run('schedule', 'ci', 400), other)),
    ]);
    expect([...minutes]).toEqual([]);
  });

  test('says how many jobs are still running, for their minutes are missing', async () => {
    const { gh } = github([[pull(1, commit(run('pull_request', 'ci', 5, null)), commit())]]);
    const said = await main(PERIOD, gh, wait);
    expect(said).toContain('5.0 runner-minutes each');
    expect(said).toContain('1 jobs are still running');
  });

  test('a job that never started costs nothing', () => {
    const queued = { startedAt: null, completedAt: null };
    const suite = {
      workflowRun: { event: 'push', workflow: { name: 'ci' } },
      checkRuns: { totalCount: 1, nodes: [queued] },
    };
    expect(costOf([pull(1, commit(suite), commit())])).toEqual({ minutes: new Map(), running: 0 });
  });

  test('asks again when GitHub fails, waiting longer each time, and gives up with its words', async () => {
    waited.length = 0;
    expect(await main(PERIOD, github([[first]], { failures: 2 }).gh, wait)).toContain('1 pull');
    expect(waited).toEqual([2_000, 4_000]);
    expect(await failureOf(main(PERIOD, github([[first]], { failures: 9 }).gh, wait))).toBe(
      'GitHub did not answer 5 times: HTTP 502',
    );
  });

  test('refuses a sum that would be short: a missing pull request, run or job', async () => {
    expect(await failureOf(main(PERIOD, github([[first]], { issueCount: 2 }).gh, wait))).toBe(
      'GitHub counts 2 pull requests and gave 1',
    );
    expect(
      await failureOf(main(PERIOD, github([[first]], { issueCount: 1001 }).gh, wait)),
    ).toContain('take a shorter period');
    const cutRuns = { checkSuites: { totalCount: 41, nodes: [] } };
    expect(() => costOf([pull(7, cutRuns, commit())])).toThrow(
      'the runs of #7: GitHub gave 0 of 41',
    );
    const cutJobs = { ...run('push', 'ci', 1), checkRuns: { totalCount: 101, nodes: [] } };
    expect(() => costOf([pull(7, commit(), commit(cutJobs))])).toThrow('the jobs of push ci of #7');
    expect(() => costOf([pull(7, commit(), null)])).toThrow('#7 has no commit to read');
  });

  test('a period in which nothing merged is said, not divided by', async () => {
    expect(await main(PERIOD, github([[]]).gh, wait)).toBe(
      'no pull request was merged from 2026-12-15 to 2026-12-22',
    );
  });

  test.each([
    [[]],
    [['2026-12-15']],
    [['last week', '2026-12-22']],
    [['2026-12-15', '2026-12-22', 'x']],
  ])('refuses %p before it asks GitHub anything', async (args) => {
    const { gh, asked } = github([[first]]);
    expect(await failureOf(main(args, gh, wait))).toContain('usage:');
    expect(asked).toEqual([]);
  });
});
