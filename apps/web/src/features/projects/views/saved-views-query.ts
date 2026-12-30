/**
 * A project's saved views from the server (D-377): asked for beside the snapshot, never inside it, so a failure leaves the
 * standard views working; and the writes, each putting the server's answer in the kept list at once, so the bar shows what
 * was taken without asking again; a new order is shown before the answer. A write that fails reads the list again: what the
 * bar shows is then the server's.
 */
import { putBack } from '../../../data/held-read';
import { useMemo } from 'react';
import {
  useQuery,
  useQueryClient,
  type QueryClient,
  type UseQueryResult,
} from '@tanstack/react-query';
import type {
  CreateSavedViewRequest,
  DuplicateSavedViewRequest,
  ProjectViewsReceived,
  PutViewDefaultRequest,
  ReorderSavedViewsRequest,
  SavedViewReceived,
  UpdateSavedViewRequest,
} from '@purlay/types';
import { holdWrite } from '../../../data/held-writes';
import { keys } from '../../../data/keys';
import type { ProjectsApi } from '../../../data/endpoints/projects';
import { useProjectsApi } from '../projects-api';
import { useWorkspace } from '../../shell/workspace';
import { readViews, type ViewsRead } from './saved-views';

/** A view's delete held for its Undo (G9.6 V2), as every write of its project finds it. */
interface WaitingDelete {
  /** Sends the delete once: every caller waits on that one request and gets its answer. */
  readonly send: () => Promise<void>;
}

/**
 * The views whose delete waits on its Undo, by project, per query client (G9.6 V2): taken out of every read meanwhile, so a
 * read started by a focus or another change never brings one back; and sent before any other write of the project, so the
 * server holds the views the bar shows. A delete stays here until the server has answered it.
 */
const waitingByClient = new WeakMap<QueryClient, Map<string, Map<string, WaitingDelete>>>();
const waitingIn = (
  client: QueryClient,
  workspaceId: string,
  projectId: string,
): Map<string, WaitingDelete> => {
  const byProject = waitingByClient.get(client) ?? new Map<string, Map<string, WaitingDelete>>();
  waitingByClient.set(client, byProject);
  const project = `${workspaceId}/${projectId}`;
  const waiting = byProject.get(project) ?? new Map<string, WaitingDelete>();
  byProject.set(project, waiting);
  return waiting;
};

/** A read with every view whose delete waits taken out, read as the answer comes in. */
const withoutWaiting = (
  read: ProjectViewsReceived,
  waiting: ReadonlyMap<string, WaitingDelete>,
): ProjectViewsReceived => [...waiting.keys()].reduce(withoutView, read);

/** The read of a project's views: what the screen asks for, and what the sidebar asks ahead for a project reached for. */
export const projectViewsQuery = (
  client: QueryClient,
  api: ProjectsApi,
  workspaceId: string,
  projectId: string,
): {
  readonly queryKey: ReturnType<typeof keys.projectViews>;
  readonly queryFn: (context: { readonly signal: AbortSignal }) => Promise<ProjectViewsReceived>;
} => ({
  queryKey: keys.projectViews(workspaceId, projectId),
  queryFn: async ({ signal }): Promise<ProjectViewsReceived> => {
    const read = await api.projectViews(workspaceId, projectId, signal);
    // Read once the answer is in: a delete sent or undone meanwhile has left the set by then.
    return withoutWaiting(read, waitingIn(client, workspaceId, projectId));
  },
});

export const useProjectViews = (projectId: string, enabled: boolean): UseQueryResult<ViewsRead> => {
  const api = useProjectsApi();
  const client = useQueryClient();
  const { workspace } = useWorkspace();
  return useQuery({
    ...projectViewsQuery(client, api, workspace.id, projectId),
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
  /**
   * Takes a view out of the bar at once and holds its delete for its Undo (G9.6 V2): `undo` reads the views again from the
   * server, which still holds the view as it was, its maker, place and defaults included; `send` deletes it (`keepalive` as the
   * page goes). Whichever comes first is the one that counts. Any other write of the project sends it first, so the server
   * holds what the bar shows; so does signing out, under the person who deleted it (`held-writes.ts`). `sending` is told
   * when the delete goes, or is given up unsent as the person signs out, and its Undo is over.
   */
  readonly removeLater: (viewId: string, sending: () => void) => HeldDelete;
  readonly duplicate: (
    viewId: string,
    input: DuplicateSavedViewRequest,
  ) => Promise<SavedViewReceived>;
  readonly share: (viewId: string, shared: boolean) => Promise<void>;
  readonly reorder: (input: ReorderSavedViewsRequest) => Promise<void>;
  readonly setDefault: (input: PutViewDefaultRequest) => Promise<void>;
}

interface HeldDelete {
  readonly undo: () => boolean;
  /** The delete, sent once: a second call, or a write that sent it first, waits on the same request and its answer. */
  readonly send: (keepalive?: boolean) => Promise<void>;
}

export const useSavedViewWrites = (projectId: string): SavedViewWrites => {
  const api = useProjectsApi();
  const client = useQueryClient();
  const { workspace } = useWorkspace();
  return useMemo((): SavedViewWrites => {
    const key = keys.projectViews(workspace.id, projectId);
    const waiting = waitingIn(client, workspace.id, projectId);
    const held = (): ProjectViewsReceived | undefined => client.getQueryData(key);
    const put = (change: (was: ProjectViewsReceived) => ProjectViewsReceived): void => {
      client.setQueryData<ProjectViewsReceived>(key, (was) =>
        was === undefined ? was : change(was),
      );
    };
    /**
     * Sends the project's waiting deletes and waits on their answers, ending their Undo: a write sent after them meets on the
     * server the views the bar shows, so an order names every view of its part and a deleted view's name is free. A delete
     * refused fails the write unsent, with the delete's own failure; its view is back by then.
     */
    const sendWaiting = async (): Promise<void> => {
      await Promise.all([...waiting.values()].map((each) => each.send()));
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
    /** A write sent once the waiting deletes are answered. */
    const writtenAfterWaiting = async <T>(write: () => Promise<T>): Promise<T> => {
      await sendWaiting();
      return await written(write());
    };
    const answered = async (write: () => Promise<ProjectViewsReceived>): Promise<void> => {
      const answer = await writtenAfterWaiting(write);
      // A delete held while the write was on its way is still out of the bar.
      client.setQueryData(key, withoutWaiting(answer, waiting));
    };
    return {
      create: async (input): Promise<SavedViewReceived> => {
        const view = await writtenAfterWaiting(() =>
          api.createSavedView(workspace.id, projectId, input),
        );
        put((was) => withView(was, view));
        return view;
      },
      update: async (viewId, input): Promise<SavedViewReceived> => {
        const view = await writtenAfterWaiting(() =>
          api.updateSavedView(workspace.id, projectId, viewId, input),
        );
        put((was) => withView(was, view));
        return view;
      },
      removeLater: (viewId, sending): HeldDelete => {
        let delivery: Promise<void> | null = null;
        // Sent as the person signs out (`held-writes.ts`): its failure is said to nobody, though the list is still read again.
        let quiet = false;
        // Undone, or given up as the person signs out: nothing sends it any more.
        let ended = false;
        const send = (keepalive = false): Promise<void> => {
          if (ended) return Promise.resolve();
          if (delivery === null) {
            delivery = api
              .deleteSavedView(
                workspace.id,
                projectId,
                viewId,
                keepalive ? { keepalive: true } : undefined,
              )
              .then(
                () => {
                  waiting.delete(viewId);
                  release();
                },
                (failure: unknown) => {
                  // Out of the set first, then read again: the view comes back as the server still holds it.
                  waiting.delete(viewId);
                  release();
                  void client.invalidateQueries({ queryKey: key });
                  throw failure;
                },
              );
            // Told once the request is on its way: what it does (the toast's end) may ask to send again, and joins this one.
            sending();
          }
          return quiet ? delivery.catch(() => undefined) : delivery;
        };
        const release = holdWrite(client, {
          send: (): Promise<void> => {
            quiet = true;
            return send();
          },
          drop: (): void => {
            release();
            if (ended || delivery !== null) return;
            ended = true;
            waiting.delete(viewId);
            sending();
          },
        });
        waiting.set(viewId, { send: () => send() });
        // A read on its way would draw the view again; cancelled, it falls back to what is put here.
        void client.cancelQueries({ queryKey: key });
        put((was) => withoutView(was, viewId));
        return {
          undo: (): boolean => {
            if (ended || delivery !== null) return false;
            ended = true;
            waiting.delete(viewId);
            release();
            void client.invalidateQueries({ queryKey: key });
            return true;
          },
          send,
        };
      },
      duplicate: async (viewId, input): Promise<SavedViewReceived> => {
        const view = await writtenAfterWaiting(() =>
          api.duplicateSavedView(workspace.id, projectId, viewId, input),
        );
        put((was) => withView(was, view));
        return view;
      },
      share: (viewId, shared) =>
        answered(() => api.shareSavedView(workspace.id, projectId, viewId, shared)),
      // The order is put in the list at once, so a dropped tab stays where it was dropped; a refusal puts the list back.
      reorder: async (input): Promise<void> => {
        const before = held();
        put((was) => withOrder(was, input));
        // A read on its way would draw the old order over the new one; cancelled, it falls back to what was just put.
        void client.cancelQueries({ queryKey: key });
        // A waiting delete refused has read the list again, its view in it: nothing of this order is left to put back.
        await sendWaiting();
        try {
          await answered(() => api.reorderSavedViews(workspace.id, projectId, input));
        } catch (failure) {
          putBack(client, key, before === undefined ? undefined : withoutWaiting(before, waiting));
          throw failure;
        }
      },
      setDefault: (input) => answered(() => api.putViewDefault(workspace.id, projectId, input)),
    };
  }, [api, client, workspace.id, projectId]);
};
