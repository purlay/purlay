/**
 * A workspace's saved views over the items of every project (D-547): read on every return to the window, for no frame tells of
 * them, and written with the server's answer put in the kept list. A write refused reads the list again, so what the menu shows
 * is the server's: another's change (`409 SAVED_VIEW_CHANGED`) is said and put right.
 */
import { useMemo } from 'react';
import { useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import {
  WorkspaceViewDefinition,
  type CreateWorkspaceViewRequest,
  type SavedViewVisibility,
  type UpdateWorkspaceViewRequest,
  type WorkspaceView,
  type WorkspaceViews,
} from '@purlay/types';
import { Value } from '@sinclair/typebox/value';
import { codeOf, useDescribeFailure } from '../../../data/failure';
import { keys } from '../../../data/keys';
import { useI18n } from '../../../i18n/i18n-provider';
import { useWorkspace } from '../../shell/workspace';
import { useWorkToast } from '../parts/work-toast';
import { useProjectsApi } from '../projects-api';

/** The views this build can show: one a later version wrote, or a broken one, is left out rather than shown as less. */
const readable = ({ views }: WorkspaceViews): readonly WorkspaceView[] =>
  views.filter((view) => Value.Check(WorkspaceViewDefinition, view.definition));

export const useWorkspaceViews = (): UseQueryResult<readonly WorkspaceView[]> => {
  const api = useProjectsApi();
  const { workspace } = useWorkspace();
  return useQuery({
    queryKey: keys.workspaceViews(workspace.id),
    queryFn: ({ signal }) => api.workspaceViews(workspace.id, signal),
    select: readable,
    refetchOnWindowFocus: 'always',
  });
};

export interface ViewWrites {
  /** Each answers whether the server took it; a refusal is said. */
  readonly create: (input: CreateWorkspaceViewRequest) => Promise<boolean>;
  readonly update: (viewId: string, input: UpdateWorkspaceViewRequest) => Promise<boolean>;
  readonly share: (viewId: string, shared: boolean) => Promise<boolean>;
  /** Moves a view a place up (`-1`) or down (`1`) among the views of its part. */
  readonly move: (view: WorkspaceView, by: -1 | 1) => Promise<boolean>;
  readonly remove: (viewId: string) => Promise<boolean>;
}

/** The ids of a part in their order with one moved: every view of the part is named, as the server requires. */
const orderWith = (
  views: readonly WorkspaceView[],
  moved: WorkspaceView,
  by: -1 | 1,
): { readonly visibility: SavedViewVisibility; readonly ids: string[] } => {
  const ids = views.filter((view) => view.visibility === moved.visibility).map((view) => view.id);
  const from = ids.indexOf(moved.id);
  const to = from + by;
  if (from !== -1 && to >= 0 && to < ids.length) ids.splice(to, 0, ...ids.splice(from, 1));
  return { visibility: moved.visibility, ids };
};

/** The refusals a view's write has words of its own for; the rest are said as any failure is. */
const REFUSALS = {
  SAVED_VIEW_CHANGED: 'projects.views.changed',
  SAVED_VIEW_NOT_FOUND: 'projects.views.gone',
  SAVED_VIEW_NAME_TAKEN: 'projects.allItems.view.nameTaken',
  SAVED_VIEWS_LIMIT: 'projects.allItems.view.limit',
} as const;

export const useViewWrites = (): ViewWrites => {
  const { t } = useI18n();
  const api = useProjectsApi();
  const client = useQueryClient();
  const { workspace } = useWorkspace();
  const describe = useDescribeFailure();
  const { show } = useWorkToast();
  return useMemo((): ViewWrites => {
    const key = keys.workspaceViews(workspace.id);
    const written = async (write: () => Promise<unknown>): Promise<boolean> => {
      try {
        await write();
        await client.invalidateQueries({ queryKey: key });
        return true;
      } catch (failure) {
        const code = codeOf(failure);
        const known = Object.entries(REFUSALS).find(([refused]) => refused === code)?.[1];
        show({ tone: 'error', message: known === undefined ? describe(failure) : t(known) });
        await client.invalidateQueries({ queryKey: key });
        return false;
      }
    };
    return {
      create: (input) => written(() => api.createWorkspaceView(workspace.id, input)),
      update: (viewId, input) =>
        written(() => api.updateWorkspaceView(workspace.id, viewId, input)),
      share: (viewId, shared) =>
        written(() => api.shareWorkspaceView(workspace.id, viewId, shared)),
      move: (view, by) =>
        written(async () => {
          // Read fresh: an order names every view of its part, one made a moment ago by somebody else too.
          const read = await api.workspaceViews(workspace.id);
          await api.reorderWorkspaceViews(workspace.id, orderWith(read.views, view, by));
        }),
      remove: (viewId) => written(() => api.deleteWorkspaceView(workspace.id, viewId)),
    };
  }, [api, client, describe, show, t, workspace.id]);
};
