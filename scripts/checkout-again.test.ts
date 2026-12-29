/**
 * Every checkout of every workflow is ended after a minute, whatever it stands in, and made once more (#2714).
 *
 * About one checkout in three hundred stood still in `git fetch`, for two minutes to thirty, and a job of five minutes
 * was cancelled there with its whole run. git's own bound does not end it: it counts only once a request is under way,
 * and not while the connection is being made. The step's limit ends one whatever it stands in.
 *
 * The three steps are written once in a file and named again by its other jobs, so the workflows are read as GitHub reads
 * them, aliases followed.
 */
import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AFTER_AN_ENDED_CHECKOUT } from './checkout-again';

interface Step {
  id?: string;
  name?: string;
  if?: string;
  uses?: string;
  run?: string;
  with?: Record<string, unknown>;
  env?: Record<string, unknown>;
  'timeout-minutes'?: number;
  'continue-on-error'?: boolean;
}
interface Job {
  /** An expression where the legs of a matrix differ. */
  'timeout-minutes'?: number | string;
  defaults?: { run?: Record<string, unknown> };
  steps?: Step[];
}

const WORKFLOWS = join(import.meta.dir, '../.github/workflows');
const ACTIONS = join(import.meta.dir, '../.github/actions');

const FIRST_MINUTES = 1;
const AGAIN_MINUTES = 2;
/** What a job has left for its work when its first checkout stood still and the second took all its time. */
const LEFT_MINUTES = 2;

/** GitHub reads an action's name in any case. */
const CHECKOUT = /\bactions\/checkout@/i;
const isCheckout = (step: Step | undefined): boolean => CHECKOUT.test(step?.uses ?? '');

/** The least a limit can be: of an expression, the smallest number in it that is no part of a text it compares. */
const leastMinutes = (limit: Job['timeout-minutes']): number =>
  typeof limit === 'number'
    ? limit
    : Math.min(
        ...((limit ?? '').replaceAll(/'[^']*'/g, '').match(/\b\d+\b/g) ?? ['0']).map(Number),
      );

/** What two tries of one checkout have in common: everything but what makes one the first and the other the second. */
const asCheckout = (step: Step): object => ({
  ...step,
  id: undefined,
  name: undefined,
  if: undefined,
  'timeout-minutes': undefined,
  'continue-on-error': undefined,
});

/** What is wrong with the checkouts of a job; nothing when each has its limit and is made once more. */
const wrongCheckouts = (job: Job): readonly string[] => {
  const steps = job.steps ?? [];
  const wrong: string[] = [];
  let pairs = 0;
  for (let at = 0; at < steps.length; at += 1) {
    const first = steps[at]!;
    if (!isCheckout(first)) continue;
    const [between, again] = steps.slice(at + 1);
    const failed = `steps.${String(first.id)}.outcome == 'failure'`;
    const where = `step ${String(at + 1)}`;
    // Nothing more than these two: it may not fail unseen, nor run in another shell or folder.
    const wanted = { name: between?.name, if: failed, run: AFTER_AN_ENDED_CHECKOUT };
    if (!Bun.deepEquals({ ...between }, wanted))
      wrong.push(`${where} is not cleared away when it is ended`);
    if (first['timeout-minutes'] !== FIRST_MINUTES || first['continue-on-error'] !== true)
      wrong.push(`${where} is not ended after a minute for another to follow`);
    if (first.id === undefined || steps.filter(({ id }) => id === first.id).length !== 1)
      wrong.push(`${where} has no name of its own to be asked by`);
    if (!isCheckout(again) || again?.if !== failed) {
      wrong.push(`${where} is not made again when it failed`);
      continue;
    }
    if (!Bun.deepEquals(asCheckout(again), asCheckout(first)))
      wrong.push(`${where} is made again as another checkout`);
    // The last: its failure is the job's, and it is seen in the step's own name.
    if (again['timeout-minutes'] !== AGAIN_MINUTES || again['continue-on-error'] !== undefined)
      wrong.push(`${where} is made again without a limit, or may fail unseen`);
    pairs += 1;
    at += 2;
  }
  const needed = pairs * (FIRST_MINUTES + AGAIN_MINUTES) + LEFT_MINUTES;
  if (pairs > 0 && leastMinutes(job['timeout-minutes']) < needed)
    wrong.push(`the job has less than ${String(needed)} minutes`);
  // The step between runs before there is any folder of the code's, and in the runner's own shell.
  if (pairs > 0 && job.defaults?.run !== undefined)
    wrong.push('the job gives its commands a folder or a shell of its own');
  return wrong;
};

/** The jobs of a workflow, each with what the workflow gives all of them. */
const jobsOf = (file: string): Record<string, Job> => {
  const { jobs, defaults } = Bun.YAML.parse(readFileSync(join(WORKFLOWS, file), 'utf8')) as {
    jobs: Record<string, Job>;
    defaults?: Job['defaults'];
  };
  if (defaults === undefined) return jobs;
  return Object.fromEntries(
    Object.entries(jobs).map(([name, job]) => [name, { defaults, ...job }]),
  );
};

describe('a checkout that stands still', () => {
  const first: Step = {
    id: 'checkout',
    uses: 'actions/checkout@a',
    'timeout-minutes': 1,
    'continue-on-error': true,
    with: { 'persist-credentials': false },
  };
  const again: Step = {
    if: "steps.checkout.outcome == 'failure'",
    uses: 'actions/checkout@a',
    'timeout-minutes': 2,
    with: { 'persist-credentials': false },
  };
  const between: Step = {
    name: 'any name',
    if: "steps.checkout.outcome == 'failure'",
    run: AFTER_AN_ENDED_CHECKOUT,
  };
  const job = (...steps: Step[]): Job => ({ 'timeout-minutes': 5, steps });
  const without = (step: Step, key: keyof Step): Step =>
    Object.fromEntries(Object.entries(step).filter(([name]) => name !== key));

  test('is what the checker sees: the three steps pass, and nothing short of them', () => {
    const three = [first, between, again];
    const legs = (limit: string): Job => ({ 'timeout-minutes': limit, steps: three });
    expect(wrongCheckouts(job(...three))).toEqual([]);
    expect(wrongCheckouts(legs("${{ matrix.part == '1' && 50 || 20 }}"))).toEqual([]);
    expect(wrongCheckouts(job({ uses: 'oven-sh/setup-bun@a' }))).toEqual([]);
    const env = { GIT_TRACE: '1' };
    const short: readonly Job[] = [
      job({ uses: 'actions/checkout@a', with: { 'persist-credentials': false } }),
      job({ uses: 'Actions/Checkout@a', with: { 'persist-credentials': false } }),
      job(first),
      job(first, between),
      job(first, again),
      job(first, { uses: 'oven-sh/setup-bun@a' }, again),
      job(first, without(between, 'if'), again),
      job(first, { ...between, run: 'true' }, again),
      job(first, { ...between, 'continue-on-error': true }, again),
      job(first, { ...between, env }, again),
      job(without(first, 'timeout-minutes'), between, again),
      job({ ...first, 'timeout-minutes': 3 }, between, again),
      job(without(first, 'continue-on-error'), between, again),
      job(without(first, 'id'), between, again),
      { 'timeout-minutes': 30, steps: [...three, ...three] },
      job(first, between, without(again, 'if')),
      job(first, between, { ...again, if: 'failure()' }),
      job(first, between, { ...again, with: { 'persist-credentials': true } }),
      job(first, between, { ...again, with: { ...again.with, 'fetch-depth': 0 } }),
      job(first, between, { ...again, uses: 'actions/checkout@b' }),
      job(first, between, { ...again, env }),
      job(first, between, without(again, 'timeout-minutes')),
      job(first, between, { ...again, 'continue-on-error': true }),
      { 'timeout-minutes': 4, steps: three },
      { steps: three },
      legs('${{ matrix.part && 50 || 4 }}'),
      legs("${{ matrix.part == '50' && inputs.limit }}"),
      { ...job(...three), defaults: { run: { 'working-directory': 'apps' } } },
    ];
    for (const one of short) expect(wrongCheckouts(one), JSON.stringify(one)).not.toEqual([]);
  });

  const files = readdirSync(WORKFLOWS).filter((name) => /\.ya?ml$/.test(name));

  test.each(files)('%s: is ended after a minute and made once more, in every job', (file) => {
    const wrong = Object.entries(jobsOf(file)).flatMap(([name, one]) =>
      wrongCheckouts(one).map((what) => `${name}: ${what}`),
    );
    expect(wrong).toEqual([]);
  });

  // The positive condition: there are checkouts to judge, those everything hangs on among them (CONTRIBUTING §6.4).
  test('is looked for where the code is fetched', () => {
    const jobs = jobsOf('ci.yml');
    for (const name of ['scope', 'changes', 'static', 'verify'])
      expect(jobs[name]?.steps?.some(isCheckout), name).toBe(true);
  });

  // An action of this repository runs only once the code is there, and its steps can carry no limit of their own.
  test('is in no composite action, whose steps can have no limit', () => {
    const actions = readdirSync(ACTIONS, { recursive: true, encoding: 'utf8' }).filter((name) =>
      /\.ya?ml$/.test(name),
    );
    expect(actions.length).toBeGreaterThan(0);
    for (const name of actions)
      expect(readFileSync(join(ACTIONS, name), 'utf8'), name).not.toMatch(CHECKOUT);
  });
});
