/**
 * Whether this database answers a read by the beginning of a key from an index (#2793).
 *
 * `verifications.identifier` and the counters' `key` are read by how they begin, over an ordinary b-tree index, which answers
 * that only where the database compares byte-wise. The bundled stacks create it so; a server of the operator's own may not,
 * and then those reads go over the whole table: the same answers, more slowly. It is said once at the start and refuses
 * nothing, since such an installation works.
 */
import { sql, type Executor } from '@purlay/db';
import type { Logger } from './logging';

/** The collation of the database itself, which a column that names none takes. */
export const comparesBytewise = async (database: Executor): Promise<boolean> => {
  const { rows } = await sql<{ bytewise: boolean }>`
    select case datlocprovider
        -- Every locale PostgreSQL builds in orders by code point.
        when 'b' then true
        when 'c' then datcollate in ('C', 'POSIX')
        else false
      end as bytewise
    from pg_database where datname = current_database()`.execute(database);
  return rows[0]?.bytewise === true;
};

export const warnWherePrefixReadsUseNoIndex = async (
  database: Executor,
  log: Pick<Logger, 'warn'>,
): Promise<void> => {
  if (await comparesBytewise(database)) return;
  log.warn(
    'the database does not compare with the C collation: sign-in links and attempt counters are read by the beginning of their key from the whole table, which is slower as they grow (the deployment guide says how to make it)',
  );
};
