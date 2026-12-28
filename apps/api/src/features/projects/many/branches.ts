/** What a write of many items reads before it holds anything: where the items are, and what is under them. */
import type { WorkspaceContext } from '../../../platform/tenancy';
import { liveItems } from '../live-items';
import type { ProjectsTx } from '../schema';
import type { PlacedItem } from './world';

/** The ids there are among these, each once. */
export const known = (ids: Iterable<string | null | undefined>): string[] =>
  [...new Set(ids)].filter((id): id is string => id !== null && id !== undefined);

/** Where an item named is, before it is locked. */
interface Seen {
  readonly id: string;
  readonly project_id: string | null;
  readonly parent_id: string | null;
  readonly state: 'open' | 'done';
}

/** Where those of these items are that are of this workspace and in use. */
export const look = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  ids: readonly string[],
): Promise<readonly Seen[]> =>
  await transaction
    .selectFrom(liveItems())
    .select(['id', 'project_id', 'parent_id', 'state'])
    .where('id', 'in', ids)
    .where('workspace_id', '=', context.workspaceId)
    .execute();

/** The items under these, one level: read by the parent's index, a level a statement. */
const under = async (
  transaction: ProjectsTx,
  parentIds: readonly string[],
): Promise<readonly PlacedItem[]> =>
  parentIds.length === 0
    ? []
    : await transaction
        .selectFrom(liveItems())
        .select(['id', 'project_id', 'type_id', 'status_id', 'parent_id', 'depth', 'state'])
        .where('parent_id', 'in', parentIds)
        .execute();

/** Every item under these, at both levels below them. */
export const branchesUnder = async (
  transaction: ProjectsTx,
  ids: readonly string[],
): Promise<readonly PlacedItem[]> => {
  const children = await under(transaction, ids);
  return [
    ...children,
    ...(await under(
      transaction,
      children.map(({ id }) => id),
    )),
  ];
};
