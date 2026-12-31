/**
 * The people projects names in a workspace's export: who made or last changed an item, who it was given to, who leads a project,
 * who wrote a comment. Read over the rows `export.ts` writes and no others, so nobody is named whom no written row names.
 */
import type { RawBuilder } from '@purlay/db';
import {
  namedInWorkspace,
  namedInWorkspaceWhere,
  type Scope,
} from '../../modules/export/catalogue';
import { namedByItemsInUse } from './export-in-use';

/** A project's shared views are the workspace's; a personal one is its maker's alone. */
export const SHARED = 'shared';

/** The tables every migrated set of projects has: without one of them, projects names nobody. */
export const OWN_SET = [
  'projects',
  'project_types',
  'project_statuses',
  'work_items',
  'work_item_comments',
  'work_item_followers',
  'project_templates',
] as const;

/** The people of a later file's table, when the exported database has it. */
const ifThere = (
  scope: Scope,
  table: NonNullable<Scope['absent']>[number],
  people: readonly RawBuilder<unknown>[],
): readonly RawBuilder<unknown>[] => (scope.absent?.includes(table) === true ? [] : people);

/** Who the exported rows name, a table a database does not have yet left out. */
export const peopleOfProjects = (scope: Scope): RawBuilder<unknown>[] =>
  OWN_SET.some((table) => scope.absent?.includes(table) === true)
    ? []
    : [
        namedByItemsInUse('work_items', 'created_by', scope, 'id'),
        namedByItemsInUse('work_items', 'assignee_id', scope, 'id'),
        namedByItemsInUse('work_items', 'updated_by', scope, 'id'),
        namedInWorkspace('projects', 'lead_id', scope),
        namedInWorkspace('projects', 'created_by', scope),
        namedInWorkspace('project_templates', 'created_by', scope),
        namedByItemsInUse('work_item_comments', 'author_id', scope, 'item_id'),
        namedByItemsInUse('work_item_followers', 'user_id', scope, 'item_id'),
        // A database at `projects/0018` has no log yet: it alone is left out of the people then.
        ...ifThere(scope, 'project_events', [
          namedInWorkspace('project_events', 'actor_id', scope),
        ]),
        ...ifThere(scope, 'project_saved_views', [
          namedInWorkspaceWhere('project_saved_views', 'created_by', scope, {
            column: 'visibility',
            value: SHARED,
          }),
        ]),
        ...ifThere(scope, 'workspace_saved_views', [
          namedInWorkspaceWhere('workspace_saved_views', 'created_by', scope, {
            column: 'visibility',
            value: SHARED,
          }),
        ]),
        ...ifThere(scope, 'work_item_links', [
          namedByItemsInUse('work_item_links', 'created_by', scope, 'source_id', 'target_id'),
        ]),
        ...ifThere(scope, 'project_labels', [
          namedInWorkspace('project_labels', 'created_by', scope),
        ]),
        // Who made a field, and the people a person field names (D-457).
        ...ifThere(scope, 'project_fields', [
          namedInWorkspace('project_fields', 'created_by', scope),
          namedByItemsInUse('work_item_field_values', 'user_id', scope, 'work_item_id'),
        ]),
        ...ifThere(scope, 'project_item_templates', [
          namedInWorkspace('project_item_templates', 'created_by', scope),
        ]),
        ...ifThere(scope, 'project_item_repeats', [
          namedInWorkspace('project_item_repeats', 'created_by', scope),
        ]),
        ...ifThere(scope, 'ideas', [
          namedInWorkspace('ideas', 'author_id', scope),
          namedInWorkspace('ideas', 'scored_by', scope),
          namedInWorkspace('ideas', 'decided_by', scope),
          namedInWorkspace('idea_votes', 'user_id', scope),
          namedInWorkspace('idea_followers', 'user_id', scope),
          namedInWorkspace('idea_notes', 'author_id', scope),
          namedInWorkspace('idea_events', 'actor_id', scope),
          namedByItemsInUse('idea_work_items', 'created_by', scope, 'work_item_id'),
        ]),
        // Who opened or linked an item's GitHub issue (D-454).
        ...ifThere(scope, 'work_item_github_links', [
          namedByItemsInUse('work_item_github_links', 'created_by', scope, 'work_item_id'),
        ]),
      ];
