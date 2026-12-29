import { sql, type AliasedRawBuilder, type ExpressionBuilder } from 'kysely';

/**
 * Whether PostgreSQL's statistics count the rows of all of `tables`: at least one a page. They do not where an `ANALYZE` ran beside
 * a large write not committed yet, or right after a large delete: it then records a table's pages with no row, or next to none, in
 * them. A statement that joins the table is planned for one row there, whatever it holds, and may read all of it once for every
 * row of the other side. A table with no page recorded, empty or never analysed, is no such one: PostgreSQL goes by the pages it has.
 *
 * A relation of one row, `known.counted`, to be read `from` once by whatever chooses by it: an `ANALYZE` writes these numbers in
 * place, for running statements too, so asked twice they may give two answers. The tables are of the builder's own schema (D-250).
 */
export const rowsCounted = <Tables>(
  _builder: ExpressionBuilder<Tables, never>,
  ...tables: readonly [keyof Tables & string, ...(keyof Tables & string)[]]
): AliasedRawBuilder<{ readonly counted: boolean }, 'known'> =>
  sql<{
    readonly counted: boolean;
  }>`(select bool_and(relpages = 0 or reltuples >= relpages) as counted from pg_catalog.pg_class where oid in (${sql.join(tables.map((table) => sql`${sql.lit(table)}::regclass`))}))`.as(
    'known',
  );
