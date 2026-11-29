/**
 * What projects puts in a person's export of their own data (D-241, D-250, D-364): the work items they made, as they stand.
 * Who each was assigned to is somebody else's and stays out; so do the items others made that name them, which are
 * the workspace's.
 */
import type { RawBuilder } from '@purlay/db';
import {
  ownedBy,
  personalTableExport,
  workspacesOwnedBy,
  type PersonalContribution,
} from '../../modules/export/personal-catalogue';

const tables = [
  personalTableExport(
    'work_items',
    {
      id: 'export',
      workspace_id: 'export',
      title: 'export',
      body: 'export',
      state: 'export',
      created_by: 'export',
      created_at: 'export',
      updated_at: 'export',
      // Another person's: who the item was given to.
      assignee_id: 'omit',
    },
    ownedBy('created_by'),
  ),
] as const;

export const projectsPersonalExport = {
  id: 'projects',
  tables,
  ownSet: ['work_items'],
  workspaces: (userId: string): RawBuilder<unknown>[] => [
    workspacesOwnedBy('work_items', 'created_by', userId),
  ],
} satisfies PersonalContribution;
