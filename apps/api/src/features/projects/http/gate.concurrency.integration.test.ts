/**
 * A gate and its items, written at once (design §6.6): a stage's close locks the stage for update and counts its open items,
 * and an item's write locks its stage for key share and reads it open, so the two take turns and a race never leaves a closed
 * stage over an open item. On a cloned database, because commit order is the behaviour under test and the harness's one
 * rolled-back transaction has none (D-46).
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
  type Transaction,
} from '@purlay/db';
import { fixedClock } from '../../../platform/clock';
import { AppError } from '../../../platform/errors';
import { permissionTable } from '../../../platform/module-kit/permissions';
import type { FactPublisher } from '../../../platform/ports/fact-publisher';
import type { NotificationSink } from '../../../platform/ports/notification-sink';
import { requireWorkspaceMembership, type WorkspaceContext } from '../../../platform/tenancy';
import { atomicallyOn } from '../../../platform/transactions';
import { NOW } from '../../../testing/doubles';
import { aUniqueSlug, aUserRow } from '../../../testing/users';
import { projectsModule } from '../module';
import { createProject, replaceProjectTypes } from '../projects';
import { liveItems } from '../live-items';
import { deleteWorkItem } from '../trash';
import { createWorkItem, updateWorkItem } from '../work-items';

/** Nobody is assigned here, so nobody is told: a sink that is never asked. */
const noInbox: NotificationSink = {
  notify: () => Promise.reject(new Error('nobody is assigned in this test')),
  notifyIn: () => Promise.resolve(undefined),
  notifyMany: () => Promise.resolve([]),
  notifyManyIn: () => Promise.resolve([]),
  announce: () => Promise.resolve(),
};

/** A close and a reopen are changes of status, which tell the build; what they tell is another test's. */
const facts: FactPublisher = () => Promise.resolve();

const permissions = permissionTable(projectsModule.manifest.permissions);
const clock = fixedClock(NOW);

/** Long enough that the other side has asked for its lock before this side commits, short enough for fifty rounds. */
const HOLD_MS = 30;
const ROUNDS = 50;

const hold = async (): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, HOLD_MS));
};

let cloned: ClonedDatabase;

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
}, CLONE_HOOK_MS);

afterAll(async () => {
  await cloned.drop();
}, DROP_HOOK_MS);

interface Setting {
  readonly workspaceId: string;
  readonly ownerId: string;
  readonly projectId: string;
  readonly stageTypeId: string;
  readonly doneStatusId: string;
}

/** A workspace whose owner leads a project with a container type. */
const aSetting = async (): Promise<Setting> => {
  const owner = await aUserRow(cloned.db, 'gate');
  const workspace = await cloned.db
    .insertInto('workspaces')
    .values({ name: 'W', slug: aUniqueSlug('gate') })
    .returning('id')
    .executeTakeFirstOrThrow();
  await cloned.db
    .insertInto('workspace_members')
    .values({ workspace_id: workspace.id, user_id: owner.userId, role: 'owner' })
    .execute();
  return await atomicallyOn(cloned.db)(async (transaction) => {
    const context = await requireWorkspaceMembership(transaction, owner.userId, workspace.id);
    const made = await createProject(transaction, clock, context, {
      templateId: 'simple-list',
      name: 'Kapılar',
      leadId: owner.userId,
    });
    const [task] = made.types;
    const done = made.statuses.find((status) => status.category === 'done');
    if (task === undefined || done === undefined) throw new Error('no shape');
    const shaped = await replaceProjectTypes(transaction, clock, context, made.id, {
      types: [
        { id: task.id, name: task.name, glyph: task.glyph, contains: false },
        { name: 'Aşama', glyph: 'stage', contains: true },
      ],
    });
    const stage = shaped.types.find((type) => type.contains);
    if (stage === undefined) throw new Error('no stage type');
    return {
      workspaceId: workspace.id,
      ownerId: owner.userId,
      projectId: made.id,
      stageTypeId: stage.id,
      doneStatusId: done.id,
    };
  });
};

/** An open stage holding one done item, made and committed before the race. */
const aStageWithADoneItem = async (
  setting: Setting,
): Promise<{ readonly stageId: string; readonly itemId: string }> =>
  await atomicallyOn(cloned.db)(async (transaction) => {
    const context = await requireWorkspaceMembership(
      transaction,
      setting.ownerId,
      setting.workspaceId,
    );
    const stage = await createWorkItem(
      transaction,
      clock,
      context,
      permissions,
      { title: 'Stage', projectId: setting.projectId, typeId: setting.stageTypeId },
      noInbox,
    );
    const item = await createWorkItem(
      transaction,
      clock,
      context,
      permissions,
      {
        title: 'Item',
        projectId: setting.projectId,
        parentId: stage.item.id,
        statusId: setting.doneStatusId,
      },
      noInbox,
    );
    return { stageId: stage.item.id, itemId: item.item.id };
  });

/** A stage holding an open task holding one done sub-task (D-366), made and committed before the race. */
const aTaskWithADoneSubItem = async (
  setting: Setting,
): Promise<{ readonly taskId: string; readonly subId: string }> =>
  await atomicallyOn(cloned.db)(async (transaction) => {
    const context = await requireWorkspaceMembership(
      transaction,
      setting.ownerId,
      setting.workspaceId,
    );
    const stage = await createWorkItem(
      transaction,
      clock,
      context,
      permissions,
      { title: 'Stage', projectId: setting.projectId, typeId: setting.stageTypeId },
      noInbox,
    );
    const task = await createWorkItem(
      transaction,
      clock,
      context,
      permissions,
      { title: 'Task', projectId: setting.projectId, parentId: stage.item.id },
      noInbox,
    );
    const sub = await createWorkItem(
      transaction,
      clock,
      context,
      permissions,
      {
        title: 'Sub',
        projectId: setting.projectId,
        parentId: task.item.id,
        statusId: setting.doneStatusId,
      },
      noInbox,
    );
    return { taskId: task.item.id, subId: sub.item.id };
  });

/** One side of a race: its write, held a moment before it commits; what it was answered, by code. */
const side = async (
  setting: Setting,
  done: string,
  write: (transaction: Transaction, context: WorkspaceContext) => Promise<unknown>,
): Promise<string> =>
  await atomicallyOn(cloned.db)(async (transaction) => {
    const context = await requireWorkspaceMembership(
      transaction,
      setting.ownerId,
      setting.workspaceId,
    );
    await write(transaction, context);
    await hold();
    return done;
  }).catch((error: unknown) => (error instanceof AppError ? error.body.code : String(error)));

const closedOverOpen = async (workspaceId: string): Promise<number> => {
  const { rows } = await sql<{ count: string }>`
    select count(*) as count from work_items c join work_items k on k.parent_id = c.id
    where c.state = 'done' and k.state = 'open' and c.workspace_id = ${workspaceId}`.execute(
    cloned.db,
  );
  return Number(rows[0]?.count);
};

describe('integration: a stage closed while its item is reopened', () => {
  test(`in ${String(ROUNDS)} races one side wins and the other is told why, and no stage is left closed over an open item`, async () => {
    const setting = await aSetting();
    for (let round = 0; round < ROUNDS; round += 1) {
      const { stageId, itemId } = await aStageWithADoneItem(setting);
      const close = async (): Promise<string> =>
        await side(setting, 'closed', async (transaction, context) => {
          await updateWorkItem(
            transaction,
            clock,
            context,
            permissions,
            stageId,
            { state: 'done' },
            noInbox,
            facts,
          );
        });
      const reopen = async (): Promise<string> =>
        await side(setting, 'reopened', async (transaction, context) => {
          await updateWorkItem(
            transaction,
            clock,
            context,
            permissions,
            itemId,
            { state: 'open' },
            noInbox,
            facts,
          );
        });
      // Each starts first in turn, so neither lock is always the one taken first.
      const outcomes =
        round % 2 === 0
          ? await Promise.all([close(), reopen()])
          : await Promise.all([reopen(), close()]);
      expect([
        ['CONTAINER_DONE', 'closed'],
        ['STAGE_HAS_OPEN_ITEMS', 'reopened'],
      ]).toContainEqual(outcomes.sort());
    }
    expect(await closedOverOpen(setting.workspaceId)).toBe(0);
  }, 60_000);

  test('a stage deleted while its item is reopened: they take turns, and neither meets a deadlock', async () => {
    const setting = await aSetting();
    for (let round = 0; round < 5; round += 1) {
      const { stageId, itemId } = await aStageWithADoneItem(setting);
      // The item's write holds the item and then asks for its stage, which the delete is given in between.
      const reopen = side(setting, 'reopened', async (transaction, context) => {
        await transaction
          .selectFrom('work_items')
          .select('id')
          .where('id', '=', itemId)
          .forUpdate()
          .execute();
        await hold();
        await updateWorkItem(
          transaction,
          clock,
          context,
          permissions,
          itemId,
          { state: 'open' },
          noInbox,
          facts,
        );
      });
      await new Promise((resolve) => setTimeout(resolve, HOLD_MS / 3));
      const remove = side(setting, 'deleted', async (transaction, context) => {
        await deleteWorkItem(transaction, clock, context, permissions, stageId, noInbox);
      });
      expect((await Promise.all([reopen, remove])).sort()).toEqual(['deleted', 'reopened']);
      const left = await cloned.db
        .selectFrom(liveItems())
        .select('id')
        .where('id', 'in', [stageId, itemId])
        .execute();
      expect(left).toEqual([]);
    }
  }, 60_000);

  test('a sweep over many items (a member who left, an erasure) while an item in a stage is reopened: neither meets a deadlock', async () => {
    const setting = await aSetting();
    for (let round = 0; round < 5; round += 1) {
      const { stageId, itemId } = await aStageWithADoneItem(setting);
      const reopen = side(setting, 'reopened', async (transaction, context) => {
        await transaction
          .selectFrom('work_items')
          .select('id')
          .where('id', '=', itemId)
          .forUpdate()
          .execute();
        await hold();
        await updateWorkItem(
          transaction,
          clock,
          context,
          permissions,
          itemId,
          { state: 'open' },
          noInbox,
          facts,
        );
      });
      await new Promise((resolve) => setTimeout(resolve, HOLD_MS / 3));
      // An update of many rows locks each as it reaches it, here the stage before its item: as `facts.ts` and the erasure
      // hook do for whatever rows their scan meets in that order. It changes no key, and the gate's read of the stage must
      // not wait for it.
      const sweep = side(setting, 'swept', async (transaction) => {
        for (const id of [stageId, itemId]) {
          await transaction
            .updateTable('work_items')
            .set({ assignee_id: null })
            .where('id', '=', id)
            .execute();
        }
      });
      expect((await Promise.all([reopen, sweep])).sort()).toEqual(['reopened', 'swept']);
    }
    expect(await closedOverOpen(setting.workspaceId)).toBe(0);
  }, 60_000);
});

describe('integration: a task finished while its sub-item is reopened or added, two levels down (D-366)', () => {
  test(`in ${String(ROUNDS)} races one side wins and the other is told why, and no task is left done over an open sub-item`, async () => {
    const setting = await aSetting();
    for (let round = 0; round < ROUNDS; round += 1) {
      const { taskId, subId } = await aTaskWithADoneSubItem(setting);
      const finish = async (): Promise<string> =>
        await side(setting, 'finished', async (transaction, context) => {
          await updateWorkItem(
            transaction,
            clock,
            context,
            permissions,
            taskId,
            { state: 'done' },
            noInbox,
            facts,
          );
        });
      // Every other round the sub-item side adds a new open sub-item instead of reopening the done one.
      const reopenOrAdd = async (): Promise<string> =>
        await side(setting, 'opened', async (transaction, context) => {
          if (round % 4 < 2) {
            await updateWorkItem(
              transaction,
              clock,
              context,
              permissions,
              subId,
              { state: 'open' },
              noInbox,
              facts,
            );
          } else {
            await createWorkItem(
              transaction,
              clock,
              context,
              permissions,
              { title: 'Late sub-item', projectId: setting.projectId, parentId: taskId },
              noInbox,
            );
          }
        });
      const outcomes =
        round % 2 === 0
          ? await Promise.all([finish(), reopenOrAdd()])
          : await Promise.all([reopenOrAdd(), finish()]);
      expect([
        ['CONTAINER_DONE', 'finished'],
        ['STAGE_HAS_OPEN_ITEMS', 'opened'],
      ]).toContainEqual(outcomes.sort());
    }
    expect(await closedOverOpen(setting.workspaceId)).toBe(0);
  }, 120_000);
});
