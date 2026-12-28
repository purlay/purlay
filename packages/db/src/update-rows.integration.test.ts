/**
 * Many rows written in one statement (`update-rows.ts`): each its own values, of every type an item has, and nothing else touched.
 *
 * @needs-modules projects
 */
import { describe, expect, test } from 'bun:test';
import type { DB } from './schema';
import { withRollback } from './testing';
import { updateRows } from './update-rows';

describe('integration: many rows in one statement', () => {
  test('gives each row its own values, cleared ones too, and leaves the other rows and columns', async () => {
    await withRollback(async (tx) => {
      const { id: workspaceId } = await tx
        .insertInto('workspaces')
        .values({ name: 'Çok', slug: `cok-${crypto.randomUUID()}` })
        .returning('id')
        .executeTakeFirstOrThrow();
      const ids = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()] as const;
      await tx
        .insertInto('work_items')
        .values(
          ids.map((id) => ({
            id,
            workspace_id: workspaceId,
            title: 'Önce',
            due_on: '2026-03-01',
          })),
        )
        .execute();
      await updateRows(
        tx,
        'work_items',
        ['title', 'due_on', 'state', 'completed_at', 'priority'],
        [
          {
            id: ids[0],
            title: `Çatı'nın "işi"; \\`,
            due_on: '2026-12-31',
            state: 'done',
            completed_at: '2026-05-06T07:08:09.123Z',
            priority: 'high',
          },
          {
            id: ids[1],
            title: 'İkinci',
            due_on: null,
            state: 'open',
            completed_at: null,
            priority: 'none',
          },
        ],
      );
      const rows = await tx
        .selectFrom('work_items')
        .select((row) => [
          'title',
          'state',
          'priority',
          'completed_at',
          'workspace_id',
          row.cast<string | null>('due_on', 'text').as('due'),
        ])
        .where('id', 'in', ids)
        .orderBy('title')
        .execute();
      const same = { workspace_id: workspaceId };
      expect(rows).toEqual([
        {
          ...same,
          title: `Çatı'nın "işi"; \\`,
          state: 'done',
          priority: 'high',
          completed_at: new Date('2026-05-06T07:08:09.123Z'),
          due: '2026-12-31',
        },
        {
          ...same,
          title: 'Önce',
          state: 'open',
          priority: 'none',
          completed_at: null,
          due: '2026-03-01',
        },
        {
          ...same,
          title: 'İkinci',
          state: 'open',
          priority: 'none',
          completed_at: null,
          due: null,
        },
      ]);
    });
  });

  test('asks nothing of the database for no rows, and refuses, as types, a column or a value the table has not', async () => {
    await withRollback(async (tx) => {
      await updateRows(tx, 'work_items', ['title'], []);
      const refused = async (): Promise<void> => {
        // @ts-expect-error -- no column of the table.
        await updateRows(tx, 'work_items', ['colour'], []);
        // @ts-expect-error -- a value of another type than the column's.
        await updateRows(tx, 'work_items', ['depth'], [{ id: '', depth: 'two' }]);
        // @ts-expect-error -- a named column with no value: it would be written empty.
        await updateRows(tx, 'work_items', ['depth', 'rank'], [{ id: '', depth: 1 }]);
        // @ts-expect-error -- no table of the schema.
        await updateRows<DB, 'nothing', never>(tx, 'nothing', [], []);
      };
      expect(refused).toBeFunction();
    });
  });
});
