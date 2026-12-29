/** Makes somebody a server administrator, for the browser tests of what only one of them may do. */
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

/** There is no request that makes the first administrator of a running server: written into the scratch database. */
export const administers = (database: string, userId: string): void => {
  const script = `
    const sql = new Bun.SQL(process.env.DATABASE_URL);
    await sql\`update users set is_server_admin = true where id = \${process.argv[1]}::uuid\`;
    await sql.close();
  `;
  const ran = spawnSync('bun', ['--no-env-file', '-e', script, userId], {
    cwd: join(import.meta.dirname, '../../..'),
    env: { ...process.env, DATABASE_URL: database },
    encoding: 'utf8',
  });
  if (ran.status !== 0) throw new Error(`making an administrator failed: ${ran.stderr}`);
};
