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
      project_id: 'export',
      type_id: 'export',
      status_id: 'export',
      parent_id: 'export',
      due_on: 'export',
      // Another person's: who the item was given to.
      assignee_id: 'omit',
    },
    ownedBy('created_by'),
  ),
] as const;

/** The tables no export of a person writes, each with why. */
const excluded = {
  projects:
    'no project is written to a person’s export: only the items they made, with the ids of their projects',
  project_types: 'a project’s types are the workspace’s, not a person’s',
  project_statuses: 'a project’s statuses are the workspace’s, not a person’s',
  project_templates: 'the workspace’s templates are not written to a person’s export',
} as const satisfies Readonly<Record<string, string>>;

export const projectsPersonalExport = {
  id: 'projects',
  tables,
  ownSet: ['work_items'],
  workspaces: (userId: string): RawBuilder<unknown>[] => [
    workspacesOwnedBy('work_items', 'created_by', userId),
  ],
  excluded,
} satisfies PersonalContribution;
