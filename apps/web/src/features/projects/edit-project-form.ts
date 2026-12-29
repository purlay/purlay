/**
 * What Edit project edits: its fields as the project has them, kept while they are not saved (`use-begun-form.ts`), and what a
 * save of them sends: only what the person changed, so that a field they left alone keeps what somebody else saved meanwhile
 * (#2483).
 */
import { useQueryClient } from '@tanstack/react-query';
import type {
  ProjectDetail,
  UpdateProjectRequest,
  WorkItemGlyph,
  WorkItemState,
} from '@purlay/types';
import { isApiError } from '../../data/errors';
import { keys } from '../../data/keys';
import { begunForm, useBegunForm, type BegunFields } from '../../data/use-begun-form';
import { useI18n } from '../../i18n/i18n-provider';
import { useSession } from '../session/session';
import { useWorkspace } from '../shell/workspace';
import { useDescribeWorkFailure, useProjectsApi } from './projects-api';

/** The two lists of a project's shape. */
export type ShapeKind = 'types' | 'statuses';

export interface ShapeRow {
  /** The kept entry's id; none for one added here. */
  readonly id?: string;
  /** A key for the list while it is edited: the id, or one made for a new row. */
  readonly key: string;
  readonly name: string;
  readonly glyph?: WorkItemGlyph;
  readonly contains?: boolean;
  readonly category?: WorkItemState;
}

/** Why a list was not saved, and whether it was for an entry items still use. */
export interface ShapeRefusal {
  readonly reason: string;
  readonly inUse: boolean;
}

interface ProjectFields {
  readonly name: string;
  readonly description: string;
  readonly leadId: string | null;
  readonly startsOn: string | null;
  readonly dueOn: string | null;
  readonly types: readonly ShapeRow[];
  readonly statuses: readonly ShapeRow[];
}

/** Each field as the form calls it. All of them may wait for the person: nothing here is secret. */
const FIELD_LABEL = {
  name: 'projects.newProject.name',
  description: 'projects.edit.description',
  leadId: 'projects.newProject.lead',
  startsOn: 'projects.newProject.start',
  dueOn: 'projects.newProject.due',
  types: 'projects.edit.types',
  statuses: 'projects.edit.statuses',
} as const satisfies Readonly<Record<keyof ProjectFields, string>>;

const EDIT_PROJECT = begunForm<ProjectFields>([
  'name',
  'description',
  'leadId',
  'startsOn',
  'dueOn',
  'types',
  'statuses',
]);

const fieldsOf = (project: ProjectDetail): ProjectFields => ({
  name: project.name,
  description: project.description,
  leadId: project.leadId,
  startsOn: project.startsOn,
  dueOn: project.dueOn,
  types: project.types.map(({ id, name, glyph, contains }) => ({
    id,
    key: id,
    name,
    glyph,
    contains,
  })),
  statuses: project.statuses.map(({ id, name, category }) => ({ id, key: id, name, category })),
});

export const useEditedProject = (
  project: ProjectDetail,
): {
  readonly begun: BegunFields<ProjectFields>;
  /** What was saved anew meanwhile under the person's change, as the form calls it. */
  readonly meanwhile: readonly string[];
  /** Sends the project's own fields, if any was changed. The lead goes only from who may change it. */
  readonly saveFields: (mayLead: boolean) => Promise<void>;
  /** Sends one list whole; answers why it was refused. */
  readonly saveShape: (kind: ShapeKind, rows: readonly ShapeRow[]) => Promise<ShapeRefusal | null>;
} => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const { user } = useSession();
  const api = useProjectsApi();
  const client = useQueryClient();
  const describe = useDescribeWorkFailure();
  const begun = useBegunForm(EDIT_PROJECT, {
    userId: user.id,
    about: project.id,
    now: fieldsOf(project),
  });
  const reread = (): Promise<void> =>
    client.invalidateQueries({ queryKey: keys.workItems(workspace.id) });

  return {
    begun,
    meanwhile: begun.meanwhile.map((field) => t(FIELD_LABEL[field])),
    saveFields: async (mayLead): Promise<void> => {
      const { name, description, leadId, startsOn, dueOn } = begun.changes;
      const request: UpdateProjectRequest = {
        ...(name === undefined ? {} : { name: name.trim() }),
        ...(description === undefined ? {} : { description }),
        ...(startsOn === undefined ? {} : { startsOn }),
        ...(dueOn === undefined ? {} : { dueOn }),
        ...(leadId === undefined || !mayLead ? {} : { leadId }),
      };
      const changed = Object.keys(request).length > 0;
      if (changed) await api.updateProject(workspace.id, project.id, request);
      begun.done();
      if (changed) await reread();
    },
    saveShape: async (kind, rows): Promise<ShapeRefusal | null> => {
      try {
        if (kind === 'types')
          await api.putProjectTypes(workspace.id, project.id, {
            types: rows.map((row) => ({
              ...(row.id === undefined ? {} : { id: row.id }),
              name: row.name.trim(),
              glyph: row.glyph ?? 'task',
              contains: row.contains === true,
            })),
          });
        else
          await api.putProjectStatuses(workspace.id, project.id, {
            statuses: rows.map((row) => ({
              ...(row.id === undefined ? {} : { id: row.id }),
              name: row.name.trim(),
              category: row.category ?? 'open',
            })),
          });
        await reread();
        return null;
      } catch (failure) {
        const inUse =
          isApiError(failure) &&
          (failure.code === 'TYPE_IN_USE' || failure.code === 'STATUS_IN_USE');
        return {
          inUse,
          reason: inUse
            ? t('projects.edit.inUse')
            : `${t('projects.edit.shapeFailed')} ${describe(failure)}`,
        };
      }
    },
  };
};
