/**
 * What chat forgets when an account is erased (D-139 §5, D-250): the messages they deleted for themselves, their
 * reminders and scheduled messages (whose reserved files go back to the orphan sweep), the searches and messages
 * they saved, the threads they followed, their inbox, and when they were last mailed about what they missed (D-240).
 * What the GitHub App kept of them is the core's to forget (`modules/github/erasure.ts`, D-461). Registered
 * where the application is put together; the account code names none of these tables, and runs the hooks inside
 * the erasure's own transaction, at the place these deletes always ran.
 */
import { absentTables } from '@purlay/db';
import { hookList, type HookList } from '../../../platform/hooks';
import type { UserErased } from '../../../modules/users/erasure';

/** The hook itself: what chat deletes of a person, in the erasure's transaction. */
export const forgetWhatChatKeeps = async (
  ...[transaction, userId]: Parameters<UserErased['run']>
): Promise<void> => {
  // Made by chat's own migration set, so absent from a database migrated without it, where there is nothing to forget.
  // `channel_departures` is how they left a channel, which names them (D-264).
  const keptByUser = [
    'channel_member_capabilities',
    'channel_access_member_grants',
    'channel_access_controls',
    'hidden_messages',
    'person_blocks',
    'message_reminders',
    'report_letters',
    'scheduled_messages',
    'channel_departures',
    'thread_reads',
    'channel_read_scopes',
    'channel_group_channels',
    'channel_level_timers',
    'channel_groups',
  ] as const;
  const absent = new Set(
    await absentTables(transaction, [...keptByUser, 'webhook_deliveries', 'content_reports']),
  );
  for (const table of keptByUser) {
    if (!absent.has(table)) {
      await transaction.deleteFrom(table).where('user_id', '=', userId).execute();
    }
  }
  if (!absent.has('webhook_deliveries')) {
    await transaction.deleteFrom('webhook_deliveries').where('actor_id', '=', userId).execute();
  }
  // What they reported stays for whoever decides on it, without their name or their note; a report about them stays under the
  // anonymised account, as their messages do (D-479).
  if (!absent.has('content_reports')) {
    await transaction
      .updateTable('content_reports')
      .set({ reporter_id: null, note: '' })
      .where('reporter_id', '=', userId)
      .execute();
  }
  await transaction.deleteFrom('saved_searches').where('user_id', '=', userId).execute();
  await transaction.deleteFrom('saved_messages').where('user_id', '=', userId).execute();
  await transaction.deleteFrom('thread_follows').where('user_id', '=', userId).execute();
  await transaction.deleteFrom('notifications').where('user_id', '=', userId).execute();
  // And when they were last mailed about what they missed, with each letter's stop link (D-240).
  await transaction.deleteFrom('missed_mail_letters').where('user_id', '=', userId).execute();
};

export const chatUserErased = (): HookList<Parameters<UserErased['run']>> => {
  const hooks = hookList<Parameters<UserErased['run']>>();
  hooks.register(forgetWhatChatKeeps);
  return hooks;
};
