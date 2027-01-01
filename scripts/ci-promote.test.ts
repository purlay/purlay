/**
 * How the queue's measurements become main's (D-472): the queue's legs keep their numbers, main's push of the same commit
 * leaves the measuring jobs out, and one small job a leg puts the numbers where main's own run would have put them.
 * What decides it is `scripts/ci-scope.ts`; this holds the workflow to the decision.
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { GATED } from './ci-gate';
import { MEASURING_STEP, measurementsOf, SERVER_ONLY_STEP, UNJUDGED_STEP } from './ci-scope';

interface Step {
  readonly id?: string;
  readonly name?: string;
  readonly if?: string;
  readonly run?: string;
  readonly uses?: string;
  readonly env?: Record<string, string>;
  readonly with?: Record<string, string>;
}
interface Job {
  readonly if?: string;
  readonly needs?: string | string[];
  readonly outputs?: Record<string, string>;
  readonly permissions?: Record<string, string>;
  readonly strategy?: { 'fail-fast'?: boolean; matrix?: Record<string, unknown> };
  readonly steps: Step[];
}
const { jobs } = Bun.YAML.parse(readFileSync('.github/workflows/ci.yml', 'utf8')) as {
  jobs: Record<string, Job>;
};
const job = (name: string): Job => {
  const found = jobs[name];
  if (found === undefined) throw new Error(`ci.yml has no job ${name}`);
  return found;
};
const step = (name: string, title: string): Step => {
  const found = job(name).steps.find((one) => one.name === title);
  if (found === undefined) throw new Error(`${name} has no step "${title}"`);
  return found;
};
/** A leg's step as the promoting job writes it: the matrix is a leg there, and a project with a shard here. */
const forLeg = (text: string | undefined): string | undefined =>
  text
    ?.replaceAll('matrix.leg.shard', 'matrix.shard')
    .replaceAll('matrix.leg.project', 'matrix.project');

const PASSED = 'keep this commit as the last whose push passed these measurements';

describe('a measuring leg of the browser', () => {
  test('keeps its numbers only when they held, under the name the push looks for', () => {
    const kept = step('browser', 'keep the numbers this leg took');
    // Not after main was measured beside it: those are a slow machine's, and no history holds them (D-443).
    expect(kept.if).toBe(
      "matrix.part == 'measurements' && steps.unchanged.outputs.unchanged != 'true' && steps.server.outputs.unchanged != 'true' && steps.budget.outputs.main != 'true'",
    );
    expect(kept.with?.['name']).toBe(
      measurementsOf({ project: '${{ matrix.project }}', shard: 0 }).replace(
        /0$/,
        '${{ matrix.shard }}',
      ),
    );
    expect(kept.with?.['path']).toBe('apps/web/test-results/performance');
    expect(kept.with?.['if-no-files-found']).toBe('error');
    const { steps } = job('browser');
    expect(steps.indexOf(kept)).toBeGreaterThan(steps.findIndex((one) => one.id === 'budget'));
  });

  test('says in a step of its own that only what waits for the server was measured: scope reads no output', () => {
    expect(step('browser', SERVER_ONLY_STEP).if).toBe(
      "matrix.part == 'measurements' && steps.server.outputs.unchanged == 'true'",
    );
  });

  test('says in a step of its own, with a warning, that a number was not judged: the queue has to (D-564)', () => {
    const said = step('browser', UNJUDGED_STEP);
    expect(said.if).toBe(
      "matrix.part == 'measurements' && steps.trials.outputs.unjudged == 'true'",
    );
    expect(said.run).toStartWith('echo "::warning title=');
  });

  test('takes them in the step scope reads', () => {
    expect(step('browser', MEASURING_STEP).run).toBe('bun run test:e2e -- --workers=1');
  });
});

describe('main’s push of the commit the queue measured', () => {
  const browser = job('promote-browser');
  const latency = job('promote-latency');

  test('is told by scope alone what to leave out and what to promote', () => {
    for (const output of ['measured', 'settled', 'promote', 'legs']) {
      expect(job('scope').outputs?.[output]).toBe(`\${{ steps.scope.outputs.${output} }}`);
    }
    for (const name of ['modules', 'mutations-changed']) {
      expect([job(name).needs].flat(), name).toEqual(['changes', 'scope']);
      expect(job(name).if, name).toEndWith(" && needs.scope.outputs.settled != 'true'");
    }
  });

  test('puts each leg’s numbers where main’s own run of it would have: same history, same keys, same command', () => {
    expect(browser.needs).toBe('scope');
    // An empty list of legs is a matrix GitHub refuses, so the job is left out for it.
    expect(browser.if).toBe(
      "github.run_attempt == 1 && needs.scope.outputs.promote != '' && needs.scope.outputs.legs != '[]'",
    );
    expect(browser.strategy?.['fail-fast']).toBe(false);
    expect(browser.strategy?.matrix).toEqual({
      leg: '${{ fromJSON(needs.scope.outputs.legs) }}',
    });

    const download = step('promote-browser', 'the numbers the queue took on this commit');
    const kept = step('browser', 'keep the numbers this leg took');
    expect(forLeg(download.with?.['name'])).toBe(String(kept.with?.['name']));
    expect(download.with?.['run-id']).toBe('${{ needs.scope.outputs.promote }}');
    expect(download.with?.['path']).toBe(String(kept.with?.['path']));

    for (const title of [
      'the last browser measurement on main',
      "keep this measurement as main's baseline",
      PASSED,
    ]) {
      const own = step('browser', title);
      const promoted = step('promote-browser', title);
      expect(promoted.uses, title).toBe(String(own.uses));
      const said = Object.fromEntries(
        Object.entries(promoted.with ?? {}).map(([key, value]) => [key, forLeg(value)]),
      );
      expect(said, title).toEqual({ ...own.with });
    }
    const judged = step('browser', "the browser budgets hold against main's last measurement");
    const taken = step(
      'promote-browser',
      'the numbers join main’s history if they hold against it',
    );
    // Without what a leg says of a change to the server alone: no push asks that, and such a leg kept no numbers.
    expect(forLeg(taken.run)).toBe(
      judged.run
        // The weekly run's alone, which promotes nothing.
        ?.replace("${{ github.event_name == 'schedule' && '--week' || '' }} ", '')
        .replace(/--needs-main .*$/, '--promote'),
    );
  });

  test('writes nothing for a leg whose numbers main’s history did not take: the next slow change is not cleared by it', () => {
    const { steps } = browser;
    const taken = steps.findIndex((one) => one.id === 'promote');
    expect(steps[taken]?.run).toEndWith(' --promote');
    const after = steps.slice(taken + 1);
    expect(after.map((one) => one.name)).toEqual([
      "keep this measurement as main's baseline",
      'write this commit as the last whose push passed these measurements',
      PASSED,
    ]);
    for (const one of after) expect(one.if, one.name).toBe("steps.promote.outputs.kept == 'true'");
  });

  test('promotes on the run’s first attempt alone: a later one could put main’s newest entry back to an older commit', () => {
    for (const name of ['promote-browser', 'promote-latency']) {
      expect(job(name).if, name).toStartWith('github.run_attempt == 1 && ');
    }
  });

  test('keeps the commit as the last that passed, for the API’s latency and each leg, as a push that measured does', () => {
    expect(latency.needs).toBe('scope');
    expect(latency.if).toBe("github.run_attempt == 1 && needs.scope.outputs.promote != ''");
    for (const title of [
      "write this commit as main's reference",
      "keep this commit as main's reference",
    ]) {
      const { if: own, ...rest } = step('api-measurements', title);
      expect(own).toBe("github.event_name == 'push' && github.ref == 'refs/heads/main'");
      expect(step('promote-latency', title)).toEqual(rest);
    }
    const written = step(
      'promote-browser',
      'write this commit as the last whose push passed these measurements',
    );
    expect(written.run).toBe('bun run ci:latency-reference -- --passed');
    expect(written.env?.['PASSED_FILE']).toBe(
      String(step('promote-browser', PASSED).with?.['path']),
    );
  });

  test('fails the run when a promotion fails, and is no part of `verify`, which no push is held by', () => {
    for (const name of ['promote-browser', 'promote-latency']) {
      // But the checkout, which is made once more when it was ended (`checkout-again.test.ts`).
      const whole = { ...job(name), steps: job(name).steps.filter(({ id }) => id !== 'checkout') };
      expect(JSON.stringify(whole), name).not.toContain('continue-on-error');
      expect(GATED as readonly string[], name).not.toContain(name);
      // Reading another run's artifacts is all it needs of GitHub.
      expect(job(name).permissions ?? {}, name).not.toHaveProperty('id-token');
    }
    expect(browser.permissions).toEqual({ contents: 'read', actions: 'read' });
  });
});
