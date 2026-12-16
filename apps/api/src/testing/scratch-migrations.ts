/**
 * What the tests of migrating on start share (`platform/migrate-on-start.integration.test.ts`, and
 * `platform/until-migrated.integration.test.ts`, the waiting of a node that does not migrate, apart so that a
 * mutation of it runs a file of seconds and not the whole start's minutes, #1838).
 */
import { createMigrationDatabase, migrateToLatest, type MigrationSet } from '@purlay/db';

/** What a node that does not migrate says, once, while it waits for the migrations. */
export const WAITING = 'waiting for the migrations before reading the settings';

/** Applies the core and these sets to a database, as a process that runs those modules does. */
export const migrateWith = async (
  connectionString: string,
  sets: readonly MigrationSet[],
): Promise<void> => {
  const database = createMigrationDatabase({ connectionString });
  try {
    const { error } = await migrateToLatest(database, undefined, { modules: sets });
    if (error !== undefined)
      throw new Error('migrating the test database failed', { cause: error });
  } finally {
    await database.destroy();
  }
};
