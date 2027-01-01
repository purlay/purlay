/**
 * The dashboard's reads (G0b): its counts, beside the overview the screen already holds, the lists behind its numbers, a page
 * at a time, and the recorded week (D-375). Both are in the items' query family, so a change to any item reads them again; the browser keeps the
 * dashboard's answer and is answered `304` while nothing it counts changed.
 */
import {
  useInfiniteQuery,
  useQuery,
  type InfiniteData,
  type UseInfiniteQueryResult,
  type UseQueryResult,
} from '@tanstack/react-query';
import type {
  DashboardItemPage,
  DashboardItemsQuery,
  ProjectDashboard,
  ProjectEventPage,
} from '@purlay/types';
import { keys } from '../../../data/keys';
import { useWorkspace } from '../../shell/workspace';
import { useProjectsApi } from '../projects-api';
import { useRefetchOnWindowFocus } from '../../../data/use-refetch-on-window-focus';
import { keepAcrossDayTurn, useToday } from '../today';
import { useWorkspaceDays } from '../workspace-days';
import { wholeWeek } from './changes';
import type { Drill } from './model';

/** The dashboard's query, so the Table can read it ahead and a switch back never waits on it. */
export const useProjectDashboardQuery = (): {
  readonly queryKey: ReturnType<typeof keys.projectDashboard>;
  readonly queryFn: (context: { readonly signal: AbortSignal }) => Promise<ProjectDashboard>;
} => {
  const api = useProjectsApi();
  const { workspace } = useWorkspace();
  const { zone } = useWorkspaceDays();
  const today = useToday();
  return {
    queryKey: keys.projectDashboard(workspace.id, today, zone),
    queryFn: ({ signal }) => api.projectDashboard(workspace.id, today, zone, signal),
  };
};

/**
 * The dashboard's counts, read again whenever the window comes back into focus (G0b fix: a dashboard left open showed the
 * morning's numbers all day): the browser asks with the answer's `ETag`, so an unchanged portfolio is a `304` of no bytes.
 */
export const useProjectDashboard = (): UseQueryResult<ProjectDashboard> => {
  const read = useProjectDashboardQuery();
  const query = useQuery({
    ...read,
    placeholderData: keepAcrossDayTurn(read.queryKey),
    refetchOnWindowFocus: 'always',
  });
  useRefetchOnWindowFocus(query.refetch);
  return query;
};

/**
 * The week's recorded changes (D-375), read again when the window comes back into focus as the dashboard's counts are: the
 * browser asks with the answer's `ETag`, so a week with no new line is a `304`.
 */
export const useProjectEvents = (): UseQueryResult<ProjectEventPage> => {
  const api = useProjectsApi();
  const { workspace } = useWorkspace();
  const { zone } = useWorkspaceDays();
  const today = useToday();
  const queryKey = keys.projectEvents(workspace.id, today, zone);
  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) =>
      wholeWeek((before) => api.projectEvents(workspace.id, today, zone, before, signal)),
    placeholderData: keepAcrossDayTurn(queryKey),
    refetchOnWindowFocus: 'always',
  });
  useRefetchOnWindowFocus(query.refetch);
  return query;
};

export type { Drill } from './model';

/** A drill as one word, for its cache key and for telling two drills apart. */
export const drillKey = (drill: Drill): string => {
  switch (drill.kind) {
    case 'person':
      return `person:${drill.person ?? 'none'}`;
    case 'status':
      return `status:${drill.status}`;
    case 'due':
      return `due:${drill.due}`;
    case 'finished':
      return `finished:${drill.since}`;
    case 'due7':
      return `due7:${drill.today}`;
    case 'overdue':
    case 'no_due':
    case 'month':
      return drill.kind;
  }
};

/** A drill that lists tasks, read a page at a time; the month's list is drawn from the counts the screen holds. */
export type TaskDrill = Exclude<Drill, { readonly kind: 'month' }>;

const queryOf = (
  drill: TaskDrill,
  today: string,
  zone: string,
): Omit<DashboardItemsQuery, 'limit'> => {
  switch (drill.kind) {
    case 'person':
      return { today, kind: 'person', person: drill.person ?? 'none' };
    case 'status':
      return { today, kind: 'status', status: drill.status };
    case 'due':
      return { today, kind: 'due', due: drill.due };
    case 'finished':
      return { today, kind: 'finished', zone };
    case 'due7':
    case 'overdue':
    case 'no_due':
      return { today, kind: drill.kind };
  }
};

export const useDashboardItems = (
  drill: TaskDrill | null,
): UseInfiniteQueryResult<InfiniteData<DashboardItemPage, string | undefined>> => {
  const api = useProjectsApi();
  const { workspace } = useWorkspace();
  const { zone } = useWorkspaceDays();
  const today = useToday();
  // A finish is put on its day in the workspace's zone: another zone is another list.
  const key = drill === null ? '' : drillKey(drill);
  const queryKey = keys.projectDashboardItems(
    workspace.id,
    today,
    drill?.kind === 'finished' ? `${key}@${zone}` : key,
  );
  return useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam, signal }) =>
      api.projectDashboardItems(
        workspace.id,
        {
          ...queryOf(drill ?? { kind: 'overdue' }, today, zone),
          ...(pageParam === undefined ? {} : { after: pageParam }),
        },
        signal,
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    // An open list keeps its rows while the new day's first page is read, so the sheet is not drawn again from nothing.
    placeholderData: keepAcrossDayTurn(queryKey),
    enabled: drill !== null,
  });
};
