/**
 * Two rows that trade the value of a column, and what a validator must answer to it.
 *
 * A validator that sums a hash of each row cannot tell two rows that trade a value from two that did not, unless each row's hash
 * is its own: the sum is the same set of values either way (a record hash is linear in its fields), modulo 2^64 every time. So a
 * test of a validator makes each kind of trade over several different pairs of values, and each must answer 200, not 304: the
 * same trade made again and again is only two states, and each might be missed.
 */
import { expect } from 'bun:test';
import { sql, type Database, type Executor } from '@purlay/db';

/** Both values are read before either row is written, so a column that is unique is never held twice at once. */
export const swapColumn = async (
  executor: Executor,
  table: keyof Database,
  column: string,
  first: string,
  second: string,
): Promise<void> => {
  const at = sql.table(table);
  const value = sql.id(column);
  await sql`
    update ${at} set ${value} = case when id = ${first} then (select ${value} from ${at} where id = ${second})
                                     else (select ${value} from ${at} where id = ${first}) end
     where id in (${first}, ${second})`.execute(executor);
};

/** A row's column set to a value, to give a trade's two rows values that differ from round to round. */
export const setColumn = async (
  executor: Executor,
  table: keyof Database,
  column: string,
  id: string,
  value: string | number | null,
): Promise<void> => {
  await sql`update ${sql.table(table)} set ${sql.id(column)} = ${value} where id = ${id}`.execute(
    executor,
  );
};

export interface Trade {
  readonly what: string;
  /** Gives the two rows the values of this round, and any other row the trade needs. */
  readonly prepare: (round: number) => Promise<void>;
  readonly swap: () => Promise<void>;
}

const TRADE_ROUNDS = 8;

/**
 * Each trade, each round: prepared, the validator read, the trade made, and the read asked again with the validator held, which
 * must answer 200. `read` answers the validator and `reread` the status of a read that sends it back.
 */
export const expectEachTradeSeen = async (
  trades: readonly Trade[],
  read: () => Promise<string>,
  reread: (held: string) => Promise<number>,
): Promise<void> => {
  for (const { what, prepare, swap } of trades) {
    for (let round = 0; round < TRADE_ROUNDS; round += 1) {
      await prepare(round);
      const held = await read();
      await swap();
      expect({ what, round, status: await reread(held) }).toEqual({ what, round, status: 200 });
    }
  }
};
