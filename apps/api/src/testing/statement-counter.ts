import type { Executor, Transaction } from '@purlay/db';

/** An executor that counts the statements it is asked to run. */
interface Counted<Database> {
  readonly db: Database;
  readonly count: () => number;
}

/**
 * The same executor, counting the statements it is asked to run. Kysely calls `transformResult` once per executed query, so
 * the count is exact and needs no access to the driver. Only a completed result is a call: building a nested expression also
 * transforms its AST, so counting in `transformQuery` would count that too.
 */
export function countStatements(db: Transaction): Counted<Transaction>;
export function countStatements(db: Executor): Counted<Executor>;
export function countStatements(db: Executor): Counted<Executor> {
  let statements = 0;
  const counted = db.withPlugin({
    transformQuery: (args) => args.node,
    transformResult: (args) => {
      statements += 1;
      return Promise.resolve(args.result);
    },
  });
  return { db: counted, count: () => statements };
}
