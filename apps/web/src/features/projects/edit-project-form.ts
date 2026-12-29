/**
 * What Edit project edits: its fields as the project has them, kept while they are not saved (`use-begun-form.ts`), and what a
 * save of them sends: only what the person changed, so that a field they left alone keeps what somebody else saved meanwhile
 * (#2483).
 *
 * A save by somebody else sends this page no frame, so the project is read anew as the form opens and again as Save is pressed,
 * before anything is sent. A field both changed is then said, and nothing is sent until Save is pressed again.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { ProjectDetail, UpdateProjectRequest } from '@purlay/types';
import { isApiError } from '../../data/errors';
import { keys } from '../../data/keys';
import {
  begunForm,
  useBegunForm,
  type BegunFields,
  type BegunSave,
} from '../../data/use-begun-form';
import { useI18n } from '../../i18n/i18n-provider';
import { useSession } from '../session/session';
import { useWorkspaceRole } from '../settings/role';
import { useWorkspace } from '../shell/workspace';
import { SHAPE_LIST, type ShapeRow } from './edit-project-merge';
import { projectQuery } from './project-work';
import { useDescribeWorkFailure, useProjectsApi } from './projects-api';

const OWN_FIELDS = ['name', 'description', 'leadId', 'startsOn', 'dueOn'] as const;
/** The two lists of a project's shape. */
const SHAPE_KINDS = ['types', 'statuses'] as const;
export type ShapeKind = (typeof SHAPE_KINDS)[number];

const isShape = (field: keyof ProjectFields): field is ShapeKind =>
  field === 'types' || field === 'statuses';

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

const EDIT_PROJECT = begunForm<ProjectFields>([...OWN_FIELDS, ...SHAPE_KINDS], {
  types: SHAPE_LIST,
  statuses: SHAPE_LIST,
});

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

/** The project's own fields among `changes`. The lead goes only from who may change it. */
const requestOf = (
  { name, description, startsOn, dueOn, leadId }: Partial<ProjectFields>,
  mayLead: boolean,
): UpdateProjectRequest => ({
  ...(name === undefined ? {} : { name: name.trim() }),
  ...(description === undefined ? {} : { description }),
  ...(startsOn === undefined ? {} : { startsOn }),
  ...(dueOn === undefined ? {} : { dueOn }),
  ...(leadId === undefined || !mayLead ? {} : { leadId }),
});

const putShape = (
  api: ReturnType<typeof useProjectsApi>,
  [workspaceId, projectId]: readonly [string, string],
  kind: ShapeKind,
  rows: readonly ShapeRow[],
): Promise<ProjectDetail> =>
  kind === 'types'
    ? api.putProjectTypes(workspaceId, projectId, {
        types: rows.map((row) => ({
          ...(row.id === undefined ? {} : { id: row.id }),
          name: row.name.trim(),
          glyph: row.glyph ?? 'task',
          contains: row.contains === true,
        })),
      })
    : api.putProjectStatuses(workspaceId, projectId, {
        statuses: rows.map((row) => ({
          ...(row.id === undefined ? {} : { id: row.id }),
          name: row.name.trim(),
          category: row.category ?? 'open',
        })),
      });

/** Nothing was sent: what is said in its place, and where. */
class NotSaved extends Error {}

/** Where a refusal is said: on the list it is of, or beside the project's fields. */
type Place = ShapeKind | 'fields';

export interface EditedProject {
  /** The project as it is saved now. */
  readonly saved: ProjectDetail;
  readonly mayLead: boolean;
  readonly begun: BegunFields<ProjectFields>;
  /** What was saved anew meanwhile under the person's change, as the form calls it: fields theirs replaces, lists theirs joins. */
  readonly meanwhile: { readonly fields: readonly string[]; readonly lists: readonly string[] };
  readonly refusals: Readonly<Partial<Record<Place, string>>>;
  /** Saves everything the person changed, or one list alone; rejects where something was not saved, its reason in `refusals`. */
  readonly save: (only?: ShapeKind) => Promise<void>;
}

export const useEditedProject = (opened: ProjectDetail): EditedProject => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const { user } = useSession();
  const role = useWorkspaceRole();
  const api = useProjectsApi();
  const client = useQueryClient();
  const describe = useDescribeWorkFailure();
  const read = projectQuery(api, workspace.id, opened.id);
  const saved = useQuery({ ...read, refetchOnMount: 'always' }).data ?? opened;
  const now = fieldsOf(saved);
  const begun = useBegunForm(EDIT_PROJECT, { userId: user.id, about: opened.id, now });
  const [refusals, setRefusals] = useState<EditedProject['refusals']>({});
  const mayLead = role === 'owner' || role === 'admin' || saved.leadId === user.id;

  /** The project as the server just answered it. A read already on its way would draw an older one over it. */
  const hold = async (answer: ProjectDetail): Promise<ProjectDetail> => {
    await client.cancelQueries({ queryKey: read.queryKey, exact: true });
    client.setQueryData(read.queryKey, answer);
    return answer;
  };
  const refuse = (place: Place, reason: string): NotSaved => {
    setRefusals((said) => ({ ...said, [place]: reason }));
    return new NotSaved(reason);
  };
  const failed = (place: Place, failure: unknown): NotSaved =>
    refuse(
      place,
      `${t(place === 'fields' ? 'projects.edit.failed' : 'projects.edit.shapeFailed')} ${describe(failure)}`,
    );

  const sendShape = async (kind: ShapeKind, rows: readonly ShapeRow[]): Promise<ProjectDetail> => {
    const answer = await putShape(api, [workspace.id, opened.id], kind, rows).catch(
      (failure: unknown) => {
        const inUse =
          isApiError(failure) &&
          (failure.code === 'TYPE_IN_USE' || failure.code === 'STATUS_IN_USE');
        if (!inUse) throw failed(kind, failure);
        // An entry they removed is still used: the list is put back.
        begun.clear([kind]);
        throw refuse(kind, t('projects.edit.inUse'));
      },
    );
    return await hold(answer);
  };
  const sendFields = async (request: UpdateProjectRequest): Promise<ProjectDetail> => {
    const answer = await api
      .updateProject(workspace.id, opened.id, request)
      .catch((failure: unknown) => {
        throw failed('fields', failure);
      });
    return await hold(answer);
  };
  /** Sends what changed, the lists first; each part taken ends what it was made from, one with nothing to send too. */
  const send = async (
    sending: BegunSave<ProjectFields>,
    fresh: ProjectDetail,
    only: ShapeKind | undefined,
  ): Promise<void> => {
    let answered = fresh;
    for (const kind of SHAPE_KINDS) {
      if (only !== undefined && kind !== only) continue;
      const rows = sending.changes[kind];
      if (rows !== undefined) answered = await sendShape(kind, rows);
      sending.saved([kind], fieldsOf(answered));
    }
    if (only !== undefined) return;
    const request = requestOf(sending.changes, mayLead);
    if (Object.keys(request).length > 0) answered = await sendFields(request);
    sending.saved(OWN_FIELDS, fieldsOf(answered));
  };

  return {
    saved,
    mayLead,
    begun,
    meanwhile: {
      fields: begun.meanwhile
        .filter((field) => !isShape(field))
        .map((field) => t(FIELD_LABEL[field])),
      lists: begun.meanwhile.filter(isShape).map((field) => t(FIELD_LABEL[field])),
    },
    refusals,
    save: async (only): Promise<void> => {
      const place = only ?? 'fields';
      const asked = (field: keyof ProjectFields): boolean => only === undefined || field === only;
      setRefusals({});
      const against = begun.press();
      if (!(Object.keys(begun.changes) as (keyof ProjectFields)[]).some(asked)) return;
      const fresh = await api
        .project(workspace.id, opened.id)
        .then(hold)
        .catch((failure: unknown) => {
          throw failed(place, failure);
        });
      const sending = against(fieldsOf(fresh));
      // What the form already said as Save was pressed is known: this press is the answer to it.
      const unsaid = sending.meanwhile.filter(
        (field) =>
          asked(field) && JSON.stringify(fieldsOf(fresh)[field]) !== JSON.stringify(now[field]),
      );
      if (unsaid.length > 0) throw refuse(place, t('projects.edit.changedMeanwhile'));
      try {
        await send(sending, fresh, only);
      } finally {
        void client.invalidateQueries({ queryKey: keys.workItems(workspace.id) });
      }
    },
  };
};
