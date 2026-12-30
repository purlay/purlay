/**
 * What an item template's definition may name in its project as it stands (D-516): read for `fitTemplate` before every answer and
 * every save, five statements whatever the definition, and one more for the people it names.
 */
import { dayInZone, zoneOfDays, type FieldKind, type ItemTemplateDefinition } from '@purlay/types';
import type { WorkspaceContext } from '../../platform/tenancy';
import { assignableNow } from './assignable';
import { peopleNamedInTemplate, type TemplateGround } from './item-template-fit';
import type { ProjectsDb } from './schema';

/** What the project has for a definition to name: its types, statuses, labels and fields, and those of its people who are here. */
export const groundOf = async (
  executor: ProjectsDb,
  context: WorkspaceContext,
  projectId: string,
  definition: ItemTemplateDefinition,
  held?: ProjectParts,
): Promise<TemplateGround> => {
  const parts = held ?? (await partsOf(executor, projectId));
  return {
    ...parts,
    people: await assignableNow(
      executor,
      context.workspaceId,
      peopleNamedInTemplate(definition, parts.fields),
    ),
  };
};

/** The zone the workspace's days are read in (D-375). */
export const workspaceZone = async (
  executor: ProjectsDb,
  context: WorkspaceContext,
): Promise<string> => {
  const workspace = await executor
    .selectFrom('workspaces')
    .select('time_zone')
    .where('id', '=', context.workspaceId)
    .executeTakeFirstOrThrow();
  return zoneOfDays(workspace.time_zone);
};

/** The day a moment is in the workspace's zone, which a template's days are counted by. */
export const workspaceDay = async (
  executor: ProjectsDb,
  context: WorkspaceContext,
  moment: Date,
): Promise<string> => dayInZone(await workspaceZone(executor, context), moment);

type ProjectParts = Omit<TemplateGround, 'people'>;

export const partsOf = async (executor: ProjectsDb, projectId: string): Promise<ProjectParts> => {
  const types = await executor
    .selectFrom('project_types')
    .select(['id', 'contains'])
    .where('project_id', '=', projectId)
    .orderBy('position')
    .execute();
  const statuses = await executor
    .selectFrom('project_statuses')
    .select(['id', 'category'])
    .where('project_id', '=', projectId)
    .orderBy('position')
    .execute();
  const labels = await executor
    .selectFrom('project_labels')
    .select('id')
    .where('project_id', '=', projectId)
    .execute();
  const fields = await executor
    .selectFrom('project_fields')
    .select(['id', 'kind'])
    .where('project_id', '=', projectId)
    .execute();
  const options = await executor
    .selectFrom('project_field_options')
    .innerJoin('project_fields', 'project_fields.id', 'project_field_options.field_id')
    .select(['project_field_options.id', 'project_field_options.field_id'])
    .where('project_fields.project_id', '=', projectId)
    .execute();
  return {
    types,
    statuses,
    labels: new Set(labels.map((label) => label.id)),
    fields: new Map(
      fields.map((field) => [
        field.id,
        {
          // A kind the table's check holds to the contract's (`projects/0031`).
          kind: field.kind as FieldKind,
          options: new Set(
            options.filter((option) => option.field_id === field.id).map((option) => option.id),
          ),
        },
      ]),
    ),
  };
};
