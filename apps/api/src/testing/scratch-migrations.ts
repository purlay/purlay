/**
 * What the tests of migrating on start share: the function's own (`platform/migrate-on-start.integration.test.ts`), the
 * waiting of a node that does not migrate (`platform/until-migrated.integration.test.ts`), and the start of real processes
 * (`system/migrate-on-start.integration.test.ts`), apart so that a mutation of the first two runs a file of seconds and
 * not the whole start's minutes (#1838).
 */
import {
  createMigrationDatabase,
  migrateToLatest,
  PRODUCT_MIGRATION_SETS,
  readMigrationFiles,
  sql,
  type Executor,
  type MigrationSet,
} from '@purlay/db';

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

/** Every migration a process applies, in the order it applies them: the core's, then each module's set. */
export const everyMigration = async (): Promise<string[]> => [
  ...(await readMigrationFiles()).map((file) => file.name),
  ...(
    await Promise.all(
      PRODUCT_MIGRATION_SETS.map(
        async (set) => await readMigrationFiles(set.directory, `${set.id}/`),
      ),
    )
  )
    .flat()
    .map((file) => file.name),
];

/** The migrations a database says it has, in the order of their names. */
export const recorded = async (db: Executor): Promise<string[]> => {
  const { rows } = await sql<{
    name: string;
  }>`select name from kysely_migration order by name`.execute(db);
  return rows.map((row) => row.name);
};
