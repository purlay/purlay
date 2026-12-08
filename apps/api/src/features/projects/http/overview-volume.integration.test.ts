/**
 * The overview at volume (plan G5.2, design §6.23): a workspace of 500 projects and 50 000 items, ten at the 5 000-item cap with
 * their stages and the rest small, a third of those with a stage; estimates on a third of the sub-tasks; and blocked chains
 * across ten projects, longer than the five steps a chain is followed through, some of their blockers late. Both depths answer in
 * the statements a workspace of one project takes, every row's health is the same at both, and each statement's plan is printed
 * with its time (`EXPLAIN ANALYZE`), the budget of §6.23 beside it. The budget itself is held by `budget:latency` on its
 * reference run (`HOT_PATHS.projects`); here a generous bound only catches a statement gone quadratic.
 *
 * On a cloned database, so the world is built once and thrown away.
 *
 * @needs-modules projects
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  cloneIntegrationDatabase,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  sql,
  type ClonedDatabase,
} from '@purlay/db';
import {
  BLOCKER_CHAIN_MAX,
  PROJECTS_PER_WORKSPACE_MAX,
  WORK_ITEM_LINKS_PER_WORKSPACE_MAX,
} from '@purlay/types';
import { requireWorkspaceMembership } from '../../../platform/tenancy';
import { snapshotOn } from '../../../platform/transactions';
import { aProjectWorld, PROJECT_WORLDS } from '../../../testing/projects-volume';
import { overviewOf, type OverviewDepth } from '../overview';

let cloned: ClonedDatabase;

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
}, CLONE_HOOK_MS);

afterAll(async () => {
  await cloned.drop();
}, DROP_HOOK_MS);

const TODAY = '2026-12-01';
/** Generous for a shared, loaded machine (§6.23 says 150 ms and 250 ms on the reference run); the times are printed beside it. */
const BOUND_MS = 2_000;
const LARGE = 10;
/** Small projects with a stage: a third of the 490. */
const STAGED_SMALL = 163;

/** A statement's parameter written into its text, for `EXPLAIN`: the values these statements bind are ids, numbers, flags and lists. */
const literal = (value: unknown): string => {
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return `'{${value.map(String).join(',')}}'`;
  return `'${String(value).replace(/'/g, "''")}'`;
};

const median = (values: readonly number[]): number =>
  values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;

describe('integration: the overview at volume, with blocked chains and estimates', () => {
  test('500 projects and 50 000 items: both depths in a fixed number of statements, the same health, each statement’s plan read', async () => {
    const first = await aProjectWorld(cloned.db, PROJECT_WORLDS.large);
    const into = { workspaceId: first.workspaceId, ownerId: first.ownerId };
    for (let index = 1; index < LARGE; index += 1)
      await aProjectWorld(cloned.db, PROJECT_WORLDS.large, into);
    for (let index = 0; index < STAGED_SMALL; index += 1)
      await aProjectWorld(cloned.db, { stages: 1, tasks: 2, subTasks: 0 }, into);
    await sql`
      insert into projects (id, workspace_id, name, key)
      select gen_random_uuid(), ${first.workspaceId}, 'Küçük proje ' || n, 'S' || n
      from generate_series(1, ${PROJECTS_PER_WORKSPACE_MAX - LARGE - STAGED_SMALL}) as n`.execute(
      cloned.db,
    );
    const workspaceId = first.workspaceId;
    // Due dates over six weeks from today, the stages after them; estimates on a third of the sub-tasks.
    await sql`
      update work_items set due_on = ${TODAY}::date + case when depth = 1 then 60 else abs(hashtext(id::text)) % 42 end
      where workspace_id = ${workspaceId} and state = 'open'`.execute(cloned.db);
    await sql`
      update work_items set estimate_minutes = 60 * (1 + abs(hashtext(id::text)) % 8)
      where workspace_id = ${workspaceId} and depth = 3 and abs(hashtext(id::text)) % 3 = 0`.execute(
      cloned.db,
    );
    // Chains across the ten large projects: the sub-task numbered n of one blocks the sub-task numbered n of the next, every
    // 97th number, so a chain is nine links long and the walk stops at its bound.
    await sql`
      with placed as (
        select item.id, item.number, dense_rank() over (order by item.project_id) as layer
        from work_items as item
        join projects on projects.id = item.project_id
        where item.workspace_id = ${workspaceId} and item.depth = 3 and item.number % 97 = 0
          and projects.last_item_number = 5000
      )
      insert into work_item_links (id, workspace_id, kind, source_id, target_id)
      select gen_random_uuid(), ${workspaceId}, 'blocks', source.id, target.id
      from placed as source join placed as target on target.layer = source.layer + 1 and target.number = source.number`.execute(
      cloned.db,
    );
    // And the workspace's links to their cap (`WORK_ITEM_LINKS_PER_WORKSPACE_MAX`), as the link-write budget's graph has them: a
    // layered, diamond-shaped wait graph across the ten large projects, each item blocking two or three of the next project's.
    await sql`
      with placed as (
        select item.id, item.number - 1 as at, dense_rank() over (order by item.project_id) as layer
        from work_items as item
        join projects on projects.id = item.project_id
        where item.workspace_id = ${workspaceId} and projects.last_item_number = 5000
      ), edges as (
        select source.id as source_id, target.id as target_id, j, source.at, source.layer
        from placed as source cross join generate_series(0, 2) as j
        join placed as target on target.layer = source.layer + 1 and target.at = (source.at * 7 + j * 1237) % 5000
      )
      insert into work_item_links (id, workspace_id, kind, source_id, target_id)
      select gen_random_uuid(), ${workspaceId}, 'blocks', source_id, target_id
      from edges order by j, at, layer
      limit ${WORK_ITEM_LINKS_PER_WORKSPACE_MAX} - (select count(*) from work_item_links where workspace_id = ${workspaceId})
      on conflict do nothing`.execute(cloned.db);
    // The chains' items in every other large project are five days late: those projects have an overdue item of their own, and
    // the ones they block wait on a late item of another project.
    await sql`
      update work_items as item set due_on = ${TODAY}::date - 5
      from (
        select id, dense_rank() over (order by project_id) as layer from work_items
        where number % 97 = 0 and depth = 3 and workspace_id = ${workspaceId}
          and project_id in (select id from projects where last_item_number = 5000)
      ) as placed
      where item.id = placed.id and placed.layer % 2 = 1`.execute(cloned.db);
    await sql`analyze work_items`.execute(cloned.db);
    await sql`analyze work_item_links`.execute(cloned.db);
    await sql`analyze projects`.execute(cloned.db);
    const { rows } = await sql<{ items: string; projects: string; links: string }>`
      select (select count(*) from work_items where workspace_id = ${workspaceId})::text as items,
             (select count(*) from projects where workspace_id = ${workspaceId})::text as projects,
             (select count(*) from work_item_links where workspace_id = ${workspaceId})::text as links`.execute(
      cloned.db,
    );
    expect(Number(rows[0]?.items)).toBeGreaterThanOrEqual(50_000);
    expect(Number(rows[0]?.projects)).toBe(PROJECTS_PER_WORKSPACE_MAX);
    expect(Number(rows[0]?.links)).toBeGreaterThan(WORK_ITEM_LINKS_PER_WORKSPACE_MAX - 100);

    const context = await requireWorkspaceMembership(cloned.db, first.ownerId, workspaceId);
    // Every statement each depth sends, as compiled, to be explained one by one below.
    const statementsOf = async (
      depth: OverviewDepth,
    ): Promise<{ sql: string; parameters: readonly unknown[] }[]> => {
      const compiled: { sql: string; parameters: readonly unknown[] }[] = [];
      await snapshotOn(cloned.db)(async (tx) => {
        const recording = tx.withPlugin({
          transformQuery: (args) => {
            compiled.push(tx.getExecutor().compileQuery(args.node, args.queryId));
            return args.node;
          },
          transformResult: (args) => Promise.resolve(args.result),
        });
        await overviewOf(recording, context, TODAY, depth);
      });
      return compiled;
    };
    const times: Record<OverviewDepth, number[]> = { health: [], cause: [] };
    for (let run = 0; run < 5; run += 1) {
      for (const depth of ['health', 'cause'] as const) {
        const start = performance.now();
        await snapshotOn(cloned.db)((tx) => overviewOf(tx, context, TODAY, depth));
        times[depth].push(performance.now() - start);
      }
    }
    const shallow = await snapshotOn(cloned.db)((tx) => overviewOf(tx, context, TODAY, 'health'));
    const deep = await snapshotOn(cloned.db)((tx) => overviewOf(tx, context, TODAY, 'cause'));
    // `toEqual` passes over a field that is undefined: the rows less their cause.
    expect(deep.rows.map((row) => ({ ...row, cause: undefined }))).toEqual(
      shallow.rows.map((row) => ({ ...row, cause: undefined })),
    );
    const reasons = new Set(shallow.rows.map((row) => row.reason?.code ?? null));
    expect(reasons.has('blocked_by_late')).toBe(true);
    // No chain is longer than its bound.
    for (const row of deep.rows)
      if (row.cause) expect(row.cause.via).toBeLessThan(BLOCKER_CHAIN_MAX);
    expect(deep.rows.some((row) => (row.cause?.via ?? 0) === BLOCKER_CHAIN_MAX - 1)).toBe(true);

    for (const depth of ['health', 'cause'] as const) {
      const statements = await statementsOf(depth);
      // The ten of the first depth (and the chains: the items chosen and a statement a step), with the leads' names.
      expect(statements).toHaveLength(depth === 'health' ? 11 : 12 + BLOCKER_CHAIN_MAX);
      const lines: string[] = [];
      for (const statement of statements) {
        const plan = await sql<{ 'QUERY PLAN': unknown }>`explain (analyze, format json) ${sql.raw(
          statement.sql.replace(/\$(\d+)/g, (_, n: string) =>
            literal(statement.parameters[Number(n) - 1]),
          ),
        )}`.execute(cloned.db);
        const [root] = plan.rows[0]?.['QUERY PLAN'] as [{ 'Execution Time': number }];
        lines.push(
          `  ${root['Execution Time'].toFixed(1)} ms  ${statement.sql.slice(0, 90).replace(/\s+/g, ' ')}`,
        );
      }
      process.stdout.write(
        `overview at volume, ${depth}: median ${median(times[depth]).toFixed(0)} ms (design §6.23: ${String(depth === 'health' ? 150 : 250)} ms)\n${lines.join('\n')}\n`,
      );
      expect(median(times[depth])).toBeLessThan(BOUND_MS);
    }
  }, 900_000);
});
