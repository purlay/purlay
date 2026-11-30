/**
 * The projects' overview against the viewer's day (design §6.4–§6.5): one answer the overview screen and the sidebar both read,
 * so the sidebar's health marks are the overview's and never a second judgement. One request per day and workspace, shared by
 * whoever asks.
 */
import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import type { ProjectOverview } from '@purlay/types';
import { useApi } from '../../data/api-provider';
import { keys } from '../../data/keys';
import { useWorkspace } from '../shell/workspace';
import { useToday } from './today';

export const useProjectOverview = (): UseQueryResult<ProjectOverview> => {
  const api = useApi();
  const { workspace } = useWorkspace();
  const today = useToday();
  return useQuery({
    queryKey: keys.projectOverview(workspace.id, today),
    queryFn: ({ signal }) => api.projectOverview(workspace.id, today, signal),
  });
};
