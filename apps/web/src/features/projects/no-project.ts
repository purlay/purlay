/**
 * The items in no project, drawn as a project (G0 M7): the List and the Board, the panel and the toolbar a project has, over a
 * project that is not on the server. Such an item has no type, status or number there, only its state, so it is given here
 * what the views read: one task type, two statuses (open and done, the state's two values) and no key; nothing sits under
 * another, as the server holds (`place.ts`: only an item in a project sits inside another).
 *
 * - **Its snapshot is the list's pages**, every one of them, held under the snapshot key a project's would have, so a change
 *   is shown at once and settled by the same code a project's is (`optimistic-change.ts`).
 * - **A status is sent as the state it stands for**, and the answer is drawn as the row it is here; an item moved into a project
 *   leaves this list as it leaves a project's.
 * - **A change is guarded as a project's is**: by the `updatedAt` the person saw, so a write they did not see is not written
 *   over.
 */
import { useMemo, useRef } from 'react';
import { useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import {
  PAGE_LIMIT,
  type ProjectDetail,
  type ProjectSnapshot,
  type SnapshotItem,
  type WorkItem,
} from '@purlay/types';
import type { ProjectsApi } from '../../data/endpoints/projects';
import type { Translate } from '../../i18n/types';
import { NO_PROJECT_ID } from '../../router/project-addresses';
import { useReducedMotion } from '../../ui/reduced-motion';
import { useWorkspace } from '../shell/workspace';
import type { UnguardedRequest } from './item-turns';
import { optimisticChanges, type OptimisticChanges } from './optimistic-change';
import { projectSnapshotKey, useRefetchOnWindowFocus } from './project-store';
import { useProjectsApi } from './projects-api';

export { NO_PROJECT_ID };

/** The ids of what an item here is given: the same ids every time, never a server's. */
const NO_PROJECT_TASK = '00000000-0000-4000-8000-000000000001';
const NO_PROJECT_OPEN = '00000000-0000-4000-8000-000000000002';
const NO_PROJECT_DONE = '00000000-0000-4000-8000-000000000003';

/** An item of the list as a row of the snapshot: the task type, the status its state stands for, no number. */
const noProjectRow = (item: WorkItem): SnapshotItem => ({
  id: item.id,
  // No key is drawn for it (`itemKeyOf` with no project's key): the number is only there to fill the row's shape.
  number: 1,
  // No manual order outside a project (design §6.28): one rank for every row, so the id decides.
  rank: 'V',
  parentId: null,
  depth: 1,
  typeId: NO_PROJECT_TASK,
  title: item.title,
  state: item.state,
  priority: item.priority,
  statusId: item.state === 'done' ? NO_PROJECT_DONE : NO_PROJECT_OPEN,
  assigneeId: item.assigneeId,
  startsOn: item.startsOn,
  dueOn: item.dueOn,
  estimateMinutes: item.estimateMinutes,
  remainingMinutes: item.remainingMinutes,
  completedAt: item.completedAt,
  updatedAt: item.updatedAt,
  updatedBy: item.updatedBy,
  createdBy: item.createdBy,
  commentCount: item.commentCount,
});

/** An answer of the server as this list draws it: still in no project, it is given the row's type, status, number and rank. */
const asHere = <Item extends WorkItem>(item: Item): Item =>
  item.projectId !== null
    ? item
    : {
        ...item,
        projectId: NO_PROJECT_ID,
        typeId: NO_PROJECT_TASK,
        statusId: item.state === 'done' ? NO_PROJECT_DONE : NO_PROJECT_OPEN,
        number: 1,
        rank: 'V',
      };

/** A change as the server takes it for an item in no project: a status is its state. */
const noProjectRequest = ({ status, ...rest }: UnguardedRequest): UnguardedRequest =>
  status === undefined ? rest : { ...rest, state: status === NO_PROJECT_DONE ? 'done' : 'open' };

/** The project these items are drawn as: named "No project", one task type, To do and Done, nobody's to lead. */
export const noProjectDetail = (
  t: Translate,
  items: readonly SnapshotItem[] | undefined,
): ProjectDetail => {
  const done = (items ?? []).filter((item) => item.state === 'done').length;
  const total = items?.length ?? 0;
  return {
    id: NO_PROJECT_ID,
    name: t('projects.none.title'),
    key: '',
    description: '',
    leadId: null,
    startsOn: null,
    dueOn: null,
    archivedAt: null,
    templateName: null,
    createdBy: null,
    createdAt: '1970-01-01T00:00:00.000Z',
    updatedAt: '1970-01-01T00:00:00.000Z',
    types: [
      {
        id: NO_PROJECT_TASK,
        name: t('projects.none.type'),
        position: 0,
        glyph: 'task',
        contains: false,
      },
    ],
    statuses: [
      {
        id: NO_PROJECT_OPEN,
        name: t('projects.none.status.open'),
        position: 0,
        category: 'open',
        tone: 'neutral',
        glyph: 'dashed',
        wipLimit: null,
        wipMode: 'soft',
      },
      {
        id: NO_PROJECT_DONE,
        name: t('projects.none.status.done'),
        position: 1,
        category: 'done',
        tone: 'green',
        glyph: 'check',
        wipLimit: null,
        wipMode: 'soft',
      },
    ],
    itemCounts: { total, open: total - done, done, finishedAt: null },
  };
};

/** Every item in no project, read page after page, in the order they were made (by id). */
const noProjectItems = async (
  api: ProjectsApi,
  workspaceId: string,
  signal?: AbortSignal,
): Promise<SnapshotItem[]> => {
  const items: SnapshotItem[] = [];
  let before: string | undefined;
  do {
    const page = await api.workItems(
      workspaceId,
      {
        project: 'none',
        limit: PAGE_LIMIT.max,
        ...(before === undefined ? {} : { before }),
      },
      signal,
    );
    items.push(...page.data.map(noProjectRow));
    before = page.nextCursor ?? undefined;
  } while (before !== undefined);
  return items.toSorted((one, two) => (one.id < two.id ? -1 : one.id > two.id ? 1 : 0));
};

/** The items in no project as one snapshot. */
export const useNoProjectSnapshot = (): UseQueryResult<ProjectSnapshot> => {
  const api = useProjectsApi();
  const { workspace } = useWorkspace();
  const snapshot = useQuery({
    queryKey: projectSnapshotKey(workspace.id, NO_PROJECT_ID),
    queryFn: async ({ signal }): Promise<ProjectSnapshot> => ({
      projectId: NO_PROJECT_ID,
      items: await noProjectItems(api, workspace.id, signal),
    }),
    refetchOnWindowFocus: 'always',
  });
  useRefetchOnWindowFocus(snapshot.refetch);
  return snapshot;
};

/** The changes of an item here, shown at once as a project's are: sent as the server takes them, answered as drawn here. */
export const useNoProjectChanges = (onMoveBack: (itemId: string) => void): OptimisticChanges => {
  const api = useProjectsApi();
  const client = useQueryClient();
  const { workspace } = useWorkspace();
  const reduced = useReducedMotion();
  const moveBack = useRef(onMoveBack);
  moveBack.current = onMoveBack;
  return useMemo(
    () =>
      optimisticChanges({
        client,
        workspaceId: workspace.id,
        projectId: NO_PROJECT_ID,
        api,
        shape: noProjectRequest,
        draw: asHere,
        read: async (itemId) => asHere(await api.workItem(workspace.id, itemId)),
        readAll: () => noProjectItems(api, workspace.id),
        onMoveBack: (itemId) => {
          if (!reduced) moveBack.current(itemId);
        },
      }),
    [api, client, workspace.id, reduced],
  );
};
