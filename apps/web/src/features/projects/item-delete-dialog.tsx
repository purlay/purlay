/** The item panel's Delete (`item-panel.tsx`), asked first: the item goes with everything under it. */
import { useQueryClient } from '@tanstack/react-query';
import type { SnapshotItem } from '@purlay/types';
import { keys } from '../../data/keys';
import { useI18n } from '../../i18n/i18n-provider';
import { useWorkspace } from '../shell/workspace';
import { takingItsPlace } from './panel-focus';
import { WorkConfirmDialog } from './parts/work-dialog';
import { requestDetail, useWorkToast } from './parts/work-toast';
import { removeFromSnapshot } from './project-store';
import { branchOf, deleteRefusalWords, linksOf } from './project-work';
import { useDescribeWorkFailure, useProjectsApi } from './projects-api';
import type { ProjectWork } from './views/project-views';

export const ItemDeleteDialog = ({
  work,
  item,
  open,
  onOpenChange,
  onDeleted,
}: {
  readonly work: ProjectWork;
  readonly item: SnapshotItem;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** Deleted: the siblings that may take the focus, the one that takes its place first. */
  readonly onDeleted: (siblings: readonly string[]) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const api = useProjectsApi();
  const client = useQueryClient();
  const describe = useDescribeWorkFailure();
  const { show } = useWorkToast();
  const under = branchOf(work.items, item.id).size - 1;
  return (
    <WorkConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('projects.items.deleteTitle')}
      description={
        under === 0
          ? t('projects.items.deleteBody', { title: item.title })
          : t('projects.panel.deleteBranch', { title: item.title, count: under })
      }
      confirmLabel={t('projects.items.delete')}
      confirmGlyph="trash"
      onConfirm={() => {
        const ids = [...branchOf(work.items, item.id)];
        const after = takingItsPlace(work.items, item);
        void api
          .deleteWorkItem(workspace.id, item.id)
          .then(async () => {
            for (const id of ids) removeFromSnapshot(client, workspace.id, work.project.id, id);
            onDeleted(after);
            await client.invalidateQueries({
              queryKey: [...keys.workItems(workspace.id), 'overview'],
            });
          })
          .catch((failure: unknown) => {
            show({
              message: `${t('projects.items.deleteFailed')} ${deleteRefusalWords(t, describe, failure, work.project, item, linksOf(work))}`,
              ...requestDetail(t, failure),
            });
          });
      }}
    />
  );
};
