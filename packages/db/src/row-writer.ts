import { sql, type ExpressionBuilder, type RawBuilder } from 'kysely';

/**
 * The transaction that last wrote a row (PostgreSQL's `xmin`), as text, for a validator that hashes rows: every insert or update
 * of a row is a new transaction's, whatever any clock says, so two writes in one millisecond are two. The table is one the
 * builder already holds, by its name or alias (`NoInfer` keeps the builder, not the argument, deciding which), so a module
 * reaches only the tables of its own query through it (D-250), as through the typed builder.
 */
export const rowWriter = <Tables, Table extends keyof Tables & string>(
  _builder: ExpressionBuilder<Tables, Table>,
  table: NoInfer<Table>,
): RawBuilder<string> => sql<string>`${sql.table(table)}.xmin::text`;
