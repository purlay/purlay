/**
 * A Board column's name, colour and work-in-progress limit are its status's (D-392, D-396): changed through the one write a
 * project's statuses have, the whole list replaced (`PUT …/statuses`), as Edit project changes them.
 */
import { putBack } from '../../../data/held-read';
import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type {
  ProjectDetail,
  ProjectStatus,
  PutProjectStatusesRequest,
  WipMode,
} from '@purlay/types';
import { useDescribeFailure } from '../../../data/failure';
import { keys } from '../../../data/keys';
import { useI18n } from '../../../i18n/i18n-provider';
import { useWorkspace } from '../../shell/workspace';
import type { StatusTone } from '../parts/pill';
import { requestDetail, useWorkToast } from '../parts/work-toast';
import { projectQuery } from '../project-work';
import { useProjectsApi } from '../projects-api';
import type { ProjectWork } from './project-views';

/** What a column's menu changes of its status: its name, its tone, or its work-in-progress limit (`null`: none) and its mode. */
export type ColumnChange =
  | { readonly name: string }
  | { readonly tone: StatusTone }
  | { readonly wipLimit: number | null; readonly wipMode?: WipMode };

/**
 * The statuses as they are, with one changed. Every status goes with its id, name and category, so none is lost or made anew;
 * a tone or a limit only on the status given one, and never a glyph, so the server keeps what it holds for the rest — a colour
 * or a limit another person gave a status since this list was read is not put back.
 */
const statusesWith = (
  statuses: readonly ProjectStatus[],
  statusId: string,
  change: ColumnChange,
): PutProjectStatusesRequest => ({
  statuses: statuses.map((status) => {
    const kept = { id: status.id, name: status.name, category: status.category };
    if (status.id !== statusId) return kept;
    return 'name' in change ? { ...kept, name: change.name } : { ...kept, ...change };
  }),
});

/** The status a column's menu changes was removed by someone since the board was drawn. */
class StatusGone extends Error {
  constructor() {
    super('The status was removed meanwhile.');
    this.name = 'StatusGone';
  }
}

/** The project's statuses with one changed, as the server will hold them once it takes the change. */
const changedStatuses = (
  statuses: readonly ProjectStatus[],
  statusId: string,
  change: ColumnChange,
): ProjectStatus[] =>
  statuses.map((status) => (status.id === statusId ? { ...status, ...change } : status));

/**
 * Changes a status's name or tone. The change is drawn at once, in the project as the screen holds it. The list sent is built
 * from the project read fresh at that moment, not from the screen's copy, which can be minutes old: a status someone added
 * meanwhile would otherwise be removed, and their renames put back. The project is read again once the server answers either
 * way; a refusal first puts the screen's copy back as it was and is said in a toast.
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
  const projectId = work.project.id;
  return useCallback(
    (statusId, change) => {
      const { queryKey } = projectQuery(api, workspace.id, projectId);
      const before = client.getQueryData<ProjectDetail>(queryKey);
      // A read already on its way would draw the old statuses over the change.
      void client.cancelQueries({ queryKey });
      if (before !== undefined)
        client.setQueryData<ProjectDetail>(queryKey, {
          ...before,
          statuses: changedStatuses(before.statuses, statusId, change),
        });
      void api
        .project(workspace.id, projectId)
        .then((fresh) => {
          // Removed by someone since the board was drawn: a list without it would be taken as changing nothing.
          if (!fresh.statuses.some((status) => status.id === statusId)) throw new StatusGone();
          return api.putProjectStatuses(
            workspace.id,
            projectId,
            statusesWith(fresh.statuses, statusId, change),
          );
        })
        .then((answer) => {
          client.setQueryData(queryKey, answer);
        })
        .catch((failure: unknown) => {
          putBack(client, queryKey, before);
          show({
            tone: 'error',
            message: `${t('projects.board.columnFailed')} ${
              failure instanceof StatusGone ? t('projects.board.columnGone') : describe(failure)
            }`,
            ...requestDetail(t, failure),
          });
        })
        // Read again, whatever the answer: a refusal over a list changed meanwhile, or another change of the menu answered
        // before this one, leaves the screen's copy behind the server's.
        .finally(() => {
          void client.invalidateQueries({ queryKey: keys.workItems(workspace.id) });
        });
    },
    [api, workspace.id, projectId, client, show, t, describe],
  );
};
