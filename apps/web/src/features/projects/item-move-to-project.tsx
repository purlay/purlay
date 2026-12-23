/** The item panel's item moved to another project (`item-panel.tsx`): the move, and what the panel says once it is made. */
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { SnapshotItem } from '@purlay/types';
import { keys } from '../../data/keys';
import { useI18n } from '../../i18n/i18n-provider';
import { Link } from '../../router/router-provider';
import { useWorkspace } from '../shell/workspace';
import { requestDetail, useWorkToast } from './parts/work-toast';
import { removeFromSnapshot } from './project-store';
import { linksOf, moveRefusalWords } from './project-work';
import { useDescribeWorkFailure, useProjectsApi } from './projects-api';
import type { ProjectWork } from './views/project-views';

/** Where the item went, in words, and the project to follow it to. */
interface Moved {
  readonly words: string;
  readonly projectId: string;
  readonly name: string;
}

/** Moves the panel's item to another project; `moved` is where it went. */
export const useMoveToProject = (
  work: ProjectWork,
  row: SnapshotItem | undefined,
): {
  readonly moved: Moved | null;
  readonly moveTo: (to: { readonly projectId: string; readonly name: string }) => void;
} => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const api = useProjectsApi();
  const client = useQueryClient();
  const describe = useDescribeWorkFailure();
  const { show } = useWorkToast();
  const [moved, setMoved] = useState<Moved | null>(null);
  return {
    moved,
    moveTo: (to): void => {
      if (row === undefined) return;
      void (async (): Promise<void> => {
        try {
          const done = await api.updateWorkItem(workspace.id, row.id, { projectId: to.projectId });
          removeFromSnapshot(client, workspace.id, work.project.id, row.id);
          const there = await api.project(workspace.id, to.projectId);
          setMoved({
            words: t('projects.panel.moved', {
              project: to.name,
              type: there.types.find((type) => type.id === done.typeId)?.name ?? '',
              status: there.statuses.find((status) => status.id === done.statusId)?.name ?? '',
            }),
            projectId: to.projectId,
            name: to.name,
          });
          await client.invalidateQueries({ queryKey: keys.workItems(workspace.id) });
        } catch (failure) {
          show({
            message: `${t('projects.items.updateFailed')} ${moveRefusalWords(t, describe, failure, work.project, row, linksOf(work))}`,
            ...requestDetail(t, failure),
          });
        }
      })();
    },
  };
};

/** What the panel shows in the item's place once it has moved. */
export const MovedAway = ({ moved }: { readonly moved: Moved }): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  return (
    <div role="status" className="flex flex-col items-start gap-3">
      <p className="m-0 text-row text-ink">{moved.words}</p>
      <Link
        to="project"
        params={{ slug: workspace.slug, projectId: moved.projectId }}
        className="text-control text-accent-text hover:underline"
      >
        {t('projects.panel.openProject', { project: moved.name })}
      </Link>
    </div>
  );
};
