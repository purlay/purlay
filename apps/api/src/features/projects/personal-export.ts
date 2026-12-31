/**
 * What projects puts in a person's export of their own data (D-241, D-250, D-364): the work items they made or were given,
 * and the projects they lead, as they stand (design §6.8), with their personal views and default views (D-377). Who else an item or a project names — the one who made an item
 * given to them, the one they gave theirs to, whoever made the project they lead — is somebody else's and stays out, so
 * those columns are not written: the same column names the person on one row and somebody else on the next.
 */
import type { RawBuilder } from '@purlay/db';
import {
  ownedBy,
  ownedByIn,
  personalTableExport,
  workspacesOwnedBy,
  type PersonalContribution,
} from '../../modules/export/personal-catalogue';

// The projects before the items that name them.
const tables = [
  personalTableExport(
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
      created_at: 'export',
      updated_at: 'export',
      default_kind: 'export',
      default_view_id: 'export',
      // Another person's, on a project somebody else made.
      created_by: 'omit',
    },
    ownedBy('lead_id'),
  ),
  personalTableExport(
    'work_items',
    {
      id: 'export',
      workspace_id: 'export',
      title: 'export',
      body: 'export',
      body_format: 'export',
      state: 'export',
      priority: 'export',
      created_at: 'export',
      updated_at: 'export',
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
      // One in the trash is still held, so it is written, and says since when (D-508).
      deleted_at: 'export',
      deletion_id: 'export',
      deleted_from_parent_id: 'export',
      // Another person's on one row or the other: who an item was given to, who made one given to them, who changed it last, and who
      // deleted it.
      assignee_id: 'omit',
      created_by: 'omit',
      updated_by: 'omit',
      deleted_by: 'omit',
    },
    // An item they made, or one given to them.
    ownedBy('created_by', 'assignee_id'),
  ),
  // What they wrote on items, and the items they follow (D-366).
  personalTableExport(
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
    ownedBy('author_id'),
  ),
  personalTableExport(
    'work_item_followers',
    {
      workspace_id: 'export',
      item_id: 'export',
      user_id: 'export',
      created_at: 'export',
    },
    // A follow has no id of its own: by the item it is of.
    ownedByIn('item_id', 'user_id'),
  ),
  // Their personal views and their default view on each project (D-377): their own working state, which only they read.
  personalTableExport(
    'project_saved_views',
    {
      id: 'export',
      workspace_id: 'export',
      project_id: 'export',
      visibility: 'export',
      owner_id: 'export',
      // On a personal view, the person themselves.
      created_by: 'export',
      name: 'export',
      name_key: 'export',
      kind: 'export',
      definition: 'export',
      position: 'export',
      created_at: 'export',
      updated_at: 'export',
    },
    ownedBy('owner_id'),
  ),
  // Their own views over a workspace's items (D-547), theirs alone too.
  personalTableExport(
    'workspace_saved_views',
    {
      id: 'export',
      workspace_id: 'export',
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
    // An id is one workspace's.
    ownedByIn('workspace_id, id', 'owner_id'),
  ),
  personalTableExport(
    'project_view_prefs',
    {
      workspace_id: 'export',
      project_id: 'export',
      user_id: 'export',
      default_kind: 'export',
      default_view_id: 'export',
      updated_at: 'export',
    },
    // A default has no id of its own: by the project it is of.
    ownedByIn('project_id', 'user_id'),
  ),
  // Their own My work sections (D-386): their private plan, which only they read.
  personalTableExport(
    'my_work_placements',
    {
      workspace_id: 'export',
      user_id: 'export',
      work_item_id: 'export',
      section: 'export',
      rank: 'export',
      created_at: 'export',
      updated_at: 'export',
    },
    // A placement has no id of its own: by the item it is of.
    ownedByIn('work_item_id', 'user_id'),
  ),
  // Their own reminders on items (D-522), which only they read.
  personalTableExport(
    'work_item_reminders',
    {
      id: 'export',
      workspace_id: 'export',
      user_id: 'export',
      item_id: 'export',
      remind_at: 'export',
      days_before: 'export',
      told_for: 'export',
      created_at: 'export',
    },
    // An id is one person's in one workspace.
    ownedByIn('workspace_id, id', 'user_id'),
  ),
  // Fikirler (D-450): the ideas they captured, the notes they wrote, and their own votes, follows and seen marks.
  personalTableExport(
    'ideas',
    {
      id: 'export',
      workspace_id: 'export',
      number: 'export',
      kind: 'export',
      title: 'export',
      note: 'export',
      severity: 'export',
      environment: 'export',
      steps: 'export',
      expected: 'export',
      actual: 'export',
      source: 'export',
      source_message_id: 'export',
      status: 'export',
      impact: 'export',
      effort: 'export',
      confidence: 'export',
      scored_at: 'export',
      decision: 'export',
      decision_reason: 'export',
      decided_at: 'export',
      revisit_on: 'export',
      returned_at: 'export',
      merged_into_id: 'export',
      author_id: 'export',
      created_at: 'export',
      updated_at: 'export',
      // Who scored and who decided an idea they captured: somebody else, as often as not.
      scored_by: 'omit',
      decided_by: 'omit',
    },
    ownedBy('author_id'),
  ),
  personalTableExport(
    'idea_notes',
    {
      id: 'export',
      workspace_id: 'export',
      idea_id: 'export',
      author_id: 'export',
      body: 'export',
      created_at: 'export',
      edited_at: 'export',
    },
    ownedBy('author_id'),
  ),
  personalTableExport(
    'idea_votes',
    { workspace_id: 'export', idea_id: 'export', user_id: 'export', created_at: 'export' },
    // A mark has no id of its own: by the idea it is of.
    ownedByIn('idea_id', 'user_id'),
  ),
  personalTableExport(
    'idea_followers',
    { workspace_id: 'export', idea_id: 'export', user_id: 'export', created_at: 'export' },
    ownedByIn('idea_id', 'user_id'),
  ),
  personalTableExport(
    'idea_views',
    { workspace_id: 'export', idea_id: 'export', user_id: 'export', seen_at: 'export' },
    ownedByIn('idea_id', 'user_id'),
  ),
] as const;

/** The tables no export of a person writes, each with why. */
const excluded = {
  idea_counters: 'the workspace’s last idea number: the workspace’s, not a person’s',
  idea_events: 'an idea’s history is the workspace’s record, not a person’s',
  idea_work_items:
    'the work an idea became is the work’s, in the workspace’s export, not a person’s',
  project_types: 'a project’s types are the workspace’s, not a person’s',
  project_statuses: 'a project’s statuses are the workspace’s, not a person’s',
  project_templates: 'the workspace’s templates are not written to a person’s export',
  project_item_templates:
    'a project’s item templates are its own, in the workspace’s export, not a person’s',
  project_item_repeats:
    'a project’s items that repeat are its own, in the workspace’s export, not a person’s',
  project_item_repeat_runs:
    'the days a project’s item that repeats was made on: the workspace’s record, not a person’s',
  project_events: 'a project’s recorded week is the workspace’s record, not a person’s',
  project_events_since: 'one row, when recording began: no person’s',
  work_item_references:
    'an index of the references in descriptions and comments, rebuilt from them: the work’s, not a person’s',
  work_item_links:
    'a link between two items is the work’s, in the workspace’s export, not a person’s',
  project_labels: 'a project’s labels are its own words, in the workspace’s export, not a person’s',
  work_item_labels:
    'the labels an item wears are the work’s, in the workspace’s export, not a person’s',
  project_fields: 'a project’s fields are its own shape, in the workspace’s export, not a person’s',
  project_field_options:
    'a field’s options are its project’s words, in the workspace’s export, not a person’s',
  work_item_field_values:
    'an item’s values are the work’s, a person field’s too, in the workspace’s export, not a person’s',
  work_item_field_choices:
    'the options an item ticks are the work’s, in the workspace’s export, not a person’s',
  work_item_github_links:
    'the GitHub work an item points at: the team’s record, in the workspace’s export (D-454)',
  work_item_github_operations:
    'a bounded idempotency record of opening an issue for an item: nobody’s record (D-454)',
} as const satisfies Readonly<Record<string, string>>;

export const projectsPersonalExport = {
  id: 'projects',
  tables,
  // `workspaces` reads them all, so a database without one asks none.
  ownSet: ['projects', 'work_items', 'work_item_comments', 'work_item_followers'],
  // Made by `projects/0023`, `projects/0026`, `projects/0030`, `projects/0037` and `projects/0038`: a database before them has the rest and not these.
  optionalTables: [
    'project_saved_views',
    'workspace_saved_views',
    'project_view_prefs',
    'my_work_placements',
    'work_item_reminders',
    'ideas',
    'idea_notes',
    'idea_votes',
    'idea_followers',
    'idea_views',
  ],
  workspaces: (userId: string): RawBuilder<unknown>[] => [
    workspacesOwnedBy('work_items', 'created_by', userId),
    workspacesOwnedBy('work_items', 'assignee_id', userId),
    workspacesOwnedBy('projects', 'lead_id', userId),
    workspacesOwnedBy('work_item_comments', 'author_id', userId),
    workspacesOwnedBy('work_item_followers', 'user_id', userId),
  ],
  excluded,
} satisfies PersonalContribution;
