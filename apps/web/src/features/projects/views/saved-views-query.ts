/**
 * A project's saved views from the server (D-377): asked for beside the snapshot, never inside it, so a failure leaves the
 * standard views working; and the writes, each putting the server's answer in the kept list at once, so the bar shows what
 * was taken without asking again; a new order is shown before the answer. A write that fails reads the list again: what the
 * bar shows is then the server's.
 */
import { useMemo } from 'react';
import { useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import type {
  CreateSavedViewRequest,
  DuplicateSavedViewRequest,
  ProjectViewsReceived,
  PutViewDefaultRequest,
  ReorderSavedViewsRequest,
  SavedViewReceived,
  UpdateSavedViewRequest,
} from '@purlay/types';
import { keys } from '../../../data/keys';
import type { ProjectsApi } from '../../../data/endpoints/projects';
import { useProjectsApi } from '../projects-api';
import { useWorkspace } from '../../shell/workspace';
import { readViews, type ViewsRead } from './saved-views';

/** The read of a project's views: what the screen asks for, and what the sidebar asks ahead for a project reached for. */
export const projectViewsQuery = (
  api: ProjectsApi,
  workspaceId: string,
  projectId: string,
): {
  readonly queryKey: ReturnType<typeof keys.projectViews>;
  readonly queryFn: (context: { readonly signal: AbortSignal }) => Promise<ProjectViewsReceived>;
} => ({
  queryKey: keys.projectViews(workspaceId, projectId),
  queryFn: ({ signal }) => api.projectViews(workspaceId, projectId, signal),
});

export const useProjectViews = (projectId: string, enabled: boolean): UseQueryResult<ViewsRead> => {
  const api = useProjectsApi();
  const { workspace } = useWorkspace();
  return useQuery({
    ...projectViewsQuery(api, workspace.id, projectId),
    select: readViews,
    enabled,
    // The browser asks with the answer's `ETag`: views nobody changed come back as a `304`.
    refetchOnWindowFocus: 'always',
  });
};

/** A view put in the list in its part: in place where the list holds it, else last among the views of its visibility. */
const withView = (held: ProjectViewsReceived, view: SavedViewReceived): ProjectViewsReceived => {
  if (held.views.some((each) => each.id === view.id))
    return { ...held, views: held.views.map((each) => (each.id === view.id ? view : each)) };
  const shared = held.views.filter((each) => each.visibility === 'shared');
  const personal = held.views.filter((each) => each.visibility === 'personal');
  return {
    ...held,
    views:
      view.visibility === 'shared'
        ? [...shared, view, ...personal]
        : [...shared, ...personal, view],
  };
};

/** A view taken out, and every default that named it cleared, as the server's foreign keys do. */
const withoutView = (held: ProjectViewsReceived, viewId: string): ProjectViewsReceived => {
  const kept = (
    choice: ProjectViewsReceived['defaults']['mine'],
  ): ProjectViewsReceived['defaults']['mine'] =>
    choice !== null && 'viewId' in choice && choice.viewId === viewId ? null : choice;
  return {
    views: held.views.filter((each) => each.id !== viewId),
    defaults: { project: kept(held.defaults.project), mine: kept(held.defaults.mine) },
  };
};

/** A part's views put in the order asked, in the places the part holds now; the other part's views stay where they are. */
const withOrder = (
  held: ProjectViewsReceived,
  { visibility, ids }: ReorderSavedViewsRequest,
): ProjectViewsReceived => {
  const rank = new Map(ids.map((id, index) => [id, index]));
  const ordered = held.views
    .filter((each) => each.visibility === visibility && rank.has(each.id))
    .sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0));
  let next = 0;
  return {
    ...held,
    views: held.views.map((each) =>
      each.visibility === visibility && rank.has(each.id) ? (ordered[next++] ?? each) : each,
    ),
  };
};

export interface SavedViewWrites {
  readonly create: (input: CreateSavedViewRequest) => Promise<SavedViewReceived>;
  readonly update: (viewId: string, input: UpdateSavedViewRequest) => Promise<SavedViewReceived>;
  readonly remove: (viewId: string) => Promise<void>;
  readonly duplicate: (
    viewId: string,
    input: DuplicateSavedViewRequest,
  ) => Promise<SavedViewReceived>;
  readonly share: (viewId: string, shared: boolean) => Promise<void>;
  readonly reorder: (input: ReorderSavedViewsRequest) => Promise<void>;
  readonly setDefault: (input: PutViewDefaultRequest) => Promise<void>;
  /** The list as the server answered it last, raw: what an Undo of a delete puts back. */
  readonly held: () => ProjectViewsReceived | undefined;
}

export const useSavedViewWrites = (projectId: string): SavedViewWrites => {
  const api = useProjectsApi();
  const client = useQueryClient();
  const { workspace } = useWorkspace();
  return useMemo((): SavedViewWrites => {
    const key = keys.projectViews(workspace.id, projectId);
    const held = (): ProjectViewsReceived | undefined => client.getQueryData(key);
    const put = (change: (was: ProjectViewsReceived) => ProjectViewsReceived): void => {
      client.setQueryData<ProjectViewsReceived>(key, (was) =>
        was === undefined ? was : change(was),
      );
    };
    /** Runs a write; on a failure the list is read again before the failure goes on to be said. */
    const written = async <T>(write: Promise<T>): Promise<T> => {
      try {
        return await write;
      } catch (failure) {
        void client.invalidateQueries({ queryKey: key });
        throw failure;
      }
    };
    const answered = async (write: Promise<ProjectViewsReceived>): Promise<void> => {
      const answer = await written(write);
      client.setQueryData(key, answer);
    };
    return {
      held,
      create: async (input): Promise<SavedViewReceived> => {
        const view = await written(api.createSavedView(workspace.id, projectId, input));
        put((was) => withView(was, view));
        return view;
      },
      update: async (viewId, input): Promise<SavedViewReceived> => {
        const view = await written(api.updateSavedView(workspace.id, projectId, viewId, input));
        put((was) => withView(was, view));
        return view;
      },
      remove: async (viewId): Promise<void> => {
        await written(api.deleteSavedView(workspace.id, projectId, viewId));
        put((was) => withoutView(was, viewId));
      },
      duplicate: async (viewId, input): Promise<SavedViewReceived> => {
        const view = await written(api.duplicateSavedView(workspace.id, projectId, viewId, input));
        put((was) => withView(was, view));
        return view;
      },
      share: (viewId, shared) =>
        answered(api.shareSavedView(workspace.id, projectId, viewId, shared)),
      // The order is put in the list at once, so a dropped tab stays where it was dropped; a refusal puts the list back.
      reorder: async (input): Promise<void> => {
        const before = held();
        put((was) => withOrder(was, input));
        // A read on its way would draw the old order over the new one; cancelled, it falls back to what was just put.
        void client.cancelQueries({ queryKey: key });
        try {
          await answered(api.reorderSavedViews(workspace.id, projectId, input));
        } catch (failure) {
          if (before !== undefined) client.setQueryData(key, before);
          throw failure;
        }
      },
      setDefault: (input) => answered(api.putViewDefault(workspace.id, projectId, input)),
    };
  }, [api, client, workspace.id, projectId]);
};
