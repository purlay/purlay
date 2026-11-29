/**
 * Projects' answer to a module that links to one of its work items (D-291, `MODULES.md` §4): the item's title as it is now, if
 * the workspace has it. Any member reads any item (D-254, D-364), so the workspace is the only narrowing, and it is in the query;
 * the scope is the asker's workspace as the framework minted it, never one the caller names. An id that is no UUID, a kind of
 * record projects does not have, an item of another workspace and one that was deleted are the same answer: none.
 */
import { Value } from '@sinclair/typebox/value';
import { Uuid } from '@purlay/types';
import type { RecordResolver } from '../../platform/ports/record-ref';
import type { ProjectsDb } from './schema';

const WORK_ITEM_RECORD_TYPE = 'work_item';

export const projectsRecords: RecordResolver = {
  resolve: async ({ database, scope, type, id }) => {
    if (type !== WORK_ITEM_RECORD_TYPE || !Value.Check(Uuid, id)) return undefined;
    const projects: ProjectsDb = database;
    const item = await projects
      .selectFrom('work_items')
      .select('title')
      .where('workspace_id', '=', scope.workspaceId)
      .where('id', '=', id)
      .executeTakeFirst();
    return item === undefined ? undefined : { label: item.title };
  },
};
