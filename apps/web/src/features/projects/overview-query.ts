/**
 * The projects' overview against the viewer's day (design §6.4–§6.5): one answer the overview screen and the sidebar both read,
 * so the sidebar's health marks are the overview's and never a second judgement. One request per day and workspace, shared by
 * whoever asks.
 */
import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import type { ProjectOverview } from '@purlay/types';
import { useApi } from '../../data/api-provider';
import { codeOf, useDescribeFailure } from '../../data/failure';
import { useI18n } from '../../i18n/i18n-provider';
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
