/**
 * The messages that mention another module's record, a work item's "Mentioned in" (D-388): `GET …/record-mentions`.
 *
 * Least privilege on both ends. The record first: projects is asked, through the port chat `uses`, whether the reader may see it
 * now, and anything else — another workspace's, deleted, never one, projects not run or not the reader's — is the one
 * `WORK_ITEM_NOT_FOUND`, so the answer never says that an item the reader cannot see exists or is mentioned. Then the messages,
 * by the same predicates the reader's feed and Shared use: the channel's visibility and a guest's history window
 * (`withinMessageHistory`), what the reader hid (`notHiddenBy`), and no tombstone. A message the reader may not read is left out
 * without a trace; the page and its cursor are counted after the filter.
 *
 * One statement a page, by `idx_message_record_references_record` newest first.
 */
import { excerptOf } from '@purlay/markdown';
import {
  MESSAGE_MENTION_EXCERPT_MAX,
  type MessageMention,
  type MessageMentionPage,
  type MessageMentionQuery,
  type User,
} from '@purlay/types';
import { sql } from '@purlay/db';
import { AppError } from '../../../platform/errors';
import { limitOf } from '../../../platform/pagination';
import { oneLine } from '../../../platform/one-line';
import type { ModulePorts } from '../../../platform/ports/module-ports';
import type { WorkspaceContext } from '../../../platform/tenancy';
import { withinMessageHistory } from '../channels/guard';
import { notHiddenBy } from '../messages/hidden';
import type { ChatDb } from '../schema';

const itemNotFound = (): AppError =>
  new AppError({ code: 'WORK_ITEM_NOT_FOUND', message: 'Work item not found.' });

/** The start of a message's words as a line reads them, cut at the bound without halving a character. */
const excerpt = (content: string): string =>
  oneLine(excerptOf(content), MESSAGE_MENTION_EXCERPT_MAX);

export const messageMentionsOf = async (
  db: ChatDb,
  ports: ModulePorts,
  context: WorkspaceContext,
  query: MessageMentionQuery,
): Promise<MessageMentionPage> => {
  const target = await ports.resolveRef(
    { module: query.module, type: query.type, id: query.id },
    context,
  );
  if (target.status !== 'available') throw itemNotFound();
  const limit = limitOf(query);
  let rows = db
    .selectFrom('message_record_references as reference')
    .innerJoin('messages', 'messages.id', 'reference.message_id')
    .innerJoin('channels', 'channels.id', 'messages.channel_id')
    .leftJoin('users as author', 'author.id', 'messages.sender_id')
    .where('reference.workspace_id', '=', context.workspaceId)
    .where('reference.module', '=', query.module)
    .where('reference.record_type', '=', query.type)
    .where('reference.record_id', '=', query.id)
    .where('messages.deleted_at', 'is', null)
    .where(withinMessageHistory(db, context))
    .where(notHiddenBy(context.userId))
    .select([
      'messages.id as messageId',
      'messages.parent_id as parentId',
      'messages.channel_id as channelId',
      'channels.name as channelName',
      'messages.created_at as sentAt',
      'messages.content as content',
      sql<User | null>`case when author.id is null then null else json_build_object(
        'id',author.id,'username',author.username,'displayName',author.display_name,'avatarUrl',author.avatar_url) end`.as(
        'sender',
      ),
    ])
    .orderBy('reference.message_id', 'desc')
    .limit(limit + 1);
  if (query.before !== undefined) rows = rows.where('reference.message_id', '<', query.before);
  const found = await rows.execute();
  const page = found.slice(0, limit);
  const last = page.at(-1);
  return {
    data: page.map((row): MessageMention => ({
      messageId: row.messageId,
      parentId: row.parentId,
      channelId: row.channelId,
      channelName: row.channelName,
      sender: row.sender,
      sentAt: new Date(row.sentAt).toISOString(),
      excerpt: excerpt(row.content),
    })),
    nextCursor: found.length > limit && last !== undefined ? last.messageId : null,
  };
};
