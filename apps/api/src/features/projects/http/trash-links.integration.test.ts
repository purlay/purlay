/**
 * The links of a restore over a large wait graph (D-508, `trash-links.ts`): a workspace at its fifty thousand items with ninety
 * thousand links among them, and a stage of six hundred and twenty-five items put back into it. What a restore may do is bounded in
 * statements, which grow with neither the links nor the items, and never on the clock; the work on the graph itself is bounded where
 * it is done (`wait-cycles.test.ts`).
 *
 * On a cloned database: rows that are committed and analysed, as a workspace's are, give the planner the statistics it has there;
 * and a refusal is taken back by its transaction's end, which a rolled-back test has none of (D-46).
 *
 * @needs-modules projects
 */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test';
import {
  CLONE_HOOK_MS,
  cloneIntegrationDatabase,
  DROP_HOOK_MS,
  sql,
  type ClonedDatabase,
  type Executor,
  type RawBuilder,
} from '@purlay/db';
import type { WorkItem } from '@purlay/types';
import {
  aWorld,
  anItem,
  code,
  deleted,
  restore,
  restored,
  statusId,
  typeId,
  type World,
} from '../../../testing/trash-world';

/** A hundred and forty thousand rows are written first. */
setDefaultTimeout(60_000);

let cloned: ClonedDatabase;
beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
}, CLONE_HOOK_MS);
afterAll(async () => {
  await cloned.drop();
}, DROP_HOOK_MS);

/** The statements a restore of any size may ask, its audit line and the project's health among them. */
const STATEMENTS_MAX = 60;

/** The database, each statement written through it counted. */
const counting = (): { readonly db: Executor; readonly statements: () => number } => {
  let statements = 0;
  const db = cloned.db.withPlugin({
    // A nested expression is transformed too; only a result is a statement.
    transformQuery: ({ node }) => node,
    transformResult: ({ result }) => {
      statements += 1;
      return Promise.resolve(result);
    },
  });
  return { db, statements: () => statements };
};

/** A workspace's items by group and number, so a link names its ends by them: `outside` is in no project, `task` in the stage. */
type End = RawBuilder<string>;
interface Graph {
  readonly outside: (number: string) => End;
  readonly task: (number: string) => End;
  readonly blocks: (count: number, from: End, to: End) => Promise<void>;
  readonly links: () => Promise<number>;
}

let groups = 0;
const aGroup = (): ((number: string) => End) => {
  groups += 1;
  const group = groups.toString(16).padStart(8, '0');
  return (number): End =>
    sql<string>`(${sql.lit(`${group}-0000-4000-8000-`)} || lpad(to_hex(${sql.raw(number)}), 12, '0'))::uuid`;
};

/** `items` of them in no project, `tasks` of them in `stage`; the numbers of a link's ends are written over `n`. */
const aGraph = async (world: World, items: number, stage?: WorkItem, tasks = 0): Promise<Graph> => {
  const [outside, task] = [aGroup(), aGroup()];
  await sql`
    insert into work_items (id, workspace_id, title)
    select ${outside('n')}, ${world.workspaceId}::uuid, 'Dolgu ' || n
      from generate_series(1, ${items}::int) as n`.execute(world.db);
  if (stage !== undefined)
    await sql`
      insert into work_items (id, workspace_id, title, project_id, type_id, status_id, number, rank, parent_id, parent_depth, depth)
      select ${task('n')}, ${world.workspaceId}::uuid, 'Görev ' || n, ${world.project.id}::uuid,
             ${typeId(world.project, false)}::uuid, ${statusId(world.project, 'open')}::uuid,
             1000 + n, 'a1', ${stage.id}::uuid, 1, 2
        from generate_series(1, ${tasks}::int) as n`.execute(world.db);
  await sql`analyze work_items`.execute(world.db);
  return {
    outside,
    task,
    blocks: async (count, from, to): Promise<void> => {
      await sql`
        insert into work_item_links (id, workspace_id, source_id, target_id, kind)
        select gen_random_uuid(), ${world.workspaceId}::uuid, ${from}, ${to}, 'blocks'
          from generate_series(1, ${count}::int) as n`.execute(world.db);
      await sql`analyze work_item_links`.execute(world.db);
    },
    links: async (): Promise<number> =>
      Number(
        (
          await world.db
            .selectFrom('work_item_links')
            .select((builder) => builder.fn.countAll<string>().as('count'))
            .where('workspace_id', '=', world.workspaceId)
            .executeTakeFirstOrThrow()
        ).count,
      ),
  };
};

const aStage = async (world: World): Promise<WorkItem> =>
  await anItem(world, 'Aşama', { typeId: typeId(world.project, true) }, 'lena');

describe('integration: a restore into a large wait graph', () => {
  test('a stage of 625 items comes back among 50,000 items and 90,000 links with none of them dropped, in a bounded number of statements; and with one circle, that link alone goes', async () => {
    const { db, statements } = counting();
    const world = await aWorld(db);
    const stage = await aStage(world);
    const { outside, task, blocks, links } = await aGraph(world, 49_375, stage, 624);
    // A chain of the first forty thousand, and shortcuts along it: what a walk from its start reads is past any bound.
    await blocks(39_999, outside('n'), outside('n + 1'));
    await blocks(39_000, outside('n'), outside('n + 7'));
    // The stage's tasks lead into the chain's start, and wait on some nine thousand items nothing leads to.
    await blocks(624, task('n'), outside('n'));
    await blocks(9_360, outside('40001 + n'), task('1 + n % 624'));
    const all = await links();
    expect(all).toBe(88_983);

    const deletionId = await deleted(world, stage);
    const before = statements();
    expect(await restored(world, deletionId)).toMatchObject({ restored: 625, linksDropped: 0 });
    expect(statements() - before).toBeLessThan(STATEMENTS_MAX);
    expect(statements() - before).toBeGreaterThan(10);
    expect(await links()).toBe(all);

    // While it is away, the end of the chain comes to block one of its tasks: a circle through the whole graph.
    const again = await deleted(world, stage);
    await blocks(1, outside('40000'), task('5'));
    const beforeAgain = statements();
    expect(await restored(world, again)).toMatchObject({ restored: 625, linksDropped: 1 });
    expect(statements() - beforeAgain).toBeLessThan(STATEMENTS_MAX);
    expect(await links()).toBe(all);
  });

  test('an item that blocks forty-five others, more than one walk may read behind them, comes back with every link', async () => {
    const world = await aWorld(cloned.db);
    const item = await anItem(world, 'Bekleten');
    const { outside, blocks, links } = await aGraph(world, 30_000);
    const itself = sql<string>`${item.id}::uuid`;
    await blocks(29_998, outside('n + 1'), outside('n + 2'));
    await blocks(45, itself, outside('n + 1'));
    await blocks(1, outside('1'), itself);
    const all = await links();
    expect(await restored(world, await deleted(world, item))).toMatchObject({ linksDropped: 0 });
    expect(await links()).toBe(all);
  });

  test('a graph too tangled to judge refuses the restore in words, and changes nothing', async () => {
    const world = await aWorld(cloned.db);
    const stage = await aStage(world);
    const { outside, task, blocks, links } = await aGraph(world, 8_000, stage, 624);
    // Each of its tasks is on a circle of its own through one long chain, so each link is found on a look of its own.
    await blocks(7_999, outside('n'), outside('n + 1'));
    await blocks(624, task('n'), outside('1'));
    const deletionId = await deleted(world, stage);
    await blocks(624, outside('8000'), task('n'));
    const all = await links();
    expect(code(await restore(world, deletionId))).toEqual([409, 'WAIT_GRAPH_TOO_LARGE']);
    expect(await links()).toBe(all);
    expect(
      (await world.call('oz', 'GET', `/projects/${world.project.id}/trash`)).body,
    ).toMatchObject({ data: [{ deletionId, subItems: 624 }] });
  });
});

/** Ends a test's transaction with nothing of it kept. */
class TakenBack extends Error {}

describe('integration: a delete while the statistics say there are no items', () => {
  // A vacuum beside a large write that is not committed yet writes "no rows" down, and to a planner that believes it a walk of
  // every item costs nothing: the delete has to start from the few links of what it deletes, whatever the items are said to be.
  test('reads the items a bounded number of times, not once for each of them', async () => {
    // As many as a workspace may hold: under some ten thousand the wrong plan still walks them once.
    const ITEMS = 50_000;
    const READS_OF_EACH_MAX = 100;
    const write = async (inside: (db: Executor) => Promise<void>): Promise<void> => {
      await cloned.db
        .transaction()
        .execute(async (transaction) => {
          await inside(transaction);
          throw new TakenBack();
        })
        .catch((error: unknown) => {
          if (!(error instanceof TakenBack)) throw error;
        });
    };
    // Neither write is counted for the planner, as `aGraph` counts its own. Links taken back leave their dead rows in the pages.
    const fill = async (world: World, item: (number: string) => End): Promise<void> => {
      await sql`
        insert into work_items (id, workspace_id, title)
        select ${item('n')}, ${world.workspaceId}::uuid, 'Dolgu' from generate_series(1, ${ITEMS}::int) as n`.execute(
        world.db,
      );
    };
    await write(async (db) => {
      const world = await aWorld(db);
      const item = aGroup();
      await fill(world, item);
      await sql`
        insert into work_item_links (id, workspace_id, source_id, target_id, kind)
        select gen_random_uuid(), ${world.workspaceId}::uuid, ${item('n')}, ${item('n + step')}, 'relates'
          from generate_series(1, 890) as n, generate_series(1, 110) as step`.execute(db);
    });
    await write(async (db) => {
      const world = await aWorld(db);
      const [item, other] = [await anItem(world, 'Silinen'), await anItem(world, 'Bağlı')];
      const link = { kind: 'relates', otherId: other.id };
      expect((await world.call('oz', 'POST', `/work-items/${item.id}/links`, link)).status).toBe(
        201,
      );
      await fill(world, aGroup());
      await sql`vacuum work_items`.execute(cloned.db);
      const itemsRead = async (): Promise<number> => {
        const { rows } = await sql<{ read: string }>`
          select seq_tup_read + coalesce(idx_tup_fetch, 0) as read
            from pg_stat_xact_user_tables where relname = 'work_items'`.execute(db);
        return Number(rows[0]?.read);
      };
      // The wrong plan would run for minutes, past the test's own end.
      await sql`set local statement_timeout = '20s'`.execute(db);
      const before = await itemsRead();
      await deleted(world, item);
      expect(await itemsRead()).toBeGreaterThan(before);
      expect((await itemsRead()) - before).toBeLessThan(READS_OF_EACH_MAX * ITEMS);
    });
  });
});
