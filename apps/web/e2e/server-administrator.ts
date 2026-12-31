/** Makes somebody a server administrator, or somebody who waits for one, for the browser tests of what only one of them may do. */
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

/** What no request does to an account of a running server: written into the scratch database. */
const writeAccount = (database: string, userId: string, change: string): void => {
  const script = `
    const sql = new Bun.SQL(process.env.DATABASE_URL);
    await sql\`update users set ${change} where id = \${process.argv[1]}::uuid\`;
    await sql.close();
  `;
  const ran = spawnSync('bun', ['--no-env-file', '-e', script, userId], {
    cwd: join(import.meta.dirname, '../../..'),
    env: { ...process.env, DATABASE_URL: database },
    encoding: 'utf8',
  });
  if (ran.status !== 0) throw new Error(`changing the account failed: ${ran.stderr}`);
};

/** There is no request that makes the first administrator of a running server. */
export const administers = (database: string, userId: string): void => {
  writeAccount(database, userId, 'is_server_admin = true');
};

/** An account that waits for approval, which only a new one of a server that asks for it does. */
export const awaitsApproval = (database: string, userId: string): void => {
  writeAccount(database, userId, "admission_state = 'pending'");
};
