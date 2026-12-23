/**
 * What projects gives the core's walks of every module (`module-lifecycle.integration.test.ts`): the rows its seed leaves for
 * erasure, purge and export to be proven on, the core's tables it may read, and the workspaces a person's export looks in.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { closeIntegrationDatabase, TABLE_OWNERS, withRollback } from '@purlay/db';
import { messageId } from '@purlay/types';
import { aRoom } from '../../testing/rooms';
import { aUserRow } from '../../testing/users';
import { projectsPersonalExport } from './personal-export';
import { CORE_READS } from './schema';
import { seedLifecycle } from './testing';

afterAll(closeIntegrationDatabase);

/** Since when the server records events: one row the set's own migration writes, of no workspace. */
const OF_THE_SERVER = 'project_events_since';

const owned = Object.entries(TABLE_OWNERS).flatMap(([table, owner]) =>
  owner === 'projects' && table !== OF_THE_SERVER ? [table] : [],
);

describe('integration: what projects leaves in a workspace', () => {
  test('the seed writes a row of every table projects keeps of a workspace: one it forgot is erased, purged and exported by no test', async () => {
    await withRollback(async (db) => {
      const { workspaceId } = await aRoom(db, ['member']);
      await seedLifecycle(db, workspaceId);
      const empty: string[] = [];
      for (const table of owned) {
        const row = await db
          // Each of them has the column; one of them stands for all in the type.
          .selectFrom(table as 'projects')
          .select('workspace_id')
          .where('workspace_id', '=', workspaceId)
          .limit(1)
          .executeTakeFirst();
        if (row === undefined) empty.push(table);
      }
      expect(owned.length).toBeGreaterThan(0);
      expect(empty).toEqual([]);
    });
  });

  test('a person’s export looks in each workspace they left something in, and in no other', async () => {
    await withRollback(async (db) => {
      const person = await aUserRow(db, 'person');
      const found = async (): Promise<string[]> => {
        const workspaces: string[] = [];
        for (const query of projectsPersonalExport.workspaces(person.userId)) {
          const { rows } = await query.execute(db);
          workspaces.push(...rows.map((row) => (row as { workspace_id: string }).workspace_id));
        }
        return workspaces.sort();
      };
      const seeded = async (): Promise<string> => {
        const { workspaceId } = await aRoom(db, ['colleague']);
        await seedLifecycle(db, workspaceId);
        return workspaceId;
      };
      await seeded();
      expect(await found()).toEqual([]);

      const [made, given, led, said, followed] = [
        await seeded(),
        await seeded(),
        await seeded(),
        await seeded(),
        await seeded(),
      ];
      for (const [workspaceId, column] of [
        [made, 'created_by'],
        [given, 'assignee_id'],
      ] as const)
        await db
          .updateTable('work_items')
          .set({ [column]: person.userId })
          .where('workspace_id', '=', workspaceId)
          .where('number', '=', 1)
          .execute();
      await db
        .updateTable('projects')
        .set({ lead_id: person.userId })
        .where('workspace_id', '=', led)
        .execute();
      const itemIn = async (workspaceId: string): Promise<string> =>
        (
          await db
            .selectFrom('work_items')
            .select('id')
            .where('workspace_id', '=', workspaceId)
            .where('number', '=', 1)
            .executeTakeFirstOrThrow()
        ).id;
      await db
        .insertInto('work_item_comments')
        .values({
          id: messageId(new Date('2026-01-01T00:00:00Z')),
          workspace_id: said,
          item_id: await itemIn(said),
          author_id: person.userId,
          body: 'theirs',
        })
        .execute();
      await db
        .insertInto('work_item_followers')
        .values({
          workspace_id: followed,
          item_id: await itemIn(followed),
          user_id: person.userId,
        })
        .execute();
      expect(await found()).toEqual([made, given, led, said, followed].sort());
    });
  });

  test('the tables projects reads beside its own are the core’s, no other module’s', () => {
    expect(CORE_READS.map((table) => TABLE_OWNERS[table])).toEqual(CORE_READS.map(() => 'core'));
  });
});
