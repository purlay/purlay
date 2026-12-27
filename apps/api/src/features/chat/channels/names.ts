/**
 * What a channel is called, and whether another one is called that (D-509).
 *
 * Whether two names are one is the database's rule, `purlay_channel_name_key` (migration 0141): the unique index
 * `idx_channels_unique_name` holds it, and every check here asks it. Nothing in the API folds a channel's name itself; a copy in
 * JavaScript is how `Özet` and `özet` came to be two channels (#2260).
 *
 * The check is a courtesy that races, so a taken name is a `409` with words of its own; the index is the authority, and losing
 * the race to it is the same `409` (D-78, `errors.ts`).
 */
import { sql } from '@purlay/db';
import { AppError } from '../../../platform/errors';
import type { ChatTx } from '../schema';

/** A name as it is stored: composed (NFC), so one word has one spelling whichever keyboard wrote it. */
export const keptChannelName = (name: string): string => name.normalize('NFC');

interface AskedName {
  readonly workspaceId: string;
  readonly name: string;
  /** The channel that asks: its own name is not taken by itself. */
  readonly channelId?: string;
}

/** Refuses a name that another live channel of the workspace has, in any case and any composition of its letters. */
export const refuseTakenChannelName = async (
  executor: ChatTx,
  asked: AskedName,
  message = 'A channel with that name already exists here.',
): Promise<void> => {
  let statement = executor
    .selectFrom('channels')
    .select('id')
    .where('workspace_id', '=', asked.workspaceId)
    .where(
      sql<boolean>`purlay_channel_name_key(name) = purlay_channel_name_key(${asked.name}::text)`,
    )
    .where('type', '!=', 'direct_message')
    .where('deleted_at', 'is', null);
  if (asked.channelId !== undefined) statement = statement.where('id', '!=', asked.channelId);
  const taken = await statement.limit(1).executeTakeFirst();
  if (taken !== undefined) throw new AppError({ code: 'CHANNEL_NAME_TAKEN', message });
};
