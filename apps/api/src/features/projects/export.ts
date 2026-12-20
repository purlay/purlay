/**
 * What projects puts in a workspace's export (D-140, D-250, D-364): every project of the workspace with its types and
 * statuses, every work item and the links between them (plan G2), the projects' recorded changes (D-375), their shared views (D-377), and the workspace's own templates, whole — they are the team's, so nothing of them is a
 * person's own state to leave out. The people they name (who made or last changed an item, who made a project, who it was given to, who leads
 * it, who saved a template) are named in the export's people, so a reader can say who each one is.
 */
import type { RawBuilder } from '@purlay/db';
import {
  inWorkspace,
  inWorkspaceWhere,
  namedInWorkspace,
  namedInWorkspaceWhere,
  tableExport,
  type ExportContribution,
  type Scope,
} from '../../modules/export/catalogue';

/** A project's shared views are the workspace's; a personal one is its maker's alone. */
const SHARED = 'shared';

const NOT_YET_WRITTEN =
  'made by `projects/0030` and empty until the API of Fikirler writes it, which adds it to the exports in the same change';

/** The tables of Fikirler, in no export yet because no code fills them: the API that does adds each, here and in a person's. */
export const IDEAS_NOT_YET_EXPORTED = {
  idea_counters: NOT_YET_WRITTEN,
  ideas: NOT_YET_WRITTEN,
  idea_votes: NOT_YET_WRITTEN,
  idea_followers: NOT_YET_WRITTEN,
  idea_views: NOT_YET_WRITTEN,
  idea_notes: NOT_YET_WRITTEN,
  idea_events: NOT_YET_WRITTEN,
  idea_work_items: NOT_YET_WRITTEN,
} as const satisfies Readonly<Record<string, string>>;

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
      // The view the project opens on: a standard kind, or one of its shared views, which follow it in the export.
      default_kind: 'export',
      default_view_id: 'export',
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
      wip_limit: 'export',
      wip_mode: 'export',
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
      body_format: 'export',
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
  // The links between items, blocking or related (plan G2): the work's, as its items are.
  tableExport(
    'work_item_links',
    {
      id: 'export',
      workspace_id: 'export',
      kind: 'export',
      source_id: 'export',
      target_id: 'export',
      created_by: 'export',
      created_at: 'export',
    },
    inWorkspace,
  ),
  // A project's labels and the labels its items wear (D-439): the work's, as its items are.
  tableExport(
    'project_labels',
    {
      id: 'export',
      workspace_id: 'export',
      project_id: 'export',
      name: 'export',
      name_key: 'export',
      tone: 'export',
      position: 'export',
      created_by: 'export',
      created_at: 'export',
      updated_at: 'export',
    },
    inWorkspace,
  ),
  tableExport(
    'work_item_labels',
    {
      workspace_id: 'export',
      project_id: 'export',
      work_item_id: 'export',
      label_id: 'export',
      position: 'export',
    },
    (scope) => ({ ...inWorkspace(scope), order: 'work_item_id, position' }),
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
      from_date: 'export',
      to_date: 'export',
      actor_id: 'export',
      dedupe_key: 'export',
    },
    inWorkspace,
  ),
  // The project's shared views, the team's (D-377). A personal view is a person's working state that nobody else reads, admins
  // included: it is written to that person's own export, never to the workspace's.
  tableExport(
    'project_saved_views',
    {
      id: 'export',
      workspace_id: 'export',
      project_id: 'export',
      visibility: 'export',
      owner_id: 'export',
      created_by: 'export',
      name: 'export',
      name_key: 'export',
      kind: 'export',
      definition: 'export',
      position: 'export',
      created_at: 'export',
      updated_at: 'export',
    },
    inWorkspaceWhere('visibility', SHARED),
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
  // The log (`projects/0019`), the saved views (`projects/0023`), the links (`projects/0024`) and the labels (`projects/0029`) are
  // asked after too, so a database before them exports the rest and leaves them out.
  ownSet: [
    ...OWN_SET,
    'project_events',
    'project_saved_views',
    'work_item_links',
    'project_labels',
    'work_item_labels',
  ],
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
          ...(scope.absent?.includes('project_saved_views') === true
            ? []
            : [
                namedInWorkspaceWhere('project_saved_views', 'created_by', scope, {
                  column: 'visibility',
                  value: SHARED,
                }),
              ]),
          ...(scope.absent?.includes('work_item_links') === true
            ? []
            : [namedInWorkspace('work_item_links', 'created_by', scope)]),
          ...(scope.absent?.includes('project_labels') === true
            ? []
            : [namedInWorkspace('project_labels', 'created_by', scope)]),
        ],
  excluded: {
    ...IDEAS_NOT_YET_EXPORTED,
    work_item_references:
      'a rebuildable index of the item references in descriptions and comments (D-391), which are exported',
    project_events_since: 'one row, when recording began: no workspace’s',
    project_view_prefs:
      'each person’s own default view on a project: their own state, in their own export',
    my_work_placements:
      'each person’s own My work sections, their private plan: in their own export, never the workspace’s (D-386)',
  },
  audit: (rows: Readonly<Record<string, number>>): Record<string, string> => ({
    work_items: String(rows['work_items'] ?? 0),
  }),
} satisfies ExportContribution;
