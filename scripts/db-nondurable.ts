/**
 * `bun run db:nondurable`: the server `DATABASE_URL` names stops waiting on the disk for a commit: `fsync`,
 * `synchronous_commit` and `full_page_writes` off, for the whole server, with `ALTER SYSTEM` and a reload, and the
 * values the server then runs with printed. Its log says slow statements and long waits for a lock from then on. CI's
 * test suites run it on their own servers, which go with the runner: the harness cost test's template build then does
 * not wait on the disk for every migration, nor a browser test's message for a disk that stands still (#2628).
 * Which server it may touch, and when the settings count as taken, is `nondurable-server.ts`.
 */
import { SQL } from 'bun';
import { THROWAWAY_SETTINGS, refusal, tookSettings } from './nondurable-server';

/** How long, at most, the server is given to act on the reload, and how often it is asked. */
const RELOAD_WAIT_MS = 5_000;
const RELOAD_POLL_MS = 100;

const valuesOf = async (connection: SQL): Promise<Record<string, string>> => {
  const values: Record<string, string> = {};
  for (const setting of Object.keys(THROWAWAY_SETTINGS)) {
    const [row] = await connection.unsafe<Record<string, string>[]>(`show ${setting}`);
    values[setting] = row?.[setting] ?? 'unknown';
  }
  return values;
};

const refused = refusal(process.env);
if (refused !== undefined) {
  console.error(refused);
  process.exit(2);
}
const connection = new SQL({ url: process.env['DATABASE_URL'] ?? '', max: 1 });
let values: Record<string, string>;
try {
  for (const [setting, value] of Object.entries(THROWAWAY_SETTINGS)) {
    await connection.unsafe(`alter system set ${setting} = '${value}'`);
  }
  await connection.unsafe('select pg_reload_conf()');
  const deadline = performance.now() + RELOAD_WAIT_MS;
  values = await valuesOf(connection);
  while (!tookSettings(values) && performance.now() < deadline) {
    await Bun.sleep(RELOAD_POLL_MS);
    values = await valuesOf(connection);
  }
} finally {
  await connection.close();
}
for (const [setting, value] of Object.entries(values)) {
  console.log(`db:nondurable — ${setting} = ${value}`);
}
if (!tookSettings(values)) {
  console.error('db:nondurable — the server did not take the settings.');
  process.exit(1);
}
