/**
 * A project asked for, under an id the client may have made (#2830), as a label and a saved view are. Asked again by the one who made
 * it, in the workspace it is in, it is answered as it stands and nothing is done twice: the answer that was lost is had after all.
 *
 * The id of any other project is refused on `id`, in the same words whatever holds it. Another workspace's row is never read: the
 * insert meets it on the key. A deleted project is gone (D-254), so its id is free, and asked again it is made anew.
 */
import { isMessageIdShape, type CreateProjectRequest, type ProjectDetail } from '@purlay/types';
import type { Clock } from '../../platform/clock';
import type { WorkspaceContext } from '../../platform/tenancy';
import { invalid, requireWriter } from './item-row';
import { lockWorkspace } from './lock-order';
import { createProject, projectDetail } from './projects';
import type { ProjectsTx } from './schema';

export interface MadeProject {
  readonly project: ProjectDetail;
  /** Whether this request made it (`201`), or it was there (`200`). */
  readonly made: boolean;
}

const madeBefore = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  id: string,
): Promise<MadeProject | null> => {
  const mine = await transaction
    .selectFrom('projects')
    .select('id')
    .where('id', '=', id)
    .where('workspace_id', '=', context.workspaceId)
    .where('created_by', '=', context.userId)
    .executeTakeFirst();
  return mine === undefined
    ? null
    : { project: await projectDetail(transaction, context, id), made: false };
};

export const makeProject = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  input: CreateProjectRequest,
): Promise<MadeProject> => {
  requireWriter(context);
  const { id } = input;
  if (id !== undefined) {
    // Lists of projects are read in the order of their ids.
    if (!isMessageIdShape(id)) throw invalid('id', 'Give the project a UUIDv7 as its id.');
    // As every make takes it: of one request sent twice at once the second waits here, and finds what the first made. Before
    // anything else is asked of the request, for what has changed since the first is no reason to refuse the second.
    await lockWorkspace(transaction, context);
    const before = await madeBefore(transaction, context, id);
    if (before !== null) return before;
  }
  return { project: await createProject(transaction, clock, context, input), made: true };
};
