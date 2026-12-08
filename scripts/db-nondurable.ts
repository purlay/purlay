/**
 * `bun run db:nondurable`: the server `DATABASE_URL` names stops waiting on the disk for a commit: `fsync`,
 * `synchronous_commit` and `full_page_writes` off, for the whole server, with `ALTER SYSTEM` and a reload, and the
 * values the server then runs with printed. CI's `schema-area` and `module-suites` run it on their own servers, which
 * go with the runner, so that the harness cost test's template build does not wait on the disk for every migration.
 *
 * A crash of a server left like this can corrupt every database on it. So it refuses unless
 * `PURLAY_ALLOW_NONDURABLE_ON` names exactly the database `DATABASE_URL` names: a statement that the server exists
 * for nothing else, as `PURLAY_ALLOW_DB_CHECK_ON` is for `db:check`. A developer's server holds their own data.
 */
import { SQL } from 'bun';

const SETTINGS = ['fsync', 'synchronous_commit', 'full_page_writes'] as const;

/** Why the server named in `environment` is not to be touched, or undefined when it has been declared throwaway. */
export const refusal = (environment: Record<string, string | undefined>): string | undefined => {
  const url = environment['DATABASE_URL'] ?? '';
  if (url === '') return 'DATABASE_URL is not set: there is no server to make non-durable.';
  const name = decodeURIComponent(new URL(url).pathname.slice(1));
  if (environment['PURLAY_ALLOW_NONDURABLE_ON'] === name) return undefined;
  return (
    `db:nondurable turns durability off for the whole server "${name}" is on, and a crash can then corrupt ` +
    `every database there. Set PURLAY_ALLOW_NONDURABLE_ON=${name} only if that server exists for nothing else.`
  );
};

/** The reload is a signal the server acts on in its own time: how long, at most, it is given to. */
const RELOAD_WAIT_MS = 5_000;
const RELOAD_POLL_MS = 100;

const valuesOf = async (connection: SQL): Promise<Record<string, string>> => {
  const values: Record<string, string> = {};
  for (const setting of SETTINGS) {
    const [row] = await connection.unsafe<Record<string, string>[]>(`show ${setting}`);
    values[setting] = row?.[setting] ?? 'unknown';
  }
  return values;
};

/** Turns the settings off and returns what the server then runs with, which is all `off` unless the reload never landed. */
const makeNondurable = async (url: string): Promise<Record<string, string>> => {
  const connection = new SQL({ url, max: 1 });
  try {
    for (const setting of SETTINGS) await connection.unsafe(`alter system set ${setting} = off`);
    await connection.unsafe('select pg_reload_conf()');
    const deadline = performance.now() + RELOAD_WAIT_MS;
    let values = await valuesOf(connection);
    while (Object.values(values).some((value) => value !== 'off') && performance.now() < deadline) {
      await Bun.sleep(RELOAD_POLL_MS);
      values = await valuesOf(connection);
    }
    return values;
  } finally {
    await connection.close();
  }
};

if (import.meta.main) {
  const refused = refusal(process.env);
  if (refused !== undefined) {
    console.error(refused);
    process.exit(2);
  }
  const values = await makeNondurable(process.env['DATABASE_URL'] ?? '');
  for (const [setting, value] of Object.entries(values)) {
    console.log(`db:nondurable — ${setting} = ${value}`);
  }
  if (Object.values(values).some((value) => value !== 'off')) {
    console.error('db:nondurable — the server did not take the settings.');
    process.exit(1);
  }
}
