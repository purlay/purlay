/** Who may open a file by its id alone: the rule of a channel's visibility (`guard.ts`), asked of the message it is on. */
import { Value } from '@sinclair/typebox/value';
import { Uuid } from '@purlay/types';
import { sql } from '@purlay/db';
import type { ChatDb } from '../schema';
import { isUnsentUploadOf, type ReadableAttachment } from '../../../modules/attachments/readable';
import { attachmentNotFound } from '../../../platform/errors';
import { requireWorkspaceContentAccess } from '../../../platform/tenancy';
import { visibleChannels } from './guard';
import { guestMessageHistory } from './history-access';

/**
 * For a route that names an attachment (`/api/attachments/:attachmentId`, D-109 §6): **one query**,
 * so an id that never existed, somebody else's unsent upload, one in a channel the caller cannot
 * see and one whose message was deleted are the same refusal at the same cost (as
 * `requireMessageById`, #200).
 *
 * Unattached, it is its uploader's while they are in its workspace. Attached, it is whoever can see
 * its message's channel — by `visibleChannels`, the rule every entry point uses — and nobody's once
 * the message is deleted: the tombstone hides what was shown with the words.
 */
export const requireAttachmentById = async (
  executor: ChatDb,
  userId: string,
  attachmentId: string,
): Promise<ReadableAttachment> => {
  if (!Value.Check(Uuid, attachmentId)) throw attachmentNotFound();
  const row = await executor
    .selectFrom('attachments')
    .select([
      'attachments.id as id',
      'attachments.storage_key as storageKey',
      'attachments.thumbnail_key as thumbnailKey',
      'attachments.file_name as fileName',
      'attachments.kind as kind',
      'attachments.workspace_id as workspaceId',
      sql<string>`(select access_policy_epoch from workspaces where id = attachments.workspace_id)`.as(
        'policyEpoch',
      ),
    ])
    .where('attachments.id', '=', attachmentId)
    .where((eb) =>
      eb.or([
        isUnsentUploadOf(eb, userId, { visibilityOnly: true }),
        // Correlated, so it looks at this attachment's one message, not every visible one.
        eb.exists(
          visibleChannels(executor, userId, { visibilityOnly: true })
            .innerJoin('messages', 'messages.channel_id', 'channels.id')
            .select('messages.id')
            .innerJoin('message_attachments', 'message_attachments.message_id', 'messages.id')
            .where('message_attachments.attachment_id', '=', sql.ref<string>('attachments.id'))
            .where('messages.deleted_at', 'is', null)
            .where(guestMessageHistory),
        ),
      ]),
    )
    .executeTakeFirst();
  if (row === undefined) throw attachmentNotFound();
  await requireWorkspaceContentAccess(executor, userId, row.workspaceId, row.policyEpoch);
  return {
    id: row.id,
    storageKey: row.storageKey,
    thumbnailKey: row.thumbnailKey,
    fileName: row.fileName,
    kind: row.kind,
  };
};
