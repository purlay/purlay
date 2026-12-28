/**
 * The workflows are ready for a GitHub merge queue (#1713). A queue entry runs the required checks on a `merge_group`
 * event, which has no pull request: no number, no `base_ref`, no `head_ref`. A job that read those would break, and a
 * job gated on `pull_request` would be skipped, which a required check counts as passed. Enabling the queue is the
 * owner's repository setting; this holds the workflows to it beforehand.
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { main as changes } from './ci-changes';
import { judge } from './ci-gate';
import { main as scope } from './ci-scope';

interface Step {
  id?: string;
  name?: string;
  'working-directory'?: string;
  'continue-on-error'?: boolean;
  'timeout-minutes'?: number;
  uses?: string;
  if?: string;
  env?: Record<string, string>;
  run?: string;
  with?: Record<string, unknown>;
}
interface Job {
  if?: string;
  name?: string;
  needs?: string | string[];
  outputs?: Record<string, string>;
  'runs-on'?: string;
  strategy?: Record<string, unknown>;
  steps: Step[];
}
interface Workflow {
  on: Record<string, unknown>;
  env?: Record<string, string>;
  concurrency: { group: string; 'cancel-in-progress': string };
  jobs: Record<string, Job>;
}

const load = (file: string): Workflow =>
  Bun.YAML.parse(readFileSync(`.github/workflows/${file}`, 'utf8')) as Workflow;

/** The branch-protection check names a queue entry has to report, and the workflow each comes from. */
const REQUIRED: Readonly<Record<string, readonly string[]>> = {
  'ci.yml': ['verify', 'documents', 'schema'],
  'supply-chain.yml': ['audit'],
  'licences.yml': ['licences'],
  'codeql.yml': ['analyze'],
  'image.yml': ['build'],
  'restore-rehearsal.yml': ['rehearse'],
};

const workflows = Object.keys(REQUIRED);

/** What reads the pull request, which a queue entry does not have. */
const READS_PULL_REQUEST = /github\.event\.pull_request|github\.(base|head)_ref|PULL_REQUEST/;

/** The one condition a measurement step may carry: the base has exactly these inputs (D-399). */
const UNCHANGED = "steps.unchanged.outputs.unchanged != 'true'";

describe('every workflow with a required check runs on the merge queue', () => {
  test.each(workflows)('%s triggers on merge_group and keeps its other triggers', (file) => {
    const { on } = load(file);
    expect(Object.keys(on)).toContain('merge_group');
    expect(Object.keys(on)).toContain('pull_request');
  });

  test.each(workflows)('%s keeps every required job under its name', (file) => {
    const { jobs } = load(file);
    for (const name of REQUIRED[file] ?? []) {
      expect(jobs[name]).toBeDefined();
      // A renamed `name:` would be a new check that branch protection has never heard of.
      expect(jobs[name]?.name).toBeUndefined();
    }
  });

  /**
   * git waits for ever on a server that has stopped answering, so a checkout that stood still held its job to the limit
   * and the entry left the queue with no check failed (#2648). With these git ends a transfer that stays under 1000 bytes
   * a second for a minute, and the checkout action, which hands its environment to git, fetches again, twice at most.
   */
  test.each(workflows)(
    '%s ends a fetch that stands still, for the checkout to try again',
    (file) => {
      const { env, jobs } = load(file);
      const bounds = { GIT_HTTP_LOW_SPEED_LIMIT: '1000', GIT_HTTP_LOW_SPEED_TIME: '60' };
      expect(env).toMatchObject(bounds);
      // A job's or a step's own value would win over the workflow's.
      expect(JSON.stringify(jobs)).not.toContain('GIT_HTTP_LOW_SPEED');
    },
  );

  /**
   * git's own bound counts only while it waits on the network, and a checkout has stood still past it for thirty minutes
   * (#2648). The step's limit ends one whatever it stands in, and a second step makes it once more. One commit deep: what a
   * job compares with is fetched alone, and none of them reads the history.
   */
  test.each([
    ['ci.yml', 'mutations-changed'],
    ['image.yml', 'build'],
    ['restore-rehearsal.yml', 'rehearse'],
  ])('%s: the checkout of %s is ended by a limit of its own, and made once more', (file, name) => {
    const [first, again] = load(file).jobs[name]!.steps;
    expect(first?.uses).toStartWith('actions/checkout@');
    expect(first).toMatchObject({
      id: 'checkout',
      'timeout-minutes': 3,
      'continue-on-error': true,
      with: { 'persist-credentials': false },
    });
    // The same checkout, and the last: its failure is the job's.
    expect(again).toEqual({
      name: 'check out again, the first having failed',
      if: "steps.checkout.outcome == 'failure'",
      uses: first!.uses!,
      'timeout-minutes': 3,
      with: first!.with!,
    });
  });

  test.each(workflows)('%s checks no job out with the whole history', (file) => {
    for (const [name, { steps }] of Object.entries(load(file).jobs))
      for (const { with: given } of steps)
        expect(JSON.stringify(given?.['fetch-depth'] ?? 1), name).not.toMatch(/(^"?|\|\| )0\b/);
  });

  test.each(workflows)('%s never cancels a queue entry for a newer one', (file) => {
    const { concurrency } = load(file);
    expect(concurrency['cancel-in-progress']).toBe("${{ github.event_name == 'pull_request' }}");
    // A queue entry's ref is its own, so two entries never share a group and cancel each other.
    expect(concurrency.group).toContain('github.ref');
  });

  test.each(workflows)(
    '%s: no required job is skipped for a merge_group by an event condition',
    (file) => {
      const { jobs } = load(file);
      for (const name of REQUIRED[file] ?? []) {
        const condition = jobs[name]?.if;
        if (condition?.includes("'pull_request'") === true) {
          expect(condition).toContain("'merge_group'");
        }
      }
    },
  );

  test.each(workflows)(
    '%s: a step that reads the pull request is guarded to pull requests, or reads the merge group too',
    (file) => {
      const { jobs } = load(file);
      for (const [jobName, job] of Object.entries(jobs)) {
        for (const step of job.steps) {
          const text = JSON.stringify(step);
          if (!READS_PULL_REQUEST.test(text)) continue;
          const guarded = step.if?.includes("github.event_name == 'pull_request'") === true;
          // A step that hands the event, or the branch, to a script leaves the judging to it; both are tested below.
          const aware =
            text.includes('merge_group') ||
            step.env?.['EVENT'] === '${{ github.event_name }}' ||
            step.run === 'bun run check:branch';
          if (!guarded && !aware) throw new Error(`${file} ${jobName}: ${step.name ?? text}`);
        }
      }
    },
  );
});

describe('what a queue entry judges against', () => {
  const ci = load('ci.yml');
  const step = (job: string, name: RegExp): Step => {
    const found = ci.jobs[job]?.steps.find((candidate) => name.test(candidate.name ?? ''));
    if (found === undefined) throw new Error(`${job} has no step ${String(name)}`);
    return found;
  };

  test('the scale ratchet and the design report run on a queue entry, against the merge group base branch', () => {
    const queueOrPullRequest =
      "github.event_name == 'pull_request' || github.event_name == 'merge_group'";
    const judgements: [RegExp, string][] = [
      [/debt list only shrinks/, queueOrPullRequest],
      [/design report/, "github.event_name != 'push'"],
    ];
    for (const [name, condition] of judgements) {
      const judged = step('static', name);
      expect(judged.if).toBe(condition);
      expect(judged.env?.['BASE']).toContain('github.event.merge_group.base_ref');
      expect(judged.run).toContain('${BASE#refs/heads/}');
    }
  });

  test('WebKit, which no required check reads, is the one job a queue entry leaves out', () => {
    const webkit = ci.jobs['webkit']?.if;
    expect(webkit).toStartWith("github.event_name != 'merge_group' && ");
    // Left out of the queue only: the pull request and the weekly run are where it is read from.
    expect(webkit).not.toContain("'pull_request'");
    expect(webkit).not.toContain("'schedule'");
    expect(Object.values(REQUIRED).flat()).not.toContain('webkit');
    expect((ci.jobs['verify'] as { needs?: string[] }).needs).not.toContain('webkit');
  });

  describe('an entry its pull request’s run proved (D-469)', () => {
    const measured = "needs.scope.outputs.measured != 'true'";

    test('leaves the measuring jobs out for that reason, which only scope can give', () => {
      expect(ci.jobs['scope']?.outputs?.['measured']).toBe('${{ steps.scope.outputs.measured }}');
      for (const name of ['browser', 'api-measurements', 'cohort-measurements']) {
        expect(ci.jobs[name]?.if, name).toContain(measured);
        expect([ci.jobs[name]?.needs].flat(), name).toContain('scope');
      }
      // And no other job: what is cheap runs on every entry.
      const leaving = Object.entries(ci.jobs).filter(([, job]) => job.if?.includes('measured'));
      expect(leaving.map(([name]) => name).toSorted()).toEqual([
        'api-measurements',
        'browser',
        'cohort-measurements',
      ]);
    });

    /**
     * What a condition says of the event, once the forms that also hold on a pull request, or hold on neither, are taken
     * out. Anything left is a form nobody has shown to run there too, so it is refused rather than understood.
     */
    const eventLeft = (condition: string): string | undefined =>
      /event|_ref\b|ref_name|readonly-queue|!\s*\(|\)\s*[!=]=|[!=]=\s*(\(|true|false)/i.exec(
        condition
          .replaceAll(
            "github.event_name == 'pull_request' || github.event_name == 'merge_group'",
            '',
          )
          .replaceAll(/github\.event_name == '(pull_request|push|schedule)'/g, '')
          .replaceAll("github.event_name != 'push'", '')
          .replaceAll("github.ref == 'refs/heads/main'", ''),
      )?.[0];

    /** An expression in a job's strategy that can give a queue entry legs of its own: any but the build's own cells. */
    const strategyLeft = (strategy: string): string | undefined =>
      /\$\{\{.*?\}\}/.exec(
        strategy.replaceAll('${{ fromJSON(needs.changes.outputs.cells) }}', ''),
      )?.[0];

    /** A line of a script that reads which event, or which branch, it runs for. */
    const runLeft = (run: string): string | undefined =>
      /github[._](event|ref|base_ref|head_ref)|readonly-queue/i.exec(run)?.[0];

    test('leaves out no step only a queue entry runs: the pull request’s run would not have run it', () => {
      const leftOut = Object.entries(ci.jobs).filter(
        ([name, job]) =>
          // WebKit is no part of any queue entry, proved or not.
          name !== 'webkit' &&
          /needs\.scope\.outputs\.(reuse|measured) != 'true'/.test(job.if ?? ''),
      );
      expect(leftOut.map(([name]) => name).toSorted()).toEqual([
        'api-measurements',
        'browser',
        'cohort-measurements',
        'module-suites',
        'schema',
        'schema-area',
        'static',
      ]);
      for (const [name, job] of leftOut) {
        expect(eventLeft(job.if ?? ''), name).toBeUndefined();
        expect(strategyLeft(JSON.stringify(job.strategy ?? {})), name).toBeUndefined();
        for (const one of job.steps) {
          expect(runLeft(one.run ?? ''), `${name}: ${one.name ?? one.run ?? ''}`).toBeUndefined();
          expect(eventLeft(one.if ?? ''), `${name}: ${one.name ?? one.run ?? ''}`).toBeUndefined();
        }
      }
    });

    test('and such a step is seen however its condition is written', () => {
      for (const condition of [
        "github.event_name == 'merge_group'",
        "always() && github.event_name == 'merge_group'",
        "github.event_name != 'pull_request'",
        "github.event_name != 'pull_request' && github.event_name != 'push'",
        "!(github.event_name == 'pull_request')",
        "github.event.merge_group.base_sha != ''",
        "github.head_ref == ''",
        "startsWith(github.ref, 'refs/heads/gh-readonly-queue/')",
        "startsWith(github.ref_name, 'gh-readonly-queue/')",
        'contains(fromJSON(\'["merge_group"]\'), github.event_name)',
        // GitHub reads a context's name in any case.
        "GITHUB.EVENT_NAME == 'merge_group'",
        "startsWith(GITHUB.REF, 'refs/heads/GH-READONLY-QUEUE/')",
        "(github.event_name == 'pull_request') == false",
        "false == (github.event_name == 'pull_request')",
        "(github.event_name == 'pull_request') != true",
      ]) {
        expect(eventLeft(condition), condition).toBeDefined();
      }
    });

    test('nor a leg, or a line of a script, that only a queue entry runs', () => {
      const legs = [
        '{"matrix":{"shard":"${{ fromJSON(github.event_name == \'merge_group\' && \'[1,2]\' || \'[1]\') }}"}}',
        '{"matrix":{"shard":"${{ fromJSON(needs.scope.outputs.shards) }}"}}',
      ];
      for (const strategy of legs) expect(strategyLeft(strategy), strategy).toBeDefined();
      for (const run of [
        'if [ "$GITHUB_EVENT_NAME" = merge_group ]; then bun test; fi',
        '[ "${GITHUB_REF#refs/heads/gh-readonly-queue/}" = "$GITHUB_REF" ] || bun test',
        'echo ${{ github.event_name }}',
        'jq .merge_group "$GITHUB_EVENT_PATH"',
      ]) {
        expect(runLeft(run), run).toBeDefined();
      }
    });

    test('is decided from the entry’s own branch, base and commit, and by the switch that turns reuse off', () => {
      const decide = ci.jobs['scope']?.steps.find((one) => one.run === 'bun run ci:scope');
      expect(decide?.env).toMatchObject({
        BRANCH: '${{ github.ref_name }}',
        COMMIT: '${{ github.sha }}',
        BASE_SHA: '${{ github.event.merge_group.base_sha }}',
        REUSE: '${{ vars.CI_PROOF_REUSE }}',
      });
    });

    test('ran on the system it would run on: the workflow, which is in the tree, names its version', () => {
      for (const [name, job] of Object.entries(ci.jobs)) {
        expect(job['runs-on'], name).toMatch(/^ubuntu-\d+\.\d+$/);
      }
    });
  });

  test('the changed mutations are judged against the merge group base commit', () => {
    const mutate = step('mutations-changed', /every mutation this change/);
    // `before` is also what a pull request's push says of its own branch, so it is read on a push to main alone.
    expect(mutate.env?.['BASE']).toBe(
      "${{ github.event.merge_group.base_sha || github.event_name == 'push' && github.event.before || 'HEAD^' }}",
    );
  });

  test('the API measurement compares with main on the same runner, for every event (#1439)', () => {
    const jobSteps = ci.jobs['api-measurements']?.steps ?? [];
    const reference = step('api-measurements', /which commit is main/);
    expect(reference.if).toBeUndefined();
    expect(reference.run).toBe('bun run ci:latency-reference');
    for (const given of [
      'github.event.pull_request.base.sha',
      'github.event.merge_group.base_sha',
      'github.event.before',
    ]) {
      expect(JSON.stringify(reference.env)).toContain(given);
    }
    const checkout = step('api-measurements', /^check out main/);
    // Skipped for no event: only when main has exactly the API's inputs, and there is nothing to compare (D-399).
    expect(checkout.if).toBe(UNCHANGED);
    expect(JSON.stringify(checkout.with)).toContain('steps.reference.outputs.commit');
    const measureMain = step('api-measurements', /measure main on the same runner/);
    expect(measureMain.if).toBe(UNCHANGED);
    for (const candidate of jobSteps) {
      expect(candidate.if ?? '').not.toContain("github.event_name != 'pull_request'");
      expect(candidate.if ?? '').not.toContain("github.event_name == 'pull_request'");
      expect(candidate.if ?? '').not.toContain("github.event_name != 'push'");
    }
    // A number kept from another runner is never the baseline: one runner's floor lies from another's by more than
    // the limit, so the same code failed on every push after a quick runner's number was kept.
    const latency = step('api-measurements', /latency budgets hold/);
    expect(latency.run).toContain('--baseline .budget/main-latency.json');
    expect(latency.run).not.toContain('--keep');
    expect(JSON.stringify(jobSteps)).not.toContain('.budget/latency.json');
  });

  test('a latency number that regressed twice is judged against main measured again, before main keeps the commit (D-477)', () => {
    const jobSteps = ci.jobs['api-measurements']?.steps ?? [];
    const latency = step('api-measurements', /latency budgets hold/);
    expect(latency.id).toBe('latency');
    expect(latency.run).toEndWith('--record .budget/latency-current.json --needs-main');
    const first = step('api-measurements', /^measure main on the same runner/);
    const again = step('api-measurements', /^measure main again/);
    const verdict = step('api-measurements', /regressed twice hold/);
    for (const asked of [again, verdict]) {
      expect(asked.if).toBe("steps.latency.outputs.main == 'true'");
      expect(asked['continue-on-error']).toBeUndefined();
    }
    // Main's own code and database, as the first time, and a file of its own.
    expect(again['working-directory']).toBe(first['working-directory']);
    expect(again.env).toEqual(first.env);
    expect(again.run).toBe(first.run?.replace('main-latency.json', 'main-latency-again.json'));
    expect(verdict.run).toBe(
      'bun run budget:latency -- --against-main .budget/main-latency-again.json --baseline .budget/main-latency.json --record .budget/latency-current.json',
    );
    const keep = step('api-measurements', /write this commit as main's reference/);
    const order = [latency, again, verdict, keep].map((each) => jobSteps.indexOf(each));
    expect(order).toEqual(order.toSorted((a, b) => a - b));
  });

  test('only a push to main that passed keeps its commit as the next push’s reference', () => {
    const restore = step('api-measurements', /last commit main passed/);
    expect(restore.if).toBe("github.event_name == 'push'");
    const write = step('api-measurements', /write this commit as main's reference/);
    expect(write.if).toBe("github.event_name == 'push' && github.ref == 'refs/heads/main'");
    expect(write.run).toBe('bun run ci:latency-reference -- --passed');
    expect(write.env?.['PASSED_FILE']).toBe(String(restore.with?.['path']));
    const keep = step('api-measurements', /keep this commit as main's reference/);
    expect(keep.if).toBe("github.event_name == 'push' && github.ref == 'refs/heads/main'");
    expect(keep.with?.['path']).toBe(restore.with?.['path']);
    expect(keep.with?.['key']).toBe(restore.with?.['key']);
    expect(String(keep.with?.['key'])).toStartWith(String(restore.with?.['restore-keys']));
    const reference = step('api-measurements', /which commit is main/);
    expect(reference.env?.['PASSED_FILE']).toBe(String(restore.with?.['path']));
    // Kept only after the comparison passed: kept before it, a regression would be the next push's reference.
    const steps = ci.jobs['api-measurements']?.steps ?? [];
    const order = [
      restore,
      reference,
      step('api-measurements', /^check out main/),
      step('api-measurements', /measure main on the same runner/),
      step('api-measurements', /latency budgets hold/),
      write,
      keep,
    ].map((each) => steps.indexOf(each));
    expect(order).toEqual(order.toSorted((a, b) => a - b));
    expect(new Set(order).size).toBe(order.length);
  });

  test('the pull request rules stay on pull requests: a queue entry has no number to read', () => {
    for (const script of ['check:pr', 'check:cla']) {
      const found = ci.jobs['static']?.steps.find((candidate) =>
        candidate.run?.startsWith(`bun run ${script}`),
      );
      expect(found?.if).toBe("github.event_name == 'pull_request'");
    }
  });

  test.each(['image.yml', 'restore-rehearsal.yml'])(
    '%s asks the merge group diff what changed, not a pull request',
    (file) => {
      const workflow = load(file);
      const job = Object.values(workflow.jobs).find((candidate) =>
        candidate.steps.some((one) => one.name?.includes('does this')),
      );
      const detect = job?.steps.find((candidate) => candidate.name?.includes('does this'));
      // The compare API lists at most 300 files on its first page: a large group could read as "nothing relevant".
      // The diff is made locally against the base commit, fetched alone, and an empty or failed one fails closed: both
      // steps are run in `workflow-expressions.test.ts`.
      expect(detect?.run).toContain('diff --no-renames --name-only "$GROUP_BASE" "$GROUP_HEAD"');
      expect(detect?.run).not.toContain('compare/');
      expect(JSON.stringify(detect?.env)).toContain('github.event.merge_group.base_sha');
      expect(JSON.stringify(detect?.env)).toContain('github.event.merge_group.head_sha');
    },
  );
});

describe('the scripts on a merge_group event', () => {
  const nothingAsked = (): never => {
    throw new Error('a queue entry reads no pull request');
  };

  test('scope proves everything when GitHub cannot be read: not light, nothing reused, nothing left unmeasured', () => {
    expect(
      scope(
        {
          EVENT: 'merge_group',
          REPOSITORY: 'o/r',
          BRANCH: `gh-readonly-queue/main/pr-1-${'a'.repeat(40)}`,
          BASE_SHA: 'B',
          COMMIT: 'Q',
        },
        nothingAsked,
      ),
    ).toBe('light=false\nreuse=false\nmeasured=false');
  });

  test('changes runs every job it can skip, and GitHub is not asked', () => {
    expect(changes({ EVENT: 'merge_group', REPOSITORY: 'o/r' }, nothingAsked)).toBe(
      'browser=true\nmodules=true\nmutations=true',
    );
  });

  const needs = (over: Record<string, string> = {}): string => {
    const names = [
      'static',
      'schema',
      'schema-area',
      'api-measurements',
      'browser',
      'modules',
      'module-suites',
      'cohort-measurements',
      'mutations-changed',
    ];
    const jobs: Record<string, unknown> = {
      scope: { result: 'success', outputs: { light: 'false', reuse: 'false' } },
      changes: {
        result: 'success',
        outputs: { browser: 'true', modules: 'true', mutations: 'true' },
      },
      'light-suite': { result: 'skipped', outputs: {} },
    };
    for (const name of names) jobs[name] = { result: over[name] ?? 'success', outputs: {} };
    return JSON.stringify(jobs);
  };

  test('the gate passes a full queue run and refuses a cancelled or skipped job in it', () => {
    expect(judge(needs())).toEqual([]);
    expect(judge(needs({ browser: 'cancelled' }))).toEqual(['browser ended cancelled']);
    expect(judge(needs({ schema: 'skipped' }))).toEqual(['schema ended skipped']);
  });

  const branch = (name: string): { status: number; out: string } => {
    const done = Bun.spawnSync(['./scripts/check-branch.sh'], {
      env: {
        PATH: process.env['PATH'] ?? '',
        CI: 'true',
        BRANCH: name,
        GITHUB_EVENT_NAME: 'merge_group',
      },
    });
    return { status: done.exitCode, out: done.stdout.toString() + done.stderr.toString() };
  };

  test('the branch check judges a queue branch as the queue, and still refuses a badly named one', () => {
    const queue = branch('gh-readonly-queue/main/pr-1718-0123abcd');
    expect(queue.status).toBe(0);
    expect(queue.out).toContain('merge queue');
    expect(branch('feat/x').status).toBe(0);
    expect(branch('wip-stuff').status).toBe(1);
    expect(branch('gh-readonly-queue-evil/x').status).toBe(1);
  });

  test('only a merge_group event may use a queue branch name: a pull request from a fork cannot', () => {
    const named = (event: string): number =>
      Bun.spawnSync(['./scripts/check-branch.sh'], {
        env: {
          PATH: process.env['PATH'] ?? '',
          CI: 'true',
          BRANCH: 'gh-readonly-queue/main/pr-1-a',
          GITHUB_EVENT_NAME: event,
        },
      }).exitCode;
    expect(named('merge_group')).toBe(0);
    expect(named('pull_request')).toBe(1);
    expect(named('push')).toBe(1);
  });
});

describe("the documents job tells the check the base's decision numbers (D-423)", () => {
  const steps = load('ci.yml').jobs['documents']?.steps ?? [];
  const base = steps.find((step) => step.run?.startsWith('bun run decisions:base') === true);
  const check = steps.find((step) => step.run === 'bun run check:docs');

  test('on a pull request and in the queue alike, read from the commit the tree was built on', () => {
    expect(base?.if).toBe(
      "github.event_name == 'pull_request' || github.event_name == 'merge_group'",
    );
    // Named nothing, the command reads HEAD's first parent; a branch named here would be read as it is by then.
    expect(base?.run).toBe('bun run decisions:base');
    expect(base?.env).toBeUndefined();
  });

  test('and check:docs is given what it read: told nothing, it would let a lost decision through', () => {
    const id = (base as { id?: string } | undefined)?.id;
    expect(id).toBeDefined();
    expect(check?.env?.['DECISIONS_BASE_NUMBERS']).toBe(
      `\${{ steps.${String(id)}.outputs.numbers }}`,
    );
    expect(steps.indexOf(base!)).toBeLessThan(steps.indexOf(check!));
  });
});

describe('the static job holds the size ceilings to the base (D-475)', () => {
  const steps = load('ci.yml').jobs['static']?.steps ?? [];
  const ratchet = steps.find((step) => step.run?.startsWith('bun run size:ratchet') === true);

  test('on a pull request and in the queue alike, judged against the commit the tree was built on', () => {
    expect(ratchet?.if).toBe(
      "github.event_name == 'pull_request' || github.event_name == 'merge_group'",
    );
    // Named nothing, the command reads HEAD's first parent; a branch named here would be read as it is by then.
    expect(ratchet?.run).toBe('bun run size:ratchet');
    expect(ratchet?.env).toBeUndefined();
  });
});

describe('the documents job fails a release that left an entry behind (D-424)', () => {
  const steps = load('ci.yml').jobs['documents']?.steps ?? [];
  const leftovers = steps.find((step) => step.run === 'bun run release:leftovers');

  test('on a pull request and in the queue alike, judged against the commit the tree was built on', () => {
    expect(leftovers).toBeDefined();
    // A push to main is what the queue checked; it has no base to read.
    expect(leftovers?.if).toBe(
      "github.event_name == 'pull_request' || github.event_name == 'merge_group'",
    );
    // Named nothing, the command reads HEAD's first parent; a branch named here would be read as it is by then.
    expect(leftovers?.env).toBeUndefined();
  });
});
