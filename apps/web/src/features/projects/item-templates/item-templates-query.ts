/**
 * A project's item templates as the web reads them (D-516). They are asked for as the project's screen opens, beside its items
 * and holding nothing up: New item is a split button where there is one, and on a phone nothing comes before the press, so read
 * any later they would come into a menu already open and move it under the finger. A read that fails leaves New item working
 * without them.
 */
import { useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import type {
  ItemTemplate,
  ItemTemplates,
  ItemTemplateSummary,
  ProjectDetail,
} from '@purlay/types';
import { useMemo } from 'react';
import { keys } from '../../../data/keys';
import { useWorkspace } from '../../shell/workspace';
import { NO_PROJECT_ID } from '../no-project';
import { useWorkRights } from '../project-work';
import { useProjectsApi } from '../projects-api';

/** How long a list read is taken as it is: New item is opened again and again, and another person's change waits this at most. */
const FRESH_MS = 30_000;

export const useItemTemplates = (
  projectId: string,
  enabled: boolean,
): UseQueryResult<ItemTemplates> => {
  const api = useProjectsApi();
  const { workspace } = useWorkspace();
  return useQuery({
    queryKey: keys.projectItemTemplates(workspace.id, projectId),
    queryFn: ({ signal }) => api.itemTemplates(workspace.id, projectId, signal),
    staleTime: FRESH_MS,
    enabled,
  });
};

/** Reads one whole, always from the server: it is as the project stands now. */
export const useReadItemTemplate = (
  projectId: string,
): ((templateId: string) => Promise<ItemTemplate>) => {
  const api = useProjectsApi();
  const { workspace } = useWorkspace();
  return (templateId) => api.itemTemplate(workspace.id, projectId, templateId);
};

/** What puts a change in the list already read, and what reads the list again. */
export const useItemTemplateList = (
  projectId: string,
): {
  readonly change: (
    to: (templates: readonly ItemTemplateSummary[]) => readonly ItemTemplateSummary[],
  ) => void;
  readonly readAgain: () => Promise<void>;
} => {
  const client = useQueryClient();
  const { workspace } = useWorkspace();
  const queryKey = keys.projectItemTemplates(workspace.id, projectId);
  return {
    change: (to): void => {
      // A read already on its way would put back what is changed here.
      void client.cancelQueries({ queryKey });
      client.setQueryData<ItemTemplates>(queryKey, (was) =>
        was === undefined ? was : { ...was, templates: [...to(was.templates)] },
      );
    },
    readAgain: () => client.invalidateQueries({ queryKey }),
  };
};

const NONE: readonly ItemTemplateSummary[] = [];

/** The templates the person may make items from: one whose item holds others, as an epic does, is who may make one's alone. */
export const useUsableTemplates = (
  project: ProjectDetail | undefined,
): readonly ItemTemplateSummary[] => {
  const rights = useWorkRights(project);
  const read = useItemTemplates(
    project?.id ?? NO_PROJECT_ID,
    rights.edit && project !== undefined && project.id !== NO_PROJECT_ID,
  );
  const templates = read.data?.templates;
  return useMemo(
    () => templates?.filter(({ contains }) => rights.containers || !contains) ?? NONE,
    [templates, rights.containers],
  );
};
