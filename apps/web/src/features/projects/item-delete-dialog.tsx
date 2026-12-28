/** The item panel's Delete (`item-panel.tsx`), asked first: the item goes with everything under it. */
import { useQueryClient } from '@tanstack/react-query';
import type { SnapshotItem } from '@purlay/types';
import { keys } from '../../data/keys';
import { useI18n } from '../../i18n/i18n-provider';
import { useWorkspace } from '../shell/workspace';
import { deleteOutcome } from './delete-outcome';
import { useLeaveItem } from './item-leaving';
import { isOnItsWay, itemMoveOf, settleItemMove, startItemMove } from './moves-under-way';
import { WorkConfirmDialog } from './parts/work-dialog';
import { requestDetail, useWorkToast } from './parts/work-toast';
import { removeFromSnapshot } from './project-store';
import { branchOf, deleteRefusalWords, linksOf } from './project-work';
import { useDescribeWorkFailure, useProjectsApi } from './projects-api';
import type { ProjectWork, WorkActions } from './views/project-views';

export const ItemDeleteDialog = ({
  work,
  item,
  open,
  onOpenChange,
  focusItem,
}: {
  readonly work: ProjectWork;
  readonly item: SnapshotItem;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly focusItem: WorkActions['focusItem'];
}): React.JSX.Element => {
  const leave = useLeaveItem(work, focusItem);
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
        const from = work.project.id;
        // Asked once: the panel, opened again while the delete is on its way, still offers it.
        if (isOnItsWay(itemMoveOf(client, from, item.id))) return;
        const branch = branchOf(work.items, item.id);
        const taken = work.items.filter((each) => branch.has(each.id));
        for (const row of taken) startItemMove(client, from, row.id, { state: 'deleting', row });
        const settle = (): void => {
          for (const row of taken) settleItemMove(client, from, row.id, null);
        };
        /** What the screen does with an item the server no longer holds. */
        const land = async (): Promise<void> => {
          // In one turn, so the screen never draws an address that names an item it no longer holds.
          for (const id of branch) removeFromSnapshot(client, workspace.id, from, id);
          leave(item);
          settle();
          await client.invalidateQueries({
            queryKey: [...keys.workItems(workspace.id), 'overview'],
          });
        };
        const fail = async (failure: unknown): Promise<void> => {
          const outcome = await deleteOutcome(api, workspace.id, item.id, failure);
          if (outcome === 'deleted' || outcome === 'already-gone') {
            if (outcome === 'already-gone')
              show({ tone: 'error', message: t('projects.panel.alreadyGone') });
            await land();
            return;
          }
          settle();
          show({
            message:
              outcome === 'unknown'
                ? t('projects.panel.deleteUnknown')
                : `${t('projects.items.deleteFailed')} ${deleteRefusalWords(t, describe, failure, work.project, item, linksOf(work))}`,
            ...requestDetail(t, failure),
          });
          if (outcome === 'unknown')
            await client.invalidateQueries({ queryKey: keys.workItems(workspace.id) });
        };
        void api.deleteWorkItem(workspace.id, item.id).then(land, fail);
      }}
    />
  );
};
