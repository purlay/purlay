/**
 * What the tests that walk every module need of projects (`MODULES.md` §9): `seedLifecycle` writes a row of each table it owns
 * into a workspace — a project with its type and status, an item in it, and a template — so that erasure, purge and export
 * are proven on something (`module-lifecycle.integration.test.ts` finds this file by its folder). The rows name nobody: what
 * projects keeps of a person is seeded by that test's own probe. Test code: nothing in the product imports it.
 */
import { messageId as newId } from '@purlay/types';
import type { ProjectsTx } from './schema';

/** A fixed moment: the id of a row, and nothing else here reads the clock. */
const SEEDED_AT = new Date('2026-01-01T00:00:00Z');

export const seedLifecycle = async (
  transaction: ProjectsTx,
  workspaceId: string,
): Promise<void> => {
  const projectId = newId(SEEDED_AT);
  const typeId = newId(SEEDED_AT);
  const statusId = newId(SEEDED_AT);
  const inWorkspace = { workspace_id: workspaceId };
  await transaction
    .insertInto('projects')
    .values({ id: projectId, ...inWorkspace, name: 'seeded for the lifecycle' })
    .execute();
  await transaction
    .insertInto('project_types')
    .values({
      id: typeId,
      ...inWorkspace,
      project_id: projectId,
      name: 'Task',
      position: 0,
      glyph: 'task',
    })
    .execute();
  await transaction
    .insertInto('project_statuses')
    .values({
      id: statusId,
      ...inWorkspace,
      project_id: projectId,
      name: 'To do',
      position: 0,
      category: 'open',
    })
    .execute();
  await transaction
    .insertInto('work_items')
    .values({
      id: newId(SEEDED_AT),
      ...inWorkspace,
      title: 'seeded for the lifecycle',
      project_id: projectId,
      type_id: typeId,
      status_id: statusId,
    })
    .execute();
  await transaction
    .insertInto('project_templates')
    .values({
      id: newId(SEEDED_AT),
      ...inWorkspace,
      name: 'seeded for the lifecycle',
      definition: JSON.stringify({ version: 1, types: [], statuses: [], items: [] }),
    })
    .execute();
};
