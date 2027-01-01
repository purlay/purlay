/**
 * The browser budgets are measured alone (D-227): the files that write a measurement run apart from
 * the rest of the suite, on one worker, so another test does not compete for the runner while they
 * measure — and the pipeline does exactly that, then lets `budget:browser` judge a number that jumped against main, in turn (D-497).
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

/** What the configuration reads to choose the files. */
const MODE = 'PURLAY_E2E_PERFORMANCE';
const SHARD = 'PURLAY_E2E_MEASURING_SHARD';

/** Every mode and shard asked about below; empty is what unset is to the configuration. */
const QUESTIONS = [
  ['', ''],
  ['skip', ''],
  ['only', ''],
  ['only', '1'],
  ['only', '2'],
  ['only', '3'],
  ['only', '4'],
  ['skip', '1'],
  ['alone', ''],
] as const;

/** What the configuration says to one question: the files it takes and leaves, or why it refuses. */
type Answer =
  | {
      readonly testMatch: string | readonly string[];
      readonly testIgnore: string | readonly string[];
    }
  | { readonly refusal: string };

/**
 * The configuration's answers, all from one process of its own, a fifth of a second. Asking Playwright instead loads every
 * spec, two to four seconds a question, which a slow runner took past the limit (#2119); what Playwright makes of the
 * configuration is asked once, below. Not in this process: `apps/web` owns the file and no test of that area loads it, so
 * `coverage:floor` would find it judged nowhere (D-341).
 */
const ASK = `
const answers = [];
for (const [mode, shard] of ${JSON.stringify(QUESTIONS)}) {
  process.env.${MODE} = mode;
  process.env.${SHARD} = shard;
  // The query is a module of its own for each question: the configuration reads the environment as it loads.
  answers.push(await import('./playwright.config.ts?' + mode + '-' + shard).then(
    ({ default: { testMatch, testIgnore } }) => ({ testMatch, testIgnore }),
    (error) => ({ refusal: String(error) }),
  ));
}
console.log(JSON.stringify(answers));`;
const asked = Bun.spawnSync(['bun', '--no-env-file', '-e', ASK], { cwd: 'apps/web' });
if (asked.exitCode !== 0) throw new Error(asked.stderr.toString());
const ANSWERS = JSON.parse(asked.stdout.toString()) as readonly Answer[];

const answerTo = (mode: string, shard: string): Answer => {
  const answer = ANSWERS[QUESTIONS.findIndex((each) => each[0] === mode && each[1] === shard)];
  if (answer === undefined) throw new Error(`QUESTIONS does not ask "${mode}" "${shard}"`);
  return answer;
};

/** The browser tests on disk, as Playwright's `testDir` holds them. */
const SPECS = [...new Bun.Glob('**/*.e2e.ts').scanSync('apps/web/e2e')];

/** The test files the configuration chooses with this `PURLAY_E2E_PERFORMANCE`. */
const chosen = (mode: string, shard = ''): readonly string[] => {
  const answer = answerTo(mode, shard);
  if ('refusal' in answer) throw new Error(answer.refusal);
  const matches = (patterns: string | readonly string[], file: string): boolean =>
    [patterns].flat().some((pattern) => new Bun.Glob(pattern).match(`e2e/${file}`));
  return SPECS.filter(
    (file) => matches(answer.testMatch, file) && !matches(answer.testIgnore, file),
  ).sort();
};

/** What the configuration says of a value it does not take. */
const refusal = (mode: string, shard = ''): string => {
  const answer = answerTo(mode, shard);
  return 'refusal' in answer ? answer.refusal : `took it: ${chosen(mode, shard).join(', ')}`;
};

/**
 * What `bun test --parallel` puts in a worker's environment (D-228). Playwright reads `JEST_WORKER_ID` as being
 * imported by Jest and loads no test, so a listing started from a worker would be empty.
 */
const WORKER_MARKS = new Set(['JEST_WORKER_ID', 'BUN_TEST_WORKER_ID']);

/** The test files Playwright itself would run for one project. */
const listed = (mode: string, shard: string): readonly string[] => {
  const inherited = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !WORKER_MARKS.has(name)),
  );
  const result = Bun.spawnSync(['bun', 'x', 'playwright', 'test', '--list'], {
    cwd: 'apps/web',
    env: { ...inherited, PURLAY_E2E_PROJECT: 'chromium-light', [MODE]: mode, [SHARD]: shard },
  });
  const files = [...result.stdout.toString().matchAll(/› (\S+\.e2e\.ts):/g)].map(
    (match) => match[1] ?? '',
  );
  return [...new Set(files)].sort();
};

const MEASURING = [
  'chat-feed-motion.e2e.ts',
  'feed-scale.e2e.ts',
  'performance.e2e.ts',
  'projects-performance-bands.e2e.ts',
  'projects-performance-groups.e2e.ts',
  'projects-performance-plan.e2e.ts',
  'projects-performance.e2e.ts',
];
// The one listing starts Playwright and reads one spec: under a second here, more on a busy runner.
const LISTING_MS = 30_000;

describe('PURLAY_E2E_PERFORMANCE', () => {
  test('only runs the files that write a measurement, and nothing else', () => {
    expect(chosen('only')).toEqual(MEASURING);
  });

  // The files of each shard are `MEASURING_SHARDS` in the config, and which shard owns which measure is `budget-browser-measures.ts`'s:
  // the one test over both is `budget-browser.test.ts` (the Timeline, Calendar, full Board column and New item split are the
  // third shard's, every other `projects-` measure the second's).
  test('only, in a shard, runs that shard’s files: the projects’ 5 000-item world in two, apart from the rest, and together all of them', () => {
    const first = chosen('only', '1');
    const second = chosen('only', '2');
    const third = chosen('only', '3');
    expect(second).toEqual(['projects-performance.e2e.ts']);
    expect(third).toEqual([
      'projects-performance-bands.e2e.ts',
      'projects-performance-groups.e2e.ts',
      'projects-performance-plan.e2e.ts',
    ]);
    expect(first).toEqual(
      MEASURING.filter((file) => !second.includes(file) && !third.includes(file)),
    );
    expect([...first, ...second, ...third].sort()).toEqual(MEASURING);
  });

  test('refuses a shard it does not take, rather than running every measurement on a leg meant for a third', () => {
    expect(refusal('only', '4')).toContain('PURLAY_E2E_MEASURING_SHARD is 4');
    expect(refusal('skip', '1')).toContain('PURLAY_E2E_MEASURING_SHARD');
  });

  test('skip runs everything but them, and unset runs everything', () => {
    const skipped = chosen('skip');
    const everything = chosen('');
    expect(skipped.length).toBeGreaterThan(10);
    expect(skipped.filter((file) => MEASURING.includes(file))).toEqual([]);
    expect(everything).toEqual([...skipped, ...MEASURING].sort());
  });

  test('refuses a value it does not take, rather than running everything', () => {
    expect(refusal('alone')).toContain('PURLAY_E2E_PERFORMANCE is alone');
  });

  test(
    'Playwright runs the files the configuration chooses, and reads the choice from the environment',
    () => {
      const files = listed('only', '2');
      expect(files).toEqual(['projects-performance.e2e.ts']);
      expect(files).toEqual([...chosen('only', '2')]);
    },
    LISTING_MS,
  );
});

interface Step {
  readonly id?: string;
  readonly name?: string;
  readonly if?: string;
  readonly 'working-directory'?: string;
  readonly run?: string;
  readonly uses?: string;
  readonly env?: Record<string, string>;
  readonly with?: Record<string, string | boolean>;
}
interface Leg {
  readonly project: string;
  readonly part: string;
  readonly shard: number;
}
interface Matrix {
  readonly project?: readonly string[];
  readonly part?: readonly string[];
  readonly shard?: readonly number[];
  readonly exclude?: readonly Partial<Leg>[];
  readonly include?: readonly Leg[];
}
const workflow = Bun.YAML.parse(readFileSync('.github/workflows/ci.yml', 'utf8')) as {
  jobs: Record<
    string,
    {
      steps: Step[];
      env?: Record<string, string>;
      'timeout-minutes'?: number | string;
      strategy?: { matrix?: Matrix };
    }
  >;
};

/**
 * Every leg the matrix starts: the product of its lists, less what it excludes, and what it includes. An `include` is read as
 * GitHub reads one that names a value the lists do not hold (here, a shard): a leg of its own.
 */
const legsOf = (matrix: Matrix): Leg[] => {
  const legs: Leg[] = [];
  for (const project of matrix.project ?? [])
    for (const part of matrix.part ?? [])
      for (const shard of matrix.shard ?? []) legs.push({ project, part, shard });
  return [
    ...legs.filter(
      (leg) =>
        !(matrix.exclude ?? []).some((rule) =>
          (Object.keys(rule) as (keyof Leg)[]).every((key) => leg[key] === rule[key]),
        ),
    ),
    ...(matrix.include ?? []),
  ];
};

describe('the browser job', () => {
  const job = workflow.jobs['browser'];
  const steps = job?.steps ?? [];
  const at = (found: (step: Step) => boolean): number => steps.findIndex(found);
  const suite = at((step) => step.name === 'the browser tests');
  const alone = at((step) => step.run === 'bun run test:e2e -- --workers=1');
  const budget = at((step) => step.run?.startsWith('bun run budget:browser') === true);
  // The baseline read, the judgement and the baseline kept: what only the measuring part may do.
  const budgetSteps = steps.filter((step) =>
    [
      'the last browser measurement on main',
      "the browser budgets hold against main's last measurement",
      "keep this measurement as main's baseline",
    ].includes(step.name ?? ''),
  );

  test('is two parts a project, side by side: the suite, and the measurements on a runner of their own', () => {
    expect(job?.strategy?.matrix?.part).toEqual(['suite', 'measurements']);
  });

  // #1713: one project's suite on one runner took 16 to 18.7 of its 20 minutes and was cancelled with nothing failing; its
  // measurements were cancelled the same way. A measuring leg whose numbers jumped runs their tests up to six times more
  // (D-497), so it has 50. A project that takes only the tests that look has less to run (D-495), so each says how many
  // shards its suite is.
  test('runs each project’s suite as every shard of its total, and measures the dark theme alone, in three shards where there is a 5 000-item world to measure', () => {
    const matrix = job?.strategy?.matrix ?? {};
    const legs = legsOf(matrix);
    const shards = matrix.shard ?? [];
    expect(shards).toEqual([1, 2]);
    const totals = JSON.parse(job?.env?.['SUITE_SHARDS'] ?? '{}') as Record<string, number>;
    expect(Object.keys(totals)).toEqual([...(matrix.project ?? [])]);
    for (const project of matrix.project ?? []) {
      const of = (part: string): Leg[] =>
        legs.filter((leg) => leg.project === project && leg.part === part);
      const total = totals[project] ?? 0;
      expect(total, project).toBeGreaterThan(0);
      expect(of('suite').map((leg) => leg.shard)).toEqual(
        Array.from({ length: total }, (_, index) => index + 1),
      );
      // The projects' specs measure at the wide width only (`isNarrow`): a narrow project has nothing in the second and third
      // shards.
      expect(of('measurements').map((leg) => leg.shard)).toEqual(
        { 'chromium-dark': [...shards, 3], 'chromium-dark-narrow': [1] }[project] ?? [],
      );
    }
    expect(steps[suite]?.run).toBe(
      'bun run test:e2e -- --shard=${{ matrix.shard }}/${{ fromJSON(env.SUITE_SHARDS)[matrix.project] }}',
    );
    expect(job?.['timeout-minutes']).toBe("${{ matrix.part == 'measurements' && 50 || 20 }}");
  });

  // #2987: on a runner ten times as slow the trials ran into the job's limit, and 16 passes of them said nothing.
  test('ends the trials three minutes before the limit of a measuring leg, counted from its first step', () => {
    const limit = Number(/&& (\d+) \|\|/.exec(String(job?.['timeout-minutes']))?.[1]);
    expect(steps[0]?.if).toBe("matrix.part == 'measurements'");
    expect(steps[0]?.run).toBe(
      `echo "MEASURING_ENDS=$(( $(date +%s) + ${String(limit - 3)} * 60 ))" >> "$GITHUB_ENV"`,
    );
  });

  test('boots the app with fewer modules once a project, in its first shard', () => {
    const boots = steps.filter((step) => step.run?.startsWith('bun run test:modules-') === true);
    expect(boots.map((step) => step.run)).toEqual([
      'bun run test:modules-none',
      'bun run test:modules-projects',
    ]);
    for (const step of boots) {
      expect(step.if).toBe(
        "matrix.part == 'suite' && matrix.shard == 1 && needs.scope.outputs.reuse != 'true' && steps.proof.outputs.reused != 'true'",
      );
    }
  });

  test('keeps each failed leg’s report under a name no other leg uses', () => {
    const report = steps.find((step) => step.name === 'keep the report');
    expect(report?.with?.['name']).toBe(
      'playwright-report-${{ matrix.project }}-${{ matrix.part }}-${{ matrix.shard }}',
    );
  });

  test('runs the suite without the measurements, and the measurements alone on one worker', () => {
    expect(suite).toBeGreaterThan(-1);
    // The suite is not run again for content a pull request ran it on (D-332), nor for a leg proven on exactly these
    // inputs (D-399); the measurements always are.
    expect(steps[suite]?.if).toBe(
      "matrix.part == 'suite' && needs.scope.outputs.reuse != 'true' && steps.proof.outputs.reused != 'true'",
    );
    expect(steps[suite]?.env?.['PURLAY_E2E_PERFORMANCE']).toBe('skip');
    expect(alone).toBeGreaterThan(-1);
    // Not measured again only when main's kept measurement is of exactly these inputs (D-399).
    expect(steps[alone]?.if).toBe(
      "matrix.part == 'measurements' && steps.unchanged.outputs.unchanged != 'true' && steps.server.outputs.unchanged != 'true'",
    );
    expect(steps[alone]?.env?.['PURLAY_E2E_PERFORMANCE']).toBe('only');
    // Each leg its own files, by the matrix's shard: `budget:browser` is told the same one.
    expect(steps[alone]?.env?.['PURLAY_E2E_MEASURING_SHARD']).toBe('${{ matrix.shard }}');
    expect(steps[alone]?.env?.['PURLAY_E2E_PROJECT']).toBe(
      steps[suite]?.env?.['PURLAY_E2E_PROJECT'],
    );
  });

  // D-505: the client is main's then, and one number does not tell a slow machine from a slow change.
  test('leaves the first pass out where only the server changed, and judges what waits for it beside main', () => {
    const server = steps.find((step) => step.id === 'server');
    expect(server?.run).toBe('bun run ci:proof -- --unchanged');
    // Never on main: its runs are the baseline of the next change, whole.
    expect(server?.if).toBe(
      "matrix.part == 'measurements' && steps.unchanged.outputs.unchanged != 'true' && github.event_name != 'push'",
    );
    const flag = "${{ steps.server.outputs.unchanged == 'true' && '--server-only' || '' }}";
    const judged = steps.filter((step) => step.run?.startsWith('bun run budget:browser') === true);
    expect(judged).toHaveLength(2);
    for (const step of judged) expect(step.run).toEndWith(` ${flag}`);
    // The leg asks for main by itself, so what fetches main and judges needs no condition of its own.
    expect(steps[budget]?.if).toBe(
      "matrix.part == 'measurements' && steps.unchanged.outputs.unchanged != 'true'",
    );
  });

  test('judges what was measured alone, only where it was measured', () => {
    expect(budget).toBeGreaterThan(alone);
    expect(steps[budget]?.run).toContain('--shard ${{ matrix.shard }}');
    expect(budgetSteps.length).toBe(3);
    for (const step of budgetSteps) expect(step.if).toStartWith("matrix.part == 'measurements'");
  });

  // #1933: a slow runner measured an unchanged List at three times main's kept numbers, on both looks. #2478: main measured
  // there once and the change once more still failed unchanged code, one trial of each being 30% apart.
  test('judges what jumped against main measured in turn on the same runner, and measures main only then', () => {
    const named = (name: string): number => at((step) => step.name === name);
    const asked = "matrix.part == 'measurements' && steps.budget.outputs.main == 'true'";
    const reference = named('which commit is main for the browser comparison');
    const checkout = named("check out main's browser comparison source");
    const install = named("install main's pinned browser dependencies");
    const verdict = named('the browser budgets hold against main measured in turn on this runner');
    const kept = named("keep this measurement as main's baseline");
    expect(steps[budget]?.id).toBe('budget');
    expect(steps[budget]?.run).toContain(' --needs-main ');
    // In this order, after the first look and before anything is kept.
    expect([budget, reference, checkout, install, verdict, kept]).toEqual(
      [budget, reference, checkout, install, verdict, kept].toSorted((a, b) => a - b),
    );
    expect(reference).toBeGreaterThan(budget);
    for (const at of [reference, checkout, install, verdict])
      expect(steps[at]?.if, steps[at]?.name).toBe(asked);
    // Main is the commit `api-measurements` measures as main, checked out apart, its own dependencies installed.
    expect(steps[reference]?.run).toBe('bun run ci:latency-reference -- --week');
    for (const name of ['GH_TOKEN', 'REPOSITORY', 'RUN_ID'])
      expect(Object.keys(steps[reference]?.env ?? {})).toContain(name);
    expect(steps[checkout]?.with?.['ref']).toBe('${{ steps.reference.outputs.commit }}');
    expect(steps[checkout]?.with?.['path']).toBe('.budget/main-source');
    expect(steps[checkout]?.with?.['persist-credentials']).toBe(false);
    expect(steps[install]?.['working-directory']).toBe('.budget/main-source');
    // Judged by the change's own command, against the same history, which runs the tests of both checkouts itself.
    expect(steps[verdict]?.run).toBe(
      steps[budget]?.run?.replace(
        '--needs-main',
        // Unjudged passes on a pull request alone: the queue measures again, and after it nothing stops main (D-564).
        '--main-source .budget/main-source --until "$MEASURING_ENDS" ' +
          "${{ github.event_name == 'pull_request' && '--judged-later' || '' }}",
      ),
    );
    expect(steps[verdict]?.id).toBe('trials');
    // Every trial is kept, whichever way the verdict went.
    const trials = steps.find((step) => step.name === 'keep the trials on this runner');
    expect(trials?.if).toBe(`!cancelled() && ${asked}`);
    expect(trials?.with?.['path']).toBe('.budget/browser-trials.json');
    expect(trials?.with?.['name']).toBe('browser-trials-${{ matrix.project }}-${{ matrix.shard }}');
  });

  // #3154: main's history takes what the days between let in, so the weekly run compares every number with the week before.
  test('has the weekly run, and no other, compare with the last weekly run’s commit', () => {
    const week = " ${{ github.event_name == 'schedule' && '--week' || '' }} ";
    const judged = steps.filter((step) => step.run?.startsWith('bun run budget:browser '));
    expect(judged).toHaveLength(2);
    for (const step of judged) expect(step.run).toContain(week);
    const said = steps.find((step) => step.name === 'the week could not be compared');
    expect(said?.if).toStartWith(
      "matrix.part == 'measurements' && failure() && github.event_name == 'schedule'",
    );
    expect(said?.run).toContain('This is not a slowdown.');
  });

  test('keeps, on a push that passed, the commit a later push measures as main, under a key a leg each', () => {
    const restore = steps.find(
      (step) => step.name === 'the last commit whose push passed these measurements',
    );
    const write = steps.find(
      (step) => step.name === 'write this commit as the last whose push passed these measurements',
    );
    const save = steps.find(
      (step) => step.name === 'keep this commit as the last whose push passed these measurements',
    );
    const reference = steps.find(
      (step) => step.name === 'which commit is main for the browser comparison',
    );
    const key = 'budget-browser-passed-s${{ matrix.shard }}-${{ matrix.project }}-';
    expect(restore?.with?.['key']).toBe(`${key}\${{ github.sha }}`);
    expect(restore?.with?.['restore-keys']).toBe(key);
    expect(save?.with?.['key']).toBe(`${key}\${{ github.sha }}`);
    expect(restore?.if).toBe(
      "matrix.part == 'measurements' && steps.budget.outputs.main == 'true' && github.event_name == 'push'",
    );
    for (const step of [write, save])
      expect(step?.if).toBe(
        "matrix.part == 'measurements' && github.event_name == 'push' && github.ref == 'refs/heads/main' && steps.unchanged.outputs.unchanged != 'true'",
      );
    expect(write?.run).toBe('bun run ci:latency-reference -- --passed');
    for (const path of [restore?.with?.['path'], save?.with?.['path']])
      expect(path).toBe(reference?.env?.['PASSED_FILE']);
    expect(write?.env?.['PASSED_FILE']).toBe(reference?.env?.['PASSED_FILE']);
  });

  // Two shards of one project save one file's path: under one key the second save is dropped and main's baseline holds half the measures.
  test('keeps each shard’s baseline under a key of its own, and still reads the history kept before the shards and the second shard’s for the third', () => {
    const restore = steps.find((step) => step.name === 'the last browser measurement on main');
    const save = steps.find((step) => step.name === "keep this measurement as main's baseline");
    const key = 'budget-browser-s${{ matrix.shard }}-${{ matrix.project }}-';
    expect(restore?.with?.['key']).toBe(`${key}\${{ github.sha }}`);
    expect(save?.with?.['key']).toBe(`${key}\${{ github.sha }}`);
    // The old prefix is a second chance, after this shard's own, and cannot match another shard's key (`-s1-` is not a project).
    // The second shard's is the third's third: it measured the third's files before they were a shard of their own.
    expect(String(restore?.with?.['restore-keys']).split('\n').filter(Boolean)).toEqual([
      key,
      'budget-browser-${{ matrix.project }}-',
      'budget-browser-s2-${{ matrix.project }}-',
    ]);
    expect(restore?.with?.['path']).toBe(save?.with?.['path']);
    expect(restore?.with?.['path']).toBe('.budget/browser-${{ matrix.project }}.json');
  });
});
