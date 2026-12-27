import { sql } from 'kysely';
import type { Executor } from './client';
import type { DB } from './schema';

/**
 * Whether the database has this table. A module's own migration set creates tables the core's migrations do
 * not, and a database migrated without that set has none of them (D-250, `MODULES.md` §5): what the module
 * keeps of a person or a workspace is erased, purged and exported where its tables are, and there is nothing
 * to do where they are not. Asked each time rather than remembered, because another node may apply the set
 * while this one runs, and a person's right to be erased does not wait for a restart.
 */
export const tableExists = async (executor: Executor, table: keyof DB): Promise<boolean> => {
  const { rows } = await sql<{ present: boolean }>`
    select to_regclass(${table}) is not null as present`.execute(executor);
  return rows[0]?.present === true;
};

/** Whether the table has the column, for work that must run on a database a module's later migrations never reached. */
export const columnExists = async <Table extends keyof DB>(
  executor: Executor,
  table: Table,
  column: keyof DB[Table] & string,
): Promise<boolean> => {
  const { rows } = await sql<{ present: boolean }>`
    select exists (
      select 1 from pg_attribute
      where attrelid = to_regclass(${table}) and attname = ${column} and not attisdropped
    ) as present`.execute(executor);
  return rows[0]?.present === true;
};

/**
 * Which of these tables the database does not have, in the order given: the same question as `tableExists`, for a
 * place that decides about a list of them at once (the exports' catalogues, the workspace purge). Each is asked at the
 * moment, as above, and in one statement however long the list is.
 */
export const absentTables = async <Table extends keyof DB>(
  executor: Executor,
  tables: readonly Table[],
): Promise<Table[]> => {
  if (tables.length === 0) return [];
  const { rows } = await sql<{ name: Table }>`
    select asked.name
    from unnest(${sql.val([...tables])}::text[]) with ordinality as asked(name, position)
    where to_regclass(asked.name) is null
    order by asked.position`.execute(executor);
  return rows.map((row) => row.name);
};
