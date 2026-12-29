import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { bundledModules } from '../composition';
import { moduleCells } from './module-cells';
import { needsReader } from './module-needs';
import {
  cohortMode,
  cohortReceiptPath,
  main,
  measure,
  measurementCells,
  receiptP95,
  type Options,
} from './workspace-delivery-measurements';

const REPOSITORY = resolve(import.meta.dir, '../../../..');
const SUITE = 'apps/api/src/ingress/ws/workspace-delivery-batch.integration.test.ts';
const identity = { runId: 'this-run', modules: 'chat', company: true };
interface Receipt {
  complete: boolean;
  measurement: typeof identity & { mode: string };
  nativeSources: number[];
  factualSelects: number[];
  fanout: { sources: number; sent: number; receipts: number; receiptP95Ms: number };
  productFanoutBudgetMs: number;
}
const rejected = async (promise: Promise<unknown>): Promise<unknown> => {
  try {
    await promise;
    return undefined;
  } catch (error) {
    return error;
  }
};
const receipt = (given = identity, p95 = 199.99): Receipt => ({
  complete: true,
  measurement: { ...given, mode: 'measure' },
  nativeSources: [12, 120],
  factualSelects: [7, 14],
  fanout: { sources: 120, sent: 120, receipts: 120, receiptP95Ms: p95 },
  productFanoutBudgetMs: 200,
});

/** Each way a process gives no measurement, whatever number it wrote. */
const FAILURES = [
  'missing',
  'stale',
  'failed',
  'incomplete',
  'counts',
  'malformed',
  'nan',
  'zero',
  'negative',
  'thrown',
] as const;
type Failure = (typeof FAILURES)[number];
const failCase = async (kind: Failure, given: typeof identity, path: string): Promise<number> => {
  if (kind === 'missing') return 0;
  if (kind === 'thrown') throw new Error('no such command');
  if (kind === 'malformed') {
    await writeFile(path, '{broken');
    return 0;
  }
  const value = receipt(given, 120);
  if (kind === 'stale') value.measurement.runId = 'earlier-run';
  if (kind === 'incomplete') value.complete = false;
  if (kind === 'counts') value.factualSelects = [7, 13];
  if (kind === 'nan') value.fanout.receiptP95Ms = NaN;
  if (kind === 'zero') value.fanout.receiptP95Ms = 0;
  if (kind === 'negative') value.fanout.receiptP95Ms = -1;
  await writeFile(path, JSON.stringify(value));
  return kind === 'failed' ? 1 : 0;
};

let owned = '';
/** A checkout of main as the command looks at one: the same fixture, and the modules it has. */
let mainSource = '';
let runs = 0;
beforeAll(async () => {
  owned = await mkdtemp(join(tmpdir(), 'workspace-cohort-test-'));
  mainSource = join(owned, 'main');
  await mkdir(join(mainSource, dirname(SUITE)), { recursive: true });
  await writeFile(join(mainSource, 'package.json'), '{}');
  await writeFile(join(mainSource, SUITE), readFileSync(join(REPOSITORY, SUITE)));
  for (const { manifest } of bundledModules)
    await mkdir(join(mainSource, 'apps/api/src/features', manifest.id), { recursive: true });
});
afterAll(async () => {
  await rm(owned, { recursive: true });
});

type Run = Options['run'];
interface Kept {
  readonly modules: string;
  readonly company: boolean;
  readonly against: string;
  readonly verdict: string;
  readonly refused: boolean;
  readonly attempts: readonly {
    readonly side: string;
    readonly runId: string;
    readonly receipt: string;
    readonly p95?: number;
    readonly error?: string;
  }[];
}
/** One run of the command over processes that only write receipts, and all that it kept. */
const measuring = async (
  run: Run,
  options: Omit<Options, 'run'> = {},
  environment: Record<string, string> = {},
): Promise<{ readonly code: number; readonly folder: string; readonly kept: readonly Kept[] }> => {
  const folder = join(owned, `run-${String(++runs)}`);
  const code = await measure(environment, { folder, run, ...options });
  const kept = JSON.parse(await readFile(join(folder, 'summary.json'), 'utf8')) as Kept[];
  return { code, folder, kept };
};
/** Processes whose p95 is given by the side and by how many times that side of the case has run before. */
const answering = (p95: (side: 'main' | 'change', round: number) => number): Run => {
  const taken = new Map<string, number>();
  return async ({ identity: given, receipt: path, source }) => {
    const side = source === mainSource ? 'main' : 'change';
    const key = `${given.modules}/${String(given.company)}/${side}`;
    const round = taken.get(key) ?? 0;
    taken.set(key, round + 1);
    await writeFile(path, JSON.stringify(receipt(given, p95(side, round))));
    return 0;
  };
};
const sidesOf = (kept: readonly Kept[]): readonly (readonly string[])[] =>
  kept.map(({ attempts }) => attempts.map(({ side }) => side));
const CASES = measurementCells().length * 2;
const everyCase = <T>(value: T): T[] => Array.from({ length: CASES }, () => value);
const ROUND = ['main', 'change'];

describe('the native cohort measurement', () => {
  test('direct runs are strict; only explicit functional and measurement modes are accepted', () => {
    expect(cohortMode({})).toBe('strict');
    expect(cohortMode({ PURLAY_WORKSPACE_COHORT: 'functional' })).toBe('functional');
    expect(cohortMode({ PURLAY_WORKSPACE_COHORT: 'measure' })).toBe('measure');
    for (const mode of ['', 'skip', 'only', 'strict', 'typo'])
      expect(() => cohortMode({ PURLAY_WORKSPACE_COHORT: mode })).toThrow(
        'must be functional or measure',
      );
  });

  test('measurement inputs require the runner identity and explicit absolute JSON receipt', () => {
    const environment = {
      PURLAY_WORKSPACE_COHORT: 'measure',
      PURLAY_WORKSPACE_COHORT_RUN: '12345678-1234-4234-8234-123456789abc',
      PURLAY_WORKSPACE_COHORT_RECEIPT: '/owned/new-case.json',
    };
    expect(cohortReceiptPath(environment, '/ordinary')).toBe('/owned/new-case.json');
    expect(cohortReceiptPath({}, '/ordinary')).toBe('/ordinary');
    expect(cohortReceiptPath({ PURLAY_WORKSPACE_COHORT: 'functional' }, '/ordinary')).toBe(
      '/ordinary',
    );
    for (const over of [
      { PURLAY_WORKSPACE_COHORT_RUN: '' },
      { PURLAY_WORKSPACE_COHORT_RUN: 'earlier-run' },
      { PURLAY_WORKSPACE_COHORT_RECEIPT: '' },
      { PURLAY_WORKSPACE_COHORT_RECEIPT: 'relative.json' },
      { PURLAY_WORKSPACE_COHORT_RECEIPT: '/owned/not-json' },
    ])
      expect(() => cohortReceiptPath({ ...environment, ...over }, '/ordinary')).toThrow();
  });

  test('derives every eligible cell from the exact suite and its needs, including all modules', () => {
    const needs = needsReader(bundledModules.map(({ manifest }) => manifest.id))(
      resolve(REPOSITORY, SUITE),
    );
    expect(needs.length).toBeGreaterThan(0);
    const expected = moduleCells(bundledModules).filter((cell) =>
      needs.every((id) => cell.ids.includes(id)),
    );
    expect(measurementCells().map((cell) => cell.setting)).toEqual(
      expected.map((cell) => cell.setting),
    );
    expect(measurementCells().some((cell) => cell.setting === undefined)).toBe(true);
  });

  test('a complete matching receipt gives its p95, past the line or not; one that is no time gives none', () => {
    for (const p95 of [0.1, 199.99, 200, 212])
      expect(receiptP95(receipt(identity, p95), identity)).toBe(p95);
    for (const p95 of [0, -1, NaN, Infinity])
      expect(() => receiptP95(receipt(identity, p95), identity)).toThrow('finite and positive');
  });

  test('refuses stale identity, partial fixtures, missing deliveries and unbounded factual reads', () => {
    const good = receipt();
    const bad: unknown[] = [
      null,
      {},
      { ...good, complete: false },
      { ...good, measurement: { ...good.measurement, runId: 'earlier-run' } },
      { ...good, measurement: { ...good.measurement, company: false } },
      { ...good, measurement: { ...good.measurement, modules: 'all' } },
      { ...good, measurement: { ...good.measurement, mode: 'functional' } },
      { ...good, nativeSources: [12] },
      { ...good, nativeSources: [12, 119] },
      ...[
        [0, 0],
        [9, 18],
        [7, 13],
        [7.5, 15],
        [7, 14, 14],
      ].map((factualSelects) => ({ ...good, factualSelects })),
      ...['sources', 'sent', 'receipts'].map((field) => ({
        ...good,
        fanout: { ...good.fanout, [field]: 119 },
      })),
      { ...good, productFanoutBudgetMs: 201 },
    ];
    for (const candidate of bad) expect(() => receiptP95(candidate, identity)).toThrow();
  });

  test('runs every case of every eligible cell one at a time, with fresh identities and receipts', async () => {
    const seen: { modules: string; company: boolean; runId: string; path: string }[] = [];
    let active = 0;
    let maximum = 0;
    const { code, kept } = await measuring(
      async ({ identity: given, receipt: path }) => {
        active++;
        maximum = Math.max(maximum, active);
        await Promise.resolve();
        seen.push({ ...given, path });
        await writeFile(path, JSON.stringify(receipt(given, 120)));
        active--;
        return 0;
      },
      { main: mainSource },
    );
    expect(code).toBe(0);
    expect(maximum).toBe(1);
    expect(kept.map(({ modules, company }) => ({ modules, company }))).toEqual(
      measurementCells().flatMap((cell) =>
        [false, true].map((company) => ({ modules: cell.setting ?? 'all', company })),
      ),
    );
    expect(new Set(seen.map(({ runId }) => runId)).size).toBe(CASES * 2);
    expect(new Set(seen.map(({ path }) => path)).size).toBe(CASES * 2);
  });

  test('refuses a process that failed and a receipt that is none, on either side, and never takes it again', async () => {
    for (const kind of FAILURES) {
      for (const failing of ['main', 'change']) {
        const { code, kept } = await measuring(
          async ({ identity: given, receipt: path, source }) => {
            if ((source === mainSource ? 'main' : 'change') === failing)
              return await failCase(kind, given, path);
            await writeFile(path, JSON.stringify(receipt(given, 120)));
            return 0;
          },
          { main: mainSource },
        );
        expect(code, `${kind} on ${failing}`).toBe(1);
        expect(sidesOf(kept)).toEqual(everyCase(failing === 'main' ? ['main'] : ROUND));
        for (const { verdict } of kept) expect(verdict).toContain(`${failing} was not measured`);
      }
    }
  });

  test('writes only into a folder of its own', async () => {
    const borrowed = join(owned, 'borrowed.json');
    await writeFile(borrowed, 'keep');
    const run: Run = () => Promise.resolve(0);
    expect(await rejected(measure({}, { folder: owned, run }))).toBeInstanceOf(Error);
    expect(await readFile(borrowed, 'utf8')).toBe('keep');
  });
});

describe('against main, in turn on one machine (D-505)', () => {
  test('one round settles a change as fast as main, on a machine far past the line too', async () => {
    const { code, kept } = await measuring(
      answering((side) => (side === 'main' ? 231 : 235)),
      { main: mainSource },
    );
    expect(code).toBe(0);
    expect(sidesOf(kept)).toEqual(everyCase(ROUND));
    expect(kept.every(({ against }) => against === 'main')).toBe(true);
  });

  test('a slower change is refused under the line, after four rounds of main and the change in turn', async () => {
    const { code, kept, folder } = await measuring(
      answering((side, round) => (side === 'main' ? 100 : 140) + round),
      { main: mainSource },
    );
    expect(code).toBe(1);
    expect(sidesOf(kept)).toEqual(everyCase([...ROUND, ...ROUND, ...ROUND, ...ROUND]));
    for (const { refused, verdict, attempts } of kept) {
      expect(refused).toBe(true);
      expect(verdict).toContain('REGRESSED: 1.39 times main');
      for (const attempt of attempts) {
        const written = JSON.parse(await readFile(attempt.receipt, 'utf8')) as Receipt;
        expect(attempt.receipt.startsWith(folder)).toBe(true);
        expect(written.measurement.runId).toBe(attempt.runId);
        expect(written.fanout.receiptP95Ms).toBe(attempt.p95 ?? NaN);
      }
    }
  });

  test('a bad minute of the machine refuses nothing', async () => {
    const { code } = await measuring(
      answering((side, round) => (side === 'change' && round < 2 ? 260 : 110)),
      { main: mainSource },
    );
    expect(code).toBe(0);
  });

  test('the 200 ms line stays: a change over it where main is under it in every round is refused', async () => {
    const { code, kept } = await measuring(
      answering((side) => (side === 'main' ? 195 : 203)),
      { main: mainSource },
    );
    expect(code).toBe(1);
    expect(kept[0]?.verdict).toContain('past 200 ms, which main holds here');
  });

  test('says in the job’s summary what each side took, and how far that is from the level that does not move', async () => {
    const page = join(owned, 'summary.md');
    await measuring(
      answering((side) => (side === 'main' ? 220 : 224)),
      { main: mainSource },
      { GITHUB_STEP_SUMMARY: page },
    );
    const written = await readFile(page, 'utf8');
    expect(written).toContain('| all, independent | 224.0 | 220.0 | holds against main | 2.00× |');
    expect(written).toContain('refuses nothing');
  });

  test('a cancelled run starts nothing more, and refuses', async () => {
    const stopping = new AbortController();
    let started = 0;
    const { code } = await measuring(
      (_one, _environment, stop) => {
        started++;
        expect(stop).toBe(stopping.signal);
        stopping.abort(new Error('stopped by SIGTERM'));
        return Promise.resolve(137);
      },
      { main: mainSource, stop: stopping.signal },
    );
    expect(code).toBe(1);
    expect(started).toBe(1);
  });
});

describe('against the line alone (D-227)', () => {
  test('is what a run without main is held to, and one whose main measures another fixture or lacks the module', async () => {
    const other = join(owned, 'other-fixture');
    await mkdir(join(other, dirname(SUITE)), { recursive: true });
    const none = join(owned, 'no-fixture');
    const alone = join(owned, 'no-module');
    await mkdir(join(alone, dirname(SUITE)), { recursive: true });
    await writeFile(join(alone, SUITE), readFileSync(join(REPOSITORY, SUITE)));
    await writeFile(join(other, SUITE), '// another fixture');
    const heldTo = async (source: string | undefined): Promise<Record<string, string>> => {
      const { kept } = await measuring(
        async ({ identity: given, receipt: path }) => {
          await writeFile(path, JSON.stringify(receipt(given, 120)));
          return 0;
        },
        { main: source },
      );
      return Object.fromEntries(kept.map(({ modules, against }) => [modules, against]));
    };
    const cells = measurementCells().map((cell) => cell.setting ?? 'all');
    const each = (against: string): Record<string, string> =>
      Object.fromEntries(cells.map((cell) => [cell, against]));
    expect(await heldTo(undefined)).toEqual(each('line'));
    expect(await heldTo(none)).toEqual(each('line'));
    expect(await heldTo(other)).toEqual(each('line'));
    // Every module is a cell main has too, whatever modules it is made of there.
    expect(await heldTo(alone)).toEqual({ ...each('line'), all: 'main' });
  });

  test('a first look past the line is measured once more, and the second decides', async () => {
    const cleared = await measuring(answering((_side, round) => (round === 0 ? 212 : 199.99)));
    expect(cleared.code).toBe(0);
    expect(sidesOf(cleared.kept)).toEqual(everyCase(['change', 'change']));
    const refused = await measuring(answering(() => 200));
    expect(refused.code).toBe(1);
    expect(sidesOf(refused.kept)).toEqual(everyCase(['change', 'change']));
    const held = await measuring(answering(() => 199.99));
    expect(held.code).toBe(0);
    expect(sidesOf(held.kept)).toEqual(everyCase(['change']));
  });
});

describe('the command', () => {
  test('without a database the local command is explicit and CI refuses before running anything', async () => {
    let ran = false;
    const run = (): Promise<number> => {
      ran = true;
      return Promise.resolve(0);
    };
    expect(await main({}, [], run)).toEqual({
      line: 'budget:workspace-cohort — DATABASE_URL is not set: the workspace cohort was NOT measured.',
      code: 0,
    });
    expect((await main({ CI: 'true' }, [], run)).code).toBe(1);
    expect(
      (await main({ CI: 'true', DATABASE_URL: 'postgres://none@127.0.0.1:1/none' }, [], run)).code,
    ).toBe(1);
    expect(await rejected(main({ PURLAY_WORKSPACE_COHORT: 'typo' }, [], run))).toBeInstanceOf(
      Error,
    );
    expect(ran).toBe(false);
  });

  test('takes main’s checkout or nothing: an option misspelt, given no folder or a folder that is none is refused', async () => {
    const listening = Bun.listen({
      hostname: '127.0.0.1',
      port: 0,
      socket: { data: () => undefined },
    });
    const environment = { DATABASE_URL: `postgres://x@127.0.0.1:${String(listening.port)}/x` };
    const asked: (string | undefined)[] = [];
    const run: Parameters<typeof main>[2] = (_environment, options) => {
      asked.push(options.main);
      return Promise.resolve(0);
    };
    try {
      await main(environment, ['--main-source', mainSource], run);
      await main(environment, [], run);
      expect(asked).toEqual([mainSource, undefined]);
      for (const args of [
        ['--main-sources', mainSource],
        ['--main-source'],
        ['--main-source', ''],
        ['--main-source', join(owned, 'nowhere')],
        ['--main-source', mainSource, 'more'],
      ])
        expect(await rejected(main(environment, args, run)), String(args)).toBeInstanceOf(Error);
      expect(asked).toHaveLength(2);
    } finally {
      listening.stop(true);
    }
  });
});

describe('the required isolated job', () => {
  const workflow = Bun.YAML.parse(readFileSync('.github/workflows/ci.yml', 'utf8')) as {
    jobs: Record<
      string,
      {
        needs: string[];
        if: string;
        'timeout-minutes': number;
        permissions: Record<string, string>;
        steps: {
          id?: string;
          name?: string;
          if?: string;
          run?: string;
          uses?: string;
          'continue-on-error'?: unknown;
          with?: Record<string, unknown>;
          env?: Record<string, string>;
        }[];
      }
    >;
  };
  const ON_MAIN = "github.event_name == 'push' && github.ref == 'refs/heads/main'";
  const job = workflow.jobs['cohort-measurements'];
  if (job === undefined) throw new Error('the workflow has no cohort job');
  const at = (what: string): number => {
    const found = job.steps.findIndex((step) =>
      `${step.id ?? ''} ${step.run ?? ''}`.includes(what),
    );
    expect(found, what).toBeGreaterThan(-1);
    return found;
  };

  test('is mapped, and is part of local verify', () => {
    expect(job.needs).toEqual(['changes', 'scope']);
    // Skipped by a light change (D-409, D-410), and by a queue entry whose pull request's run measured its very tree (D-469).
    expect(job.if).toBe(
      "needs.changes.outputs.modules == 'true' && needs.scope.outputs.light != 'true' && needs.scope.outputs.measured != 'true'",
    );
    expect(job['timeout-minutes']).toBe(10);
    expect(job.permissions).toEqual({ contents: 'read', packages: 'read' });
    // Only a checkout may fail, which is made once more then (`scripts/checkout-again.test.ts`).
    expect(
      job.steps.filter((step) => step['continue-on-error'] !== undefined).map(({ id }) => id),
    ).toEqual(['checkout', 'main-source']);
    const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as {
      scripts: Record<string, string>;
    };
    expect(pkg.scripts['verify']).toContain('&& bun run budget:workspace-cohort &&');
  });

  test('measures against the commit the change lands on, unless that one has the same inputs', () => {
    const [reference, unchanged, measured] = [
      at('ci:latency-reference'),
      at('ci:proof -- --unchanged'),
      at('budget:workspace-cohort -- --main-source .budget/main-source'),
    ];
    expect(reference).toBeLessThan(unchanged);
    expect(job.steps[unchanged]?.env).toMatchObject({
      PROOF_FAMILY: 'cohort-measurements',
      BASE_COMMIT: '${{ steps.reference.outputs.commit }}',
    });
    // Everything after the question is asked by it: a step without the condition would pay for what is not measured. But
    // for keeping the commit as passed, which a push that has the same inputs as one that passed is too. And but for what
    // follows main's checkout when it was ended: where that one was skipped, so are the two.
    const afterEnded = job.steps.filter(
      ({ if: condition }) => condition === "steps.main-source.outcome == 'failure'",
    );
    expect(afterEnded).toHaveLength(2);
    for (const step of job.steps.slice(unchanged + 1).filter((one) => !afterEnded.includes(one)))
      expect(step.if, step.name).toBe(
        step.uses?.startsWith('actions/upload-artifact@') === true
          ? "always() && steps.cohort.outcome != 'skipped'"
          : step.name?.endsWith('as the last whose push passed the cohort') === true
            ? ON_MAIN
            : "steps.unchanged.outputs.unchanged != 'true'",
      );
    expect(measured).toBeGreaterThan(unchanged);
  });

  test('a push measures against the last commit whose push passed it, so what slipped in is not the next one’s main', () => {
    const { steps } = job;
    const named = (name: string): (typeof steps)[number] => {
      const found = steps.find((step) => step.name === name);
      if (found === undefined) throw new Error(`the cohort job has no step “${name}”`);
      return found;
    };
    const restore = named('the last commit whose push passed the cohort');
    const write = named('write this commit as the last whose push passed the cohort');
    const keep = named('keep this commit as the last whose push passed the cohort');
    expect(restore.if).toBe("github.event_name == 'push'");
    expect(restore.with?.['restore-keys']).toBe('budget-cohort-passed-');
    expect(restore.with?.['key']).toBe('budget-cohort-passed-${{ github.sha }}');
    expect(keep.with).toEqual({ path: restore.with?.['path'], key: restore.with?.['key'] });
    expect(write.run).toBe('bun run ci:latency-reference -- --passed');
    expect(write.env).toEqual({
      COMMIT: '${{ github.sha }}',
      PASSED_FILE: String(restore.with?.['path']),
    });
    const reference = steps.find((step) => step.id === 'reference');
    expect(reference?.env?.['PASSED_FILE']).toBe(String(restore.with?.['path']));
    // Kept only after the comparison passed: kept before it, a regression would be the next push's main.
    const order = [restore, reference, steps[at('--main-source')], write, keep].map((step) =>
      step === undefined ? -1 : steps.indexOf(step),
    );
    expect(order).toEqual(order.toSorted((a, b) => a - b));
    expect(new Set(order).size).toBe(order.length);
    // The queue's run of the same commit stands for main's (D-472), and says that it passed as the push would have.
    const promoted = workflow.jobs['promote-latency']?.steps ?? [];
    for (const { if: own, ...step } of [write, keep]) {
      expect(own).toBe(ON_MAIN);
      expect(promoted).toContainEqual(step);
    }
  });

  test('keeps every receipt of both sides', () => {
    const kept = job.steps.find((step) => step.uses?.startsWith('actions/upload-artifact@'));
    expect(kept?.with).toMatchObject({
      path: '.budget/workspace-cohort',
      'if-no-files-found': 'error',
      'retention-days': 7,
    });
  });
});
