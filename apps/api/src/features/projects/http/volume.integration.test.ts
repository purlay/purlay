/**
 * A project at the cap (D-366, design §6.19, §6.23): 5 000 items over three levels, made by SQL. The 5 000th item is made and
 * the 5 001st refused; the project's delete, with every item held first in the lock order, ends inside the module's statement
 * timeout. On a cloned database: the delete commits, which the harness's rolled-back transaction would hide.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  cloneIntegrationDatabase,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  sql,
  type ClonedDatabase,
} from '@purlay/db';
import { WORK_ITEMS_PER_PROJECT_MAX } from '@purlay/types';
import { fixedClock } from '../../../platform/clock';
import { permissionTable } from '../../../platform/module-kit/permissions';
import type { NotificationSink } from '../../../platform/ports/notification-sink';
import { AppError } from '../../../platform/errors';
import { requireWorkspaceMembership } from '../../../platform/tenancy';
import { atomicallyOn } from '../../../platform/transactions';
import { NOW } from '../../../testing/doubles';
import { aProjectWorld, itemsOf, PROJECT_WORLDS } from '../../../testing/projects-volume';
import { aUserRow } from '../../../testing/users';
import { PROJECTS_STATEMENT_TIMEOUT_MS } from '../budget';
import { deleteProject } from '../projects';
import { createWorkItem } from '../work-items';

/** Nobody is assigned here, so nobody is told. */
const noInbox: NotificationSink = {
  notify: () => Promise.reject(new Error('nobody is assigned in this test')),
  notifyIn: () => Promise.resolve(undefined),
  notifyMany: () => Promise.resolve([]),
  notifyManyIn: () => Promise.resolve([]),
  announce: () => Promise.resolve(),
};

const noPermissions = permissionTable([]);

let cloned: ClonedDatabase;

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
}, CLONE_HOOK_MS);

afterAll(async () => {
  await cloned.drop();
}, DROP_HOOK_MS);

describe('integration: a project of 5 000 items', () => {
  test('the large world is the cap, over three levels, and every invariant of the service holds in it', async () => {
    expect(itemsOf(PROJECT_WORLDS.large)).toBe(WORK_ITEMS_PER_PROJECT_MAX);
    expect(itemsOf(PROJECT_WORLDS.typical)).toBe(300);
    const world = await aProjectWorld(cloned.db, PROJECT_WORLDS.typical);
    const { rows } = await sql<{ depth: number; items: string }>`
      select depth, count(*)::text as items from work_items where project_id = ${world.projectId}
      group by depth order by depth`.execute(cloned.db);
    expect(rows).toEqual([
      { depth: 1, items: '6' },
      { depth: 2, items: '42' },
      { depth: 3, items: '252' },
    ]);
    // No done parent over an open child, and every done item has its finish.
    const broken = await sql<{ id: string }>`
      select parent.id from work_items parent join work_items child on child.parent_id = parent.id
      where parent.project_id = ${world.projectId} and parent.state = 'done' and child.state = 'open'
      union all
      select id from work_items where project_id = ${world.projectId} and state = 'done' and completed_at is null`.execute(
      cloned.db,
    );
    expect(broken.rows).toEqual([]);
  }, 60_000);

  test('a world given its people spreads its items among them, as assignees and as who last changed each', async () => {
    const first = await aProjectWorld(cloned.db, PROJECT_WORLDS.typical);
    const others = await Promise.all(
      ['volume-a', 'volume-b'].map(async (name) => (await aUserRow(cloned.db, name)).userId),
    );
    const people = [first.ownerId, ...others];
    const world = await aProjectWorld(cloned.db, PROJECT_WORLDS.typical, {
      workspaceId: first.workspaceId,
      ownerId: first.ownerId,
      people,
    });
    const { rows } = await sql<{ updated_by: string | null; assignee_id: string | null }>`
      select updated_by, assignee_id from work_items where project_id = ${world.projectId}`.execute(
      cloned.db,
    );
    expect(new Set(rows.map((row) => row.updated_by))).toEqual(new Set(people));
    expect(new Set(rows.flatMap((row) => row.assignee_id ?? []))).toEqual(new Set(people));
  }, 60_000);

  test('the 5 000th item of a project is made, and the 5 001st is refused PROJECT_ITEMS_LIMIT', async () => {
    const world = await aProjectWorld(cloned.db, PROJECT_WORLDS.large);
    // One out, so there is room for one.
    await sql`delete from work_items where project_id = ${world.projectId} and depth = 3
              and id = (select max(id::text)::uuid from work_items where project_id = ${world.projectId} and depth = 3)`.execute(
      cloned.db,
    );
    const make = async (title: string): Promise<string> =>
      await atomicallyOn(cloned.db)(async (transaction) => {
        const context = await requireWorkspaceMembership(
          transaction,
          world.ownerId,
          world.workspaceId,
        );
        await createWorkItem(
          transaction,
          fixedClock(NOW),
          context,
          noPermissions,
          { title, projectId: world.projectId },
          noInbox,
        );
        return 'made';
      }).catch((error: unknown) => (error instanceof AppError ? error.body.code : String(error)));
    expect(await make('Beş bininci')).toBe('made');
    expect(await make('Beş bin birinci')).toBe('PROJECT_ITEMS_LIMIT');
    const { rows } = await sql<{ items: string }>`
      select count(*)::text as items from work_items where project_id = ${world.projectId}`.execute(
      cloned.db,
    );
    expect(rows).toEqual([{ items: String(WORK_ITEMS_PER_PROJECT_MAX) }]);
  }, 120_000);

  test('a project at the cap is deleted, every item locked first, within the module’s statement timeout', async () => {
    const world = await aProjectWorld(cloned.db, PROJECT_WORLDS.large);
    const started = performance.now();
    await atomicallyOn(cloned.db)(async (transaction) => {
      await sql`set local statement_timeout = ${sql.lit(PROJECTS_STATEMENT_TIMEOUT_MS)}`.execute(
        transaction,
      );
      const context = await requireWorkspaceMembership(
        transaction,
        world.ownerId,
        world.workspaceId,
      );
      await deleteProject(transaction, fixedClock(NOW), context, noPermissions, world.projectId);
    });
    const took = performance.now() - started;
    const { rows } = await sql<{ items: string }>`
      select count(*)::text as items from work_items where workspace_id = ${world.workspaceId}`.execute(
      cloned.db,
    );
    expect(rows).toEqual([{ items: '0' }]);
    expect(took).toBeLessThan(PROJECTS_STATEMENT_TIMEOUT_MS);
    process.stdout.write(`deleting a project of 5 000 items took ${took.toFixed(0)} ms\n`);
  }, 120_000);
});
