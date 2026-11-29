/**
 * What projects puts in a workspace's export (D-140, D-250, D-364): every work item of the workspace, whole — an item is
 * the team's, so nothing of it is a person's own state to leave out. The two people it names are named in the
 * export's people, so a reader can say who made it and who it was for.
 */
import type { RawBuilder } from '@purlay/db';
import {
  inWorkspace,
  namedInWorkspace,
  tableExport,
  type ExportContribution,
  type Scope,
} from '../../modules/export/catalogue';

const tables = [
  tableExport(
    'work_items',
    {
      id: 'export',
      workspace_id: 'export',
      title: 'export',
      body: 'export',
      state: 'export',
      assignee_id: 'export',
      created_by: 'export',
      created_at: 'export',
      updated_at: 'export',
      project_id: 'export',
      type_id: 'export',
      status_id: 'export',
      parent_id: 'export',
      due_on: 'export',
    },
    inWorkspace,
  ),
] as const;

/** The tables this export does not write, each with why. */
const excluded = {
  projects:
    'no project is written to the export: only the items, with the ids of the project they sit in',
  project_types: 'a project’s types are not written to the export, as its project is not',
  project_statuses: 'a project’s statuses are not written to the export, as its project is not',
  project_templates: 'the workspace’s templates are not written to the export',
} as const satisfies Readonly<Record<string, string>>;

export const projectsExport = {
  id: 'projects',
  tables,
  ownSet: ['work_items'],
  people: (scope: Scope): RawBuilder<unknown>[] =>
    scope.absent?.includes('work_items') === true
      ? []
      : [
          namedInWorkspace('work_items', 'created_by', scope),
          namedInWorkspace('work_items', 'assignee_id', scope),
        ],
  audit: (rows: Readonly<Record<string, number>>): Record<string, string> => ({
    work_items: String(rows['work_items'] ?? 0),
  }),
  excluded,
} satisfies ExportContribution;
