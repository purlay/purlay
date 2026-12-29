/**
 * The one rule every write of projects passes first (D-371), before its body is read against the contract: a guest changes
 * nothing (`403 FORBIDDEN`, design §6.7), and nothing of an archived project changes (`409 PROJECT_ARCHIVED`, design §6.4) —
 * its items, their comments and who follows them — until the project is restored. A refusal is the same whatever the body
 * said, so the answer never depends on which of two refusals was checked first; `400` stays for a body that breaks the
 * contract.
 *
 * Read without a lock, as a make reads its project: a write that meets an archiving at the same moment may land just before
 * it, which is the same as landing a moment earlier. A change of the project's settings holds the project's row, so it may have
 * waited for the archiving to commit: it reads the mark again under the row (`settings-hold.ts`).
 */
import { Value } from '@sinclair/typebox/value';
import { Uuid } from '@purlay/types';
import { AppError } from '../../platform/errors';
import type { WorkspaceContext } from '../../platform/tenancy';
import { liveItems } from './live-items';
import type { ProjectsTx } from './schema';

const PROJECT_ARCHIVED_MESSAGE = 'This project is archived: restore it first.';

export const projectArchived = (): AppError =>
  new AppError({ code: 'PROJECT_ARCHIVED', message: PROJECT_ARCHIVED_MESSAGE });

const isUuid = (value: unknown): value is string => Value.Check(Uuid, value);

/**
 * A field of a body not yet checked against the contract, when it is an id: a project a write names (a make's, a move's), so
 * an archived one is refused before the rest of the body is looked at. Anything else is left to the contract.
 */
export const idIn = (body: unknown, field: string): string | null => {
  if (typeof body !== 'object' || body === null) return null;
  const value: unknown = (body as Record<string, unknown>)[field];
  return isUuid(value) ? value : null;
};

/** A project of this workspace that is archived is refused; none, or one not here, is left to the write to answer. */
export const requireProjectInUse = async (
  transaction: ProjectsTx,
  context: Pick<WorkspaceContext, 'workspaceId'>,
  projectId: string | null,
): Promise<void> => {
  if (!isUuid(projectId)) return;
  const project = await transaction
    .selectFrom('projects')
    .select('archived_at')
    .where('id', '=', projectId)
    .where('workspace_id', '=', context.workspaceId)
    .executeTakeFirst();
  if (project !== undefined && project.archived_at !== null) throw projectArchived();
};

/** An item of an archived project is refused; an item in no project, or not here, is left to the write. */
export const requireItemInUse = async (
  transaction: ProjectsTx,
  context: Pick<WorkspaceContext, 'workspaceId'>,
  itemId: string,
): Promise<void> => {
  if (!isUuid(itemId)) return;
  const item = await transaction
    .selectFrom(liveItems())
    .select('project_id')
    .where('id', '=', itemId)
    .where('workspace_id', '=', context.workspaceId)
    .executeTakeFirst();
  await requireProjectInUse(transaction, context, item?.project_id ?? null);
};

/** A comment of an item of an archived project is refused; one not here is left to the write. */
export const requireCommentInUse = async (
  transaction: ProjectsTx,
  context: Pick<WorkspaceContext, 'workspaceId'>,
  commentId: string,
): Promise<void> => {
  if (!isUuid(commentId)) return;
  const comment = await transaction
    .selectFrom('work_item_comments')
    .select('item_id')
    .where('id', '=', commentId)
    .where('workspace_id', '=', context.workspaceId)
    .executeTakeFirst();
  if (comment !== undefined) await requireItemInUse(transaction, context, comment.item_id);
};
