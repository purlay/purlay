import type { Expression, ExpressionBuilder } from '@purlay/db';

/**
 * A row's hash for a validator that sums the hashes of its rows (the snapshot's, the dashboard's and the overview's), seeded by
 * the row's own id. A plain record hash is linear in its fields modulo 2^64, so a sum of them depends only on each column's set
 * of values and not on which row holds which: two rows that trade a title, a rank or an assignee sum alike modulo 2^64 every time
 * (about two trades in three even summed exactly), and the reader's copy is kept over the change. Seeded by the id, each field's hash is the row's own and a trade changes the sum.
 * Every table hashed this way starts with a `uuid` id, which is what `uuid_hash_extended` takes.
 */
export const rowHash = <Tables, Table extends keyof Tables>(
  builder: ExpressionBuilder<Tables, Table>,
  id: Expression<string>,
  columns: readonly Expression<unknown>[],
): Expression<string> =>
  builder.fn<string>('hash_record_extended', [
    builder.fn('row', [...columns]),
    builder.fn('uuid_hash_extended', [id, builder.lit(0)]),
  ]);
