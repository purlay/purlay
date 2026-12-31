/**
 * How the database reads every project's items (D-550): a page in due order starts from its own place in
 * `idx_work_items_workspace_due`, the undated part too, and stops at its end, rather than sort the workspace or walk past the pages
 * before it. Held to the index and the rows its plan reads, never to a time.
 *
 * On a cloned database without autovacuum, the items analysed and the few projects and types not, as a server leaves tables that
 * small: a plan that asked those about each item was guessed to find next to nothing, and sorted every item for one page.
 *
 * @needs-modules projects
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  cloneIntegrationDatabase,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  type ClonedDatabase,
} from '@purlay/db';
import { addDays, type AllItemsQuery } from '@purlay/types';
import { requireWorkspaceMembership } from '../../platform/tenancy';
import { fixedClock } from '../../platform/clock';
import { mostRowsReadByANode, scansOf } from '../../testing/plan';
import { analyzed, withoutAutovacuum } from '../../testing/planner-statistics';
import { aProjectWorld, PROJECT_WORLDS, VOLUME_DAY_ZERO } from '../../testing/projects-volume';
import { allItemsPage } from './all-items';

let cloned: ClonedDatabase;

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
}, CLONE_HOOK_MS);

afterAll(async () => {
  await cloned.drop();
}, DROP_HOOK_MS);

const PAGE = 100;
/** The page's own statement, not the one that then asks which of its items are blocked. */
const isThePage = (text: string): boolean => text.includes('order by "due_on"');
/** What a page may read: itself, and what a filter of half the items passes over. */
const ROWS_A_PAGE = 5 * PAGE;

describe('integration: the plan of a page of every project’s items (D-550)', () => {
  test('the first page, one from the middle and one of the undated each start from their place in the index', async () => {
    await withoutAutovacuum(cloned.db, ['work_items', 'projects', 'project_types']);
    const world = await aProjectWorld(cloned.db, PROJECT_WORLDS.large);
    const { workspaceId, ownerId } = world;
    await aProjectWorld(cloned.db, PROJECT_WORLDS.large, { workspaceId, ownerId });
    await cloned.db
      .updateTable('work_items')
      .set({ due_on: null })
      .where('workspace_id', '=', workspaceId)
      .where('priority', '=', 'none')
      .execute();
    await analyzed(cloned.db, ['work_items']);
    const context = await requireWorkspaceMembership(cloned.db, ownerId, workspaceId);
    const clock = fixedClock(new Date(`${VOLUME_DAY_ZERO}T09:00:00Z`));

    const middle = `${addDays(VOLUME_DAY_ZERO, 60)}.${world.projectId}`;
    const undated = `none.${world.projectId.slice(0, 24)}000000000000`;
    const asked: readonly AllItemsQuery[] = [
      {},
      { filter: JSON.stringify({ hideFinished: true }) },
      { after: middle },
      { after: undated },
    ];
    for (const query of asked) {
      const read = (watched: typeof cloned.db): Promise<unknown> =>
        allItemsPage(watched, clock, context, { ...query, limit: PAGE });
      const page = await allItemsPage(cloned.db, clock, context, { ...query, limit: PAGE });
      const { custom, generic } = await scansOf(cloned.db, read, 'work_items', isThePage);
      const most = await mostRowsReadByANode(cloned.db, read);
      expect({
        query,
        items: page.data.length,
        custom: [...custom],
        generic: [...generic],
        most: most <= ROWS_A_PAGE ? 'a page' : most,
      }).toEqual({
        query,
        items: PAGE,
        custom: ['idx_work_items_workspace_due'],
        generic: ['idx_work_items_workspace_due'],
        most: 'a page',
      });
    }
  }, 60_000);
});
