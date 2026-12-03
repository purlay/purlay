/**
 * Two makes at the cap cannot both be the last (D-254): the count is taken under the workspace's row locked, so the
 * second waits for the first's commit and finds the workspace full. On a cloned database, because commit order is the
 * behaviour under test and the harness's one rolled-back transaction has none (D-46).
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
  PROJECTS_PER_WORKSPACE_MAX,
  WORK_ITEMS_PER_PROJECT_MAX,
  WORK_ITEMS_PER_WORKSPACE_MAX,
} from '@purlay/types';
import { fixedClock } from '../../../platform/clock';
import { permissionTable } from '../../../platform/module-kit/permissions';
import type { FactPublisher } from '../../../platform/ports/fact-publisher';
import type { NotificationSink } from '../../../platform/ports/notification-sink';
import { AppError } from '../../../platform/errors';
import { requireWorkspaceMembership } from '../../../platform/tenancy';
import { atomicallyOn } from '../../../platform/transactions';
import { NOW } from '../../../testing/doubles';
import { aUniqueSlug, aUserRow } from '../../../testing/users';
import { createProject } from '../projects';
import { createWorkItem, updateWorkItem } from '../work-items';

/** Nobody is assigned here, so nobody is told: a sink that is never asked. */
const noInbox: NotificationSink = {
  notify: () => Promise.reject(new Error('nobody is assigned in this test')),
  notifyIn: () => Promise.resolve(undefined),
  notifyMany: () => Promise.resolve([]),
  notifyManyIn: () => Promise.resolve([]),
  announce: () => Promise.resolve(),
};

/** A move that keeps the item's state is no change of status, so it tells the build nothing. */
const noFacts: FactPublisher = () => Promise.reject(new Error('a move publishes no fact here'));

/** Nothing here passes a gate, so no permission is asked. */
const noPermissions = permissionTable([]);

let cloned: ClonedDatabase;

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
}, CLONE_HOOK_MS);

afterAll(async () => {
  await cloned.drop();
}, DROP_HOOK_MS);

describe('integration: making work items at the cap, together', () => {
  test('one of two makes at one below the cap is the last, and the other is refused WORK_ITEMS_LIMIT', async () => {
    const user = await aUserRow(cloned.db, 'cap');
    const workspace = await cloned.db
      .insertInto('workspaces')
      .values({ name: 'W', slug: aUniqueSlug('cap') })
      .returning('id')
      .executeTakeFirstOrThrow();
    await cloned.db
      .insertInto('workspace_members')
      .values({ workspace_id: workspace.id, user_id: user.userId, role: 'owner' })
      .execute();
    await sql`
      insert into work_items (id, workspace_id, title, created_by)
      select ('0199155c-' || lpad(to_hex(n / 65536), 4, '0') || '-7b7f-8c11-' || lpad(to_hex(n % 65536), 12, '0'))::uuid,
             ${workspace.id}, 'filler', ${user.userId}
      from generate_series(1, ${WORK_ITEMS_PER_WORKSPACE_MAX - 1}) as n`.execute(cloned.db);

    const make = async (title: string): Promise<string> =>
      await atomicallyOn(cloned.db)(async (transaction) => {
        const context = await requireWorkspaceMembership(transaction, user.userId, workspace.id);
        await createWorkItem(
          transaction,
          fixedClock(NOW),
          context,
          noPermissions,
          { title },
          noInbox,
        );
        // Held a moment, so that the other has looked before this commits.
        await new Promise((resolve) => setTimeout(resolve, 150));
        return 'made';
      }).catch((error: unknown) => (error instanceof AppError ? error.body.code : String(error)));
    const outcomes = await Promise.all([make('first'), make('second')]);
    expect(outcomes.sort()).toEqual(['WORK_ITEMS_LIMIT', 'made']);
    const held = await cloned.db
      .selectFrom('work_items')
      .select('id')
      .where('workspace_id', '=', workspace.id)
      .execute();
    expect(held).toHaveLength(WORK_ITEMS_PER_WORKSPACE_MAX);
  }, 60_000);

  test('under the operator’s limit of one for the workspace, one of two makes is made and the other is refused, and the limit is the one the refusal names', async () => {
    const user = await aUserRow(cloned.db, 'cap-op');
    const workspace = await cloned.db
      .insertInto('workspaces')
      .values({ name: 'W', slug: aUniqueSlug('capop') })
      .returning('id')
      .executeTakeFirstOrThrow();
    await cloned.db
      .insertInto('workspace_members')
      .values({ workspace_id: workspace.id, user_id: user.userId, role: 'owner' })
      .execute();
    await cloned.db
      .insertInto('workspace_quotas')
      .values({
        workspace_id: workspace.id,
        kind: 'projects:items',
        limit_value: '1',
        reason: 'a test',
        changed_at: NOW,
      })
      .execute();
    const make = async (title: string): Promise<string> =>
      await atomicallyOn(cloned.db)(async (transaction) => {
        const context = await requireWorkspaceMembership(transaction, user.userId, workspace.id);
        await createWorkItem(
          transaction,
          fixedClock(NOW),
          context,
          noPermissions,
          { title },
          noInbox,
        );
        await new Promise((resolve) => setTimeout(resolve, 150));
        return 'made';
      }).catch((error: unknown) =>
        error instanceof AppError ? `${error.body.code}:${error.body.message}` : String(error),
      );
    const outcomes = await Promise.all([make('first'), make('second')]);
    expect(outcomes.filter((outcome) => outcome === 'made')).toHaveLength(1);
    expect(outcomes.filter((outcome) => outcome.startsWith('WORK_ITEMS_LIMIT:'))).toHaveLength(1);
    expect(outcomes.join(' ')).toContain('at most 1 work items');
    const held = await cloned.db
      .selectFrom('work_items')
      .select('id')
      .where('workspace_id', '=', workspace.id)
      .execute();
    expect(held).toHaveLength(1);
  }, 60_000);

  test('one of two moves into a project one below its limit is the last, and the other is refused PROJECT_ITEMS_LIMIT', async () => {
    const user = await aUserRow(cloned.db, 'cap-move');
    const workspace = await cloned.db
      .insertInto('workspaces')
      .values({ name: 'W', slug: aUniqueSlug('capmove') })
      .returning('id')
      .executeTakeFirstOrThrow();
    await cloned.db
      .insertInto('workspace_members')
      .values({ workspace_id: workspace.id, user_id: user.userId, role: 'owner' })
      .execute();
    const { project, loose } = await atomicallyOn(cloned.db)(async (transaction) => {
      const context = await requireWorkspaceMembership(transaction, user.userId, workspace.id);
      const made = await createProject(transaction, fixedClock(NOW), context, {
        templateId: 'simple-list',
        name: 'Almost full',
      });
      const items: string[] = [];
      for (const title of ['first', 'second']) {
        items.push(
          (
            await createWorkItem(
              transaction,
              fixedClock(NOW),
              context,
              noPermissions,
              { title },
              noInbox,
            )
          ).item.id,
        );
      }
      return { project: made, loose: items };
    });
    const [task] = project.types;
    const [toDo] = project.statuses;
    if (task === undefined || toDo === undefined) throw new Error('no shape');
    await sql`
      insert into work_items (id, workspace_id, title, created_by, project_id, type_id, status_id, number, rank)
      select ('0199155e-' || lpad(to_hex(n / 65536), 4, '0') || '-7b7f-8c11-' || lpad(to_hex(n % 65536), 12, '0'))::uuid,
             ${workspace.id}, 'filler', ${user.userId}, ${project.id}, ${task.id}, ${toDo.id}, n, lpad(to_hex(n), 4, '0') || 'V'
      from generate_series(1, ${WORK_ITEMS_PER_PROJECT_MAX - 1}) as n`.execute(cloned.db);
    await sql`update projects set last_item_number = ${WORK_ITEMS_PER_PROJECT_MAX - 1} where id = ${project.id}`.execute(
      cloned.db,
    );

    const move = async (itemId: string): Promise<string> =>
      await atomicallyOn(cloned.db)(async (transaction) => {
        const context = await requireWorkspaceMembership(transaction, user.userId, workspace.id);
        await updateWorkItem(
          transaction,
          fixedClock(NOW),
          context,
          noPermissions,
          itemId,
          { projectId: project.id },
          noInbox,
          noFacts,
        );
        // Held a moment, so that the other has looked before this commits.
        await new Promise((resolve) => setTimeout(resolve, 150));
        return 'moved';
      }).catch((error: unknown) => (error instanceof AppError ? error.body.code : String(error)));
    const outcomes = await Promise.all(loose.map(move));
    expect(outcomes.sort()).toEqual(['PROJECT_ITEMS_LIMIT', 'moved']);
    const held = await cloned.db
      .selectFrom('work_items')
      .select('id')
      .where('project_id', '=', project.id)
      .execute();
    expect(held).toHaveLength(WORK_ITEMS_PER_PROJECT_MAX);
  }, 60_000);

  test('two makes of the 500th project together: one is made and the other is refused PROJECTS_LIMIT', async () => {
    const user = await aUserRow(cloned.db, 'cap-projects');
    const workspace = await cloned.db
      .insertInto('workspaces')
      .values({ name: 'W', slug: aUniqueSlug('capprj') })
      .returning('id')
      .executeTakeFirstOrThrow();
    await cloned.db
      .insertInto('workspace_members')
      .values({ workspace_id: workspace.id, user_id: user.userId, role: 'owner' })
      .execute();
    await sql`
      insert into projects (id, workspace_id, name, key, created_by)
      select uuidv7(), ${workspace.id}, 'Proje ' || n, 'P' || n, ${user.userId}
      from generate_series(1, ${PROJECTS_PER_WORKSPACE_MAX - 1}) as n`.execute(cloned.db);
    const make = async (name: string): Promise<string> =>
      await atomicallyOn(cloned.db)(async (transaction) => {
        const context = await requireWorkspaceMembership(transaction, user.userId, workspace.id);
        await createProject(transaction, fixedClock(NOW), context, {
          templateId: 'simple-list',
          name,
        });
        // Held a moment, so that the other has counted before this commits.
        await new Promise((resolve) => setTimeout(resolve, 150));
        return 'made';
      }).catch((error: unknown) => (error instanceof AppError ? error.body.code : String(error)));
    const outcomes = await Promise.all([make('İlk proje'), make('İkinci proje')]);
    expect(outcomes.sort()).toEqual(['PROJECTS_LIMIT', 'made']);
    const held = await cloned.db
      .selectFrom('projects')
      .select('id')
      .where('workspace_id', '=', workspace.id)
      .execute();
    expect(held).toHaveLength(PROJECTS_PER_WORKSPACE_MAX);
  }, 60_000);
});
