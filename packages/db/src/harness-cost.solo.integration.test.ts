/**
 * The cost of the clones, held to a budget: a hook has five seconds, and the
 * runner's "a beforeEach/afterEach hook timed out" was a hook that needed more.
 *
 * Measured, so the numbers can be argued with. On a laptop a template is built from
 * nothing in about 0.12 s, a clone made in 0.03 s and dropped in 0.01 s. On a disk
 * throttled to 8 MB/s (a container run with `--device-write-bps`) they are 3.3 s,
 * 0.5 s and up to 1.3 s — and that is the kind of disk where the hooks failed. The
 * budgets are half a hook for the template (built once per process, in the preload,
 * and here from nothing in a database of its own, so the test does not time a
 * template that already exists) and a fifth of one for a clone and for a drop. A
 * test that crosses them is saying that the next file's `beforeAll` is about to
 * time out.
 *
 * A file of its own, named `*.solo.integration.test.ts`, so that `test:all` and `modules:suites` run it alone, before
 * the two-at-a-time pool (`SOLO_SUITE`, `scripts/test-area.ts`): on CI the same build took 2.5–3.6 s beside a 30 s
 * volume test in the other worker, against 1.7–2.3 s quiet. The budgets are the harness's, not the neighbour's.
 */
import { describe, expect, test } from 'bun:test';
import { sql } from 'kysely';
import {
  buildIntegrationTemplate,
  cloneIntegrationDatabase,
  CLONE_HOOK_MS,
  dropDatabases,
} from './testing';

describe('integration harness cost', () => {
  const TEMPLATE_BUDGET_MS = 2_500;
  const CLONE_BUDGET_MS = 1_000;
  const DROP_BUDGET_MS = 1_000;

  const timed = async <T>(work: () => Promise<T>): Promise<{ result: T; ms: number }> => {
    const started = performance.now();
    const result = await work();
    return { result, ms: performance.now() - started };
  };

  /**
   * A stall on a shared runner only adds to a measurement, so the lowest of several is what the work costs (the
   * budgets of `scripts/budget-latency.ts` are judged the same way, D-267). The second and third are taken only when
   * the first is over its budget: a quiet run pays for one, and a slow machine is not taken for a slow harness.
   */
  const floorOf = async (budget: number, measure: () => Promise<number>): Promise<number> => {
    let lowest = Number.POSITIVE_INFINITY;
    for (let trial = 0; trial < 3 && lowest >= budget; trial += 1) {
      lowest = Math.min(lowest, await measure());
    }
    return lowest;
  };

  test(
    'a template is built from nothing, then cloned and dropped, inside the hook budget',
    async () => {
      const building = await floorOf(TEMPLATE_BUDGET_MS, async () => {
        const scratch = `purlay_budget_${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`;
        try {
          return (await timed(async () => await buildIntegrationTemplate(scratch))).ms;
        } finally {
          await dropDatabases([scratch]);
        }
      });

      let applied = 0;
      let cloning = Number.POSITIVE_INFINITY;
      let dropping = Number.POSITIVE_INFINITY;
      for (
        let trial = 0;
        trial < 3 && (cloning >= CLONE_BUDGET_MS || dropping >= DROP_BUDGET_MS);
        trial += 1
      ) {
        const cloned = await timed(async () => await cloneIntegrationDatabase());
        // The control: what was timed has the whole schema in it, so it is not quick for being empty.
        const migrations = await sql<{
          n: string;
        }>`select count(*) as n from kysely_migration`.execute(cloned.result.db);
        applied = Number(migrations.rows[0]?.n);
        const dropped = await timed(async () => {
          await cloned.result.drop();
        });
        cloning = Math.min(cloning, cloned.ms);
        dropping = Math.min(dropping, dropped.ms);
      }
      expect(applied).toBeGreaterThan(1);

      expect(building).toBeLessThan(TEMPLATE_BUDGET_MS);
      expect(cloning).toBeLessThan(CLONE_BUDGET_MS);
      expect(dropping).toBeLessThan(DROP_BUDGET_MS);
      // Up to three existing measurement trials and their cleanup must finish before the test's timer (see #1420).
    },
    CLONE_HOOK_MS,
  );
});
