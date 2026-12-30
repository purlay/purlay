/**
 * A search at volume is answered from the trigram index, however rare its words (#2240). A planner that expects a page of
 * matches soon walks the messages newest first instead, and a word nobody wrote takes it past every one of them: the answer is
 * the same, and its time grows with the workspace. So the plan is held here, not a time.
 *
 * On a cloned database, so the world is built once and thrown away.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  cloneIntegrationDatabase,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  sql,
  withRollback,
  type ClonedDatabase,
  type Executor,
} from '@purlay/db';
import { requireWorkspaceMembership, type WorkspaceContext } from '../../../platform/tenancy';
import { aMessagesWorld } from '../../../testing/messages-volume';
import {
  expectPlan,
  mostRowsReadByANode,
  rowsExpectedOfStep,
  stepIsBounded,
  type IndexRead,
} from '../../../testing/plan';
import { withoutAutovacuum } from '../../../testing/planner-statistics';
import { visibleChannelIds } from '../channels/guard';
import { searchIn } from './search';
import { chatMessagesSource } from './source';

/** The newest messages a search looks through first (`search.ts`). */
const NEWEST = 5_000;
/** Each of the two tenants': enough that reading them all costs more than walking the newest. */
const MESSAGES = 20_000;
const RARE = 'nadirkelime';
const RARE_EVERY = Math.floor(MESSAGES / 3);
/**
 * The find's page and the search's, and one of a single message: the smaller the page, the sooner the planner expects to fill it
 * and the more a walk tempts it, so at one the unfenced search walks a world as small as this every time.
 */
const LIMITS = [1, 11, 50];

const WORDS_IN_THE_INDEX: IndexRead = { index: 'idx_messages_search_folded', condition: '~~' };
/** The newest messages may be found past all of the neighbour's; a walk of the older ones goes past the workspace's own too. */
const MAX_ROWS_REMOVED = MESSAGES;

const PLANNED_ON = [
  'messages',
  'channels',
  'channel_members',
  'workspaces',
  'workspace_members',
] as const;

let cloned: ClonedDatabase;
let context: WorkspaceContext;
let visible: readonly string[];

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
  await withoutAutovacuum(cloned.db, PLANNED_ON);
  const world = await aMessagesWorld(cloned.db, {
    messages: MESSAGES,
    channels: 100,
    questionEvery: 2,
    terms: [{ word: RARE, every: RARE_EVERY }],
  });
  for (const table of PLANNED_ON) await sql`vacuum analyze ${sql.table(table)}`.execute(cloned.db);
  context = await requireWorkspaceMembership(cloned.db, world.ownerId, world.workspaceId);
  visible = await visibleChannelIds(cloned.db, context);
}, CLONE_HOOK_MS);

afterAll(async () => {
  await cloned.drop();
}, DROP_HOOK_MS);

describe('integration: a search at volume', () => {
  for (const [what, words, matches] of [
    ['a word nobody wrote', 'zzqx', 0],
    ['a word three messages hold', RARE, 3],
  ] as const) {
    for (const limit of LIMITS) {
      const found = Math.min(matches, limit);
      const expectation = {
        indexRead: WORDS_IN_THE_INDEX,
        used: true,
        maxRowsRemoved: MAX_ROWS_REMOVED,
      };

      test(`the search looks for ${what} in the trigram index, ${String(limit)} at a time`, async () => {
        await expectPlan(
          cloned.db,
          async (db) => {
            const page = await searchIn(db, context, visible, { q: words, limit });
            expect(page.data).toHaveLength(found);
          },
          expectation,
        );
      });

      test(`the find looks for ${what} in the trigram index, ${String(limit)} at a time`, async () => {
        await expectPlan(
          cloned.db,
          async (database) => {
            const hits = await chatMessagesSource.search({
              database,
              context,
              query: words,
              limit,
            });
            expect(hits).toHaveLength(found);
          },
          expectation,
        );
      });
    }
  }

  // Not bound, the older matches are the index's to find; bound, the walk for them ends with the page. A table this small is
  // walked either way, so it is the bound that is held here: at a million messages its absence costs `!!!` thirty times as much.
  describe.each([
    ['zzqx', false],
    ['çizelge', false],
    ['İzmir', false],
    ['!!!', true],
    ['...', true],
    ['привет', true],
    ['会議室', true],
    ['ğüş', true],
  ])('%s: the older matches are bound to a page: %p', (words, bounded) => {
    test('in the search', async () => {
      const search = (db: Executor): Promise<unknown> =>
        searchIn(db, context, visible, { q: words });
      expect(await stepIsBounded(cloned.db, search, 'older_matching')).toBe(bounded);
    });

    test('in the find', async () => {
      const find = (database: Executor): Promise<unknown> =>
        chatMessagesSource.search({ database, context, query: words, limit: 11 });
      expect(await stepIsBounded(cloned.db, find, 'older_matching')).toBe(bounded);
    });
  });

  test('a word the newest messages fill a page with is not looked for in the index, which holds most of the workspace', async () => {
    await expectPlan(
      cloned.db,
      async (db) => {
        const page = await searchIn(db, context, visible, { q: 'toplantı' });
        expect(page.nextCursor).not.toBeNull();
      },
      { indexRead: WORDS_IN_THE_INDEX, used: false, maxRowsRemoved: MAX_ROWS_REMOVED },
    );
  });
});

/**
 * The workspace shares its server and has many channels: the planner multiplies the share of all messages the workspace has by the
 * share its channels have, and once more by the authority asked for each message, and expects a twentieth of what is there. Asked
 * before the newest were bound, that had every search read and sort its whole workspace (#2242).
 */
describe('integration: a search on a server of many channels', () => {
  /** The newest of the workspace lie among as many of its neighbour's. */
  const NEWEST_AMONG_NEIGHBOURS = 2 * NEWEST;
  const SEARCHES = [
    ['a common word', 'toplantı', {}],
    ['a rare word', RARE, {}],
    ['a word nobody wrote', 'zzqx', {}],
    ['a common word in open threads', 'toplantı', { status: 'open' }],
  ] as const;

  const mostRowsRead = async (db: Executor, q: string, filters: object): Promise<number> =>
    await mostRowsReadByANode(db, (watched) =>
      searchIn(watched, context, visible, { q, ...filters }),
    );

  // Without the open threads: they lie further apart, and a workspace this small is rightly read whole for them.
  test.each(SEARCHES.slice(0, 3))(
    '%s: the newest are read and not the whole workspace',
    async (_, q) => {
      expect(await mostRowsRead(cloned.db, q, {})).toBeLessThanOrEqual(NEWEST_AMONG_NEIGHBOURS);
    },
  );

  // Expected to be few, they are read and sorted all, however large the workspace.
  test('the planner expects the newest open threads to be as many as are looked through', async () => {
    const search = (db: Executor): Promise<unknown> =>
      searchIn(db, context, visible, { q: 'toplantı', status: 'open' });
    expect(await rowsExpectedOfStep(cloned.db, search, 'newest')).toBe(NEWEST);
  });

  // Nothing tells the planner that there is more than a page of messages, as after a restore: it may read the workspace, once.
  test.each(SEARCHES)(
    '%s, the statistics empty: no message is read once for every other',
    async (_, q, filters) => {
      await withRollback(async (db) => {
        for (const table of PLANNED_ON) {
          await sql`select pg_clear_relation_stats('public', ${table})`.execute(db);
          await sql`
            select pg_clear_attribute_stats('public', ${table}, attname, false) from pg_attribute
            where attrelid = ${table}::regclass and attnum > 0 and not attisdropped`.execute(db);
        }
        expect(await mostRowsRead(db, q, filters)).toBeLessThanOrEqual(MESSAGES);
      }, cloned.db);
    },
  );
});
