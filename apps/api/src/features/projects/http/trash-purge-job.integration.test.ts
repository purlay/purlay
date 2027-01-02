/**
 * The end of the trash as the build runs it (D-508, `jobs.ts`): `purge:trash`, a job of every process, deletes for good what has been
 * in the trash for its thirty days in every workspace, a batch a transaction until none is due: an archived project's too, and
 * that of a workspace that lost the grant or whose module the administrator stopped. It leaves what is not due and what was put back.
 *
 * @needs-modules projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import {
  CLONE_HOOK_MS,
  cloneIntegrationDatabase,
  closeIntegrationDatabase,
  sql,
  withRollback,
  type Executor,
} from '@purlay/db';
import { TRASH_KEPT_DAYS } from '@purlay/types';
import { composition, compositionFor } from '../../../composition';
import { holdWorkspacesAlone } from '../../../modules/auth/person-locks';
import { somebodyWaits } from '../../../testing/at-work';
import { aMovableClock, aRecordingLogger, NOW } from '../../../testing/doubles';
import { aGrant } from '../../../testing/facts';
import { aMemoryStore } from '../../../testing/storage';
import { watchStatements } from '../../../testing/statement-counter';
import { markLifted, markSuspended } from '../../../testing/suspension-world';
import { KEPT_AFTER_LIFT_DAYS } from '../../../platform/workspace-standing';
import {
  aBranch,
  aWorld,
  anItem,
  code,
  deleted,
  restore,
  restored,
  type World,
} from '../../../testing/trash-world';
import { withoutRequest } from '../../../platform/logging';

afterAll(async () => {
  await closeIntegrationDatabase();
});

const DAY_MS = 86_400_000;
/** Past every write of a world, whose clock goes on by milliseconds. */
const A_MINUTE = 60_000;

/** One run of the job `after` the worlds were made, over `carried`; answers how many deletions went. */
const runOnce = async (db: Executor, after: number, carried = composition): Promise<unknown> =>
  await withoutRequest(
    async () =>
      await carried.jobWork['purge:trash']?.({
        database: db,
        clock: aMovableClock(new Date(NOW.getTime() + after)),
        log: aRecordingLogger().log,
        storage: aMemoryStore(),
        appUrl: 'https://purlay.test',
        entitled: carried.entitledFor('projects', db),
        withMailer: async (use) => await use(undefined),
      }),
  );

const titlesIn = async (world: World): Promise<readonly string[]> =>
  (
    await world.db
      .selectFrom('work_items')
      .select('title')
      .where('workspace_id', '=', world.workspaceId)
      .orderBy('id')
      .execute()
  ).map((row) => row.title);

describe('integration: what has been in the trash for thirty days is deleted for good', () => {
  test('a day before nothing goes; past the days the whole deletion goes with what hung on it, recorded with nobody named, and a second pass finds nothing', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const { stage, task, sub } = await aBranch(world);
      const says = { body: 'Yanlarında gider' };
      expect((await world.call('mel', 'POST', `/work-items/${sub.id}/comments`, says)).status).toBe(
        201,
      );
      const back = await anItem(world, 'Geri gelen');
      const deletionId = await deleted(world, task);
      await restored(world, await deleted(world, back));
      const archived = { archived: true };
      expect(
        (await world.call('oz', 'PATCH', `/projects/${world.project.id}`, archived)).status,
      ).toBe(200);

      expect(await runOnce(db, (TRASH_KEPT_DAYS - 1) * DAY_MS)).toEqual({ deletions: 0 });
      expect(await titlesIn(world)).toHaveLength(4);

      const due = TRASH_KEPT_DAYS * DAY_MS + A_MINUTE;
      expect(await runOnce(db, due)).toEqual({ deletions: 1 });
      expect(await titlesIn(world)).toEqual([stage.title, 'Geri gelen']);
      expect(
        await db
          .selectFrom('work_item_comments')
          .select('id')
          .where('workspace_id', '=', world.workspaceId)
          .execute(),
      ).toEqual([]);
      const purged = async (): Promise<unknown> =>
        await db
          .selectFrom('audit_log')
          .select(['actor_user_id', 'target_id', 'metadata'])
          .where('workspace_id', '=', world.workspaceId)
          .where('action', '=', 'work_item.purged')
          .execute();
      const once = [{ actor_user_id: null, target_id: task.id, metadata: { children: '1' } }];
      expect(await purged()).toEqual(once);
      expect(code(await restore(world, deletionId))).toEqual([404, 'WORK_ITEM_NOT_FOUND']);

      expect(await runOnce(db, due)).toEqual({ deletions: 0 });
      expect(await purged()).toEqual(once);
    });
  });

  test('of two deletions in one workspace, a day apart, the one past its days goes and the other keeps its last day', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const [due, later] = [
        await anItem(world, 'Günü dolan'),
        await anItem(world, 'Bir günü kalan'),
      ];
      await deleted(world, due);
      const deletionId = await deleted(world, later);
      await db
        .updateTable('work_items')
        .set({ deleted_at: new Date(NOW.getTime() + DAY_MS) })
        .where('id', '=', later.id)
        .execute();
      expect(await runOnce(db, TRASH_KEPT_DAYS * DAY_MS + A_MINUTE)).toEqual({ deletions: 1 });
      expect(await titlesIn(world)).toEqual(['Bir günü kalan']);
      await restored(world, deletionId);
    });
  });

  test('takes a backlog of more than two batches whole in one run, a deletion larger than a batch among it, that of a workspace that lost the grant, and does so in a process that runs no module; a deleted workspace is left to its own purge', async () => {
    await withRollback(async (db) => {
      const granted = await aWorld(db);
      const lost = await aWorld(db);
      await aGrant(db, lost.workspaceId, 'projects', 'off');
      const ended = await aWorld(db);
      await db
        .updateTable('workspaces')
        .set({ deleted_at: NOW })
        .where('id', '=', ended.workspaceId)
        .execute();
      const inTheTrash = async (world: World, count: number): Promise<void> => {
        await sql`
          insert into work_items (id, workspace_id, title, deleted_at, deletion_id)
          select gen_random_uuid(), ${world.workspaceId}::uuid, 'Eski ' || n, ${NOW},
                 lpad(to_hex(n), 32, '0')::uuid
            from generate_series(1, ${count}::int) as n`.execute(db);
      };
      await inTheTrash(granted, 1_200);
      await inTheTrash(lost, 1);
      await inTheTrash(ended, 1);
      const large = await anItem(granted, 'Büyük');
      await sql`
        insert into work_items (id, workspace_id, title, project_id, type_id, status_id, number, rank, parent_id, parent_depth, depth)
        select gen_random_uuid(), workspace_id, 'Alt ' || n, project_id, type_id, status_id, 100 + n, 'a1', id, 1, 2
          from work_items, generate_series(1, 600) as n where id = ${large.id}::uuid`.execute(db);
      await deleted(granted, large);
      const kept = await anItem(granted, 'Kalan');

      expect(
        await runOnce(db, TRASH_KEPT_DAYS * DAY_MS + A_MINUTE, compositionFor('none')),
      ).toEqual({ deletions: 1_202 });
      expect(await titlesIn(granted)).toEqual([kept.title]);
      expect(await titlesIn(lost)).toEqual([]);
      expect(await titlesIn(ended)).toEqual(['Eski 1']);
    });
  });

  test(
    'one workspace that fails keeps no other’s trash: the job names it and fails',
    async () => {
      const cloned = await cloneIntegrationDatabase();
      try {
        const broken = await aWorld(cloned.db);
        const sound = await aWorld(cloned.db);
        for (const world of [broken, sound]) await deleted(world, await anItem(world, 'Eski'));
        await sql`
        create function refuse_purge() returns trigger language plpgsql as $$
        begin
          if old.workspace_id = ${sql.lit(broken.workspaceId)}::uuid then raise exception 'not this one'; end if;
          return old;
        end $$`.execute(cloned.db);
        await sql`create trigger refuse_purge before delete on work_items for each row execute function refuse_purge()`.execute(
          cloned.db,
        );
        const said = await runOnce(cloned.db, TRASH_KEPT_DAYS * DAY_MS + A_MINUTE).then(
          () => 'purged',
          (error: unknown) => String(error),
        );
        expect(said).toContain(`in 1 workspace(s): ${broken.workspaceId}`);
        expect(await titlesIn(broken)).toEqual(['Eski']);
        expect(await titlesIn(sound)).toEqual([]);
      } finally {
        await cloned.drop();
      }
    },
    CLONE_HOOK_MS,
  );

  test(
    'while somebody’s place in the workspace is being ended it waits its turn, and what it did not get to is the next run’s; one whose workspace was deleted meanwhile is left to its own purge',
    async () => {
      const cloned = await cloneIntegrationDatabase();
      try {
        const [busy, ended] = [await aWorld(cloned.db), await aWorld(cloned.db)];
        for (const world of [busy, ended]) await deleted(world, await anItem(world, 'Eski'));
        const due = TRASH_KEPT_DAYS * DAY_MS + A_MINUTE;
        const said = await cloned.db.transaction().execute(async (ending) => {
          await holdWorkspacesAlone(ending, [busy.workspaceId]);
          return await cloned.withFreshPool(async (impatient) => {
            await sql`set lock_timeout = '20ms'`.execute(impatient);
            return await runOnce(impatient, due).then(() => 'purged', String);
          });
        });
        expect(said).toContain(`in 1 workspace(s): ${busy.workspaceId}`);
        expect(await titlesIn(busy)).toEqual(['Eski']);
        expect(await titlesIn(ended)).toEqual([]);

        await deleted(ended, await anItem(ended, 'Sonradan'));
        let running: Promise<unknown> = Promise.resolve();
        await cloned.db.transaction().execute(async (ending) => {
          await holdWorkspacesAlone(ending, [busy.workspaceId, ended.workspaceId]);
          running = runOnce(cloned.db, due);
          await somebodyWaits(cloned.db);
          await ending
            .updateTable('workspaces')
            .set({ deleted_at: NOW })
            .where('id', '=', ended.workspaceId)
            .execute();
        });
        expect(await running).toEqual({ deletions: 1 });
        expect(await titlesIn(busy)).toEqual([]);
        expect(await titlesIn(ended)).toEqual(['Sonradan']);
      } finally {
        await cloned.drop();
      }
    },
    CLONE_HOOK_MS,
  );

  test(
    'a database that has not reached the trash has nothing to purge',
    async () => {
      const cloned = await cloneIntegrationDatabase();
      try {
        await sql`alter table work_items drop column deletion_id cascade`.execute(cloned.db);
        expect(await runOnce(cloned.db, 0, compositionFor('none'))).toEqual({ deletions: 0 });
        await sql`drop table work_items cascade`.execute(cloned.db);
        expect(await runOnce(cloned.db, 0, compositionFor('none'))).toEqual({ deletions: 0 });
      } finally {
        await cloned.drop();
      }
    },
    CLONE_HOOK_MS,
  );
});

describe('integration: the trash of a suspended workspace (D-569)', () => {
  const due = (TRASH_KEPT_DAYS + 1) * DAY_MS;
  const at = (after: number): Date => new Date(NOW.getTime() + after);
  /** A workspace with one item in its trash. */
  const aTrashed = async (db: Executor, title: string): Promise<World> => {
    const world = await aWorld(db);
    await deleted(world, await anItem(world, title));
    return world;
  };

  test('is kept whole however long it is suspended, and for a week after the lift, while another’s goes in the same run', async () => {
    await withRollback(async (db) => {
      const closed = await aTrashed(db, 'Kapalı');
      const open = await aTrashed(db, 'Açık');
      await markSuspended(db, closed.workspaceId, at(0));
      expect(await runOnce(db, due)).toEqual({ deletions: 1 });
      expect(await titlesIn(open)).toEqual([]);

      await markLifted(db, closed.workspaceId, at(due));
      const week = KEPT_AFTER_LIFT_DAYS * DAY_MS;
      expect(await runOnce(db, due + week - A_MINUTE)).toEqual({ deletions: 0 });
      expect(await titlesIn(closed)).toEqual(['Kapalı']);
      expect(await runOnce(db, due + week)).toEqual({ deletions: 1 });
      expect(await titlesIn(closed)).toEqual([]);
    });
  });

  test('a suspension between the listing and a workspace’s batch deletes nothing of it', async () => {
    await withRollback(async (db) => {
      const world = await aTrashed(db, 'Kapalı');
      let closed = false;
      const watched = watchStatements(db, async (statement) => {
        if (closed || !statement.startsWith('select distinct "work_items"."workspace_id"')) return;
        closed = true;
        await markSuspended(db, world.workspaceId, at(due));
      });
      expect(await runOnce(watched, due)).toEqual({ deletions: 0 });
      expect(closed).toBe(true);
      expect(await titlesIn(world)).toEqual(['Kapalı']);
    });
  });
});
