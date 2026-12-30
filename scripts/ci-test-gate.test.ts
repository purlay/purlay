/** The complete coverage suite remains unconditional after removing the duplicate unit run (D-203). */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

interface Step {
  run?: string;
  if?: string;
  'continue-on-error'?: boolean;
}
interface Job {
  if?: string;
  needs?: unknown;
  env?: Record<string, string>;
  steps: Step[];
}
const workflow = Bun.YAML.parse(readFileSync('.github/workflows/ci.yml', 'utf8')) as {
  jobs: Record<string, Job>;
};

/** The only condition a suite's step may carry: no run GitHub vouches for passed it on exactly these inputs (D-399). */
const PROVEN_ELSEWHERE = "steps.proof.outputs.reused != 'true'";

describe('the complete CI coverage suite', () => {
  // The suite runs as areas side by side, `schema-area`, and `schema` puts them together (D-341). What was true of the
  // one job is true of each area, and of the whole: the same two reasons to skip, and no other.
  const SKIPPED_FOR_TWO_REASONS =
    "needs.scope.outputs.light != 'true' && needs.scope.outputs.reuse != 'true'";

  test('its areas are skipped for exactly two reasons, and for no other: a light change, and content a pull request already ran it on (D-332)', () => {
    const areas = workflow.jobs['schema-area'];
    expect(areas).toBeDefined();
    // The only prerequisite is the job that says which of the two applies, and the only condition is those two.
    // Any other `if` or `needs` — a path, a label, an actor — is a way for the whole suite not to run.
    expect(areas?.needs).toBe('scope');
    expect(areas?.if).toBe(SKIPPED_FOR_TWO_REASONS);
    // The services' addresses are declared once for the job, for the areas that have services.
    expect(areas?.env?.['DATABASE_URL']).toBeTruthy();
    expect(areas?.env?.['REDIS_URL']).toBeTruthy();
  });

  test('the whole, `schema`, is skipped for exactly the same two reasons, and runs whatever became of its areas', () => {
    const schema = workflow.jobs['schema'];
    expect(schema).toBeDefined();
    // `always()` is what lets it say that an area failed or never ran; the two reasons are still the only way to skip.
    expect(schema?.needs).toEqual(['scope', 'schema-area']);
    expect(schema?.if).toBe(`always() && ${SKIPPED_FOR_TWO_REASONS}`);
  });

  test('cannot conditionally skip the complete suite, but for an exact proof, or ignore its failure', () => {
    const tests =
      workflow.jobs['schema-area']?.steps.filter((step) => step.run === 'bun run test:all') ?? [];
    expect(tests).toHaveLength(1);
    // The one condition: a run GitHub vouches for already passed this area on exactly these inputs (D-399).
    expect(tests[0]?.if).toBe(PROVEN_ELSEWHERE);
    expect(tests[0]?.['continue-on-error']).not.toBe(true);
    const floor =
      workflow.jobs['schema']?.steps.filter((step) => step.run === 'bun run coverage:floor') ?? [];
    expect(floor).toHaveLength(1);
    expect(floor[0]?.if).toBeUndefined();
    expect(floor[0]?.['continue-on-error']).not.toBe(true);
  });

  // The jobs that run tests, each on a server of its own that goes with the runner. `browser` measures too, in legs of
  // its own, and those keep a production server.
  interface Suite {
    readonly start: string;
    readonly tests: string;
    readonly allowance: string;
    readonly legs?: string;
  }
  const NONDURABLE: Readonly<Record<string, Suite>> = {
    'schema-area': {
      start: 'bun run db:up:tests',
      tests: 'bun run test:all',
      allowance: 'purlay',
    },
    'module-suites': {
      start: 'bun run db:up:tests',
      tests: 'bun run modules:suites -- ${{ matrix.cell }}',
      allowance: 'purlay',
    },
    browser: {
      start: 'bun run db:up:postgres',
      tests:
        'bun run test:e2e -- --shard=${{ matrix.shard }}/${{ fromJSON(env.SUITE_SHARDS)[matrix.project] }}',
      allowance: "${{ matrix.part == 'suite' && 'purlay' || '' }}",
      legs: "matrix.part == 'suite'",
    },
    webkit: {
      start: 'bun run db:up:postgres',
      tests: 'bun run test:e2e --workers=1 --shard=${{ matrix.shard }}/${{ strategy.job-total }}',
      allowance: 'purlay',
    },
  };

  test.each(Object.entries(NONDURABLE))(
    '%s: its database waits on no disk flush, after it starts and before the tests, and a failure prints what it logged',
    (name, suite) => {
      const steps = workflow.jobs[name]?.steps ?? [];
      const runs = steps.map((step) => step.run ?? '');
      const started = runs.indexOf(suite.start);
      const tests = runs.indexOf(suite.tests);
      const nondurable = runs.indexOf('bun run db:nondurable');
      expect(started).toBeGreaterThanOrEqual(0);
      expect(nondurable).toBeGreaterThan(started);
      expect(nondurable).toBeLessThan(tests);
      const step = steps[nondurable];
      // On the same condition as the database itself, in the legs that run tests, and never ignored.
      const condition = [suite.legs, steps[started]?.if].filter((part) => part !== undefined);
      expect(step?.if).toBe(condition.join(' && '));
      const slow = runs.indexOf('bun run db:slow');
      expect(slow).toBeGreaterThan(tests);
      expect(steps[slow]?.if).toBe(`failure() && ${condition.join(' && ')}`);
      expect(step?.['continue-on-error']).not.toBe(true);
      // The server it may touch is the job's own, the one its tests use, and nobody else's.
      const env = workflow.jobs[name]?.env ?? {};
      expect(env['PURLAY_ALLOW_NONDURABLE_ON']).toBe(suite.allowance);
      expect(env['DATABASE_URL']).toContain('localhost:5432/purlay');
    },
  );

  test('no other job turns durability off: the measuring jobs keep a production server', () => {
    const elsewhere = Object.entries(workflow.jobs)
      .filter(([name]) => !(name in NONDURABLE))
      .flatMap(([name, job]) => [
        ...job.steps.filter((other) => (other.run ?? '').includes('db:nondurable')).map(() => name),
        ...('PURLAY_ALLOW_NONDURABLE_ON' in (job.env ?? {}) ? [name] : []),
      ]);
    expect(elsewhere).toEqual([]);
  });
});

describe('the light suite (D-332)', () => {
  const job = workflow.jobs['light-suite'];
  const scripts = (
    JSON.parse(readFileSync('package.json', 'utf8')) as { scripts: Record<string, string> }
  ).scripts;

  test('runs for a light change and only then, and cannot skip a step or ignore a failure', () => {
    expect(job?.needs).toBe('scope');
    expect(job?.if).toBe("needs.scope.outputs.light == 'true'");
    const runs = job?.steps.filter((step) => step.run?.startsWith('bun run test:light')) ?? [];
    expect(runs).toHaveLength(1);
    expect(runs[0]?.if).toBeUndefined();
    expect(runs[0]?.['continue-on-error']).not.toBe(true);
  });

  test('is dealt to shards that together are every file, and a failed one hides none of the others', () => {
    const strategy = (
      job as
        | (Job & { strategy?: { 'fail-fast'?: boolean; matrix?: Record<string, unknown> } })
        | undefined
    )?.strategy;
    const shards = (strategy?.matrix?.['shard'] ?? []) as number[];
    expect(shards.length).toBeGreaterThan(1);
    // Numbered from one to their count, and the count is the runner's own: no file falls between two of them.
    expect(shards).toEqual(shards.map((_, index) => index + 1));
    expect(Object.keys(strategy?.matrix ?? {})).toEqual(['shard']);
    expect(strategy?.['fail-fast']).toBe(false);
    expect(job?.steps.map((step) => step.run)).toContain(
      'bun run test:light --shard=${{ matrix.shard }}/${{ strategy.job-total }}',
    );
  });

  test('runs every test of every root that needs no database, so every test that can read a document or the version', () => {
    const command = scripts['test:light'] ?? '';
    for (const root of ['apps', 'packages', 'scripts']) expect(command).toContain(` ${root}`);
    // What it leaves out is the integration tests and nothing else: no directory, no file, no name.
    expect(command.match(/--path-ignore-patterns/g)).toHaveLength(1);
    expect(command).toContain("--path-ignore-patterns '**/*.integration.test.ts'");
  });

  test('is one of the jobs the required check stands for', () => {
    expect(workflow.jobs['verify']?.needs).toContain('light-suite');
    expect(workflow.jobs['verify']?.needs).toContain('scope');
  });
});

describe('the static checks', () => {
  test('are skipped for one reason only: content a pull request already ran them on (D-332)', () => {
    expect(workflow.jobs['static']?.needs).toBe('scope');
    expect(workflow.jobs['static']?.if).toBe("needs.scope.outputs.reuse != 'true'");
  });
});

describe('the module matrix job', () => {
  const job = workflow.jobs['modules'];

  test('runs the smoke on a database of its own and only when the change can move an answer', () => {
    expect(job?.needs).toEqual(['changes', 'scope']);
    // Or when the queue ran it on this very commit (D-472).
    expect(job?.if).toBe(
      "needs.changes.outputs.modules == 'true' && needs.scope.outputs.settled != 'true'",
    );
    expect(job?.env?.['DATABASE_URL']).toBeTruthy();
    expect(job?.steps.filter((step) => step.run === 'bun run modules:smoke')).toHaveLength(1);
  });

  test('names a script the repository has, under the name the workflow runs', () => {
    const { scripts } = JSON.parse(readFileSync('package.json', 'utf8')) as {
      scripts: Record<string, string>;
    };
    expect(scripts['modules:smoke']).toContain('apps/api/src/testing/module-smoke.ts');
    expect(scripts['modules:suites']).toContain('apps/api/src/testing/module-suites.ts');
  });
});

describe('the suites-per-cell job', () => {
  const job = workflow.jobs['module-suites'] as
    (Job & { strategy?: { 'fail-fast'?: boolean; matrix?: { cell?: string[] } } }) | undefined;

  test('runs when the change can move an answer, with Redis, a leg for each cell, and cannot skip or ignore a failure', () => {
    expect(job?.needs).toEqual(['changes', 'scope']);
    expect(job?.if).toBe(
      "needs.changes.outputs.modules == 'true' && needs.scope.outputs.reuse != 'true' && needs.scope.outputs.light != 'true'",
    );
    expect(job?.env?.['REDIS_URL']).toBeTruthy();
    expect(job?.strategy?.['fail-fast']).toBe(false);
    const runs = job?.steps.filter((step) => step.run?.startsWith('bun run modules:suites')) ?? [];
    expect(runs.map((step) => step.run)).toEqual(['bun run modules:suites -- ${{ matrix.cell }}']);
    expect(runs[0]?.if).toBe(PROVEN_ELSEWHERE);
    expect(runs[0]?.['continue-on-error']).not.toBe(true);
    expect(job?.steps.some((step) => step.run === 'bun run db:up:tests')).toBe(true);
  });

  test('is one of the jobs the required check stands for', () => {
    expect(workflow.jobs['verify']?.needs).toContain('module-suites');
  });
});
