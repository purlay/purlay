import { sql, type Transaction, type Updateable } from 'kysely';

/** A row's id and its new values, each as JSON carries it: a moment and a day as text. */
export type RowUpdate<Tables, Table extends keyof Tables, Column extends keyof Tables[Table]> = {
  readonly id: string;
} & {
  readonly [Name in Column]:
    | Exclude<Updateable<Tables[Table]>[Name & keyof Updateable<Tables[Table]>], Date | undefined>
    | (Date extends Updateable<Tables[Table]>[Name & keyof Updateable<Tables[Table]>]
        ? string
        : never);
};

/**
 * Writes many rows of one table in one statement, each its own values of the columns named, by its `id`: what the typed builder
 * says only with a case for each row and column. The values are read through the table's own row type
 * (`jsonb_populate_recordset`), so each is held to its column's type by the database, and every one is a parameter. The rows are
 * the caller's: held by its transaction, and of its workspace. A table of its own schema alone, as through the builder (D-271).
 */
export const updateRows = async <
  Tables,
  Table extends keyof Tables & string,
  Column extends keyof Tables[Table] & string,
>(
  transaction: Transaction<Tables>,
  table: Table,
  columns: readonly Column[],
  rows: readonly RowUpdate<Tables, Table, NoInfer<Column>>[],
): Promise<void> => {
  if (rows.length === 0) return;
  const written = sql.join(
    columns.map((column) => sql`${sql.ref(column)} = ${sql.ref(`given.${column}`)}`),
  );
  const only = rows.map((row) => ({
    id: row.id,
    ...Object.fromEntries(columns.map((column) => [column, row[column]])),
  }));
  await sql`
    update ${sql.table(table)} set ${written}
      from jsonb_populate_recordset(null::${sql.table(table)}, ${JSON.stringify(only)}::jsonb) as given
     where ${sql.ref(`${table}.id`)} = given.id`.execute(transaction);
};
