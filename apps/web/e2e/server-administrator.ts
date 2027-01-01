/** Makes somebody a server administrator, or somebody who waits for one, for the browser tests of what only one of them may do. */
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

/** What no request does to an account of a running server: written into the scratch database. */
const writeInto = (database: string, userId: string, statement: string): void => {
  const script = `
    const sql = new Bun.SQL(process.env.DATABASE_URL);
    await sql.unsafe(process.argv[2], [process.argv[1]]);
    await sql.close();
  `;
  const ran = spawnSync('bun', ['--no-env-file', '-e', script, userId, statement], {
    cwd: join(import.meta.dirname, '../../..'),
    env: { ...process.env, DATABASE_URL: database },
    encoding: 'utf8',
  });
  if (ran.status !== 0) throw new Error(`changing the account failed: ${ran.stderr}`);
};

const writeAccount = (database: string, userId: string, change: string): void => {
  writeInto(database, userId, `update users set ${change} where id = $1::uuid`);
};

/**
 * A password kept, never typed: a person the script made has a session and nothing that signs in to them, which
 * is to the server somebody who cannot (D-567).
 */
export const keepsPassword = (database: string, userId: string): void => {
  writeInto(
    database,
    userId,
    "insert into accounts (user_id, provider_id, account_id, password) values ($1::uuid, 'credential', $1, 'kept:never-typed')",
  );
};

/** There is no request that makes the first administrator of a running server. */
export const administers = (database: string, userId: string): void => {
  writeAccount(database, userId, 'is_server_admin = true');
};

/** An account that waits for approval, which only a new one of a server that asks for it does. */
export const awaitsApproval = (database: string, userId: string): void => {
  writeAccount(database, userId, "admission_state = 'pending'");
};
