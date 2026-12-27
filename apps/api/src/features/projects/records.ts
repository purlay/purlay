/**
 * Projects' answer to a module that links to one of its work items or projects (D-291, `MODULES.md` §4): the item's title or the
 * project's name as it is now, if the workspace has it. Any member reads any item and any project (D-254, D-364), so the
 * workspace is the only narrowing, and it is in the query; the scope is the asker's workspace as the framework minted it, never
 * one the caller names. An id that is no UUID, a kind of record projects does not have, a record of another workspace and one
 * that was deleted are the same answer: none. An archived project is still the workspace's record, so it is answered by name.
 */
import { Value } from '@sinclair/typebox/value';
import { Uuid } from '@purlay/types';
import type { RecordResolver } from '../../platform/ports/record-ref';
import { liveItems } from './live-items';
import type { ProjectsDb } from './schema';

/** The labels of the records of `type` with these ids (all UUIDs) in the workspace, in one statement. */
const labels = async (
  projects: ProjectsDb,
  workspaceId: string,
  type: string,
  ids: readonly string[],
): Promise<readonly { readonly id: string; readonly label: string }[]> => {
  switch (type) {
    case 'work_item':
      return (
        await projects
          .selectFrom(liveItems())
          .select(['id', 'title'])
          .where('workspace_id', '=', workspaceId)
          .where('id', 'in', ids)
          .execute()
      ).map((item) => ({ id: item.id, label: item.title }));
    case 'project':
      return (
        await projects
          .selectFrom('projects')
          .select(['id', 'name'])
          .where('workspace_id', '=', workspaceId)
          .where('id', 'in', ids)
          .execute()
      ).map((project) => ({ id: project.id, label: project.name }));
    default:
      return [];
  }
};

export const projectsRecords: RecordResolver = {
  resolveMany: async ({ database, scope, type, ids }) => {
    const valid = ids.filter((id) => Value.Check(Uuid, id));
    if (valid.length === 0) return new Map();
    const found = await labels(database, scope.workspaceId, type, valid);
    // A UUID is the same record in any letter case, as it was when each id was a statement of its own.
    const byId = new Map(found.map(({ id, label }) => [id, { label }]));
    return new Map(
      valid.flatMap((id) => {
        const hit = byId.get(id.toLowerCase());
        return hit === undefined ? [] : [[id, hit] as const];
      }),
    );
  },
};
