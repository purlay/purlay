/** A project's field definitions read alone, apart from its snapshot (D-514). */
import { jsonArrayFrom } from '@purlay/db';
import type { ProjectFields } from '@purlay/types';
import { FIELD_COLUMNS, toField } from './fields';
import type { ProjectsDb } from './schema';

/**
 * A project's fields with their options in one statement, or nothing where the project is not of this workspace: what every
 * open screen asks at once after a change of them (D-514), so it holds a connection no longer than one round trip.
 */
export const definitionsOfProject = async (
  database: ProjectsDb,
  workspaceId: string,
  projectId: string,
): Promise<ProjectFields | undefined> => {
  const project = await database
    .selectFrom('projects')
    .select((query) => [
      'projects.id',
      jsonArrayFrom(
        query
          .selectFrom('project_fields')
          .select(FIELD_COLUMNS)
          .whereRef('project_fields.project_id', '=', 'projects.id')
          .orderBy('project_fields.position'),
      ).as('fields'),
      jsonArrayFrom(
        query
          .selectFrom('project_field_options')
          .innerJoin('project_fields as owner', 'owner.id', 'project_field_options.field_id')
          .select([
            'project_field_options.id',
            'project_field_options.field_id',
            'project_field_options.name',
            'project_field_options.tone',
            'project_field_options.position',
          ])
          .whereRef('owner.project_id', '=', 'projects.id')
          .orderBy('project_field_options.position'),
      ).as('options'),
    ])
    .where('projects.id', '=', projectId)
    .where('projects.workspace_id', '=', workspaceId)
    .executeTakeFirst();
  if (project === undefined) return undefined;
  return {
    projectId,
    fields: project.fields.map((row) =>
      toField(
        row,
        project.options.filter((option) => option.field_id === row.id),
      ),
    ),
  };
};
