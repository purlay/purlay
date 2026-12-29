/**
 * The trash written by two at once (D-508): each pair takes turns over the deletion's rows, the second finds what the first left, and
 * neither fails as a deadlock's victim. Raced here are a restore, a delete for good and the clock's purge over one deletion; a
 * restore against the delete of the parent it goes back under, against its project's delete and against a new item at the project's
 * limit; and the purge against an erasure that takes the same person off the items it deletes.
 *
 * The two are met over a lock by `testing/in-turn.ts`, which leaves nothing to chance or to a clock.
 *
 * @needs-modules projects
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test';
import {
  cloneIntegrationDatabase,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  sql,
  type ClonedDatabase,
} from '@purlay/db';
import {
  TRASH_ITEMS_MAX,
  TRASH_KEPT_DAYS,
  WORK_ITEMS_PER_PROJECT_MAX,
  type WorkItem,
} from '@purlay/types';
import { holdWorkspace } from '../../../modules/auth/person-locks';
import { fixedClock } from '../../../platform/clock';
import { permissionTable } from '../../../platform/module-kit/permissions';
import { requireWorkspaceMembership } from '../../../platform/tenancy';
import { atomicallyOn, type Atomically } from '../../../platform/transactions';
import { NOW } from '../../../testing/doubles';
import {
  inTurn as metOn,
  noInbox,
  racingWriter,
  type RacingWriter as Writer,
} from '../../../testing/in-turn';
import {
  aWorld,
  anItem,
  deleted,
  fillTheTrash,
  nextClock,
  person,
  statusId,
  typeId,
  type World,
} from '../../../testing/trash-world';
import { decideIdea } from '../ideas/idea-decisions';
import { projectsModule } from '../module';
import { deleteProject } from '../projects';
import { deleteWorkItem } from '../trash';
import { emptyTrash } from '../trash-empty';
import { purgeDeletion, PURGE_BATCH_ITEMS, purgeTrash } from '../trash-purge';
import { restoreDeletion } from '../trash-restore';
import { createWorkItem, updateWorkItem } from '../work-items';

/** Each test makes a world for every order; and a writer that never comes to wait is named before this ends it. */
setDefaultTimeout(60_000);

const permissions = permissionTable(projectsModule.manifest.permissions);
const PAST_ITS_DAYS = fixedClock(new Date(NOW.getTime() + (TRASH_KEPT_DAYS + 1) * 86_400_000));

let cloned: ClonedDatabase;

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
}, CLONE_HOOK_MS);

afterAll(async () => {
  await cloned.drop();
}, DROP_HOOK_MS);

const writer = (world: World, write: Parameters<typeof racingWriter>[2]): Writer =>
  racingWriter(cloned, world, write);

const inTurn = async (first: Writer, second: Writer): ReturnType<typeof metOn> =>
  await metOn(cloned, first, second);

const restoring = (world: World, deletionId: string): Writer =>
  writer(world, async (transaction, context) => {
    const { movedToTop } = await restoreDeletion(
      transaction,
      nextClock(),
      context,
      permissions,
      deletionId,
    );
    return movedToTop ? 'restored to the top' : 'restored';
  });

const purging = (world: World, deletionId: string): Writer =>
  writer(world, async (transaction, context) => {
    await purgeDeletion(transaction, nextClock(), context, permissions, deletionId);
    return 'purged';
  });

const theClock = (world: World): Writer =>
  writer(
    world,
    async (transaction) =>
      `${String(await purgeTrash(transaction, PAST_ITS_DAYS, world.workspaceId))} purged`,
  );

/** The owner empties the project's trash, a transaction a batch. */
const emptying =
  (world: World): Writer =>
  async () => {
    const { userId } = person(world, 'oz');
    const context = await requireWorkspaceMembership(cloned.db, userId, world.workspaceId);
    const inTransaction: Atomically = async (batch) =>
      await atomicallyOn(cloned.db)(async (transaction) => {
        await holdWorkspace(transaction, world.workspaceId);
        return await batch(transaction);
      });
    const { items } = await emptyTrash(inTransaction, nextClock(), context, permissions, {
      projectId: world.project.id,
      through: 'ffffffff-ffff-ffff-ffff-ffffffffffff',
    });
    return `${String(items)} emptied`;
  };

const deleting = (world: World, itemId: string): Writer =>
  writer(world, async (transaction, context) => {
    await deleteWorkItem(transaction, nextClock(), context, permissions, itemId, noInbox);
    return 'deleted';
  });

/** How many rows the items have, and how many of them are in the trash. */
const standing = async (world: World): Promise<readonly [number, number]> => {
  const rows = await cloned.db
    .selectFrom('work_items')
    .select('deletion_id')
    .where('workspace_id', '=', world.workspaceId)
    .execute();
  return [rows.length, rows.filter((row) => row.deletion_id !== null).length];
};

/** A task with a sub-task under it, in the trash as one deletion. */
const aDeletion = async (): Promise<{ readonly world: World; readonly deletionId: string }> => {
  const world = await aWorld(cloned.db);
  const task = await anItem(world, 'Yarışan');
  await anItem(world, 'Altı', { parentId: task.id });
  return { world, deletionId: await deleted(world, task) };
};

describe('integration: two at once over one deletion', () => {
  const GONE = 'WORK_ITEM_NOT_FOUND';
  const back: readonly [number, number] = [2, 0];
  const away: readonly [number, number] = [0, 0];
  const races: readonly {
    readonly name: string;
    readonly pair: (world: World, deletionId: string) => readonly [Writer, Writer];
    readonly met: readonly [string, string];
    readonly left: readonly [number, number];
  }[] = [
    {
      name: 'two restores: the second finds nothing to put back',
      pair: (world, id) => [restoring(world, id), restoring(world, id)],
      met: ['restored', GONE],
      left: back,
    },
    {
      name: 'a restore, then a delete for good: the items stay',
      pair: (world, id) => [restoring(world, id), purging(world, id)],
      met: ['restored', GONE],
      left: back,
    },
    {
      name: 'a delete for good, then a restore: the items are gone',
      pair: (world, id) => [purging(world, id), restoring(world, id)],
      met: ['purged', GONE],
      left: away,
    },
    {
      name: 'a restore, then the clock’s purge: the items stay',
      pair: (world, id) => [restoring(world, id), theClock(world)],
      met: ['restored', '0 purged'],
      left: back,
    },
    {
      name: 'the clock’s purge, then a restore: the items are gone',
      pair: (world, id) => [theClock(world), restoring(world, id)],
      met: ['1 purged', GONE],
      left: away,
    },
    {
      name: 'a delete for good while the clock purges: one of them deletes',
      pair: (world, id) => [theClock(world), purging(world, id)],
      met: ['1 purged', GONE],
      left: away,
    },
    {
      name: 'the clock’s purge of two processes: once',
      pair: (world) => [theClock(world), theClock(world)],
      met: ['1 purged', '0 purged'],
      left: away,
    },
  ];
  for (const { name, pair, met, left } of races)
    test(name, async () => {
      const { world, deletionId } = await aDeletion();
      const [first, second] = pair(world, deletionId);
      expect(await inTurn(first, second)).toEqual({ queued: true, first: met[0], second: met[1] });
      expect(await standing(world)).toEqual(left);
    });

  test('two deletes of one item: one deletion', async () => {
    const world = await aWorld(cloned.db);
    const item = await anItem(world, 'İki kez');
    expect(await inTurn(deleting(world, item.id), deleting(world, item.id))).toEqual({
      queued: true,
      first: 'deleted',
      second: GONE,
    });
    expect(await standing(world)).toEqual([1, 1]);
  });
});

describe('integration: a trash emptied while somebody else takes a whole batch of it', () => {
  test('goes on to what is left', async () => {
    const world = await aWorld(cloned.db);
    await fillTheTrash(world, PURGE_BATCH_ITEMS + 7, world.project.id);
    expect(await inTurn(theClock(world), emptying(world))).toEqual({
      queued: true,
      first: `${String(PURGE_BATCH_ITEMS)} purged`,
      second: '7 emptied',
    });
    expect(await standing(world)).toEqual([0, 0]);
  });
});

describe('integration: a restore against what it goes back into', () => {
  test('the idea it was made from decided anew meanwhile: its work where the restore was first, its work no more where the decision was', async () => {
    for (const restoreFirst of [true, false]) {
      const world = await aWorld(cloned.db);
      const ideaId = randomUUID();
      const asked = async (path: string, body: unknown): Promise<unknown> => {
        const answer = await world.call('oz', 'POST', path, body);
        expect(answer.status).toBeLessThan(300);
        return answer.body;
      };
      await asked('/ideas', {
        id: ideaId,
        title: 'Karar değişen',
        detail: { kind: 'idea' },
        source: 'web',
      });
      const { eventId } = (await asked(`/ideas/${ideaId}/decision`, {
        value: 'do',
        basedOn: null,
      })) as { eventId: string };
      const { items } = (await asked(`/ideas/${ideaId}/convert`, {
        id: randomUUID(),
        projectId: world.project.id,
        shape: 'single',
      })) as { items: readonly [WorkItem] };
      const deletionId = await deleted(world, items[0]);
      const restore = restoring(world, deletionId);
      const decide = writer(world, async (transaction, context) => {
        await decideIdea(
          transaction,
          nextClock(),
          context,
          ideaId,
          { value: 'no', reason: 'Vazgeçildi', basedOn: eventId },
          noInbox,
        );
        return 'decided anew';
      });
      const met = restoreFirst ? await inTurn(restore, decide) : await inTurn(decide, restore);
      const work = await cloned.db
        .selectFrom('idea_work_items')
        .select('work_item_id')
        .where('idea_id', '=', ideaId)
        .execute();
      expect({ restoreFirst, ...met, work: work.length }).toEqual(
        restoreFirst
          ? { restoreFirst, queued: true, first: 'restored', second: 'decided anew', work: 1 }
          : { restoreFirst, queued: true, first: 'decided anew', second: 'restored', work: 0 },
      );
    }
  });

  test('its parent deleted meanwhile: under it and gone with it, or at the top of the project, and never under an item nobody sees', async () => {
    for (const restoreFirst of [true, false]) {
      const world = await aWorld(cloned.db);
      const parent = await anItem(world, 'Üst');
      const child = await anItem(world, 'Alt', { parentId: parent.id });
      const deletionId = await deleted(world, child);
      const [restore, remove] = [restoring(world, deletionId), deleting(world, parent.id)];
      // The delete looked at the branch before the child was back under it, and takes it along all the same.
      const met = restoreFirst ? await inTurn(restore, remove) : await inTurn(remove, restore);
      expect({ restoreFirst, ...met }).toEqual(
        restoreFirst
          ? { restoreFirst, queued: true, first: 'restored', second: 'deleted' }
          : { restoreFirst, queued: true, first: 'deleted', second: 'restored to the top' },
      );
      const orphans = await cloned.db
        .selectFrom('work_items as child')
        .innerJoin('work_items as parent', 'parent.id', 'child.parent_id')
        .select('child.id')
        .where('child.workspace_id', '=', world.workspaceId)
        .where('child.deletion_id', 'is', null)
        .where('parent.deletion_id', 'is not', null)
        .execute();
      expect({ restoreFirst, orphans }).toEqual({ restoreFirst, orphans: [] });
    }
  });

  test('an item made under one that is being deleted goes with it, though the delete had looked at the branch before', async () => {
    const world = await aWorld(cloned.db);
    const parent = await anItem(world, 'Üst');
    const middle = await anItem(world, 'Orta', { parentId: parent.id });
    const make = writer(world, async (transaction, context) => {
      const input = { title: 'Yeni', projectId: world.project.id, parentId: middle.id };
      await createWorkItem(transaction, nextClock(), context, permissions, input, noInbox);
      return 'made';
    });
    expect(await inTurn(make, deleting(world, parent.id))).toEqual({
      queued: true,
      first: 'made',
      second: 'deleted',
    });
    expect(await standing(world)).toEqual([3, 3]);
  });

  test('an item moved under one that is being deleted goes with it, though the move holds no project the delete waits for', async () => {
    const world = await aWorld(cloned.db);
    const parent = await anItem(world, 'Üst');
    const middle = await anItem(world, 'Orta', { parentId: parent.id });
    const moved = await anItem(world, 'Taşınan');
    const move = writer(world, async (transaction, context) => {
      const input = { parentId: middle.id };
      const facts = (): Promise<void> => Promise.resolve();
      await updateWorkItem(
        transaction,
        nextClock(),
        context,
        permissions,
        moved.id,
        input,
        noInbox,
        facts,
      );
      return 'moved';
    });
    expect(await inTurn(move, deleting(world, parent.id))).toEqual({
      queued: true,
      first: 'moved',
      second: 'deleted',
    });
    expect(await standing(world)).toEqual([3, 3]);
  });

  test('its project deleted meanwhile: whoever is first, both finish and nothing is left', async () => {
    for (const restoreFirst of [true, false]) {
      const { world, deletionId } = await aDeletion();
      const restore = restoring(world, deletionId);
      const remove = writer(world, async (transaction, context) => {
        await deleteProject(transaction, nextClock(), context, permissions, world.project.id);
        return 'deleted';
      });
      expect(restoreFirst ? await inTurn(restore, remove) : await inTurn(remove, restore)).toEqual({
        queued: true,
        first: restoreFirst ? 'restored' : 'deleted',
        second: restoreFirst ? 'deleted' : 'WORK_ITEM_NOT_FOUND',
      });
      expect(await standing(world)).toEqual([0, 0]);
    }
  });

  test('the last places of a project taken by a new item meanwhile: the restore is refused, and the project never holds more than its limit', async () => {
    const { world, deletionId } = await aDeletion();
    await sql`
      insert into work_items (id, workspace_id, title, project_id, type_id, status_id, number, depth, rank)
      select gen_random_uuid(), ${world.workspaceId}::uuid, 'Dolgu ' || n, ${world.project.id}::uuid,
             ${typeId(world.project, false)}::uuid, ${statusId(world.project, 'open')}::uuid, 100 + n, 1, 'a1'
        from generate_series(1, ${WORK_ITEMS_PER_PROJECT_MAX - 2}::int) as n`.execute(cloned.db);
    const make = writer(world, async (transaction, context) => {
      const input = { title: 'Araya giren', projectId: world.project.id };
      await createWorkItem(transaction, nextClock(), context, permissions, input, noInbox);
      return 'made';
    });
    expect(await inTurn(make, restoring(world, deletionId))).toEqual({
      queued: true,
      first: 'made',
      second: 'PROJECT_ITEMS_LIMIT',
    });
  });
});

describe('integration: two deletes for the last place of a trash', () => {
  /** Two items, and a trash with one place left; `projectId` null for that of the items in no project. */
  const oneLeft = async (inProject: boolean): Promise<readonly [World, WorkItem, WorkItem]> => {
    const world = await aWorld(cloned.db);
    const projectId = inProject ? world.project.id : null;
    const place = { projectId: projectId ?? undefined };
    const pair = [await anItem(world, 'Biri', place), await anItem(world, 'Öteki', place)] as const;
    await fillTheTrash(world, TRASH_ITEMS_MAX - 1, projectId);
    return [world, ...pair];
  };
  for (const [name, inProject] of [
    ['a project’s', true],
    ['that of the items in no project', false],
  ] as const)
    test(`${name}: one is deleted and the other refused, and the trash never holds more than its limit`, async () => {
      const [world, one, other] = await oneLeft(inProject);
      expect(await inTurn(deleting(world, one.id), deleting(world, other.id))).toEqual({
        queued: true,
        first: 'deleted',
        second: 'TRASH_LIMIT',
      });
      expect((await standing(world))[1]).toBe(TRASH_ITEMS_MAX);
    });

  test('an item moved to another project meanwhile: its delete is told so, and it is not counted under the wrong row', async () => {
    const [world, one] = await oneLeft(true);
    const move = writer(world, async (transaction, context) => {
      await updateWorkItem(
        transaction,
        nextClock(),
        context,
        permissions,
        one.id,
        { projectId: null },
        noInbox,
        () => Promise.resolve(),
      );
      return 'moved';
    });
    expect(await inTurn(move, deleting(world, one.id))).toMatchObject({
      queued: true,
      first: 'moved',
      second: 'WORK_ITEM_CHANGED',
    });
  });
});

describe('integration: the clock’s purge against what reaches a person’s every item', () => {
  test('an erasure takes the same items off the same person: whoever is first, both finish', async () => {
    for (const purgeFirst of [true, false]) {
      const world = await aWorld(cloned.db);
      const bob = person(world, 'bob').userId;
      // Two deletions made in the other order than their items, so a purge deletion by deletion would meet the erasure crosswise.
      const items = [
        await anItem(world, 'Bir', { assigneeId: bob }),
        await anItem(world, 'İki', { assigneeId: bob }),
      ];
      for (const item of items.toReversed()) await deleted(world, item);
      const erase = writer(world, async (transaction) => {
        await projectsModule.userErased(transaction, bob);
        return 'erased';
      });
      const purge = theClock(world);
      expect(purgeFirst ? await inTurn(purge, erase) : await inTurn(erase, purge)).toEqual({
        queued: true,
        first: purgeFirst ? '2 purged' : 'erased',
        second: purgeFirst ? 'erased' : '2 purged',
      });
      expect(await standing(world)).toEqual([0, 0]);
    }
  });
});
