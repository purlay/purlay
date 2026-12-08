/**
 * What `bun run db:nondurable` (`db-nondurable.ts`) decides, apart from the server it talks to: which server it may
 * touch, which settings it turns off, and whether the server took them. That command is the connection around this.
 *
 * A crash of a server left non-durable can corrupt every database on it. So the command refuses unless
 * `PURLAY_ALLOW_NONDURABLE_ON` names exactly the database `DATABASE_URL` names: a statement that the server exists
 * for nothing else, as `PURLAY_ALLOW_DB_CHECK_ON` is for `db:check`. A developer's server holds their own data.
 */

/** The settings that make a commit wait on the disk, each turned `off`. */
export const NONDURABLE_SETTINGS = ['fsync', 'synchronous_commit', 'full_page_writes'] as const;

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

/** Whether the server runs with every setting off: the reload is a signal it acts on in its own time. */
export const tookSettings = (values: Readonly<Record<string, string>>): boolean =>
  NONDURABLE_SETTINGS.every((setting) => values[setting] === 'off');
