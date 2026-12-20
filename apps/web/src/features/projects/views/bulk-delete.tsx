/**
 * Deleting the chosen items from the bulk bar, one way for the List and the Board (r3 M16, G0 minor 9): the question names their
 * sub-items only where one of them has any; a sub-item goes with its chosen parent, not on its own, since sent alone too it would
 * be gone already and said as a failure; the deletes go at the server's pace (`bulk-changes.ts`), the first failure said with
 * its reason; then the items are read again.
 */
import { useQueryClient } from '@tanstack/react-query';
import type { SnapshotItem } from '@purlay/types';
import { keys } from '../../../data/keys';
import { useDescribeFailure } from '../../../data/failure';
import { useI18n } from '../../../i18n/i18n-provider';
import { useWorkspace } from '../../shell/workspace';
import { useProjectsApi } from '../projects-api';
import { deleteRefusalWords, linksOf } from '../project-work';
import { WorkConfirmDialog } from '../parts/work-dialog';
import { requestDetail, useWorkToast } from '../parts/work-toast';
import { outermostChosen, usePacedRun } from './bulk-changes';
import type { ProjectWork } from './project-views';

/**
 * Whether any chosen item holds sub-items, which its delete takes with it. Nothing chosen holds nothing: the List draws the
 * dialog closed on every change, and 5 000 items are not walked for it (D-448).
 */
export const holdsSubItems = (all: readonly SnapshotItem[], chosen: ReadonlySet<string>): boolean =>
  chosen.size > 0 && all.some((item) => item.parentId !== null && chosen.has(item.parentId));

/** Deletes the chosen items, resolving once the items are read again; a failure is said, the rest still deleted. */
export const useBulkDelete = (
  work: ProjectWork,
): ((chosen: ReadonlySet<string>) => Promise<void>) => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const api = useProjectsApi();
  const client = useQueryClient();
  const describe = useDescribeFailure();
  const { show } = useWorkToast();
  const pacedRun = usePacedRun();
  return async (chosen) => {
    const all = work.allItems ?? work.items;
    const ids = outermostChosen(all, chosen).map((each) => each.id);
    const failures: { readonly reason: unknown; readonly id: string }[] = [];
    await pacedRun(
      ids,
      (id) =>
        api.deleteWorkItem(workspace.id, id).then(
          () => true,
          (reason: unknown) => {
            failures.push({ reason, id });
            return false;
          },
        ),
      { doing: 'delete' },
    );
    // The first failure is said; the rest were tried all the same.
    const failed = failures[0];
    if (failed !== undefined) {
      show({
        message: `${t('projects.list.deleteFailed')} ${deleteRefusalWords(
          t,
          describe,
          failed.reason,
          work.project,
          all.find((each) => each.id === failed.id),
          linksOf(work),
        )}`,
        ...requestDetail(t, failed.reason),
      });
    }
    await client.invalidateQueries({ queryKey: keys.workItems(workspace.id) });
  };
};

/** The question before the chosen items are deleted: how many, and their sub-items where they have any. */
export const BulkDeleteDialog = ({
  work,
  chosen,
  open,
  onOpenChange,
  onConfirm,
}: {
  readonly work: ProjectWork;
  readonly chosen: ReadonlySet<string>;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onConfirm: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <WorkConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('projects.list.deleteMany', { count: chosen.size })}
      description={t(
        holdsSubItems(work.allItems ?? work.items, chosen)
          ? 'projects.list.deleteManyBody'
          : 'projects.list.deleteManyBodyPlain',
      )}
      confirmLabel={t('projects.list.delete')}
      confirmGlyph="trash"
      onConfirm={onConfirm}
    />
  );
};
