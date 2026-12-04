/**
 * What projects puts in a workspace's export (D-140, D-250, D-364): every project of the workspace with its types and
 * statuses, every work item, the projects' recorded changes (D-375), and the workspace's own templates, whole — they are the team's, so nothing of them is a
 * person's own state to leave out. The people they name (who made or last changed an item, who made a project, who it was given to, who leads
 * it, who saved a template) are named in the export's people, so a reader can say who each one is.
 */
import type { RawBuilder } from '@purlay/db';
import {
  inWorkspace,
  namedInWorkspace,
  tableExport,
  type ExportContribution,
  type Scope,
} from '../../modules/export/catalogue';

// Parents before their children: a project, then its types and statuses, then the items that name all three.
const tables = [
  tableExport(
    'projects',
    {
      id: 'export',
      workspace_id: 'export',
      name: 'export',
      key: 'export',
      last_item_number: 'export',
      description: 'export',
      lead_id: 'export',
      starts_on: 'export',
      due_on: 'export',
      archived_at: 'export',
      template_name: 'export',
      created_by: 'export',
      created_at: 'export',
      updated_at: 'export',
    },
    inWorkspace,
  ),
  tableExport(
    'project_types',
    {
      id: 'export',
      workspace_id: 'export',
      project_id: 'export',
      name: 'export',
      position: 'export',
      glyph: 'export',
      contains: 'export',
    },
    inWorkspace,
  ),
  tableExport(
    'project_statuses',
    {
      id: 'export',
      workspace_id: 'export',
      project_id: 'export',
      name: 'export',
      position: 'export',
      category: 'export',
      tone: 'export',
      glyph: 'export',
    },
    inWorkspace,
  ),
  tableExport(
    'work_items',
    {
      id: 'export',
      workspace_id: 'export',
      title: 'export',
      body: 'export',
      state: 'export',
      priority: 'export',
      assignee_id: 'export',
      created_by: 'export',
      created_at: 'export',
      updated_at: 'export',
      updated_by: 'export',
      project_id: 'export',
      type_id: 'export',
      status_id: 'export',
      parent_id: 'export',
      number: 'export',
      depth: 'export',
      rank: 'export',
      parent_depth: 'export',
      starts_on: 'export',
      estimate_minutes: 'export',
      remaining_minutes: 'export',
      completed_at: 'export',
      comment_count: 'export',
      due_on: 'export',
    },
    inWorkspace,
  ),
  tableExport(
    'work_item_comments',
    {
      id: 'export',
      workspace_id: 'export',
      item_id: 'export',
      kind: 'export',
      author_id: 'export',
      body: 'export',
      created_at: 'export',
      edited_at: 'export',
    },
    inWorkspace,
  ),
  tableExport(
    'work_item_followers',
    {
      workspace_id: 'export',
      item_id: 'export',
      user_id: 'export',
      created_at: 'export',
    },
    (scope) => ({ ...inWorkspace(scope), order: 'item_id, user_id' }),
  ),
  tableExport(
    'project_events',
    {
      id: 'export',
      workspace_id: 'export',
      project_id: 'export',
      occurred_at: 'export',
      kind: 'export',
      from_health: 'export',
      to_health: 'export',
      cause: 'export',
      cause_ref: 'export',
      subject_number: 'export',
      subject_title: 'export',
      from_date: 'export',
      to_date: 'export',
      actor_id: 'export',
      dedupe_key: 'export',
    },
    inWorkspace,
  ),
  tableExport(
    'project_templates',
    {
      id: 'export',
      workspace_id: 'export',
      name: 'export',
      definition: 'export',
      created_by: 'export',
      created_at: 'export',
      updated_at: 'export',
    },
    inWorkspace,
  ),
] as const;

const OWN_SET = [
  'projects',
  'project_types',
  'project_statuses',
  'work_items',
  'work_item_comments',
  'work_item_followers',
  'project_templates',
] as const;

export const projectsExport = {
  id: 'projects',
  tables,
  // The log (`projects/0019`) is asked after too, so a database before it exports the rest and leaves the log out.
  ownSet: [...OWN_SET, 'project_events'],
  people: (scope: Scope): RawBuilder<unknown>[] =>
    OWN_SET.some((table) => scope.absent?.includes(table) === true)
      ? []
      : [
          namedInWorkspace('work_items', 'created_by', scope),
          namedInWorkspace('work_items', 'assignee_id', scope),
          namedInWorkspace('work_items', 'updated_by', scope),
          namedInWorkspace('projects', 'lead_id', scope),
          namedInWorkspace('projects', 'created_by', scope),
          namedInWorkspace('project_templates', 'created_by', scope),
          namedInWorkspace('work_item_comments', 'author_id', scope),
          namedInWorkspace('work_item_followers', 'user_id', scope),
          // A database at `projects/0018` has no log yet: it alone is left out of the people then.
          ...(scope.absent?.includes('project_events') === true
            ? []
            : [namedInWorkspace('project_events', 'actor_id', scope)]),
        ],
  excluded: {
    project_events_since: 'one row, when recording began: no workspace’s',
  },
  audit: (rows: Readonly<Record<string, number>>): Record<string, string> => ({
    work_items: String(rows['work_items'] ?? 0),
  }),
} satisfies ExportContribution;
