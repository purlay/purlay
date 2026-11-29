/** What projects puts in a workspace's export (D-140): every row of the workspace, whole. */
import type { RawBuilder } from '@purlay/db';
import { inWorkspace, tableExport, type ExportContribution } from '../../modules/export/catalogue';

const tables = [
  tableExport(
    'projects',
    { id: 'export', workspace_id: 'export', title: 'export', created_at: 'export' },
    inWorkspace,
  ),
] as const;

export const projectsExport = {
  id: 'projects',
  tables,
  ownSet: ['projects'],
  people: (): RawBuilder<unknown>[] => [],
  audit: (rows: Readonly<Record<string, number>>): Record<string, string> => ({
    projects: String(rows['projects'] ?? 0),
  }),
} satisfies ExportContribution;
