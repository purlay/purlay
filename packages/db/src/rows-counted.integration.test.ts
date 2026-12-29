import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { expressionBuilder, sql } from 'kysely';
import { rowsCounted } from './rows-counted';
import type { DB } from './schema';
import {
  cloneIntegrationDatabase,
  CLONE_HOOK_MS,
  closeIntegrationDatabase,
  DROP_HOOK_MS,
  withRollback,
  type ClonedDatabase,
} from './testing';

let cloned: ClonedDatabase;

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
  await sql`alter table users set (autovacuum_enabled = false)`.execute(cloned.db);
}, CLONE_HOOK_MS);

afterAll(async () => {
  await cloned.drop();
  await closeIntegrationDatabase();
}, DROP_HOOK_MS);

describe('integration: whether the statistics count the rows of a table', () => {
  test('not by an analysis that sees none of them, and by one that does; one never analysed misleads nobody', async () => {
    await withRollback(async (transaction) => {
      const counted = async (): Promise<unknown> => {
        const row = await transaction
          .selectFrom(rowsCounted(expressionBuilder<DB>(), 'sessions', 'users'))
          .select('known.counted')
          .where('known.counted', 'is not', null)
          .executeTakeFirst();
        return row?.counted;
      };
      await sql`
        insert into users (email, username, display_name)
        select 'sayilan-' || n || '@example.com', 'sayilan-' || n, 'Sayılan ' || n
        from generate_series(1, 500) as n`.execute(transaction);
      expect(await counted()).toBe(true);
      // From another connection, which sees none of the rows: the table's pages are recorded with no row in them.
      await sql`analyze users`.execute(cloned.db);
      expect(await counted()).toBe(false);
      await sql`analyze users`.execute(transaction);
      expect(await counted()).toBe(true);
    }, cloned.db);
  });

  test('refuses, as a type, a table that is not of the builder’s own schema', () => {
    const builder = expressionBuilder<Pick<DB, 'work_items'>>();
    // @ts-expect-error -- another module's table: a module asks of its own schema alone (D-250).
    rowsCounted(builder, 'chat_messages');
    expect(rowsCounted(builder, 'work_items')).toBeDefined();
  });
});
