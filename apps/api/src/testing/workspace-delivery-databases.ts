/**
 * The throwaway databases of the workspace cohort's cases (D-505): a run leaves none behind, however it is ended, and the
 * next one clears away what a run that was killed outright could not.
 */
import { createHash, randomUUID } from 'node:crypto';
import { createDatabase, databaseNameFromUrl, dropDatabases, onDatabase, sql } from '@purlay/db';

type Server = ReturnType<typeof createDatabase>;

/** What the harness adds to a name for a test's own clone, `_` and twelve hex digits, and PostgreSQL's limit for the whole. */
const CLONE_SUFFIX_BYTES = 13;
const IDENTIFIER_BYTES = 63;
/** How long a server process that is told to end may take, before the drop is tried anyway. */
const ENDING_WITHIN_MS = 5_000;

/**
 * What the names of every run on `database` begin with. A name too long to carry the run and the clone after it, or that is
 * not plain, is given by its hash: no name made from this one is ever cut short, so each can be recognised whole.
 */
export const cohortStem = (database: string): string => {
  const stem = `${database}_cohort`;
  const longest = Buffer.byteLength(stem) + 2 * CLONE_SUFFIX_BYTES;
  return /^[a-z0-9_]+$/.test(database) && longest <= IDENTIFIER_BYTES
    ? stem
    : `purlay_${createHash('sha256').update(database).digest('hex').slice(0, 12)}_cohort`;
};

/** The run a database belongs to, by its name: the run's own, the template the harness migrates in it, or a test's clone. */
export const cohortRunOf = (stem: string, name: string): string | undefined => {
  if (!name.startsWith(`${stem}_`)) return undefined;
  const [, run] =
    /^([0-9a-f]{12})(?:_template|_[0-9a-f]{12})?$/.exec(name.slice(stem.length + 1)) ?? [];
  return run === undefined ? undefined : `${stem}_${run}`;
};

const runsOn = async (admin: Server, stem: string): Promise<ReadonlyMap<string, string[]>> => {
  const { rows } = await sql<{ name: string }>`select datname as name from pg_database`.execute(
    admin,
  );
  const runs = new Map<string, string[]>();
  for (const { name } of rows) {
    const run = cohortRunOf(stem, name);
    if (run !== undefined) runs.set(run, [...(runs.get(run) ?? []), name]);
  }
  return runs;
};

/**
 * Drops everything `run` made. A process that was killed may have asked for a clone the server is still making, which would
 * appear after the list was read: whoever is connected to the run's databases, or is making one, is ended first.
 */
const clear = async (admin: Server, stem: string, run: string): Promise<void> => {
  await sql`
    select pg_terminate_backend(pid, ${ENDING_WITHIN_MS}::bigint) from pg_stat_activity
    where pid <> pg_backend_pid() and (starts_with(datname, ${run}) or position(${run} in query) > 0)
  `.execute(admin);
  await dropDatabases((await runsOn(admin, stem)).get(run) ?? []);
};

export interface CohortDatabases {
  /** Runs `work` on an empty database of its own, and drops it with all that was made from it. */
  readonly fresh: <T>(work: (connectionString: string) => Promise<T>) => Promise<T>;
}

/**
 * Runs `work` with databases on the server of `source`. The run holds a lock on its name for as long as it lives, on the one
 * connection it keeps, and the server gives the lock up when that connection ends. So a run whose lock can be taken is dead,
 * and its databases are dropped here first; one that is alive beside this one, in another worktree, keeps its own.
 */
export const withCohortDatabases = async <T>(
  source: string,
  work: (databases: CohortDatabases) => Promise<T>,
): Promise<T> => {
  const stem = cohortStem(databaseNameFromUrl(source));
  const run = `${stem}_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
  const server = createDatabase({ connectionString: onDatabase(source, 'postgres'), poolSize: 1 });
  try {
    return await server.connection().execute(async (admin) => {
      const taken = async (name: string): Promise<boolean> => {
        const { rows } = await sql<{
          taken: boolean;
        }>`select pg_try_advisory_lock(hashtextextended(${name}, 0)) as taken`.execute(admin);
        return rows[0]?.taken === true;
      };
      if (!(await taken(run))) throw new Error(`${run} is another run's`);
      for (const left of (await runsOn(admin, stem)).keys())
        if (await taken(left)) await clear(admin, stem, left);
      return await work({
        fresh: async (use) => {
          try {
            await sql`create database ${sql.id(run)}`.execute(admin);
            return await use(onDatabase(source, run));
          } finally {
            await clear(admin, stem, run);
          }
        },
      });
    });
  } finally {
    await server.destroy();
  }
};
