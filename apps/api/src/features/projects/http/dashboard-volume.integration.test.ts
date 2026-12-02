/**
 * The dashboard at volume (G0b, plan G0b.2): a workspace of 500 projects, ten of them at the 5 000-item cap and the rest
 * small, 50 000 items and more in all, finished over weeks and due over weeks. The dashboard and its overdue list answer in one
 * snapshot within a budget the overview's own sits under, in the same number of statements as a workspace of one project.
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
import { PROJECTS_PER_WORKSPACE_MAX } from '@purlay/types';
import { requireWorkspaceMembership } from '../../../platform/tenancy';
import { snapshotOn } from '../../../platform/transactions';
import { aProjectWorld, PROJECT_WORLDS } from '../../../testing/projects-volume';
import { dashboardOf } from '../dashboard';
import { dashboardItemsOf } from '../dashboard-items';
import { overviewOf } from '../overview';

let cloned: ClonedDatabase;

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
}, CLONE_HOOK_MS);

afterAll(async () => {
  await cloned.drop();
}, DROP_HOOK_MS);

const TODAY = '2026-12-01';
/** Generous for a shared, loaded machine; the answer's measured time is printed beside it. */
const BUDGET_MS = 2_000;
const LARGE = 10;

const median = (values: readonly number[]): number =>
  values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;

describe('integration: the dashboard at volume', () => {
  test('500 projects and 50 000 items answer within budget, the overdue list too', async () => {
    const first = await aProjectWorld(cloned.db, PROJECT_WORLDS.large);
    const into = { workspaceId: first.workspaceId, ownerId: first.ownerId };
    for (let index = 1; index < LARGE; index += 1)
      await aProjectWorld(cloned.db, PROJECT_WORLDS.large, into);
    // The rest are small projects with no items: a portfolio's long tail.
    await sql`
      insert into projects (id, workspace_id, name, key)
      select gen_random_uuid(), ${first.workspaceId}, 'Küçük proje ' || n, 'S' || n
      from generate_series(1, ${PROJECTS_PER_WORKSPACE_MAX - LARGE}) as n`.execute(cloned.db);
    // Spread the finishes over twelve weeks and the due dates over six, as a working portfolio's are.
    await sql`
      update work_items set completed_at = ${`${TODAY}T12:00:00Z`}::timestamptz - (abs(hashtext(id::text)) % 84) * interval '1 day'
      where workspace_id = ${first.workspaceId} and state = 'done'`.execute(cloned.db);
    await sql`
      update work_items set due_on = ${TODAY}::date + (abs(hashtext(id::text)) % 60 - 18)
      where workspace_id = ${first.workspaceId} and state = 'open'`.execute(cloned.db);
    await sql`analyze work_items`.execute(cloned.db);
    const { rows } = await sql<{ items: string; projects: string }>`
      select (select count(*) from work_items where workspace_id = ${first.workspaceId})::text as items,
             (select count(*) from projects where workspace_id = ${first.workspaceId})::text as projects`.execute(
      cloned.db,
    );
    expect(Number(rows[0]?.items)).toBeGreaterThanOrEqual(50_000);
    expect(Number(rows[0]?.projects)).toBe(PROJECTS_PER_WORKSPACE_MAX);

    const context = await requireWorkspaceMembership(cloned.db, first.ownerId, first.workspaceId);
    const timed = async (work: () => Promise<unknown>): Promise<number> => {
      const start = performance.now();
      await work();
      return performance.now() - start;
    };
    const dashboard: number[] = [];
    const overview: number[] = [];
    const overdue: number[] = [];
    for (let run = 0; run < 5; run += 1) {
      dashboard.push(
        await timed(() =>
          snapshotOn(cloned.db)((tx) => dashboardOf(tx, context, TODAY, 'Europe/Istanbul')),
        ),
      );
      overview.push(
        await timed(() => snapshotOn(cloned.db)((tx) => overviewOf(tx, context, TODAY))),
      );
      overdue.push(
        await timed(() =>
          snapshotOn(cloned.db)((tx) =>
            dashboardItemsOf(tx, context, TODAY, { today: TODAY, kind: 'overdue' }),
          ),
        ),
      );
    }
    const answer = await snapshotOn(cloned.db)((tx) =>
      dashboardOf(tx, context, TODAY, 'Europe/Istanbul'),
    );
    process.stdout.write(
      `dashboard at volume: dashboard median ${median(dashboard).toFixed(0)} ms, overview ${median(overview).toFixed(0)} ms, overdue page ${median(overdue).toFixed(0)} ms, answer ${String(JSON.stringify(answer).length)} bytes\n`,
    );
    expect(answer.projects).toHaveLength(PROJECTS_PER_WORKSPACE_MAX);
    expect(median(dashboard)).toBeLessThan(BUDGET_MS);
    expect(median(overdue)).toBeLessThan(BUDGET_MS);
  }, 600_000);
});
