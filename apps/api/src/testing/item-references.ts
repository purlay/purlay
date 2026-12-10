/**
 * What the tests of item references share across modules (D-388): the ports chat is handed where projects runs, and an item to
 * refer to, written straight into projects' table. Here, outside both modules, so chat's own folder never names projects' table.
 */
import type { Executor } from '@purlay/db';
import { messageId } from '@purlay/types';
import { modulePorts, type ModulePorts } from '../platform/ports/module-ports';
import { projectsRecords } from '../features/projects/records';

/** The ports chat is handed where projects runs and the workspace may use it. */
export const projectsPorts = (db: Executor): ModulePorts =>
  modulePorts(
    {
      uses: ['projects.records'],
      providerOf: (capability) => (capability === 'projects.records' ? 'projects' : undefined),
      running: () => ({ 'projects.records': projectsRecords }),
    },
    db,
  );

/** A work item in no project, made at `now`. */
export const anItem = async (
  db: Executor,
  workspaceId: string,
  now: Date,
  title = 'Fix the login',
): Promise<string> => {
  const id = messageId(now);
  await db
    .insertInto('work_items')
    .values({ id, workspace_id: workspaceId, title, body: '' })
    .execute();
  return id;
};
