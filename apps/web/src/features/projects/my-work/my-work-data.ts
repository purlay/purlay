/**
 * My work's data (D-386): every page of the person's open work and its placements, each project the rows name, and the writes —
 * a placement, a finish, a due date, a new item — shown at once and settled by the server's answer.
 *
 * - **One read, every page** (`readMyWork`): the sections, their counts and a drag's neighbours are always of the whole list,
 *   up to the ceiling. With nothing open, one more item is asked for without the state filter, so the screen can tell a person
 *   with no work (first use) from one whose work is all done.
 * - **A project's shape** (its key, statuses and done status) is its detail, the same query its own screen reads and the sidebar
 *   reads ahead, so a project opened once is not asked for again: one request a project the rows name, never one a row.
 * - **Placements take turns.** A move is drawn at once and sent after the ones before it, in order, so a burst of Alt+arrow
 *   presses lands as pressed; the server's answer replaces the drawn key once no later move of the item waits, and once every
 *   move has landed the list is read again (a section the server spread again has new keys). A refused move is said, and the
 *   read puts the rows back where the server holds them.
 * - **Many at once** (the bar for chosen rows): one bulk placement a hundred items at most, in the same turns, each last of its
 *   section in the order given. The route is all or nothing, so what a refused request named is what could not be moved.
 */
import { useCallback, useMemo, useRef } from 'react';
import { useQueries, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import {
  MY_WORK_PLACEMENTS_PER_REQUEST_MAX,
  dashboardWindow,
  type CreateWorkItemRequest,
  type MyWorkPlacement,
  type ProjectDetail,
  type ProjectStatus,
  type UpdateWorkItemRequest,
  type WorkItem,
} from '@purlay/types';
import { codeOf, useDescribeFailure } from '../../../data/failure';
import { keys } from '../../../data/keys';
import { useI18n } from '../../../i18n/i18n-provider';
import { useSession } from '../../session/session';
import { useWorkspace } from '../../shell/workspace';
import { useRefetchOnWindowFocus } from '../project-store';
import { keepAcrossDayTurn } from '../today';
import { useWorkspaceDays } from '../workspace-days';
import { projectQuery } from '../project-work';
import { useProjectsApi } from '../projects-api';
import { requestDetail, useWorkToast } from '../parts/work-toast';
import {
  MY_WORK_PAGE_SIZE,
  applyMove,
  newestDone,
  readMyWork,
  sectionOf,
  sectionsOf,
  type Move,
  type MyWorkData,
  type SectionKey,
} from './model';

/**
 * The Projects toast's `show`, one function for the life of the component: the store's own is made on every draw, and a
 * write's callbacks that held it would make every row draw again on each change.
 */
const useStableToast = (): ReturnType<typeof useWorkToast>['show'] => {
  const { show } = useWorkToast();
  const latest = useRef(show);
  latest.current = show;
  return useCallback((input) => latest.current(input), []);
};

/** The read: the open work, and whether the person was ever given any (an empty list is then all done, not a first use). */
export interface MyWorkRead extends MyWorkData {
  readonly hadWork: boolean;
}

export const useMyWork = (): UseQueryResult<MyWorkRead> => {
  const api = useProjectsApi();
  const { workspace } = useWorkspace();
  const read = useQuery({
    queryKey: keys.myWork(workspace.id),
    queryFn: async ({ signal }): Promise<MyWorkRead> => {
      const data = await readMyWork((after) =>
        api.myWork(
          workspace.id,
          { state: 'open', limit: MY_WORK_PAGE_SIZE, ...(after === undefined ? {} : { after }) },
          signal,
        ),
      );
      if (data.items.length > 0) return { ...data, hadWork: true };
      const any = await api.myWork(workspace.id, { limit: 1 }, signal);
      return { ...data, hadWork: any.data.length > 0 };
    },
  });
  useRefetchOnWindowFocus(read.refetch);
  return read;
};

/**
 * Done lately (G4.4, D-413): the person's work finished in the last seven days by the workspace's day, newest first. Every
 * page is read, as the open list's are, since the server pages done work in due order: the newest finishes are anywhere in
 * it. Its own query beside the open list's, so a placement never reads it again, and a change to any item does.
 */
export const useDoneLately = (today: string): UseQueryResult<readonly WorkItem[]> => {
  const api = useProjectsApi();
  const { workspace } = useWorkspace();
  const { format } = useWorkspaceDays();
  // The dashboard's "Finished, last 7 days" window, the server's count's own (D-413).
  const since = dashboardWindow(today).since;
  const queryKey = keys.myWorkDone(workspace.id, since);
  const read = useQuery({
    queryKey,
    // Across midnight the rows stay while the new seven days are read: a person on one of them keeps their place (D-422).
    placeholderData: keepAcrossDayTurn(queryKey),
    queryFn: async ({ signal }): Promise<readonly WorkItem[]> => {
      const from = format.dayStart(since);
      const data = await readMyWork((after) =>
        api.myWork(
          workspace.id,
          {
            state: 'done',
            completed_from: from,
            limit: MY_WORK_PAGE_SIZE,
            ...(after === undefined ? {} : { after }),
          },
          signal,
        ),
      );
      return newestDone(data.items);
    },
  });
  useRefetchOnWindowFocus(read.refetch);
  return read;
};

/** What a row needs of its project: its name, key, statuses and the status Mark done sets (MW7: the first done one). */
export interface RowProject {
  readonly detail: ProjectDetail;
  readonly done: ProjectStatus | undefined;
}

export interface MyWorkProjects {
  readonly byId: ReadonlyMap<string, RowProject>;
  readonly pending: boolean;
  readonly failure: unknown;
  readonly retry: () => void;
}

/**
 * The reads as one answer, a function of their results alone: the query keeps its answer while none of them changes, so the
 * rows are not drawn again for nothing.
 */
const combineProjects = (
  results: readonly UseQueryResult<ProjectDetail>[],
): {
  readonly details: readonly ProjectDetail[];
  readonly pending: boolean;
  readonly failure: unknown;
  readonly retry: () => void;
} => ({
  details: results.flatMap((each) => (each.data === undefined ? [] : [each.data])),
  pending: results.some((each) => each.isPending),
  failure: results.find((each) => each.isError && each.data === undefined)?.error ?? null,
  retry: (): void => {
    for (const each of results) if (each.isError) void each.refetch();
  },
});

/** The detail of every project the rows name, read once each (the project screen's own query). */
export const useMyWorkProjects = (items: readonly WorkItem[]): MyWorkProjects => {
  const api = useProjectsApi();
  const { workspace } = useWorkspace();
  const ids = useMemo(
    () =>
      [
        ...new Set(items.flatMap((each) => (each.projectId === null ? [] : [each.projectId]))),
      ].sort(),
    [items],
  );
  const reads = useQueries({
    queries: ids.map((id) => projectQuery(api, workspace.id, id)),
    combine: combineProjects,
  });
  const byId = useMemo(() => {
    const map = new Map<string, RowProject>();
    for (const detail of reads.details) {
      const done = detail.statuses
        .filter((status) => status.category === 'done')
        .sort((one, two) => one.position - two.position)[0];
      map.set(detail.id, { detail, done });
    }
    return map;
  }, [reads.details]);
  return { byId, pending: reads.pending, failure: reads.failure, retry: reads.retry };
};

/** How a move is said: the item's key or quoted title, and where it went in words. */
export interface MoveWords {
  readonly name: (itemId: string) => string;
  readonly section: (section: SectionKey) => string;
  /** The live region's sentence once the move is drawn. */
  readonly announce: (itemId: string) => void;
}

/** The placement as the server holds it, or as a later move drawn it: the neighbour the item had above it in its section. */
const aboveIn = (data: MyWorkData, itemId: string): string | null => {
  const rows = sectionsOf(data)[sectionOf(data, itemId)];
  const at = rows.findIndex((each) => each.id === itemId);
  return at <= 0 ? null : (rows[at - 1]?.id ?? null);
};

/** Where each of many items goes: a section, To plan unplacing it. */
interface ManyMove {
  readonly itemId: string;
  readonly section: SectionKey;
}

/** What a move of many did: the items the server took, and those a refused request named, with its failure. */
interface ManyMoved {
  readonly moved: readonly string[];
  readonly failed: readonly { readonly itemId: string; readonly failure: unknown }[];
}

export interface MyWorkMoves {
  /** One item, drawn at once, said with Undo when it changes section. */
  readonly move: (move: Move) => void;
  /** Many items, each last of its section in the order given, drawn at once; said by the caller. */
  readonly moveMany: (moves: readonly ManyMove[]) => Promise<ManyMoved>;
}

const asMove = ({ itemId, section }: ManyMove): Move =>
  section === 'plan'
    ? { kind: 'unplace', itemId }
    : { kind: 'place', itemId, request: { section } };

/** Moves the person's items between and within their sections (D-386), in turns, each drawn at once. */
export const useMyWorkMoves = (words: MoveWords): MyWorkMoves => {
  const api = useProjectsApi();
  const client = useQueryClient();
  const { workspace } = useWorkspace();
  const { t } = useI18n();
  const describe = useDescribeFailure();
  const show = useStableToast();
  const key = useMemo(() => keys.myWork(workspace.id), [workspace.id]);
  const chain = useRef<Promise<void>>(Promise.resolve());
  // The moves of each item not yet answered, and of all: the answer of a move with a later one waiting is not drawn.
  const waiting = useRef(new Map<string, number>());
  const inFlight = useRef(0);
  const latestWords = useRef(words);
  latestWords.current = words;

  const send = useCallback(
    async (move: Move): Promise<MyWorkPlacement | null> => {
      if (move.kind === 'unplace') {
        await api.unplaceMyWorkItem(workspace.id, move.itemId);
        return null;
      }
      return (await api.placeMyWorkItem(workspace.id, move.itemId, move.request)).placement;
    },
    [api, workspace.id],
  );

  const run = useCallback(
    (move: Move, undo: boolean): void => {
      const before = client.getQueryData<MyWorkRead>(key);
      if (before === undefined) return;
      const shown = applyMove(before, move);
      if (shown === before) return;
      const from = sectionOf(before, move.itemId);
      const to = sectionOf(shown, move.itemId);
      const was = before.placements[move.itemId] ?? null;
      const above = aboveIn(before, move.itemId);
      // A read on its way would draw the rows from before the move.
      void client.cancelQueries({ queryKey: key });
      client.setQueryData<MyWorkRead>(key, shown);
      latestWords.current.announce(move.itemId);
      const itemId = move.itemId;
      waiting.current.set(itemId, (waiting.current.get(itemId) ?? 0) + 1);
      inFlight.current += 1;
      chain.current = chain.current.then(async () => {
        try {
          const placed = await send(move);
          const left = (waiting.current.get(itemId) ?? 1) - 1;
          waiting.current.set(itemId, left);
          if (left === 0)
            client.setQueryData<MyWorkRead>(key, (data) =>
              data === undefined
                ? data
                : { ...data, placements: { ...data.placements, [itemId]: placed } },
            );
        } catch (failure: unknown) {
          waiting.current.set(itemId, (waiting.current.get(itemId) ?? 1) - 1);
          const gone =
            codeOf(failure) === 'WORK_ITEM_NOT_FOUND' || codeOf(failure) === 'PROJECT_ARCHIVED';
          show({
            tone: 'error',
            message: `${t(gone ? 'projects.mine.moveGone' : 'projects.mine.moveFailed', {
              key: latestWords.current.name(itemId),
            })} ${gone ? '' : describe(failure)}`.trim(),
            tag: `place:${itemId}`,
            ...requestDetail(t, failure),
          });
        } finally {
          inFlight.current -= 1;
          if (inFlight.current === 0) await client.invalidateQueries({ queryKey: key });
        }
      });
      // A reorder within a section says nothing; a move to another section says where, with its Undo.
      if (undo || from === to) return;
      show({
        glyph: 'check',
        message: t('projects.mine.moved', {
          key: latestWords.current.name(itemId),
          section: latestWords.current.section(to),
        }),
        tag: `place:${itemId}`,
        actionLabel: t('projects.board.undo'),
        onAction: (): void => {
          const now = client.getQueryData<MyWorkRead>(key);
          // Moved on since: this Undo no longer says where the item is.
          if (now === undefined || sectionOf(now, itemId) !== to) return;
          if (was === null) {
            run({ kind: 'unplace', itemId }, true);
            return;
          }
          const stillThere = above !== null && sectionOf(now, above) === was.section;
          run(
            {
              kind: 'place',
              itemId,
              request: {
                section: was.section,
                ...(stillThere || above === null ? { after: above } : {}),
              },
            },
            true,
          );
        },
      });
    },
    [client, key, send, show, t, describe],
  );

  const moveMany = useCallback(
    (moves: readonly ManyMove[]): Promise<ManyMoved> => {
      const before = client.getQueryData<MyWorkRead>(key);
      if (before === undefined || moves.length === 0)
        return Promise.resolve({ moved: [], failed: [] });
      void client.cancelQueries({ queryKey: key });
      client.setQueryData<MyWorkRead>(
        key,
        moves.reduce((data, each) => applyMove(data, asMove(each)), before),
      );
      for (const { itemId } of moves)
        waiting.current.set(itemId, (waiting.current.get(itemId) ?? 0) + 1);
      inFlight.current += 1;
      const done = chain.current.then(async (): Promise<ManyMoved> => {
        const moved: string[] = [];
        const failed: { readonly itemId: string; readonly failure: unknown }[] = [];
        const settled = (itemId: string): number => {
          const left = (waiting.current.get(itemId) ?? 1) - 1;
          waiting.current.set(itemId, left);
          return left;
        };
        try {
          for (let at = 0; at < moves.length; at += MY_WORK_PLACEMENTS_PER_REQUEST_MAX) {
            const part = moves.slice(at, at + MY_WORK_PLACEMENTS_PER_REQUEST_MAX);
            try {
              const answer = await api.placeMyWorkItems(workspace.id, {
                placements: part.map(({ itemId, section }) => ({
                  itemId,
                  section: section === 'plan' ? null : section,
                })),
              });
              const drawn = answer.placements.filter((each) => settled(each.itemId) === 0);
              moved.push(...part.map((each) => each.itemId));
              client.setQueryData<MyWorkRead>(key, (data) =>
                data === undefined
                  ? data
                  : {
                      ...data,
                      placements: {
                        ...data.placements,
                        ...Object.fromEntries(drawn.map((each) => [each.itemId, each.placement])),
                      },
                    },
              );
            } catch (failure: unknown) {
              // All or nothing: every item the request named stays where the server holds it, which the read draws again.
              for (const { itemId } of part) settled(itemId);
              failed.push(...part.map((each) => ({ itemId: each.itemId, failure })));
            }
          }
        } finally {
          inFlight.current -= 1;
          if (inFlight.current === 0) await client.invalidateQueries({ queryKey: key });
        }
        return { moved, failed };
      });
      // The next turn waits for this one however it ended.
      chain.current = done.then(
        () => undefined,
        () => undefined,
      );
      return done;
    },
    [api, client, key, workspace.id],
  );

  const move = useCallback(
    (one: Move): void => {
      run(one, false);
    },
    [run],
  );
  return useMemo(() => ({ move, moveMany }), [move, moveMany]);
};

/** A change of one item from My work: its finish or its due date, shown at once and taken back if refused. */
export interface ItemChanges {
  readonly markDone: (item: WorkItem, project: RowProject | undefined) => void;
  readonly setDue: (item: WorkItem, day: string | null) => void;
}

export const useMyWorkItemChanges = (naming: (item: WorkItem) => string): ItemChanges => {
  const names = useRef(naming);
  names.current = naming;
  const name = useCallback((item: WorkItem): string => names.current(item), []);
  const api = useProjectsApi();
  const client = useQueryClient();
  const { workspace } = useWorkspace();
  const { t } = useI18n();
  const describe = useDescribeFailure();
  const show = useStableToast();
  const key = useMemo(() => keys.myWork(workspace.id), [workspace.id]);

  const patchItem = useCallback(
    (itemId: string, patch: (item: WorkItem) => WorkItem | null): void => {
      client.setQueryData<MyWorkRead>(key, (data) => {
        if (data === undefined) return data;
        const items = data.items.flatMap((each) => {
          if (each.id !== itemId) return [each];
          const next = patch(each);
          return next === null ? [] : [next];
        });
        return { ...data, items };
      });
    },
    [client, key],
  );

  const change = useCallback(
    async (
      item: WorkItem,
      request: UpdateWorkItemRequest,
      failed: string,
      // An item in a project is changed only as it was read; one in no project, last write wins here: a change here carries no
      // words, and is carried on by nothing that a later write is guarded with. An Undo is always guarded: it takes back what
      // was done here, never what somebody did since.
      guard: 'as-read' | 'last-write' = item.projectId === null ? 'last-write' : 'as-read',
    ): Promise<WorkItem | null> => {
      const guarded =
        guard === 'last-write' ? request : { ...request, expectedUpdatedAt: item.updatedAt };
      try {
        return await api.updateWorkItem(workspace.id, item.id, guarded);
      } catch (failure: unknown) {
        show({
          tone: 'error',
          message: `${failed} ${describe(failure)}`,
          tag: `change:${item.id}`,
          ...requestDetail(t, failure),
        });
        return null;
      } finally {
        // The sidebar's count, the project's own screen, and this list from the server.
        void client.invalidateQueries({ queryKey: keys.workItems(workspace.id) });
      }
    },
    [api, client, workspace.id, show, describe, t],
  );

  const markDone = useCallback(
    (item: WorkItem, project: RowProject | undefined): void => {
      const done = project?.done;
      const request: UpdateWorkItemRequest =
        item.projectId === null || done === undefined ? { state: 'done' } : { status: done.id };
      const was: UpdateWorkItemRequest =
        item.projectId === null || item.statusId === null
          ? { state: 'open' }
          : { status: item.statusId };
      void client.cancelQueries({ queryKey: key });
      patchItem(item.id, (each) => ({
        ...each,
        state: 'done',
        ...(done === undefined ? {} : { statusId: done.id }),
      }));
      void change(item, request, t('projects.mine.doneFailed', { key: name(item) })).then(
        (answer) => {
          if (answer === null) {
            patchItem(item.id, () => item);
            return;
          }
          patchItem(item.id, () => null);
          show({
            glyph: 'check',
            message: t('projects.board.movedTo', {
              key: name(item),
              status: done?.name ?? t('projects.none.status.done'),
            }),
            tag: `change:${item.id}`,
            actionLabel: t('projects.board.undo'),
            onAction: (): void => {
              const failed = t('projects.mine.undoFailed', { key: name(item) });
              void change(answer, was, failed, 'as-read');
            },
          });
        },
      );
    },
    [client, key, patchItem, change, show, t, name],
  );

  const setDue = useCallback(
    (item: WorkItem, day: string | null): void => {
      if (item.dueOn === day) return;
      void client.cancelQueries({ queryKey: key });
      patchItem(item.id, (each) => ({ ...each, dueOn: day }));
      void change(item, { dueOn: day }, t('projects.mine.dueFailed', { key: name(item) })).then(
        (answer) => {
          patchItem(item.id, () => answer ?? item);
        },
      );
    },
    [client, key, patchItem, change, t, name],
  );

  return useMemo(() => ({ markDone, setDue }), [markDone, setDue]);
};

/**
 * A new item from a section's add line: the person's own, in the project chosen (none by default), then placed last of that
 * section. A placement refused after the item was made leaves it in To plan, said so; it is never made again.
 */
export const useCreateInSection = (): ((
  section: SectionKey,
  projectId: string | null,
) => {
  readonly requestOf: (title: string) => CreateWorkItemRequest;
  readonly made: (item: WorkItem) => Promise<void>;
}) => {
  const api = useProjectsApi();
  const client = useQueryClient();
  const { workspace } = useWorkspace();
  const { t } = useI18n();
  const show = useStableToast();
  const describe = useDescribeFailure();
  const me = useSession().user.id;
  return useCallback(
    (section, projectId) => ({
      requestOf: (title): CreateWorkItemRequest => ({
        title,
        assigneeId: me,
        ...(projectId === null ? {} : { projectId }),
      }),
      made: async (item): Promise<void> => {
        if (section !== 'plan') {
          try {
            await api.placeMyWorkItem(workspace.id, item.id, { section });
          } catch (failure: unknown) {
            show({
              tone: 'error',
              message: `${t('projects.mine.madeUnplaced', { title: item.title })} ${describe(failure)}`,
              ...requestDetail(t, failure),
            });
          }
        }
        await client.invalidateQueries({ queryKey: keys.workItems(workspace.id) });
      },
    }),
    [api, client, workspace.id, me, show, t, describe],
  );
};
