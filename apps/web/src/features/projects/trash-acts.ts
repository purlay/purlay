/**
 * What is done to a deletion in the trash (D-508), said one way wherever it was asked: the Trash page, the Undo of a delete's toast,
 * an item opened by its address. They hold ids alone, so an Undo pressed after the person has left the screen is done and said
 * all the same. One that is no longer in the trash is somebody else's doing meanwhile, and is said as that.
 */
import { useQueryClient } from '@tanstack/react-query';
import type { DeletedWorkItem, RestoredWorkItem } from '@purlay/types';
import { codeOf } from '../../data/failure';
import { keys } from '../../data/keys';
import { useI18n } from '../../i18n/i18n-provider';
import { NO_PROJECT_ID, projectItemHref } from '../../router/project-addresses';
import { useRoute } from '../../router/router-provider';
import { useWorkspace } from '../shell/workspace';
import { requestDetail, useWorkToast } from './parts/work-toast';
import { useDescribeWorkFailure, useProjectsApi } from './projects-api';

export interface Deletion {
  readonly deletionId: string;
  readonly title: string;
}

/** Why an act on a deletion was refused, in words. */
export const useDescribeTrashFailure = (): ((failure: unknown) => string) => {
  const { t } = useI18n();
  const describe = useDescribeWorkFailure();
  return (failure) =>
    codeOf(failure) === 'WORK_ITEM_NOT_FOUND' ? t('projects.trash.notThere') : describe(failure);
};

/** An act: sent, everything that shows the items read again, a refusal said over the item's name. */
const useTrashAct = (): (<Answer>(
  deletion: Deletion,
  act: () => Promise<Answer>,
  said: { readonly refused: string; readonly done: (answer: Answer) => void },
) => Promise<boolean>) => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const client = useQueryClient();
  const describe = useDescribeTrashFailure();
  const { show } = useWorkToast();
  return async ({ title }, act, { refused, done }) => {
    const readAgain = async (): Promise<void> => {
      await client.invalidateQueries({ queryKey: keys.workItems(workspace.id) });
    };
    try {
      done(await act());
    } catch (failure) {
      show({
        title,
        tone: 'error',
        message: `${refused} ${describe(failure)}`,
        ...requestDetail(t, failure),
      });
      await readAgain();
      return false;
    }
    await readAgain();
    return true;
  };
};

/** Puts a deletion back whole, and says what is not as it was: its place, and the links that would have closed a circle. */
export const useRestoreDeletion = (): ((deletion: Deletion) => Promise<boolean>) => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const { navigate } = useRoute();
  const api = useProjectsApi();
  const { show } = useWorkToast();
  const act = useTrashAct();
  const say = ({ item, restored, movedToTop, linksDropped }: RestoredWorkItem): void => {
    const notes = [
      movedToTop ? t('projects.trash.toTop') : null,
      linksDropped === 0 ? null : t('projects.trash.linksDropped', { count: linksDropped }),
    ].filter((note) => note !== null);
    show({
      title: item.title,
      glyph: 'check',
      message:
        restored === 1
          ? t('projects.trash.restored')
          : t('projects.trash.restoredUnder', { count: restored - 1 }),
      ...(notes.length === 0 ? {} : { detail: notes.join(' ') }),
      actionLabel: t('projects.newProject.open'),
      onAction: () => {
        navigate(projectItemHref(workspace.slug, item.projectId ?? NO_PROJECT_ID, item.id));
      },
    });
  };
  return async (deletion) =>
    await act(deletion, async () => await api.restoreFromTrash(workspace.id, deletion.deletionId), {
      refused: t('projects.trash.restoreFailed'),
      done: say,
    });
};

/**
 * Says an item went to the trash, and how many went with it, with Undo: `onBack` runs once it is back. A server older than the
 * trash answers nothing to put it back by, and nothing is said.
 */
export const useSayMovedToTrash = (): ((
  deleted: DeletedWorkItem | null,
  title: string,
  onBack?: () => void,
) => void) => {
  const { t } = useI18n();
  const { show } = useWorkToast();
  const restore = useRestoreDeletion();
  return (deleted, title, onBack) => {
    if (deleted === null) return;
    const { deletionId, subItems } = deleted;
    show({
      title,
      glyph: 'trash',
      message:
        subItems === 0
          ? t('projects.trash.moved')
          : t('projects.trash.movedUnder', { count: subItems }),
      actionLabel: t('projects.board.undo'),
      onAction: () => {
        void restore({ deletionId, title }).then((back) => {
          if (back) onBack?.();
        });
      },
    });
  };
};

/** Deletes a deletion for good, once the person has said so. */
export const usePurgeDeletion = (): ((deletion: Deletion) => Promise<boolean>) => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const api = useProjectsApi();
  const { show } = useWorkToast();
  const act = useTrashAct();
  return async (deletion) =>
    await act(
      deletion,
      async () => {
        await api.purgeFromTrash(workspace.id, deletion.deletionId);
      },
      {
        refused: t('projects.trash.purgeFailed'),
        done: () => {
          show({ title: deletion.title, glyph: 'trash', message: t('projects.trash.purged') });
        },
      },
    );
};
