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
  type ClonedDatabase,
  type Executor,
} from '@purlay/db';
import { requireWorkspaceMembership, type WorkspaceContext } from '../../../platform/tenancy';
import { aMessagesWorld } from '../../../testing/messages-volume';
import { expectPlan, stepIsBounded, type IndexRead } from '../../../testing/plan';
import { visibleChannelIds } from '../channels/guard';
import { searchIn } from './search';
import { chatMessagesSource } from './source';

/** Each of the two tenants': six times the newest messages a search looks through first. */
const MESSAGES = 30_000;
const RARE = 'nadirkelime';
const RARE_EVERY = MESSAGES / 3;
/**
 * The find's page and the search's, and one of a single message: the smaller the page, the sooner the planner expects to fill it
 * and the more a walk tempts it, so at one the unfenced search walks a world as small as this every time.
 */
const LIMITS = [1, 11, 50];

const WORDS_IN_THE_INDEX: IndexRead = { index: 'idx_messages_search_folded', condition: '~~' };
/** The newest messages may be found past all of the neighbour's; a walk of the older ones goes past the workspace's own too. */
const MAX_ROWS_REMOVED = MESSAGES;

let cloned: ClonedDatabase;
let context: WorkspaceContext;
let visible: readonly string[];

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
  const world = await aMessagesWorld(cloned.db, {
    messages: MESSAGES,
    terms: [{ word: RARE, every: RARE_EVERY }],
  });
  context = await requireWorkspaceMembership(cloned.db, world.ownerId, world.workspaceId);
  visible = await visibleChannelIds(cloned.db, context);
}, CLONE_HOOK_MS);

afterAll(async () => {
  await cloned.drop();
}, DROP_HOOK_MS);

describe('integration: a search at volume', () => {
  for (const [what, words, matches] of [
    ['a word nobody wrote', 'zzqx', 0],
    ['a word three messages hold', RARE, MESSAGES / RARE_EVERY],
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
