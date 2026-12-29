import { sql, type AliasedRawBuilder, type ExpressionBuilder } from 'kysely';

/**
 * Whether PostgreSQL's statistics count the rows of `table`: at least one a page. They do not where the table was never analysed,
 * nor where an `ANALYZE` ran beside a large write not committed yet or right after a large delete: it then records the table's
 * pages with no row, or next to none, in them. A statement that joins the table is planned for one row there, whatever it holds,
 * and may read all of it once for every row of the other side.
 *
 * A relation of one row, `known.counted`, to be read `from` once by the statement that chooses by it: an `ANALYZE` writes these
 * numbers in place, for running statements too, so asked twice in one statement they may give two answers. The table is one of the
 * builder's own schema (D-250).
 */
export const rowsCounted = <Tables>(
  _builder: ExpressionBuilder<Tables, never>,
  table: keyof Tables & string,
): AliasedRawBuilder<{ readonly counted: boolean }, 'known'> =>
  sql<{
    readonly counted: boolean;
  }>`(select reltuples > 0 and reltuples >= relpages as counted from pg_catalog.pg_class where oid = ${sql.lit(table)}::regclass offset 0)`.as(
    'known',
  );
