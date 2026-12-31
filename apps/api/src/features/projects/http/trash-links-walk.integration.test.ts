/**
 * The short walk a restore takes before it reads the whole wait graph (#2632, `trash-links.ts`): on drawn graphs, over items at
 * every level and items still in the trash, the links that go are those the whole pass alone takes; and a restore that little
 * waits on reads a few links of a workspace that holds tens of thousands.
 *
 * @needs-modules projects
 */
import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, test } from 'bun:test';
import {
  closeIntegrationDatabase,
  isTransaction,
  sql,
  withRollback,
  type Executor,
} from '@purlay/db';
import { NOW } from '../../../testing/doubles';
import { aProjectWorld, type ProjectWorld } from '../../../testing/projects-volume';
import type { ProjectsTx } from '../schema';
import { dropClosingLinks, dropClosingLinksOf, waitGraphOf } from '../trash-links';
import { closingLinks, type WaitEdge } from '../wait-cycles';

afterAll(async () => {
  await closeIntegrationDatabase();
});

/** 3 stages, their 12 tasks and 36 sub-tasks. */
const SHAPE = { stages: 3, tasks: 4, subTasks: 3 } as const;
const SEEDS = 150;

const drawer = (seed: number): ((of: number) => number) => {
  let state = seed;
  return (of) => {
    state = (state * 48_271) % 2_147_483_647;
    return state % of;
  };
};

const transactionOf = (db: Executor): ProjectsTx => {
  if (!isTransaction(db)) throw new Error('a restore is a transaction');
  return db;
};

interface LinkRow {
  readonly id: string;
  readonly workspace_id: string;
  readonly kind: 'blocks' | 'relates';
  readonly source_id: string;
  readonly target_id: string;
  readonly created_by: string;
}

const linkRow = (
  world: ProjectWorld,
  from: string,
  to: string,
  kind: 'blocks' | 'relates',
): LinkRow => ({
  id: randomUUID(),
  workspace_id: world.workspaceId,
  kind,
  source_id: from,
  target_id: to,
  created_by: world.ownerId,
});

/** Links drawn between the items, some only relating; a chain now and then, longer than the walk may follow. */
const drawnLinks = (
  world: ProjectWorld,
  items: readonly string[],
  draw: (of: number) => number,
): LinkRow[] => {
  const pairs = new Map<string, LinkRow>();
  const add = (from: string, to: string, kind: 'blocks' | 'relates'): void => {
    const [lower = '', higher = ''] = [from, to].toSorted();
    // A link that only relates two items is kept from the lower id to the higher.
    if (from !== to)
      pairs.set(
        `${lower} ${higher}`,
        kind === 'blocks' ? linkRow(world, from, to, kind) : linkRow(world, lower, higher, kind),
      );
  };
  const any = (): string => items[draw(items.length)] ?? '';
  if (draw(4) === 0)
    for (let at = 0; at < 25; at += 1) add(items[at] ?? '', items[at + 1] ?? '', 'blocks');
  for (let link = 5 + draw(45); link > 0; link -= 1)
    add(any(), any(), draw(6) === 0 ? 'relates' : 'blocks');
  return [...pairs.values()];
};

const linksOf = async (db: Executor, world: ProjectWorld): Promise<string[]> =>
  (
    await db
      .selectFrom('work_item_links')
      .select('id')
      .where('workspace_id', '=', world.workspaceId)
      .orderBy('id')
      .execute()
  ).map(({ id }) => id);

describe('integration: what a restore drops, with the short walk and without', () => {
  test('the same links on every drawn graph, one deletion put back or two, others still away', async () => {
    let dropped = 0;
    let kept = 0;
    await withRollback(async (db) => {
      const world = await aProjectWorld(db, SHAPE);
      const items = (
        await db
          .selectFrom('work_items')
          .select('id')
          .where('workspace_id', '=', world.workspaceId)
          .orderBy('number')
          .execute()
      ).map(({ id }) => id);
      const transaction = transactionOf(db);
      for (let seed = 1; seed <= SEEDS; seed += 1) {
        const draw = drawer(seed * 7919);
        await db
          .deleteFrom('work_item_links')
          .where('workspace_id', '=', world.workspaceId)
          .execute();
        const links = drawnLinks(world, items, draw);
        await db.insertInto('work_item_links').values(links).execute();
        const away = items.filter(() => draw(10) === 0);
        await db
          .updateTable('work_items')
          .set({ deleted_at: null, deletion_id: null })
          .where('workspace_id', '=', world.workspaceId)
          .execute();
        if (away.length > 0)
          await db
            .updateTable('work_items')
            .set({ deleted_at: NOW, deletion_id: randomUUID() })
            .where('id', 'in', away)
            .execute();
        const back = items.filter((id) => !away.includes(id) && draw(8) === 0);
        if (back.length === 0) continue;
        const two = draw(3) === 0;
        const deletionOf = new Map(
          back.map((id) => [id, two && draw(2) === 0 ? 'second' : 'first']),
        );
        const returns = ({ from, to }: WaitEdge): boolean =>
          deletionOf.has(to) && deletionOf.get(from) !== deletionOf.get(to);

        const graph = await waitGraphOf(transaction, world.workspaceId);
        const whole = closingLinks(
          [...graph.links.filter((link) => !returns(link)), ...graph.parents],
          graph.links.filter(returns),
          Number.MAX_SAFE_INTEGER,
        );
        const drop = new Set(whole?.drop);
        const before = await linksOf(db, world);
        const answered = await dropClosingLinksOf(transaction, world, deletionOf);

        expect({ seed, left: await linksOf(db, world) }).toEqual({
          seed,
          left: before.filter((id) => !drop.has(id)),
        });
        expect([...answered.values()].reduce((sum, count) => sum + count, 0)).toBe(drop.size);
        if (drop.size > 0) dropped += 1;
        else kept += 1;
      }
    });
    // Both answers are drawn often enough to be told apart.
    expect(Math.min(dropped, kept)).toBeGreaterThan(SEEDS / 10);
  }, 60_000);

  test('a circle longer than the walk may follow is still found', async () => {
    await withRollback(async (db) => {
      const world = await aProjectWorld(db, SHAPE);
      const items = (
        await db
          .selectFrom('work_items')
          .select('id')
          .where('workspace_id', '=', world.workspaceId)
          .where('depth', '=', 3)
          .orderBy('number')
          .execute()
      ).map(({ id }) => id);
      // The item put back, then a chain of 30 behind it, and the chain's end blocking it.
      const chain = items.slice(0, 30);
      const [back = ''] = chain;
      await db
        .insertInto('work_item_links')
        .values(chain.map((id, at) => linkRow(world, id, chain[at + 1] ?? back, 'blocks')))
        .execute();
      expect(await dropClosingLinks(transactionOf(db), world, [back])).toBe(1);
    });
  });
});

/** Links of the workspace beside the restore's own. */
const OTHER_LINKS = 80_000;
const OTHER_ITEMS = 20_000;
/** What the walk and the look at what comes in may read of either table for one item and one link into it. */
const MOST_ROWS_READ = 50;

describe('integration: a restore of one item with one link into it', () => {
  test.each(['counted', 'never analysed'] as const)(
    'reads a few of the workspace’s 80,000 links, the tables %s',
    async (statistics) => {
      await withRollback(async (db) => {
        const world = await aProjectWorld(db, { stages: 1, tasks: 1, subTasks: 1 });
        const ids = sql<string>`md5(${world.workspaceId}::text || n)::uuid`;
        await sql`
          insert into work_items (id, workspace_id, title)
          select ${ids}, ${world.workspaceId}::uuid, 'Dolgu ' || n
          from generate_series(1, ${OTHER_ITEMS}::int) as n`.execute(db);
        // Counted before the links, whose foreign keys are looked up in it.
        await sql`analyze work_items`.execute(db);
        await sql`
          insert into work_item_links (id, workspace_id, kind, source_id, target_id)
          select gen_random_uuid(), ${world.workspaceId}::uuid, 'blocks', ${ids},
            md5(${world.workspaceId}::text || (n + step))::uuid
          from generate_series(1, ${OTHER_ITEMS}::int) as n, generate_series(1, ${OTHER_LINKS / OTHER_ITEMS}::int) as step
          where n + step <= ${OTHER_ITEMS}::int`.execute(db);
        const [blocker, back] = (
          await db
            .selectFrom('work_items')
            .select('id')
            .where('workspace_id', '=', world.workspaceId)
            .where('project_id', 'is not', null)
            .orderBy('depth', 'desc')
            .execute()
        ).map(({ id }) => id);
        if (blocker === undefined || back === undefined) throw new Error('no items of the project');
        await db
          .insertInto('work_item_links')
          .values(linkRow(world, blocker, back, 'blocks'))
          .execute();
        if (statistics === 'counted') await sql`analyze work_item_links`.execute(db);
        else
          for (const table of ['work_items', 'work_item_links'])
            await sql`select pg_clear_relation_stats('public', ${table})`.execute(db);
        const read = async (): Promise<Record<string, number>> => {
          const { rows } = await sql<{ name: string; read: string }>`
            select relname as name, seq_tup_read + coalesce(idx_tup_fetch, 0) as read
            from pg_stat_xact_user_tables where relname in ('work_items', 'work_item_links')`.execute(
            db,
          );
          return Object.fromEntries(rows.map((row) => [row.name, Number(row.read)]));
        };
        const before = await read();
        expect(await dropClosingLinks(transactionOf(db), world, [back])).toBe(0);
        const after = await read();
        for (const table of ['work_items', 'work_item_links']) {
          const rows = (after[table] ?? 0) - (before[table] ?? 0);
          expect({ table, some: rows > 0, bounded: rows <= MOST_ROWS_READ }).toEqual({
            table,
            some: true,
            bounded: true,
          });
        }
      });
    },
    60_000,
  );
});
