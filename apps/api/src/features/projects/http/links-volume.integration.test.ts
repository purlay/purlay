/**
 * Links at volume (plan G2.2, design §6.23, audit F7): a workspace at its caps, 50 000 items in ten projects of 5 000 and 100 000
 * links between them in a layered, diamond-shaped wait graph (`aLinkGraph`). A link's write walks that graph within the design's
 * line, by `(source_id, kind)`, and is refused `WAIT_GRAPH_TOO_LARGE` past the walk's bound and `LINKS_LIMIT` past the
 * workspace's hundred thousand; the dashboard counts what is blocked in the database. On a cloned database, so the world is built
 * once and thrown away. Each time is printed beside its line.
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
  WAIT_GRAPH_VISIT_MAX,
  WORK_ITEM_LINKS_PER_WORKSPACE_MAX,
  WORK_ITEMS_PER_WORKSPACE_MAX,
  type ProjectDashboard,
} from '@purlay/types';
import { composition } from '../../../composition';
import { createApp } from '../../../ingress/http/app';
import { fixedClock } from '../../../platform/clock';
import { requireWorkspaceMembership } from '../../../platform/tenancy';
import { snapshotOn } from '../../../platform/transactions';
import { NOW, testDependencies } from '../../../testing/doubles';
import {
  aLinkGraph,
  aProjectWorld,
  PROJECT_WORLDS,
  type ProjectWorld,
} from '../../../testing/projects-volume';
import { aSignedInUser, type SignedInUser } from '../../../testing/signed-in';
import { dashboardOf } from '../dashboard';
import { requireNoCycle } from '../links';
import type { ProjectsTx } from '../schema';

/** Design §6.23: a link's write with its cycle walk, no cycle, on this graph; printed beside the time, held by `budget:latency`. */
const LINK_WRITE_LINE_MS = 50;
/** A shared, loaded machine's bound: the line is the reference run's (`budget:latency`'s `linkWrite`, D-49), not this test's. */
const LINK_WRITE_BUDGET_MS = 500;
/** Generous for a shared, loaded machine, as the dashboard's own volume test; the measured time is printed beside it. */
const DASHBOARD_BUDGET_MS = 2_000;
const LAYERS = 10;
/** The clone and the world: ten worlds of 5 000 items and the graph, each one statement. */
const BUILD_HOOK_MS = 600_000;
const ORIGIN = 'https://purlay.test';
const TODAY = '2026-12-01';

let cloned: ClonedDatabase;
let worlds: ProjectWorld[];
let owner: SignedInUser;

const median = (values: readonly number[]): number =>
  values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
}, CLONE_HOOK_MS);

beforeAll(async () => {
  const first = await aProjectWorld(cloned.db, PROJECT_WORLDS.large);
  const into = { workspaceId: first.workspaceId, ownerId: first.ownerId };
  worlds = [first];
  for (let layer = 1; layer < LAYERS; layer += 1)
    worlds.push(await aProjectWorld(cloned.db, PROJECT_WORLDS.large, into));
  // One short of the cap: the write timed is the hundred thousandth.
  await aLinkGraph(cloned.db, worlds, WORK_ITEM_LINKS_PER_WORKSPACE_MAX - 1);
  owner = await aSignedInUser(cloned.db, fixedClock(NOW), 'links-volume');
  await cloned.db
    .insertInto('workspace_members')
    .values({ workspace_id: first.workspaceId, user_id: owner.userId, role: 'owner' })
    .execute();
  await sql`analyze work_items`.execute(cloned.db);
  await sql`analyze work_item_links`.execute(cloned.db);
  app = createApp(testDependencies({ database: cloned.db, clock: fixedClock(NOW), composition }));
}, BUILD_HOOK_MS);

afterAll(async () => {
  await cloned.drop();
}, DROP_HOOK_MS);

/** The application, made once: what is timed is a request's answer, not the making of the server. */
let app: ReturnType<typeof createApp>;
const call = async (
  method: string,
  path: string,
  body?: unknown,
): Promise<{ readonly status: number; readonly body: unknown }> => {
  const response = await app.handle(
    new Request(`${ORIGIN}${path}`, {
      method,
      headers: {
        cookie: owner.cookie,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  );
  const text = await response.text();
  return { status: response.status, body: text === '' ? null : (JSON.parse(text) as unknown) };
};

const workspacePath = (): string => `/api/workspaces/${worlds[0]?.workspaceId ?? ''}`;

/** The id of a layer's item by its number in its project. */
const itemOf = async (layer: number, number: number): Promise<string> =>
  (
    await cloned.db
      .selectFrom('work_items')
      .select('id')
      .where('project_id', '=', worlds[layer]?.projectId ?? '')
      .where('number', '=', number)
      .executeTakeFirstOrThrow()
  ).id;

/** How many items the wait graph reaches from `start`, counted on its own by the database, past the bound or not. */
const reachOf = async (start: string): Promise<number> => {
  const { rows } = await sql<{ count: string }>`
    with recursive reach(id) as (
      select ${start}::uuid
      union
      select next.id from reach
      cross join lateral (
        select parent_id as id from work_items where id = reach.id and parent_id is not null
        union all
        select target_id from work_item_links where source_id = reach.id and kind = 'blocks'
      ) as next
    )
    select count(*)::text as count from reach`.execute(cloned.db);
  return Number(rows[0]?.count);
};

/**
 * The plans of every statement `work` asks of the database, each explained as a generic plan (its parameters unknown), so a
 * test reads which index each takes without the module exposing its statements.
 */
const plansOf = async (work: (transaction: ProjectsTx) => Promise<unknown>): Promise<string[]> => {
  const statements: { sql: string }[] = [];
  await cloned.db.transaction().execute(async (transaction) => {
    const executor = transaction.getExecutor();
    const watched = transaction.withPlugin({
      transformQuery: (args) => {
        statements.push(executor.compileQuery(args.node, args.queryId));
        return args.node;
      },
      transformResult: (args) => Promise.resolve(args.result),
    });
    await work(watched).catch(() => undefined);
  });
  const plans: string[] = [];
  for (const statement of statements) {
    const { rows } = await sql<{ 'QUERY PLAN': string }>`explain (generic_plan) ${sql.raw(
      statement.sql,
    )}`.execute(cloned.db);
    plans.push(rows.map((row) => row['QUERY PLAN']).join('\n'));
  }
  return plans;
};

describe('integration: links at volume (plan G2.2, design §6.23)', () => {
  test('the world is the caps: 50 000 items, one link short of 100 000, every link forward between layers', async () => {
    const { rows } = await sql<{ items: string; links: string; backward: string }>`
      select (select count(*) from work_items where workspace_id = ${worlds[0]?.workspaceId})::text as items,
             (select count(*) from work_item_links where workspace_id = ${worlds[0]?.workspaceId})::text as links,
             (select count(*) from work_item_links link
                join work_items source on source.id = link.source_id
                join work_items target on target.id = link.target_id
               where array_position(${worlds.map((world) => world.projectId)}::uuid[], target.project_id)
                  <> array_position(${worlds.map((world) => world.projectId)}::uuid[], source.project_id) + 1
             )::text as backward`.execute(cloned.db);
    expect(rows[0]).toEqual({
      items: String(WORK_ITEMS_PER_WORKSPACE_MAX),
      links: String(WORK_ITEM_LINKS_PER_WORKSPACE_MAX - 1),
      backward: '0',
    });
  });

  test('a link with no cycle is written in time, its walk by (source_id, kind)', async () => {
    // From the first layer to the fifth: the walk reads the fifth layer onwards, thousands of items, under the bound.
    const from = await itemOf(0, 4_000);
    const to = await itemOf(4, 4_000);
    const reach = await reachOf(to);
    expect(reach).toBeGreaterThan(1_000);
    expect(reach).toBeLessThanOrEqual(WAIT_GRAPH_VISIT_MAX);
    const times: number[] = [];
    for (let run = 0; run < 7; run += 1) {
      const started = performance.now();
      const made = await call('POST', `${workspacePath()}/work-items/${from}/links`, {
        kind: 'blocks',
        otherId: to,
      });
      times.push(performance.now() - started);
      expect(made.status).toBe(201);
      await cloned.db
        .deleteFrom('work_item_links')
        .where('source_id', '=', from)
        .where('target_id', '=', to)
        .execute();
    }
    const plans = await plansOf((transaction) => requireNoCycle(transaction, from, to));
    const walk = plans.find((plan) => plan.includes('Recursive Union'));
    process.stdout.write(
      `link write on ${String(WORK_ITEMS_PER_WORKSPACE_MAX)} items and ${String(WORK_ITEM_LINKS_PER_WORKSPACE_MAX - 1)} links: walk of ${String(reach)} items, median ${median(times).toFixed(1)} ms (max ${Math.max(...times).toFixed(1)}), line ${String(LINK_WRITE_LINE_MS)} ms\n`,
    );
    expect(walk).toContain('idx_work_item_links_source');
    expect(median(times)).toBeLessThan(LINK_WRITE_BUDGET_MS);
  }, 120_000);

  test('the hundred thousandth link is made, and the next is LINKS_LIMIT', async () => {
    const from = await itemOf(0, 4_000);
    const to = await itemOf(4, 4_000);
    // The hundred thousandth link is made; the next is past the workspace's cap.
    expect(
      (
        await call('POST', `${workspacePath()}/work-items/${from}/links`, {
          kind: 'blocks',
          otherId: to,
        })
      ).status,
    ).toBe(201);
    const refused = await call(
      'POST',
      `${workspacePath()}/work-items/${await itemOf(0, 4_001)}/links`,
      {
        kind: 'relates',
        otherId: await itemOf(9, 4_001),
      },
    );
    expect([refused.status, (refused.body as { error: { code: string } }).error.code]).toEqual([
      409,
      'LINKS_LIMIT',
    ]);
    await cloned.db
      .deleteFrom('work_item_links')
      .where('source_id', '=', from)
      .where('target_id', '=', to)
      .execute();
  }, 120_000);

  test('a walk past the bound is refused WAIT_GRAPH_TOO_LARGE, and nothing is written', async () => {
    // Into the first layer, from an item of another stage of it: the walk reads every layer and passes the bound first.
    const to = await itemOf(0, 9);
    const from = await itemOf(0, 4_990);
    expect(await reachOf(to)).toBeGreaterThan(WAIT_GRAPH_VISIT_MAX);
    const started = performance.now();
    const refused = await call('POST', `${workspacePath()}/work-items/${from}/links`, {
      kind: 'blocks',
      otherId: to,
    });
    const took = performance.now() - started;
    process.stdout.write(`a walk past the bound refused in ${took.toFixed(1)} ms\n`);
    expect([refused.status, (refused.body as { error: { code: string } }).error.code]).toEqual([
      409,
      'WAIT_GRAPH_TOO_LARGE',
    ]);
    const { rows } = await sql<{ links: string }>`
      select count(*)::text as links from work_item_links where workspace_id = ${worlds[0]?.workspaceId}`.execute(
      cloned.db,
    );
    expect(rows[0]?.links).toBe(String(WORK_ITEM_LINKS_PER_WORKSPACE_MAX - 1));
  }, 120_000);

  test('the dashboard counts every project’s blocked tasks in the database, as a count of its own says, within budget', async () => {
    const context = await requireWorkspaceMembership(
      cloned.db,
      owner.userId,
      worlds[0]?.workspaceId ?? '',
    );
    const times: number[] = [];
    let answer: ProjectDashboard | undefined;
    for (let run = 0; run < 5; run += 1) {
      const started = performance.now();
      answer = await snapshotOn(cloned.db)((tx) =>
        dashboardOf(tx, context, TODAY, 'Europe/Istanbul'),
      );
      times.push(performance.now() - started);
    }
    const { rows } = await sql<{ project_id: string; count: string }>`
      select item.project_id, count(*)::text as count
      from work_items item join project_types type on type.id = item.type_id
      where item.workspace_id = ${worlds[0]?.workspaceId} and item.state = 'open' and not type.contains
        and exists (select 1 from work_item_links link join work_items blocker on blocker.id = link.source_id
                    where link.target_id = item.id and link.kind = 'blocks' and blocker.state = 'open')
      group by item.project_id`.execute(cloned.db);
    const counted = new Map(rows.map((row) => [row.project_id, Number(row.count)]));
    expect(
      new Map(answer?.projects.map((project) => [project.projectId, project.blocked?.count ?? 0])),
    ).toEqual(new Map(worlds.map((world) => [world.projectId, counted.get(world.projectId) ?? 0])));
    // The first layer blocks and is blocked by nothing; the others each hold blocked tasks.
    expect(counted.get(worlds[0]?.projectId ?? '')).toBeUndefined();
    expect(counted.size).toBe(LAYERS - 1);
    const plans = await plansOf((transaction) =>
      dashboardOf(transaction, context, TODAY, 'Europe/Istanbul'),
    );
    const blocked = plans.find(
      (plan) => plan.includes('WindowAgg') && plan.includes('work_item_links'),
    );
    process.stdout.write(
      `dashboard with ${String(WORK_ITEM_LINKS_PER_WORKSPACE_MAX - 1)} links: median ${median(times).toFixed(0)} ms (max ${Math.max(...times).toFixed(0)}); the blocked count's plan:\n${blocked ?? '(none)'}\n`,
    );
    expect(blocked).toBeDefined();
    expect(median(times)).toBeLessThan(DASHBOARD_BUDGET_MS);
  }, 120_000);
});
