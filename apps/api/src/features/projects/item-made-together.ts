/**
 * What one request made under the first item's id, found again by the trail when the request is sent again, its answer lost: a use of
 * a template (`item-template-use.ts`) and a copy of an item (`item-copy.ts`).
 */
import type { WorkItem } from '@purlay/types';
import type { WorkspaceContext } from '../../platform/tenancy';
import { ITEM_COLUMNS, toWorkItem } from './item-row';
import { madeTogether } from './item-trail';
import { liveItems } from './live-items';
import type { ProjectsTx } from './schema';

/**
 * The items as they are now: a parent before what it holds, each level in the order it was made, and only what is still in use;
 * `projectId` leaves out what is no longer in that project. `null` for none. An id that is any other item's is `null` as well, one
 * its own maker made otherwise too: the make meets it on its key and refuses it there, at one place and in one order whatever holds
 * it, so the answer never says whether that is here, in the trash or in another workspace.
 */
export const itemsMadeBefore = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  trail: Readonly<Record<string, string>>,
  id: string,
  projectId?: string,
): Promise<WorkItem[] | null> => {
  const here = transaction
    .selectFrom(liveItems())
    .where('workspace_id', '=', context.workspaceId)
    .$if(projectId !== undefined, (items) => items.where('project_id', '=', projectId ?? null));
  const first = await here.select(['id', 'created_at']).where('id', '=', id).executeTakeFirst();
  if (first === undefined) return null;
  const ids = await madeTogether(transaction, context, trail, first);
  if (ids.length === 0) return null;
  const rows = await here
    .select(ITEM_COLUMNS)
    .where('id', 'in', ids)
    .orderBy('depth')
    .orderBy('number')
    .execute();
  return rows.map(toWorkItem);
};
