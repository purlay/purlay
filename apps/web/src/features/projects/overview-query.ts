/**
 * The projects' overview against the viewer's day (design §6.4–§6.5): one answer the overview screen and the sidebar both read,
 * so the sidebar's health marks are the overview's and never a second judgement. One request per day and workspace, shared by
 * whoever asks.
 */
import {
  useInfiniteQuery,
  useQuery,
  type InfiniteData,
  type UseInfiniteQueryResult,
  type UseQueryResult,
} from '@tanstack/react-query';
import type { ProjectOverview, ProjectPage } from '@purlay/types';
import { useProjectsApi } from './projects-api';
import { codeOf, useDescribeFailure } from '../../data/failure';
import { useI18n } from '../../i18n/i18n-provider';
import { keys } from '../../data/keys';
import { useWorkspace } from '../shell/workspace';
import { useToday } from './today';

export const useProjectOverview = (): UseQueryResult<ProjectOverview> => {
  const api = useProjectsApi();
  const { workspace } = useWorkspace();
  const today = useToday();
  return useQuery({
    queryKey: keys.projectOverview(workspace.id, today),
    queryFn: ({ signal }) => api.projectOverview(workspace.id, today, signal),
  });
};

/**
 * Why the overview could not be read, in words the person can act on. The one value the client sends is its own day, so a
 * refusal is the device's clock (the server takes a day within a day of its own); anything else is said as any failure is.
 */
export const useOverviewFailure = (): ((failure: unknown) => string) => {
  const { t } = useI18n();
  const describe = useDescribeFailure();
  return (failure) =>
    codeOf(failure) === 'VALIDATION_FAILED'
      ? t('projects.overview.error.clock')
      : describe(failure);
};

/**
 * The archived projects, a page at a time, newest archived first: the sidebar's folded section reads them, and the Overview
 * asks only whether there is one, when no project is in use, so "no projects yet" is never said over an archive. One cache.
 */
export const useArchivedProjects = (
  enabled: boolean,
): UseInfiniteQueryResult<InfiniteData<ProjectPage, string | undefined>> => {
  const api = useProjectsApi();
  const { workspace } = useWorkspace();
  return useInfiniteQuery({
    queryKey: keys.archivedProjects(workspace.id),
    queryFn: ({ pageParam, signal }) =>
      api.projects(
        workspace.id,
        { archived: true, ...(pageParam === undefined ? {} : { before: pageParam }) },
        signal,
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled,
  });
};

/**
 * The projects in use with their keys, a page at a time: the overview's rows carry no key, and the sidebar's switcher says each
 * project's key beside its name. Asked for only while the switcher is open.
 */
export const useActiveProjects = (
  enabled: boolean,
): UseInfiniteQueryResult<InfiniteData<ProjectPage, string | undefined>> => {
  const api = useProjectsApi();
  const { workspace } = useWorkspace();
  return useInfiniteQuery({
    queryKey: keys.activeProjects(workspace.id),
    queryFn: ({ pageParam, signal }) =>
      api.projects(workspace.id, pageParam === undefined ? {} : { before: pageParam }, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled,
  });
};

/**
 * The id of the sidebar's Archived fold head (the shell's `nav-fold-<module>-<section>`), which the Overview sends focus to when
 * every project is archived.
 */
export const ARCHIVED_TOGGLE_ID = 'nav-fold-projects-archived';
