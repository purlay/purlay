/**
 * The one question about a table that may be absent: whether the database has it (`MODULES.md` §5).
 *
 * @needs-modules chat, projects
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { sql } from 'kysely';
import { absentTables, columnExists, tableExists } from './table-exists';
import {
  cloneIntegrationDatabase,
  closeIntegrationDatabase,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  withRollback,
  type ClonedDatabase,
} from './testing';

// A database of its own (D-228): dropping a table holds its lock until the rollback, and on the shared database
// that deadlocks (40P01) with any file beside it that touches the table.
let own: ClonedDatabase;
beforeAll(async () => {
  own = await cloneIntegrationDatabase();
}, CLONE_HOOK_MS);

afterAll(async () => {
  await own.drop();
  await closeIntegrationDatabase();
}, DROP_HOOK_MS);

describe('integration: tables that may not be there', () => {
  test('says whether one table is', async () => {
    await withRollback(async (db) => {
      expect(await tableExists(db, 'work_items')).toBe(true);
      await sql`drop table work_items cascade`.execute(db);
      expect(await tableExists(db, 'work_items')).toBe(false);
      expect(await tableExists(db, 'users')).toBe(true);
    }, own.db);
  });

  test('says whether a table has a column: not one that was dropped, nor any of a table that is not there', async () => {
    await withRollback(async (db) => {
      expect(await columnExists(db, 'work_items', 'deletion_id')).toBe(true);
      await sql`alter table work_items drop column deletion_id cascade`.execute(db);
      expect(await columnExists(db, 'work_items', 'deletion_id')).toBe(false);
      expect(await columnExists(db, 'work_items', 'title')).toBe(true);
      await sql`drop table work_items cascade`.execute(db);
      expect(await columnExists(db, 'work_items', 'title')).toBe(false);
    }, own.db);
  });

  test('names those of a list that are not, in the order given', async () => {
    await withRollback(async (db) => {
      expect(await absentTables(db, [])).toEqual([]);
      expect(await absentTables(db, ['work_items', 'users'])).toEqual([]);
      await sql`drop table work_items cascade`.execute(db);
      await sql`drop table message_reminders`.execute(db);
      expect(
        await absentTables(db, ['message_reminders', 'users', 'work_items', 'workspaces']),
      ).toEqual(['message_reminders', 'work_items']);
    }, own.db);
  });

  test('asks about a whole list in one statement, however long it is', async () => {
    await withRollback(async (db) => {
      let statements = 0;
      const counted = db.withPlugin({
        // Building a nested expression also transforms its AST; only a completed result is a SQL call.
        transformQuery: (args) => args.node,
        transformResult: (args) => {
          statements += 1;
          return Promise.resolve(args.result);
        },
      });
      await sql`drop table message_reminders`.execute(db);
      const absent = await absentTables(counted, [
        'users',
        'message_reminders',
        'workspaces',
        'work_items',
        'channels',
        'messages',
      ]);
      expect(absent).toEqual(['message_reminders']);
      expect(statements).toBe(1);
    }, own.db);
  });
});
