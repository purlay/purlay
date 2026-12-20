/**
 * The workspace's `F-n` numbers (D-450 §3): one counter row a workspace (`idea_counters`), never giving a number twice, a deleted
 * idea's included.
 *
 * A capture holds the counter's row from before it looks for an earlier capture of its id until it commits, so two captures of
 * one workspace take turns there: the second reads the first's number and the first's idea, and a repeated capture never takes
 * a number it then does not use. Two captures are given consecutive numbers with no gap; a capture that fails rolls its number
 * back with it. The row is the counter's alone: no other writer takes it, and it is taken before any idea's row, so it waits on
 * nothing a writer of ideas holds.
 */
import type { ProjectsTx } from '../schema';

/** The counter's row held for update, made at zero on the workspace's first capture; the last number given. */
export const holdIdeaCounter = async (
  transaction: ProjectsTx,
  workspaceId: string,
): Promise<number> => {
  // A conflict's update, even of a column to itself, takes the row's lock, as `FOR UPDATE` would: one statement for both.
  const { last_number } = await transaction
    .insertInto('idea_counters')
    .values({ workspace_id: workspaceId })
    .onConflict((conflict) =>
      conflict
        .column('workspace_id')
        .doUpdateSet((eb) => ({ last_number: eb.ref('idea_counters.last_number') })),
    )
    .returning('last_number')
    .executeTakeFirstOrThrow();
  return last_number;
};

/** The counter moved on to the number just given, under the row `holdIdeaCounter` holds. */
export const recordIdeaNumber = async (
  transaction: ProjectsTx,
  workspaceId: string,
  number: number,
): Promise<void> => {
  await transaction
    .updateTable('idea_counters')
    .set({ last_number: number })
    .where('workspace_id', '=', workspaceId)
    .execute();
};
