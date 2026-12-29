/**
 * The items that repeat and the days they were made on, in a workspace's export (D-521): the project's own. A day whose item is in
 * the trash is left out with it; one whose item is gone for good names none. A repeat whose parent is in the trash stays, for it goes
 * on making its item, and names no parent.
 */
import { inWorkspace, tableExport } from '../../modules/export/catalogue';
import { IN_THE_TRASH, ofItemsInUse } from './export-in-use';

/** The items that repeat (`projects/0036`): a database before them exports the rest and leaves them, and their people, out. */
export const REPEAT_TABLES = ['project_item_repeats', 'project_item_repeat_runs'] as const;

export const repeats = [
  tableExport(
    'project_item_repeats',
    {
      id: 'export',
      workspace_id: 'export',
      project_id: 'export',
      definition: 'export',
      parent_id: IN_THE_TRASH,
      rule: 'export',
      starts_on: 'export',
      ends_on: 'export',
      next_on: 'export',
      paused_at: 'export',
      refused_at: 'export',
      refusal: 'export',
      created_by: 'export',
      created_at: 'export',
      updated_at: 'export',
    },
    inWorkspace,
  ),
  tableExport(
    'project_item_repeat_runs',
    {
      repeat_id: 'export',
      occurs_on: 'export',
      workspace_id: 'export',
      item_id: 'export',
      made_at: 'export',
    },
    (scope) => ({
      ...ofItemsInUse('project_item_repeat_runs', 'item_id')(scope),
      order: 'repeat_id, occurs_on',
    }),
  ),
] as const;
