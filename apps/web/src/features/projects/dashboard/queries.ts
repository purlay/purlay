/**
 * The dashboard's two reads (G0b): its counts, beside the overview the screen already holds, and the lists behind its numbers,
 * a page at a time. Both are in the items' query family, so a change to any item reads them again; the browser keeps the
 * dashboard's answer and is answered `304` while nothing it counts changed.
 */
import {
  useInfiniteQuery,
  useQuery,
  type InfiniteData,
  type UseInfiniteQueryResult,
  type UseQueryResult,
} from '@tanstack/react-query';
import type { DashboardItemPage, DashboardItemsQuery, ProjectDashboard } from '@purlay/types';
import { keys } from '../../../data/keys';
import { useI18n } from '../../../i18n/i18n-provider';
import { useWorkspace } from '../../shell/workspace';
import { useProjectsApi } from '../projects-api';
import { useToday } from '../today';

export const useProjectDashboard = (enabled = true): UseQueryResult<ProjectDashboard> => {
  const api = useProjectsApi();
  const { workspace } = useWorkspace();
  const { format } = useI18n();
  const today = useToday();
  return useQuery({
    queryKey: keys.projectDashboard(workspace.id, today, format.zone),
    queryFn: ({ signal }) => api.projectDashboard(workspace.id, today, format.zone, signal),
    enabled,
  });
};

/** What a drill list lists: a kind and the one value it needs. */
export type Drill =
  | { readonly kind: 'overdue' }
  | { readonly kind: 'no_due' }
  | { readonly kind: 'person'; readonly person: string | null }
  | { readonly kind: 'status'; readonly status: 'todo' | 'doing' | 'review' }
  | { readonly kind: 'due'; readonly due: string };

/** A drill as one word, for its cache key and for telling two drills apart. */
export const drillKey = (drill: Drill): string => {
  switch (drill.kind) {
    case 'person':
      return `person:${drill.person ?? 'none'}`;
    case 'status':
      return `status:${drill.status}`;
    case 'due':
      return `due:${drill.due}`;
    case 'overdue':
    case 'no_due':
      return drill.kind;
  }
};

const queryOf = (drill: Drill, today: string): Omit<DashboardItemsQuery, 'limit'> => {
  switch (drill.kind) {
    case 'person':
      return { today, kind: 'person', person: drill.person ?? 'none' };
    case 'status':
      return { today, kind: 'status', status: drill.status };
    case 'due':
      return { today, kind: 'due', due: drill.due };
    case 'overdue':
    case 'no_due':
      return { today, kind: drill.kind };
  }
};

export const useDashboardItems = (
  drill: Drill | null,
): UseInfiniteQueryResult<InfiniteData<DashboardItemPage, string | undefined>> => {
  const api = useProjectsApi();
  const { workspace } = useWorkspace();
  const today = useToday();
  return useInfiniteQuery({
    queryKey: keys.projectDashboardItems(
      workspace.id,
      today,
      drill === null ? '' : drillKey(drill),
    ),
    queryFn: ({ pageParam, signal }) =>
      api.projectDashboardItems(
        workspace.id,
        {
          ...queryOf(drill ?? { kind: 'overdue' }, today),
          ...(pageParam === undefined ? {} : { after: pageParam }),
        },
        signal,
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: drill !== null,
  });
};
