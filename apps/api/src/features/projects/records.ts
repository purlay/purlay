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
import type { ProjectsDb } from './schema';

const label = async (
  projects: ProjectsDb,
  workspaceId: string,
  type: string,
  id: string,
): Promise<string | undefined> => {
  switch (type) {
    case 'work_item': {
      const item = await projects
        .selectFrom('work_items')
        .select('title')
        .where('workspace_id', '=', workspaceId)
        .where('id', '=', id)
        .executeTakeFirst();
      return item?.title;
    }
    case 'project': {
      const project = await projects
        .selectFrom('projects')
        .select('name')
        .where('workspace_id', '=', workspaceId)
        .where('id', '=', id)
        .executeTakeFirst();
      return project?.name;
    }
    default:
      return undefined;
  }
};

export const projectsRecords: RecordResolver = {
  resolve: async ({ database, scope, type, id }) => {
    if (!Value.Check(Uuid, id)) return undefined;
    const found = await label(database, scope.workspaceId, type, id);
    return found === undefined ? undefined : { label: found };
  },
};
