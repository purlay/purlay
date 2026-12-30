import { sql, type RawBuilder } from 'kysely';

/**
 * `column = any(ids)`, for `.where(column, '=', anyOf(ids))`: one parameter however many ids there are, where `in` binds
 * one each and a statement may bind 65,535. The column stays a name in the source, for the check of indexes to read.
 */
export const anyOf = (ids: readonly string[]): RawBuilder<string> =>
  sql<string>`any(${ids}::uuid[])`;
