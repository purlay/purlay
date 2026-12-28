/**
 * A trash emptied by a person (D-508): all that is in a project's, or in that of the items in no project, deleted for good by whoever
 * may delete each of it (`mayPurge`).
 *
 * A batch a transaction, as the clock's purge, so 5,000 items never hold their locks together: one cut off half way leaves some
 * deletions whole and none in part, and asked again goes on with what is left. Who may, and that the project is in use, is read
 * again under its row at every batch. The first batch leaves the one line in the trail, with how many items there were: were the
 * act cut off there, what went is still told.
 */
import { Value } from '@sinclair/typebox/value';
import { Uuid, type EmptiedTrash } from '@purlay/types';
import { recordAudit } from '../../modules/audit/audit';
import type { Clock } from '../../platform/clock';
import { AppError } from '../../platform/errors';
import type { PermissionTable } from '../../platform/module-kit/permissions';
import type { WorkspaceContext } from '../../platform/tenancy';
import { requireWriter } from './item-row';
import { everyItem } from './live-items';
import { holdProjects } from './lock-order';
import type { ProjectsTx } from './schema';
import { mayPurge } from './trash';
import { endDeletions, PURGE_BATCH_ITEMS } from './trash-purge';
import { projectArchived } from './write-rule';

/** Which trash, and the newest deletion of it that goes. */
export interface Emptying {
  /** `null` for the items in no project. */
  readonly projectId: string | null;
  readonly through: string;
}

const requireMayEmpty = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  permissions: PermissionTable,
  projectId: string | null,
): Promise<void> => {
  requireWriter(context);
  const held = Value.Check(Uuid, projectId)
    ? await holdProjects(transaction, context, [projectId])
    : new Map<string, never>();
  const project = projectId === null ? undefined : held.get(projectId);
  if (projectId !== null && project === undefined)
    throw new AppError({ code: 'PROJECT_NOT_FOUND', message: 'Project not found.' });
  if (!mayPurge(permissions, context, project?.leadId ?? null))
    throw new AppError({
      code: 'FORBIDDEN',
      message: 'Only the project’s lead, or an owner or an admin, can empty the trash.',
    });
  if (project?.archived === true) throw projectArchived();
};

/** One batch: how many items it ended, 0 when somebody else took them all first; `null` once nothing is left. */
const emptyBatch = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  permissions: PermissionTable,
  { projectId, through }: Emptying,
  first: boolean,
): Promise<number | null> => {
  await requireMayEmpty(transaction, context, permissions, projectId);
  const inIt = transaction
    .selectFrom(everyItem())
    .where('workspace_id', '=', context.workspaceId)
    .where('project_id', projectId === null ? 'is' : '=', projectId)
    .where('deletion_id', 'is not', null)
    .where('deletion_id', '<=', through);
  const oldest = await inIt
    .select('deletion_id')
    .orderBy('deletion_id')
    .limit(PURGE_BATCH_ITEMS)
    .$narrowType<{ deletion_id: string }>()
    .execute();
  const [next, ...rest] = new Set(oldest.map((item) => item.deletion_id));
  if (next === undefined) return null;
  const { count } = await inIt
    .select((builder) => builder.fn.countAll<string>().as('count'))
    .executeTakeFirstOrThrow();
  const { items } = await endDeletions(transaction, clock, context, [next, ...rest], 'as-one');
  if (first && items > 0)
    await recordAudit(transaction, clock, {
      workspaceId: context.workspaceId,
      actorUserId: context.userId,
      action: 'project.trash_emptied',
      targetType: projectId === null ? 'workspace' : 'project',
      targetId: projectId ?? context.workspaceId,
      metadata: { items: count },
    });
  return items;
};

export const emptyTrash = async (
  inTransaction: <Answer>(batch: (transaction: ProjectsTx) => Promise<Answer>) => Promise<Answer>,
  clock: Clock,
  context: WorkspaceContext,
  permissions: PermissionTable,
  emptying: Emptying,
): Promise<EmptiedTrash> => {
  let items = 0;
  for (;;) {
    const ended = await inTransaction(
      async (transaction) =>
        await emptyBatch(transaction, clock, context, permissions, emptying, items === 0),
    );
    if (ended === null) return { items };
    items += ended;
  }
};
