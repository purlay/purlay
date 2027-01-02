/**
 * The files of a reported message (D-479), for whoever may decide on the report while it is open and the message stands: they
 * are part of the one thing that was reported, and its reader may not be in the conversation it was sent to.
 */
import { Value } from '@sinclair/typebox/value';
import { sql } from '@purlay/db';
import { Uuid } from '@purlay/types';
import type { ReadableAttachment } from '../../../modules/attachments/readable';
import { AppError } from '../../../platform/errors';
import { currentRequest } from '../../../platform/logging';
import { isServerAdmin, requireWorkspaceMembership } from '../../../platform/tenancy';
import { requireAttachmentById } from '../channels/attachment-guard';
import type { ChatDb } from '../schema';
import { runsTheWorkspace } from './reports';
import { existingWorkspace } from '../../../platform/workspace-standing';

/** The workspaces with an open report of the message this file hangs on, by somebody other than about the reader. */
const reportedFile = async (
  executor: ChatDb,
  userId: string,
  attachmentId: string,
): Promise<(ReadableAttachment & { readonly workspaceId: string }) | undefined> =>
  await executor
    .selectFrom('attachments')
    .innerJoin('message_attachments', 'message_attachments.attachment_id', 'attachments.id')
    .innerJoin('messages', 'messages.id', 'message_attachments.message_id')
    .innerJoin('workspaces', 'workspaces.id', 'messages.workspace_id')
    .select([
      'attachments.id as id',
      'attachments.storage_key as storageKey',
      'attachments.thumbnail_key as thumbnailKey',
      'attachments.file_name as fileName',
      'attachments.kind as kind',
      'messages.workspace_id as workspaceId',
    ])
    .where('attachments.id', '=', attachmentId)
    .where('messages.deleted_at', 'is', null)
    .where(existingWorkspace('workspaces'))
    .where((eb) =>
      eb.exists(
        eb
          .selectFrom('content_reports')
          .select('content_reports.id')
          .where('content_reports.message_id', '=', sql.ref<string>('messages.id'))
          .where('content_reports.closed_at', 'is', null)
          .where('content_reports.reported_user_id', '<>', userId),
      ),
    )
    .executeTakeFirst();

const mayDecide = async (
  executor: ChatDb,
  userId: string,
  workspaceId: string,
): Promise<boolean> => {
  const company = currentRequest()?.companySession?.workspaceId;
  const caller = { userId, ...(company === undefined ? {} : { companyWorkspaceId: company }) };
  if (await isServerAdmin(executor, caller)) return true;
  try {
    const { role } = await requireWorkspaceMembership(executor, userId, workspaceId);
    return runsTheWorkspace(role);
  } catch (error) {
    if (error instanceof AppError) return false;
    throw error;
  }
};

/** An attachment the person may read: through the channel its message is in, or through a report they may decide on. */
export const requireReadableAttachment = async (
  executor: ChatDb,
  userId: string,
  attachmentId: string,
): Promise<ReadableAttachment> => {
  try {
    return await requireAttachmentById(executor, userId, attachmentId);
  } catch (error) {
    if (!(error instanceof AppError) || error.body.code !== 'ATTACHMENT_NOT_FOUND') throw error;
    if (!Value.Check(Uuid, attachmentId)) throw error;
    const file = await reportedFile(executor, userId, attachmentId);
    if (file === undefined || !(await mayDecide(executor, userId, file.workspaceId))) throw error;
    const { id, storageKey, thumbnailKey, fileName, kind } = file;
    return { id, storageKey, thumbnailKey, fileName, kind };
  }
};
