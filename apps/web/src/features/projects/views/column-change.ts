/**
 * A Board column's name and colour are its status's (D-392): changed through the one write a project's statuses have, the
 * whole list replaced (`PUT …/statuses`), as Edit project changes them.
 */
import { useCallback, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { ProjectDetail, ProjectStatus, PutProjectStatusesRequest } from '@purlay/types';
import { useDescribeFailure } from '../../../data/failure';
import { keys } from '../../../data/keys';
import { useI18n } from '../../../i18n/i18n-provider';
import { useWorkspace } from '../../shell/workspace';
import type { StatusTone } from '../parts/pill';
import { requestDetail, useWorkToast } from '../parts/work-toast';
import { projectQuery } from '../project-work';
import { useProjectsApi } from '../projects-api';
import type { ProjectWork } from './project-views';

/** What a column's menu changes of its status: its name, or its tone. */
type ColumnChange = { readonly name: string } | { readonly tone: StatusTone };

/**
 * The statuses as they are, with one changed. Every status goes with its id, name and category, so none is lost or made anew;
 * a tone only on the status given one, and never a glyph, so the server keeps what it holds for the rest — a colour another
 * person gave a status since this list was read is not put back.
 */
const statusesWith = (
  statuses: readonly ProjectStatus[],
  statusId: string,
  change: ColumnChange,
): PutProjectStatusesRequest => ({
  statuses: statuses.map((status) => {
    const kept = { id: status.id, name: status.name, category: status.category };
    if (status.id !== statusId) return kept;
    return 'name' in change ? { ...kept, name: change.name } : { ...kept, tone: change.tone };
  }),
});

/** The project's statuses with one changed, as the server will hold them once it takes the change. */
const changedStatuses = (
  statuses: readonly ProjectStatus[],
  statusId: string,
  change: ColumnChange,
): ProjectStatus[] =>
  statuses.map((status) => (status.id === statusId ? { ...status, ...change } : status));

/**
 * Changes a status's name or tone, from the project as the latest drawing has it. The change is drawn at once, in the project
 * as the screen holds it; the server's answer replaces it, and a refusal puts the project back as it was and is said in a
 * toast.
 */
export const useColumnChange = (
  work: ProjectWork,
): ((statusId: string, change: ColumnChange) => void) => {
  const { t } = useI18n();
  const api = useProjectsApi();
  const { workspace } = useWorkspace();
  const client = useQueryClient();
  const { show } = useWorkToast();
  const describe = useDescribeFailure();
  const project = useRef(work.project);
  project.current = work.project;
  return useCallback(
    (statusId, change) => {
      const now = project.current;
      const { queryKey } = projectQuery(api, workspace.id, now.id);
      const before = client.getQueryData<ProjectDetail>(queryKey);
      // A read already on its way would draw the old statuses over the change.
      void client.cancelQueries({ queryKey });
      if (before !== undefined)
        client.setQueryData<ProjectDetail>(queryKey, {
          ...before,
          statuses: changedStatuses(before.statuses, statusId, change),
        });
      void api
        .putProjectStatuses(workspace.id, now.id, statusesWith(now.statuses, statusId, change))
        .then((answer) => {
          client.setQueryData(queryKey, answer);
          return client.invalidateQueries({ queryKey: keys.workItems(workspace.id) });
        })
        .catch((failure: unknown) => {
          if (before !== undefined) client.setQueryData(queryKey, before);
          show({
            tone: 'error',
            message: `${t('projects.board.columnFailed')} ${describe(failure)}`,
            ...requestDetail(t, failure),
          });
        });
    },
    [api, workspace.id, client, show, t, describe],
  );
};
